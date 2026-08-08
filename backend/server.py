from dotenv import load_dotenv
from pathlib import Path
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import os
import uuid
import logging
import bcrypt
import jwt
from datetime import datetime, timezone, timedelta, date

from fastapi import FastAPI, APIRouter, Request, Response, HTTPException, Depends
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from pydantic import BaseModel, Field
from typing import List, Optional

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

JWT_ALGORITHM = "HS256"

def get_jwt_secret() -> str:
    return os.environ["JWT_SECRET"]

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))

def create_access_token(user_id: str, email: str) -> str:
    payload = {"sub": user_id, "email": email, "exp": datetime.now(timezone.utc) + timedelta(hours=12), "type": "access"}
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)

def create_refresh_token(user_id: str) -> str:
    payload = {"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(days=7), "type": "refresh"}
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

def today_str() -> str:
    return date.today().isoformat()

app = FastAPI()
api = APIRouter(prefix="/api")

# ---------------- Auth helpers ----------------
async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, get_jwt_secret(), algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user = await db.users.find_one({"_id": ObjectId(payload["sub"])})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        user["id"] = str(user["_id"])
        user.pop("_id", None)
        user.pop("password_hash", None)
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

def require_admin(user: dict):
    if user.get("role") != "warehouse_admin":
        raise HTTPException(status_code=403, detail="Hanya admin gudang yang punya akses")

def require_staff(user: dict):
    if user.get("role") != "branch_staff":
        raise HTTPException(status_code=403, detail="Hanya staff cabang yang punya akses")

# ---------------- Models ----------------
class LoginBody(BaseModel):
    email: str
    password: str

class ProductBody(BaseModel):
    name: str
    sku_code: Optional[str] = ""
    unit: Optional[str] = "pcs"
    active: bool = True

class InboundItem(BaseModel):
    product_id: str
    qty: int

class InboundBody(BaseModel):
    supplier: str
    date: Optional[str] = None
    note: Optional[str] = ""
    items: List[InboundItem]

class RefillReqItem(BaseModel):
    product_id: str
    requested_qty: int

class RefillCreateBody(BaseModel):
    note: Optional[str] = ""
    items: List[RefillReqItem]

class ShipItem(BaseModel):
    product_id: str
    shipped_qty: int

class ShipBody(BaseModel):
    note: Optional[str] = ""
    items: List[ShipItem]

class ReceiveItem(BaseModel):
    product_id: str
    received_qty: int

class ReceiveBody(BaseModel):
    action: str  # 'confirm' | 'dispute'
    note: Optional[str] = ""
    items: List[ReceiveItem]

class ClosingItem(BaseModel):
    product_id: str
    closing_qty: int

class ClosingBody(BaseModel):
    date: Optional[str] = None
    items: List[ClosingItem]

# ---------------- Auth endpoints ----------------
def set_auth_cookies(response: Response, uid: str, email: str):
    at = create_access_token(uid, email)
    rt = create_refresh_token(uid)
    response.set_cookie("access_token", at, httponly=True, secure=True, samesite="none", max_age=43200, path="/")
    response.set_cookie("refresh_token", rt, httponly=True, secure=True, samesite="none", max_age=604800, path="/")

@api.post("/auth/login")
async def login(body: LoginBody, response: Response):
    email = body.email.strip().lower()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Email atau password salah")
    uid = str(user["_id"])
    set_auth_cookies(response, uid, email)
    return {"id": uid, "email": email, "name": user["name"], "role": user["role"], "branch_id": user.get("branch_id"), "branch_name": user.get("branch_name")}

@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    response.delete_cookie("refresh_token", path="/")
    return {"ok": True}

@api.get("/auth/me")
async def me(user: dict = Depends(get_current_user)):
    return user

@api.post("/auth/refresh")
async def refresh(request: Request, response: Response):
    token = request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(status_code=401, detail="No refresh token")
    try:
        payload = jwt.decode(token, get_jwt_secret(), algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "refresh":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user = await db.users.find_one({"_id": ObjectId(payload["sub"])})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        set_auth_cookies(response, str(user["_id"]), user["email"])
        return {"ok": True}
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

# ---------------- Branches ----------------
@api.get("/branches")
async def list_branches(user: dict = Depends(get_current_user)):
    if user["role"] == "branch_staff":
        b = await db.branches.find_one({"id": user["branch_id"]}, {"_id": 0})
        return [b] if b else []
    return await db.branches.find({}, {"_id": 0}).sort("name", 1).to_list(100)

# ---------------- Products ----------------
@api.get("/products")
async def list_products(include_inactive: bool = False, user: dict = Depends(get_current_user)):
    q = {} if include_inactive else {"active": True}
    return await db.products.find(q, {"_id": 0}).sort("name", 1).to_list(1000)

@api.post("/products")
async def create_product(body: ProductBody, user: dict = Depends(get_current_user)):
    require_admin(user)
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["created_at"] = now_iso()
    await db.products.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/products/{pid}")
async def update_product(pid: str, body: ProductBody, user: dict = Depends(get_current_user)):
    require_admin(user)
    await db.products.update_one({"id": pid}, {"$set": body.model_dump()})
    return await db.products.find_one({"id": pid}, {"_id": 0})

# ---------------- Stock helpers ----------------
async def adjust_warehouse(product_id: str, delta: int):
    await db.warehouse_stock.update_one({"product_id": product_id}, {"$inc": {"qty": delta}}, upsert=True)

async def adjust_branch(branch_id: str, product_id: str, delta: int):
    await db.branch_stock.update_one({"branch_id": branch_id, "product_id": product_id}, {"$inc": {"qty": delta}}, upsert=True)

async def set_branch_stock(branch_id: str, product_id: str, qty: int):
    await db.branch_stock.update_one({"branch_id": branch_id, "product_id": product_id}, {"$set": {"qty": qty}}, upsert=True)

async def stock_with_products(rows: list):
    prods = {p["id"]: p for p in await db.products.find({}, {"_id": 0}).to_list(2000)}
    out = []
    for r in rows:
        p = prods.get(r["product_id"])
        if not p:
            continue
        out.append({"product_id": r["product_id"], "name": p["name"], "sku_code": p.get("sku_code", ""), "unit": p.get("unit", "pcs"), "qty": r.get("qty", 0)})
    out.sort(key=lambda x: x["name"].lower())
    return out

# ---------------- Warehouse stock ----------------
@api.get("/warehouse/stock")
async def warehouse_stock(user: dict = Depends(get_current_user)):
    require_admin(user)
    rows = await db.warehouse_stock.find({}, {"_id": 0}).to_list(2000)
    return await stock_with_products(rows)

# ---------------- Inbound (barang masuk) ----------------
@api.post("/inbounds")
async def create_inbound(body: InboundBody, user: dict = Depends(get_current_user)):
    require_admin(user)
    doc = {"id": str(uuid.uuid4()), "supplier": body.supplier, "date": body.date or today_str(), "note": body.note,
           "items": [i.model_dump() for i in body.items], "created_by": user["name"], "created_at": now_iso()}
    for it in body.items:
        await adjust_warehouse(it.product_id, it.qty)
    await db.inbounds.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.get("/inbounds")
async def list_inbounds(user: dict = Depends(get_current_user)):
    require_admin(user)
    prods = {p["id"]: p["name"] for p in await db.products.find({}, {"_id": 0}).to_list(2000)}
    rows = await db.inbounds.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    for r in rows:
        for it in r["items"]:
            it["name"] = prods.get(it["product_id"], "?")
    return rows

# ---------------- Branch stock ----------------
@api.get("/branch-stock/{branch_id}")
async def branch_stock(branch_id: str, user: dict = Depends(get_current_user)):
    if user["role"] == "branch_staff" and user["branch_id"] != branch_id:
        raise HTTPException(status_code=403, detail="Akses ditolak")
    rows = await db.branch_stock.find({"branch_id": branch_id}, {"_id": 0}).to_list(2000)
    return await stock_with_products(rows)

# ---------------- Refills (handover flow) ----------------
async def enrich_refill(r: dict, prods: dict):
    for it in r.get("items", []):
        it["name"] = prods.get(it["product_id"], "?")
    return r

@api.post("/refills")
async def create_refill(body: RefillCreateBody, user: dict = Depends(get_current_user)):
    require_staff(user)
    items = [{"product_id": i.product_id, "requested_qty": i.requested_qty, "shipped_qty": None, "received_qty": None} for i in body.items if i.requested_qty > 0]
    if not items:
        raise HTTPException(status_code=400, detail="Isi minimal 1 barang")
    doc = {"id": str(uuid.uuid4()), "branch_id": user["branch_id"], "branch_name": user.get("branch_name"),
           "status": "pending", "note": body.note, "items": items,
           "created_by": user["name"], "created_at": now_iso(), "history": [{"status": "pending", "by": user["name"], "at": now_iso(), "note": body.note}]}
    await db.refills.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.get("/refills")
async def list_refills(status: Optional[str] = None, user: dict = Depends(get_current_user)):
    q = {}
    if user["role"] == "branch_staff":
        q["branch_id"] = user["branch_id"]
    if status:
        q["status"] = status
    prods = {p["id"]: p["name"] for p in await db.products.find({}, {"_id": 0}).to_list(2000)}
    rows = await db.refills.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    for r in rows:
        await enrich_refill(r, prods)
    return rows

@api.get("/refills/{rid}")
async def get_refill(rid: str, user: dict = Depends(get_current_user)):
    r = await db.refills.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user["role"] == "branch_staff" and r["branch_id"] != user["branch_id"]:
        raise HTTPException(status_code=403, detail="Akses ditolak")
    prods = {p["id"]: p["name"] for p in await db.products.find({}, {"_id": 0}).to_list(2000)}
    await enrich_refill(r, prods)
    return r

@api.put("/refills/{rid}/ship")
async def ship_refill(rid: str, body: ShipBody, user: dict = Depends(get_current_user)):
    require_admin(user)
    r = await db.refills.find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if r["status"] not in ("pending", "disputed"):
        raise HTTPException(status_code=400, detail="Status tidak valid untuk dikirim")
    ship_map = {i.product_id: i.shipped_qty for i in body.items}
    for it in r["items"]:
        it["shipped_qty"] = ship_map.get(it["product_id"], it.get("shipped_qty") or 0)
        it["received_qty"] = None
    hist = r.get("history", [])
    hist.append({"status": "shipped", "by": user["name"], "at": now_iso(), "note": body.note})
    await db.refills.update_one({"id": rid}, {"$set": {"items": r["items"], "status": "shipped", "shipped_by": user["name"], "shipped_at": now_iso(), "history": hist}})
    return await db.refills.find_one({"id": rid}, {"_id": 0})

@api.put("/refills/{rid}/reject")
async def reject_refill(rid: str, user: dict = Depends(get_current_user)):
    require_admin(user)
    r = await db.refills.find_one({"id": rid})
    if not r or r["status"] != "pending":
        raise HTTPException(status_code=400, detail="Tidak bisa ditolak")
    hist = r.get("history", [])
    hist.append({"status": "rejected", "by": user["name"], "at": now_iso()})
    await db.refills.update_one({"id": rid}, {"$set": {"status": "rejected", "history": hist}})
    return await db.refills.find_one({"id": rid}, {"_id": 0})

@api.put("/refills/{rid}/receive")
async def receive_refill(rid: str, body: ReceiveBody, user: dict = Depends(get_current_user)):
    require_staff(user)
    r = await db.refills.find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if r["branch_id"] != user["branch_id"]:
        raise HTTPException(status_code=403, detail="Akses ditolak")
    if r["status"] != "shipped":
        raise HTTPException(status_code=400, detail="Barang belum dikirim gudang")
    rec_map = {i.product_id: i.received_qty for i in body.items}
    for it in r["items"]:
        it["received_qty"] = rec_map.get(it["product_id"], 0)
    hist = r.get("history", [])
    if body.action == "dispute":
        hist.append({"status": "disputed", "by": user["name"], "at": now_iso(), "note": body.note})
        await db.refills.update_one({"id": rid}, {"$set": {"items": r["items"], "status": "disputed", "history": hist}})
    else:
        # confirm -> post stock using received_qty
        for it in r["items"]:
            qty = it.get("received_qty") or 0
            if qty > 0:
                await adjust_warehouse(it["product_id"], -qty)
                await adjust_branch(r["branch_id"], it["product_id"], qty)
        hist.append({"status": "completed", "by": user["name"], "at": now_iso(), "note": body.note})
        await db.refills.update_one({"id": rid}, {"$set": {"items": r["items"], "status": "completed", "completed_at": now_iso(), "completed_date": today_str(), "history": hist}})
    return await db.refills.find_one({"id": rid}, {"_id": 0})

# ---------------- Closing ----------------
@api.post("/closings")
async def create_closing(body: ClosingBody, user: dict = Depends(get_current_user)):
    require_staff(user)
    d = body.date or today_str()
    branch_id = user["branch_id"]
    # refilled today per product (completed refills on date d)
    refilled = {}
    async for r in db.refills.find({"branch_id": branch_id, "status": "completed", "completed_date": d}):
        for it in r["items"]:
            refilled[it["product_id"]] = refilled.get(it["product_id"], 0) + (it.get("received_qty") or 0)
    stock_rows = {s["product_id"]: s.get("qty", 0) for s in await db.branch_stock.find({"branch_id": branch_id}).to_list(2000)}
    prods = {p["id"]: p["name"] for p in await db.products.find({}, {"_id": 0}).to_list(2000)}
    items = []
    total_sold = 0
    for ci in body.items:
        current = stock_rows.get(ci.product_id, 0)
        ref = refilled.get(ci.product_id, 0)
        opening = current - ref
        sold = current - ci.closing_qty
        items.append({"product_id": ci.product_id, "name": prods.get(ci.product_id, "?"), "opening": opening, "refilled": ref, "closing": ci.closing_qty, "sold": sold})
        total_sold += sold
        await set_branch_stock(branch_id, ci.product_id, ci.closing_qty)
    doc = {"id": str(uuid.uuid4()), "branch_id": branch_id, "branch_name": user.get("branch_name"), "date": d,
           "items": items, "total_sold": total_sold, "created_by": user["name"], "created_at": now_iso()}
    await db.closings.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.get("/closings")
async def list_closings(user: dict = Depends(get_current_user)):
    q = {}
    if user["role"] == "branch_staff":
        q["branch_id"] = user["branch_id"]
    return await db.closings.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)

# ---------------- Dashboard ----------------
@api.get("/dashboard")
async def dashboard(user: dict = Depends(get_current_user)):
    total_skus = await db.products.count_documents({"active": True})
    if user["role"] == "warehouse_admin":
        wh_rows = await db.warehouse_stock.find({}).to_list(2000)
        wh_total = sum(r.get("qty", 0) for r in wh_rows)
        pending = await db.refills.count_documents({"status": "pending"})
        shipping = await db.refills.count_documents({"status": {"$in": ["shipped", "disputed"]}})
        low = len([r for r in wh_rows if r.get("qty", 0) <= 5])
        sold_today = 0
        async for c in db.closings.find({"date": today_str()}):
            sold_today += c.get("total_sold", 0)
        return {"role": user["role"], "total_skus": total_skus, "warehouse_total": wh_total, "pending_refills": pending, "in_transit": shipping, "low_stock": low, "sold_today": sold_today}
    else:
        bid = user["branch_id"]
        br_rows = await db.branch_stock.find({"branch_id": bid}).to_list(2000)
        br_total = sum(r.get("qty", 0) for r in br_rows)
        pending = await db.refills.count_documents({"branch_id": bid, "status": "pending"})
        to_receive = await db.refills.count_documents({"branch_id": bid, "status": "shipped"})
        sold_today = 0
        async for c in db.closings.find({"branch_id": bid, "date": today_str()}):
            sold_today += c.get("total_sold", 0)
        return {"role": user["role"], "total_skus": total_skus, "branch_total": br_total, "pending_refills": pending, "to_receive": to_receive, "sold_today": sold_today}

# ---------------- Seed ----------------
SAMPLE_PRODUCTS = [
    "Air Mineral 600ml","Baju Kaos Polos","Beras Premium 5kg","Biskuit Coklat","Buku Tulis 38 Lembar",
    "Cokelat Batang","Deterjen Bubuk 800g","Gula Pasir 1kg","Indomie Goreng","Kecap Manis 275ml",
    "Kopi Sachet","Minyak Goreng 2L","Mie Ayam Instan","Pasta Gigi 190g","Pensil 2B",
    "Roti Tawar","Sabun Mandi Batang","Sampo Sachet","Sarden Kaleng","Sikat Gigi",
    "Snack Kentang","Susu Kental Manis","Teh Celup","Tepung Terigu 1kg","Tisu Wajah",
    "Air Mineral 1500ml","Baterai AA","Cutter Kecil","Gunting Sedang","Isolasi Bening",
    "Kacang Atom","Lem Kertas","Masker Kain","Permen Mint","Rokok Kretek",
]

async def seed():
    await db.users.create_index("email", unique=True)
    # branches
    if await db.branches.count_documents({}) == 0:
        for i in range(1, 6):
            await db.branches.insert_one({"id": f"branch-{i}", "name": f"Cabang {i}", "code": f"CB{i}"})
    # products
    if await db.products.count_documents({}) == 0:
        for name in SAMPLE_PRODUCTS:
            await db.products.insert_one({"id": str(uuid.uuid4()), "name": name, "sku_code": "", "unit": "pcs", "active": True, "created_at": now_iso()})
    # admin
    admin_email = os.environ["ADMIN_EMAIL"].lower()
    admin_pw = os.environ["ADMIN_PASSWORD"]
    existing = await db.users.find_one({"email": admin_email})
    if not existing:
        await db.users.insert_one({"email": admin_email, "password_hash": hash_password(admin_pw), "name": "Admin Gudang", "role": "warehouse_admin", "branch_id": None, "branch_name": None, "created_at": now_iso()})
    elif not verify_password(admin_pw, existing["password_hash"]):
        await db.users.update_one({"email": admin_email}, {"$set": {"password_hash": hash_password(admin_pw)}})
    # staff
    for i in range(1, 6):
        email = f"cabang{i}@gagahjaya.com"
        if not await db.users.find_one({"email": email}):
            await db.users.insert_one({"email": email, "password_hash": hash_password("cabang123"), "name": f"Staff Cabang {i}", "role": "branch_staff", "branch_id": f"branch-{i}", "branch_name": f"Cabang {i}", "created_at": now_iso()})

@app.on_event("startup")
async def on_startup():
    await seed()

app.include_router(api)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=[os.environ.get("FRONTEND_URL", "http://localhost:3000"), "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
