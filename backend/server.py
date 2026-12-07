from dotenv import load_dotenv
from pathlib import Path
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import os
import re
import math
import uuid
import calendar
import logging
import bcrypt
import jwt
from datetime import datetime, timezone, timedelta, date

from fastapi import FastAPI, APIRouter, Request, Response, HTTPException, Depends, UploadFile, File
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from pydantic import BaseModel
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

async def balance_activated() -> bool:
    s = await db.settings.find_one({"key": "balance"})
    return bool(s and s.get("activated"))

async def add_balance_move(ref, account, direction, amount, date, category, description=""):
    """Catat pergerakan saldo Cash/Rekening. Hanya aktif jika fitur sudah diaktifkan owner."""
    if not amount or amount <= 0:
        return
    if not await balance_activated():
        return
    await db.balance_moves.insert_one({"id": str(uuid.uuid4()), "ref": ref, "account": account,
        "direction": direction, "amount": float(amount), "date": date or today_str(),
        "category": category, "description": description or "", "created_at": now_iso()})

async def clear_balance_moves(ref):
    await db.balance_moves.delete_many({"ref": ref})

async def compute_balances():
    s = await db.settings.find_one({"key": "balance"}) or {}
    cash = float(s.get("cash_opening", 0.0))
    bank = float(s.get("bank_opening", 0.0))
    async for m in db.balance_moves.find({}):
        delta = m.get("amount", 0) if m.get("direction") == "in" else -m.get("amount", 0)
        if m.get("account") == "cash":
            cash += delta
        else:
            bank += delta
    return cash, bank, bool(s.get("activated"))

def end_of_month(d: str) -> str:
    y, m = int(d[:4]), int(d[5:7])
    last = calendar.monthrange(y, m)[1]
    return f"{y:04d}-{m:02d}-{last:02d}"

SLOP_PER = 10  # 1 slop supplier = 10 bks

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

def is_warehouse_side(user: dict) -> bool:
    return user.get("role") in ("owner", "warehouse_admin")

def require_warehouse(user: dict):
    if not is_warehouse_side(user):
        raise HTTPException(status_code=403, detail="Akses khusus gudang/owner")

def require_staff(user: dict):
    if user.get("role") != "branch_staff":
        raise HTTPException(status_code=403, detail="Hanya staff cabang yang punya akses")

def require_owner(user: dict):
    if user.get("role") != "owner":
        raise HTTPException(status_code=403, detail="Akses khusus owner")

# ---------------- Models ----------------
class LoginBody(BaseModel):
    email: str
    password: str

class ProductBody(BaseModel):
    name: str
    sku_code: Optional[str] = ""
    category: Optional[str] = "Umum"
    unit: Optional[str] = "pcs"
    price: float = 0
    cost_price: float = 0
    min_stock: int = 0
    active: bool = True

class InboundItem(BaseModel):
    product_id: str
    qty: float  # jumlah slop (boleh pecahan, mis. 1.5 = 15 bks)

class InboundBody(BaseModel):
    supplier: str
    date: Optional[str] = None
    note: Optional[str] = ""
    items: List[InboundItem]

class InboundCorrectItem(BaseModel):
    product_id: str
    qty: float

class InboundCorrectBody(BaseModel):
    supplier: Optional[str] = None
    note: Optional[str] = None
    items: List[InboundCorrectItem]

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
    action: str
    note: Optional[str] = ""
    items: List[ReceiveItem]

class ClosingItem(BaseModel):
    product_id: str
    closing_qty: int

class OpItem(BaseModel):
    amount: float = 0
    note: Optional[str] = ""

class ClosingBody(BaseModel):
    date: Optional[str] = None
    total_cash: float = 0
    total_qris: float = 0
    bundling_25: int = 0
    bundling_29: int = 0
    diskon_partai: float = 0
    discount: float = 0
    operational_cost: float = 0
    operational_items: Optional[List[OpItem]] = None
    items: List[ClosingItem]

class ClosingEditItem(BaseModel):
    product_id: str
    closing_qty: int

class ClosingEditBody(BaseModel):
    items: Optional[List[ClosingEditItem]] = None
    total_cash: Optional[float] = None
    total_qris: Optional[float] = None
    bundling_25: Optional[int] = None
    bundling_29: Optional[int] = None
    diskon_partai: Optional[float] = None
    discount: Optional[float] = None
    operational_cost: Optional[float] = None
    operational_items: Optional[List[OpItem]] = None

# ---------------- Auth endpoints ----------------
def set_auth_cookies(response: Response, uid: str, email: str):
    at = create_access_token(uid, email)
    rt = create_refresh_token(uid)
    response.set_cookie("access_token", at, httponly=True, secure=True, samesite="lax", max_age=43200, path="/")
    response.set_cookie("refresh_token", rt, httponly=True, secure=True, samesite="lax", max_age=604800, path="/")

def public_user(user: dict) -> dict:
    return {"id": str(user["_id"]) if "_id" in user else user.get("id"), "email": user["email"], "name": user["name"], "role": user["role"], "branch_id": user.get("branch_id"), "branch_name": user.get("branch_name"), "birth_date": user.get("birth_date")}

@api.post("/auth/login")
async def login(body: LoginBody, response: Response):
    email = body.email.strip().lower()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Email atau password salah")
    set_auth_cookies(response, str(user["_id"]), email)
    return public_user(user)

@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/", samesite="lax", secure=True)
    response.delete_cookie("refresh_token", path="/", samesite="lax", secure=True)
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

# ---------------- Branch & User Management (Owner) ----------------
class BranchBody(BaseModel):
    name: str
    code: Optional[str] = ""

@api.post("/branches")
async def create_branch(body: BranchBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    doc = {"id": str(uuid.uuid4()), "name": body.name.strip(), "code": (body.code or "").strip()}
    await db.branches.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/branches/{bid}")
async def update_branch(bid: str, body: BranchBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.branches.update_one({"id": bid}, {"$set": {"name": body.name.strip(), "code": (body.code or "").strip()}})
    await db.users.update_many({"branch_id": bid}, {"$set": {"branch_name": body.name.strip()}})
    return await db.branches.find_one({"id": bid}, {"_id": 0})

@api.delete("/branches/{bid}")
async def delete_branch(bid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    assigned = await db.users.count_documents({"branch_id": bid})
    if assigned:
        raise HTTPException(status_code=400, detail=f"Tidak bisa dihapus: masih ada {assigned} user di cabang ini")
    await db.branches.delete_one({"id": bid})
    await db.branch_stock.delete_many({"branch_id": bid})
    return {"ok": True}

class UserCreateBody(BaseModel):
    email: str
    password: str
    name: str
    role: str
    branch_id: Optional[str] = None
    birth_date: Optional[str] = None
    join_date: Optional[str] = None
    phone: Optional[str] = None
    salary: Optional[float] = None
    note: Optional[str] = None

class UserUpdateBody(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    branch_id: Optional[str] = None
    password: Optional[str] = None
    birth_date: Optional[str] = None
    join_date: Optional[str] = None
    phone: Optional[str] = None
    salary: Optional[float] = None
    note: Optional[str] = None

class ChangePasswordBody(BaseModel):
    current_password: str
    new_password: str

def clean_user(u: dict) -> dict:
    return {"id": str(u["_id"]), "email": u["email"], "name": u["name"], "role": u["role"],
            "branch_id": u.get("branch_id"), "branch_name": u.get("branch_name"),
            "birth_date": u.get("birth_date"), "join_date": u.get("join_date"),
            "phone": u.get("phone"), "salary": u.get("salary"), "note": u.get("note")}

async def branch_name_of(bid: Optional[str]) -> Optional[str]:
    if not bid:
        return None
    b = await db.branches.find_one({"id": bid})
    return b["name"] if b else None

@api.get("/users")
async def list_users(user: dict = Depends(get_current_user)):
    require_owner(user)
    docs = await db.users.find({}).sort("role", 1).to_list(500)
    return [clean_user(u) for u in docs]

@api.post("/users")
async def create_user(body: UserCreateBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if body.role not in ("warehouse_admin", "branch_staff"):
        raise HTTPException(status_code=400, detail="Role hanya boleh Admin Gudang atau Staff Cabang")
    email = body.email.strip().lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email sudah dipakai")
    if not body.password or len(body.password) < 4:
        raise HTTPException(status_code=400, detail="Password minimal 4 karakter")
    branch_id = None
    branch_name = None
    if body.role == "branch_staff":
        if not body.branch_id:
            raise HTTPException(status_code=400, detail="Staff cabang wajib ditugaskan ke cabang")
        branch_name = await branch_name_of(body.branch_id)
        if not branch_name:
            raise HTTPException(status_code=400, detail="Cabang tidak ditemukan")
        branch_id = body.branch_id
    doc = {"email": email, "password_hash": hash_password(body.password), "name": body.name.strip(), "role": body.role, "branch_id": branch_id, "branch_name": branch_name,
           "birth_date": body.birth_date or None, "join_date": body.join_date or None, "phone": body.phone or None, "salary": body.salary, "note": body.note or None, "created_at": now_iso()}
    res = await db.users.insert_one(doc)
    doc["_id"] = res.inserted_id
    return clean_user(doc)

@api.put("/users/{uid}")
async def update_user(uid: str, body: UserUpdateBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    target = await db.users.find_one({"_id": ObjectId(uid)})
    if not target:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")
    if target.get("role") == "owner":
        raise HTTPException(status_code=400, detail="Akun Owner tidak bisa diubah dari sini")
    upd = {}
    if body.name is not None:
        upd["name"] = body.name.strip()
    role = body.role or target["role"]
    if body.role is not None:
        if body.role not in ("warehouse_admin", "branch_staff"):
            raise HTTPException(status_code=400, detail="Role tidak valid")
        upd["role"] = body.role
    if role == "branch_staff":
        bid = body.branch_id if body.branch_id is not None else target.get("branch_id")
        bname = await branch_name_of(bid)
        if not bname:
            raise HTTPException(status_code=400, detail="Staff cabang wajib ditugaskan ke cabang yang valid")
        upd["branch_id"] = bid
        upd["branch_name"] = bname
    else:
        upd["branch_id"] = None
        upd["branch_name"] = None
    if body.password:
        if len(body.password) < 4:
            raise HTTPException(status_code=400, detail="Password minimal 4 karakter")
        upd["password_hash"] = hash_password(body.password)
    for f in ("birth_date", "join_date", "phone", "note"):
        v = getattr(body, f)
        if v is not None:
            upd[f] = v or None
    if body.salary is not None:
        upd["salary"] = body.salary
    await db.users.update_one({"_id": ObjectId(uid)}, {"$set": upd})
    return clean_user(await db.users.find_one({"_id": ObjectId(uid)}))

@api.post("/auth/change-password")
async def change_password(body: ChangePasswordBody, user: dict = Depends(get_current_user)):
    full = await db.users.find_one({"_id": ObjectId(user["id"])})
    if not full or not verify_password(body.current_password, full["password_hash"]):
        raise HTTPException(status_code=400, detail="Password saat ini salah")
    if len(body.new_password) < 4:
        raise HTTPException(status_code=400, detail="Password baru minimal 4 karakter")
    await db.users.update_one({"_id": ObjectId(user["id"])}, {"$set": {"password_hash": hash_password(body.new_password)}})
    return {"ok": True}

@api.get("/reports/birthdays")
async def birthdays(user: dict = Depends(get_current_user)):
    require_owner(user)
    today = date.today()
    tom = today + timedelta(days=1)
    res = {"today": [], "tomorrow": []}
    docs = await db.users.find({"birth_date": {"$nin": [None, ""]}}).to_list(500)
    role_lbl = {"owner": "Owner", "warehouse_admin": "Admin Gudang", "branch_staff": "Staff"}
    for u in docs:
        bd = u.get("birth_date") or ""
        try:
            m = int(bd[5:7]); dnum = int(bd[8:10])
        except Exception:
            continue
        label = u.get("branch_name") or role_lbl.get(u.get("role"), "")
        entry = {"name": u["name"], "label": label}
        if m == today.month and dnum == today.day:
            res["today"].append(entry)
        elif m == tom.month and dnum == tom.day:
            res["tomorrow"].append(entry)
    return res

@api.delete("/users/{uid}")
async def delete_user(uid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    if uid == user["id"]:
        raise HTTPException(status_code=400, detail="Tidak bisa menghapus akun sendiri")
    target = await db.users.find_one({"_id": ObjectId(uid)})
    if not target:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")
    if target.get("role") == "owner":
        raise HTTPException(status_code=400, detail="Akun Owner tidak bisa dihapus")
    await db.users.delete_one({"_id": ObjectId(uid)})
    return {"ok": True}

# ---------------- Products ----------------
@api.get("/products")
async def list_products(include_inactive: bool = False, user: dict = Depends(get_current_user)):
    q = {} if include_inactive else {"active": True}
    return await db.products.find(q, {"_id": 0}).collation({"locale": "en", "strength": 2}).sort("name", 1).to_list(2000)

class IdsBody(BaseModel):
    ids: List[str]

@api.post("/products/bulk-delete")
async def bulk_delete_products(body: IdsBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    if not body.ids:
        return {"deleted": 0}
    r = await db.products.delete_many({"id": {"$in": body.ids}})
    await db.warehouse_stock.delete_many({"product_id": {"$in": body.ids}})
    await db.branch_stock.delete_many({"product_id": {"$in": body.ids}})
    return {"deleted": r.deleted_count}

@api.get("/categories")
async def list_categories(user: dict = Depends(get_current_user)):
    cats = await db.products.distinct("category", {"active": True})
    return sorted([c for c in cats if c])

@api.post("/products")
async def create_product(body: ProductBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["created_at"] = now_iso()
    await db.products.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/products/{pid}")
async def update_product(pid: str, body: ProductBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    await db.products.update_one({"id": pid}, {"$set": body.model_dump()})
    return await db.products.find_one({"id": pid}, {"_id": 0})

# ---------------- Stock helpers ----------------
async def adjust_warehouse(product_id: str, delta: int):
    await db.warehouse_stock.update_one({"product_id": product_id}, {"$inc": {"qty": delta}}, upsert=True)

async def adjust_branch(branch_id: str, product_id: str, delta: int):
    await db.branch_stock.update_one({"branch_id": branch_id, "product_id": product_id}, {"$inc": {"qty": delta}}, upsert=True)

async def set_branch_stock(branch_id: str, product_id: str, qty: int):
    await db.branch_stock.update_one({"branch_id": branch_id, "product_id": product_id}, {"$set": {"qty": qty}}, upsert=True)

class SetStockItem(BaseModel):
    product_id: str
    qty: int

class SetInitialStockBody(BaseModel):
    target: str  # "warehouse" atau branch_id
    items: List[SetStockItem]
    confirm: bool = False

@api.post("/stock/set-initial")
async def set_initial_stock(body: SetInitialStockBody, user: dict = Depends(get_current_user)):
    """Owner: set stok live (absolut) untuk Gudang Pusat / Cabang tanpa membuat dokumen restok/closing operasional.
    Untuk Cabang, dibuat 1 closing SINTETIS sebagai titik referensi (opening & window restok/refill dihitung dari sini)."""
    require_owner(user)
    active_ids = {p["id"] async for p in db.products.find({"active": True}, {"id": 1})}
    missing = active_ids - {it.product_id for it in body.items}
    if missing:
        raise HTTPException(status_code=400, detail=f"Masih ada {len(missing)} produk aktif yang belum diisi. Isi semua produk aktif (isi 0 jika kosong) sebelum menyimpan Set Stok Awal.")
    if body.target == "warehouse":
        for it in body.items:
            await db.warehouse_stock.update_one({"product_id": it.product_id}, {"$set": {"qty": max(0, it.qty)}}, upsert=True)
    else:
        br = await db.branches.find_one({"id": body.target})
        if not br:
            raise HTTPException(status_code=404, detail="Cabang tidak ditemukan")
        # Guard: peringatkan bila ada refill/restok completed diterima SETELAH closing operasional terakhir
        if not body.confirm:
            last_op = await db.closings.find_one({"branch_id": body.target, "synthetic": {"$ne": True}}, sort=[("created_at", -1)])
            boundary = last_op.get("created_at") if last_op else None

            def _after(ts):
                return bool(ts) and (boundary is None or ts > boundary)

            cnt = 0
            async for r in db.refills.find({"branch_id": body.target, "status": "completed"}):
                if _after(r.get("completed_at")):
                    cnt += 1
            async for r in db.restocks.find({"branch_id": body.target, "status": "completed"}):
                if _after(r.get("completed_at")):
                    cnt += 1
            if cnt > 0:
                raise HTTPException(status_code=409, detail=f"⚠️ Ada {cnt} refill/restok yang sudah diterima (completed) setelah closing operasional terakhir cabang ini. Jika Anda set stok awal sekarang, pengiriman tersebut TIDAK akan terhitung di closing manapun. Tekan Simpan sekali lagi untuk tetap melanjutkan.")
        for it in body.items:
            await set_branch_stock(body.target, it.product_id, max(0, it.qty))
        prods = await product_map()
        now = now_iso()
        items = [{"product_id": it.product_id, "name": prods.get(it.product_id, {}).get("name", "?"),
                  "price": prods.get(it.product_id, {}).get("price", 0), "cost": prods.get(it.product_id, {}).get("cost_price", 0),
                  "opening": 0, "refilled": 0, "restocked": 0, "closing": max(0, it.qty),
                  "sold": 0, "omzet": 0, "hpp": 0, "gross_profit": 0} for it in body.items]
        doc = {"id": str(uuid.uuid4()), "branch_id": body.target, "branch_name": br["name"], "date": today_str(),
               "items": items, "total_sold": 0, "total_omzet": 0.0, "total_omzet_system": 0.0, "total_hpp": 0.0, "total_gross_profit": 0.0,
               "total_cash": 0, "total_qris": 0, "bundling_25": 0, "bundling_29": 0, "diskon_partai": 0,
               "discount": 0, "operational_cost": 0, "operational_items": [],
               "profit": 0, "net_profit": 0, "selisih": 0,
               "synthetic": True, "created_by": f"{user['name']} (Set Stok Awal)", "created_by_id": user.get("id"), "created_at": now}
        await db.closings.insert_one(doc)
    return {"ok": True, "updated": len(body.items)}

def dedup_closings(docs: list) -> list:
    """Safeguard: 1 record closing per (branch, tanggal, akun) — ambil yang paling baru.
    Closing sintetis (Set Stok Awal) DIKECUALIKAN dari laporan operasional."""
    seen = {}
    for c in docs:
        if c.get("synthetic"):
            continue
        key = (c.get("branch_id"), c.get("date"), c.get("created_by_id") or c.get("created_by"))
        prev = seen.get(key)
        if prev is None or (c.get("edited_at") or c.get("created_at") or "") >= (prev.get("edited_at") or prev.get("created_at") or ""):
            seen[key] = c
    return list(seen.values())

async def product_map():
    return {p["id"]: p for p in await db.products.find({}, {"_id": 0}).to_list(2000)}

async def stock_with_products(rows: list):
    qty_map = {r["product_id"]: r.get("qty", 0) for r in rows}
    prods = await db.products.find({"active": True}, {"_id": 0}).to_list(3000)
    out = []
    for p in prods:
        out.append({"product_id": p["id"], "name": p["name"], "category": p.get("category", "Umum"), "sku_code": p.get("sku_code", ""), "unit": p.get("unit", "pcs"), "price": p.get("price", 0), "qty": qty_map.get(p["id"], 0)})
    out.sort(key=lambda x: x["name"].lower())
    return out

# ---------------- Warehouse stock ----------------
@api.get("/warehouse/stock")
async def warehouse_stock(user: dict = Depends(get_current_user)):
    require_warehouse(user)
    rows = await db.warehouse_stock.find({}, {"_id": 0}).to_list(2000)
    return await stock_with_products(rows)

@api.get("/warehouse/availability")
async def warehouse_availability(user: dict = Depends(get_current_user)):
    """Ketersediaan stok gudang (qty per SKU) — dapat diakses semua role untuk info refill."""
    rows = await db.warehouse_stock.find({}, {"_id": 0}).to_list(2000)
    return {r["product_id"]: r.get("qty", 0) for r in rows}

# ---------------- Inbound ----------------
@api.post("/inbounds")
async def create_inbound(body: InboundBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    items = [{"product_id": i.product_id, "qty": i.qty, "pcs": round(i.qty * SLOP_PER)} for i in body.items]
    doc = {"id": str(uuid.uuid4()), "supplier": body.supplier, "date": body.date or today_str(), "note": body.note,
           "items": items, "created_by": user["name"], "created_at": now_iso()}
    for it in items:
        await adjust_warehouse(it["product_id"], it["pcs"])
    await db.inbounds.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/inbounds/{iid}/correct")
async def correct_inbound(iid: str, body: InboundCorrectBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    r = await db.inbounds.find_one({"id": iid})
    if not r:
        raise HTTPException(status_code=404, detail="Barang masuk tidak ditemukan")
    new_map = {i.product_id: i.qty for i in body.items}
    existing = set()
    for it in r["items"]:
        pid = it["product_id"]
        existing.add(pid)
        old_pcs = it.get("pcs", round((it.get("qty") or 0) * SLOP_PER))
        if pid in new_map:
            new_qty = new_map[pid]
            new_pcs = round(new_qty * SLOP_PER)
            delta = new_pcs - old_pcs
            if delta != 0:
                await adjust_warehouse(pid, delta)
            it["qty"] = new_qty
            it["pcs"] = new_pcs
    new_items = [it for it in r["items"] if (it.get("pcs") or 0) != 0 or it["product_id"] not in new_map]
    for pid, qty in new_map.items():
        if pid not in existing and qty > 0:
            pcs = round(qty * SLOP_PER)
            await adjust_warehouse(pid, pcs)
            new_items.append({"product_id": pid, "qty": qty, "pcs": pcs})
    upd = {"items": new_items, "corrected_by": user["name"], "corrected_at": now_iso()}
    if body.supplier is not None:
        upd["supplier"] = body.supplier
    if body.note is not None:
        upd["note"] = body.note
    await db.inbounds.update_one({"id": iid}, {"$set": upd})
    return await db.inbounds.find_one({"id": iid}, {"_id": 0})

@api.get("/inbounds")
async def list_inbounds(user: dict = Depends(get_current_user)):
    require_warehouse(user)
    prods = await product_map()
    rows = await db.inbounds.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    for r in rows:
        for it in r["items"]:
            it["name"] = prods.get(it["product_id"], {}).get("name", "?")
            if "pcs" not in it:
                it["pcs"] = round((it.get("qty") or 0) * SLOP_PER)
    return rows

# ---------------- Branch stock ----------------
@api.get("/branch-stock/{branch_id}")
async def branch_stock(branch_id: str, user: dict = Depends(get_current_user)):
    if user["role"] == "branch_staff" and user["branch_id"] != branch_id:
        raise HTTPException(status_code=403, detail="Akses ditolak")
    rows = await db.branch_stock.find({"branch_id": branch_id}, {"_id": 0}).to_list(2000)
    return await stock_with_products(rows)

# ---------------- Refills ----------------
def enrich_refill(r: dict, prods: dict):
    for it in r.get("items", []):
        it["name"] = prods.get(it["product_id"], {}).get("name", "?")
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
    prods = await product_map()
    rows = await db.refills.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    for r in rows:
        enrich_refill(r, prods)
    return rows

@api.get("/refills/{rid}")
async def get_refill(rid: str, user: dict = Depends(get_current_user)):
    r = await db.refills.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user["role"] == "branch_staff" and r["branch_id"] != user["branch_id"]:
        raise HTTPException(status_code=403, detail="Akses ditolak")
    enrich_refill(r, await product_map())
    return r

@api.put("/refills/{rid}/ship")
async def ship_refill(rid: str, body: ShipBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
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
    require_warehouse(user)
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
    if r["status"] == "completed":
        raise HTTPException(status_code=409, detail="Refill sudah diproses. Muat ulang halaman.")
    if r["status"] != "shipped":
        raise HTTPException(status_code=400, detail="Barang belum dikirim gudang")
    rec_map = {i.product_id: i.received_qty for i in body.items}
    for it in r["items"]:
        it["received_qty"] = rec_map.get(it["product_id"], 0)
    hist = r.get("history", [])
    if body.action == "dispute":
        hist.append({"status": "disputed", "by": user["name"], "at": now_iso(), "note": body.note})
        claim = await db.refills.update_one({"id": rid, "status": "shipped"}, {"$set": {"items": r["items"], "status": "disputed", "history": hist}})
        if claim.modified_count == 0:
            raise HTTPException(status_code=409, detail="Refill sudah diproses. Muat ulang halaman.")
    else:
        hist.append({"status": "completed", "by": user["name"], "at": now_iso(), "note": body.note})
        # Atomik: klaim status dulu; stok ditambah HANYA jika klaim berhasil (cegah double receive)
        claim = await db.refills.update_one({"id": rid, "status": "shipped"}, {"$set": {"items": r["items"], "status": "completed", "completed_at": now_iso(), "completed_date": today_str(), "history": hist}})
        if claim.modified_count == 0:
            raise HTTPException(status_code=409, detail="Refill sudah diproses. Muat ulang halaman.")
        for it in r["items"]:
            qty = it.get("received_qty") or 0
            if qty > 0:
                await adjust_warehouse(it["product_id"], -qty)
                await adjust_branch(r["branch_id"], it["product_id"], qty)
    return await db.refills.find_one({"id": rid}, {"_id": 0})

# ---------------- Stock Opname & Koreksi (Owner/Admin Gudang) ----------------
class OpnameItem(BaseModel):
    product_id: str
    qty: int

class OpnameBody(BaseModel):
    items: List[OpnameItem]

@api.post("/warehouse/opname")
async def warehouse_opname(body: OpnameBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    prods = await product_map()
    cur = {s["product_id"]: s.get("qty", 0) for s in await db.warehouse_stock.find({}).to_list(2000)}
    logs = []
    for i in body.items:
        old = cur.get(i.product_id, 0)
        if old == i.qty:
            continue
        await db.warehouse_stock.update_one({"product_id": i.product_id}, {"$set": {"qty": i.qty}}, upsert=True)
        logs.append({"product_id": i.product_id, "name": prods.get(i.product_id, {}).get("name", "?"),
                     "old": old, "new": i.qty, "delta": i.qty - old})
    if logs:
        await db.opname_logs.insert_one({"id": str(uuid.uuid4()), "items": logs, "by": user["name"],
                                         "role": user["role"], "at": now_iso(), "date": today_str()})
    return {"ok": True, "updated": len(logs)}

@api.get("/warehouse/opname/logs")
async def list_opname_logs(user: dict = Depends(get_current_user)):
    require_warehouse(user)
    return await db.opname_logs.find({}, {"_id": 0}).sort("at", -1).to_list(200)

class CorrectItem(BaseModel):
    product_id: str
    received_qty: int

class CorrectBody(BaseModel):
    items: List[CorrectItem]
    note: Optional[str] = ""

async def _apply_correction(coll, rid: str, body: CorrectBody, user: dict, label: str):
    r = await db[coll].find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if r.get("status") != "completed":
        raise HTTPException(status_code=400, detail=f"Hanya {label} selesai yang bisa dikoreksi")
    if coll == "restocks" and r.get("completed_at"):
        covered = await db.closings.find_one({"branch_id": r["branch_id"], "synthetic": {"$ne": True}, "created_at": {"$gte": r["completed_at"]}})
        if covered:
            raise HTTPException(status_code=400, detail=f"Restok ini sudah masuk closing {covered.get('branch_name') or ''} tanggal {covered.get('date')}. Koreksi tidak bisa dilakukan di sini — lakukan melalui edit closing di Laporan Audit.")
    new_map = {i.product_id: i.received_qty for i in body.items}
    for it in r["items"]:
        if it["product_id"] in new_map:
            old = it.get("received_qty") or 0
            new = new_map[it["product_id"]]
            delta = old - new
            if delta != 0:
                await adjust_warehouse(it["product_id"], delta)
                await adjust_branch(r["branch_id"], it["product_id"], -delta)
            it["received_qty"] = new
    hist = r.get("history", [])
    hist.append({"status": "corrected", "by": user["name"], "at": now_iso(), "note": body.note or "Koreksi qty diterima"})
    await db[coll].update_one({"id": rid}, {"$set": {"items": r["items"], "corrected_by": user["name"], "corrected_at": now_iso(), "history": hist}})
    return await db[coll].find_one({"id": rid}, {"_id": 0})

@api.put("/refills/{rid}/correct")
async def correct_refill(rid: str, body: CorrectBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    return await _apply_correction("refills", rid, body, user, "refill")

@api.put("/restocks/{rid}/correct")
async def correct_restock(rid: str, body: CorrectBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    return await _apply_correction("restocks", rid, body, user, "restok")


# ---------------- Restok Pagi (warehouse-initiated, no request step) ----------------
class RestockShipItem(BaseModel):
    product_id: str
    shipped_qty: int

class RestockCreateBody(BaseModel):
    branch_id: str
    note: Optional[str] = ""
    items: List[RestockShipItem]

class RestockReceiveItem(BaseModel):
    product_id: str
    received_qty: int

class RestockReceiveBody(BaseModel):
    action: str
    note: Optional[str] = ""
    items: List[RestockReceiveItem]

class RestockReShipBody(BaseModel):
    note: Optional[str] = ""
    items: List[RestockShipItem]

@api.get("/restocks/prefill/{branch_id}")
async def restock_prefill(branch_id: str, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    br = await db.branches.find_one({"id": branch_id})
    if not br:
        raise HTTPException(status_code=404, detail="Cabang tidak ditemukan")
    last = await db.closings.find_one({"branch_id": branch_id}, sort=[("created_at", -1)])
    last_map = {}
    if last:
        for it in last.get("items", []):
            last_map[it["product_id"]] = it.get("closing", 0)
    prods = await db.products.find({"active": True}, {"_id": 0}).to_list(3000)
    prods.sort(key=lambda p: (p.get("name") or "").lower())
    out = [{"product_id": p["id"], "name": p["name"], "price": p.get("price", 0), "unit": p.get("unit", "pcs"),
            "last_closing_qty": last_map.get(p["id"], 0)} for p in prods]
    return {"branch_id": branch_id, "branch_name": br["name"], "last_closing_date": last.get("date") if last else None, "products": out}

@api.post("/restocks")
async def create_restock(body: RestockCreateBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    br = await db.branches.find_one({"id": body.branch_id})
    if not br:
        raise HTTPException(status_code=404, detail="Cabang tidak ditemukan")
    prods = await product_map()
    items = []
    for i in body.items:
        if i.shipped_qty and i.shipped_qty > 0:
            p = prods.get(i.product_id, {})
            items.append({"product_id": i.product_id, "name": p.get("name", "?"),
                          "requested_qty": i.shipped_qty, "shipped_qty": i.shipped_qty, "received_qty": None})
    if not items:
        raise HTTPException(status_code=400, detail="Isi minimal 1 barang dengan qty kirim")
    doc = {"id": str(uuid.uuid4()), "kind": "restock", "branch_id": body.branch_id, "branch_name": br["name"],
           "note": body.note or "", "items": items, "status": "prepared",
           "created_by": user["name"], "created_at": now_iso(), "prepared_date": today_str(),
           "history": [{"status": "prepared", "by": user["name"], "at": now_iso(), "note": body.note or ""}]}
    await db.restocks.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.get("/restocks")
async def list_restocks(status: Optional[str] = None, user: dict = Depends(get_current_user)):
    q = {}
    if user["role"] == "branch_staff":
        q["branch_id"] = user["branch_id"]
    if status:
        q["status"] = status
    return await db.restocks.find(q, {"_id": 0}).sort("created_at", -1).to_list(1000)

@api.get("/restocks/{rid}")
async def get_restock(rid: str, user: dict = Depends(get_current_user)):
    r = await db.restocks.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if user["role"] == "branch_staff" and r["branch_id"] != user["branch_id"]:
        raise HTTPException(status_code=403, detail="Akses ditolak")
    return r

@api.put("/restocks/{rid}/ship")
async def reship_restock(rid: str, body: RestockReShipBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    r = await db.restocks.find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if r["status"] not in ("prepared", "shipped", "disputed"):
        raise HTTPException(status_code=400, detail="Restok tidak bisa diubah")
    ship_map = {i.product_id: i.shipped_qty for i in body.items}
    for it in r["items"]:
        if it["product_id"] in ship_map:
            it["shipped_qty"] = ship_map[it["product_id"]]
    hist = r.get("history", [])
    hist.append({"status": "prepared", "by": user["name"], "at": now_iso(), "note": body.note or ""})
    await db.restocks.update_one({"id": rid}, {"$set": {"items": r["items"], "status": "prepared", "history": hist}})
    return await db.restocks.find_one({"id": rid}, {"_id": 0})

@api.put("/restocks/{rid}/receive")
async def receive_restock(rid: str, body: RestockReceiveBody, user: dict = Depends(get_current_user)):
    require_staff(user)
    r = await db.restocks.find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Tidak ditemukan")
    if r["branch_id"] != user["branch_id"]:
        raise HTTPException(status_code=403, detail="Akses ditolak")
    if r["status"] == "completed":
        raise HTTPException(status_code=409, detail="Restok sudah diproses. Muat ulang halaman.")
    if r["status"] not in ("prepared", "shipped"):
        raise HTTPException(status_code=400, detail="Barang belum disiapkan gudang")
    rec_map = {i.product_id: i.received_qty for i in body.items}
    for it in r["items"]:
        it["received_qty"] = rec_map.get(it["product_id"], 0)
    hist = r.get("history", [])
    if body.action == "dispute":
        if not (body.note or "").strip():
            raise HTTPException(status_code=400, detail="Isi catatan ketidaksesuaian dulu")
        hist.append({"status": "disputed", "by": user["name"], "at": now_iso(), "note": body.note})
        claim = await db.restocks.update_one({"id": rid, "status": {"$in": ["prepared", "shipped"]}}, {"$set": {"items": r["items"], "status": "disputed", "history": hist}})
        if claim.modified_count == 0:
            raise HTTPException(status_code=409, detail="Restok sudah diproses. Muat ulang halaman.")
    else:
        hist.append({"status": "completed", "by": user["name"], "at": now_iso(), "note": body.note})
        # Atomik: hanya satu proses yang boleh mengubah status; stok ditambah HANYA jika klaim status berhasil
        claim = await db.restocks.update_one({"id": rid, "status": {"$in": ["prepared", "shipped"]}}, {"$set": {"items": r["items"], "status": "completed", "completed_at": now_iso(), "completed_date": today_str(), "history": hist}})
        if claim.modified_count == 0:
            raise HTTPException(status_code=409, detail="Restok sudah diproses. Muat ulang halaman.")
        for it in r["items"]:
            qty = it.get("received_qty") or 0
            if qty > 0:
                await adjust_warehouse(it["product_id"], -qty)
                await adjust_branch(r["branch_id"], it["product_id"], qty)
    return await db.restocks.find_one({"id": rid}, {"_id": 0})


# ---------------- Transfer Cabang -> Gudang ----------------
class TransferItemIn(BaseModel):
    product_id: str
    qty: int

class TransferBody(BaseModel):
    note: Optional[str] = ""
    items: List[TransferItemIn]

class TransferConfirmItem(BaseModel):
    product_id: str
    received_qty: int

class TransferConfirmBody(BaseModel):
    note: Optional[str] = ""
    items: List[TransferConfirmItem] = []

class TransferRejectBody(BaseModel):
    note: str

async def transfer_available(branch_id: str):
    """Stok tersedia untuk transfer = stok berjalan (sudah dikurangi transfer selesai di window) - transfer pending."""
    opening_map, refilled, restocked, transferred = await closing_basis(branch_id, now_iso())
    pending = {}
    async for t in db.transfers.find({"branch_id": branch_id, "status": "pending"}):
        for it in t["items"]:
            pending[it["product_id"]] = pending.get(it["product_id"], 0) + (it.get("qty") or 0)
    prods = await product_map()
    return {pid: opening_map.get(pid, 0) + refilled.get(pid, 0) + restocked.get(pid, 0) - transferred.get(pid, 0) - pending.get(pid, 0) for pid in prods}

@api.get("/transfers/available")
async def transfers_available(user: dict = Depends(get_current_user)):
    require_staff(user)
    return await transfer_available(user["branch_id"])

@api.post("/transfers")
async def create_transfer(body: TransferBody, user: dict = Depends(get_current_user)):
    require_staff(user)
    branch_id = user["branch_id"]
    merged = {}
    for it in body.items:
        if it.qty < 0:
            raise HTTPException(status_code=400, detail="Qty tidak boleh negatif")
        if it.qty > 0:
            merged[it.product_id] = merged.get(it.product_id, 0) + it.qty
    if not merged:
        raise HTTPException(status_code=400, detail="Isi minimal 1 qty transfer")
    avail = await transfer_available(branch_id)
    prods = await product_map()
    items = []
    for pid, qty in merged.items():
        if pid not in prods:
            raise HTTPException(status_code=400, detail="Produk tidak ditemukan")
        a = avail.get(pid, 0)
        if qty > a:
            raise HTTPException(status_code=400, detail=f"Qty transfer {prods[pid].get('name')} ({qty}) melebihi stok tersedia ({max(a, 0)})")
        items.append({"product_id": pid, "name": prods[pid].get("name", "?"), "price": prods[pid].get("price", 0), "qty": qty, "received_qty": None, "diff": 0})
    doc = {"id": str(uuid.uuid4()), "branch_id": branch_id, "branch_name": user.get("branch_name"), "items": items,
           "status": "pending", "note": (body.note or "").strip(), "created_by": user["name"], "created_by_id": user.get("id"),
           "created_at": now_iso(), "history": [{"status": "pending", "by": user["name"], "at": now_iso(), "note": (body.note or "").strip()}]}
    await db.transfers.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.get("/transfers")
async def list_transfers(status: Optional[str] = None, user: dict = Depends(get_current_user)):
    q = {}
    if user.get("role") == "branch_staff":
        q["branch_id"] = user["branch_id"]
    elif not is_warehouse_side(user):
        raise HTTPException(status_code=403, detail="Akses ditolak")
    if status:
        q["status"] = status
    return await db.transfers.find(q, {"_id": 0}).sort("created_at", -1).to_list(1000)

@api.put("/transfers/{tid}/confirm")
async def confirm_transfer(tid: str, body: TransferConfirmBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    t = await db.transfers.find_one({"id": tid})
    if not t:
        raise HTTPException(status_code=404, detail="Transfer tidak ditemukan")
    if t["status"] != "pending":
        raise HTTPException(status_code=409, detail="Transfer sudah diproses. Muat ulang halaman.")
    rmap = {i.product_id: i.received_qty for i in body.items}
    for it in t["items"]:
        rq = rmap.get(it["product_id"], it["qty"])
        if rq < 0:
            raise HTTPException(status_code=400, detail="Qty diterima tidak boleh negatif")
        it["received_qty"] = rq
        it["diff"] = rq - it["qty"]
    total_diff = sum(abs(it["diff"]) for it in t["items"])
    now = now_iso()
    hist = t.get("history", [])
    hist.append({"status": "completed", "by": user["name"], "at": now, "note": (body.note or "").strip()})
    claim = await db.transfers.update_one({"id": tid, "status": "pending"}, {"$set": {"items": t["items"], "status": "completed", "completed_at": now, "completed_date": today_str(), "confirmed_by": user["name"], "confirm_note": (body.note or "").strip(), "has_discrepancy": total_diff > 0, "history": hist}})
    if claim.modified_count == 0:
        raise HTTPException(status_code=409, detail="Transfer sudah diproses. Muat ulang halaman.")
    for it in t["items"]:
        await adjust_branch(t["branch_id"], it["product_id"], -it["qty"])
        if it["received_qty"]:
            await adjust_warehouse(it["product_id"], it["received_qty"])
    return await db.transfers.find_one({"id": tid}, {"_id": 0})

@api.put("/transfers/{tid}/reject")
async def reject_transfer(tid: str, body: TransferRejectBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    if not (body.note or "").strip():
        raise HTTPException(status_code=400, detail="Isi alasan penolakan")
    entry = {"status": "rejected", "by": user["name"], "at": now_iso(), "note": body.note.strip()}
    claim = await db.transfers.update_one({"id": tid, "status": "pending"}, {"$set": {"status": "rejected", "rejected_at": now_iso(), "reject_note": body.note.strip()}, "$push": {"history": entry}})
    if claim.modified_count == 0:
        raise HTTPException(status_code=409, detail="Transfer tidak ditemukan atau sudah diproses")
    return await db.transfers.find_one({"id": tid}, {"_id": 0})

@api.put("/transfers/{tid}/cancel")
async def cancel_transfer(tid: str, user: dict = Depends(get_current_user)):
    require_staff(user)
    entry = {"status": "cancelled", "by": user["name"], "at": now_iso(), "note": ""}
    claim = await db.transfers.update_one({"id": tid, "branch_id": user["branch_id"], "status": "pending"}, {"$set": {"status": "cancelled", "cancelled_at": now_iso()}, "$push": {"history": entry}})
    if claim.modified_count == 0:
        raise HTTPException(status_code=409, detail="Transfer tidak ditemukan atau sudah diproses gudang")
    return await db.transfers.find_one({"id": tid}, {"_id": 0})


# ---------------- Closing ----------------
async def closing_basis(branch_id: str, end_ts: str):
    """Stok Awal = snapshot closing_qty dari closing TERAKHIR cabang (tidak dihitung ulang dari stok live).
    Refill/Restok dihitung hanya jika completed_at jatuh di window (prev_closing_created_at, end_ts]."""
    prev = await db.closings.find_one({"branch_id": branch_id, "created_at": {"$lt": end_ts}}, sort=[("created_at", -1)])
    prev_ts = prev.get("created_at") if prev else None
    opening_map = {}
    if prev:
        for it in prev.get("items", []):
            opening_map[it["product_id"]] = it.get("closing", 0)

    def in_window(ts):
        return bool(ts) and (prev_ts is None or ts > prev_ts) and ts <= end_ts

    refilled = {}
    async for r in db.refills.find({"branch_id": branch_id, "status": "completed"}):
        if in_window(r.get("completed_at")):
            for it in r["items"]:
                refilled[it["product_id"]] = refilled.get(it["product_id"], 0) + (it.get("received_qty") or 0)
    restocked = {}
    async for r in db.restocks.find({"branch_id": branch_id, "status": "completed"}):
        if in_window(r.get("completed_at")):
            for it in r["items"]:
                restocked[it["product_id"]] = restocked.get(it["product_id"], 0) + (it.get("received_qty") or 0)
    transferred = {}
    async for t in db.transfers.find({"branch_id": branch_id, "status": "completed"}):
        if in_window(t.get("completed_at")):
            for it in t["items"]:
                transferred[it["product_id"]] = transferred.get(it["product_id"], 0) + (it.get("qty") or 0)
    return opening_map, refilled, restocked, transferred

@api.get("/closings/running")
async def closing_running(user: dict = Depends(get_current_user)):
    """Stok berjalan per SKU untuk form closing cabang: Stok Awal (snapshot closing terakhir) + Refill + Restok dalam window."""
    require_staff(user)
    branch_id = user["branch_id"]
    prods = await product_map()
    opening_map, refilled, restocked, transferred = await closing_basis(branch_id, now_iso())
    out = {}
    for pid in prods:
        op = opening_map.get(pid, 0)
        rf = refilled.get(pid, 0)
        rs = restocked.get(pid, 0)
        tr = transferred.get(pid, 0)
        out[pid] = {"opening": op, "refilled": rf, "restocked": rs, "transferred": tr, "running": op + rf + rs - tr}
    return out

@api.post("/closings")
async def create_closing(body: ClosingBody, user: dict = Depends(get_current_user)):
    require_staff(user)
    d = body.date or today_str()
    branch_id = user["branch_id"]
    now = now_iso()
    active_refill = await db.refills.count_documents({"branch_id": branch_id, "status": {"$nin": ["completed", "rejected"]}})
    active_restock = await db.restocks.count_documents({"branch_id": branch_id, "status": {"$nin": ["completed", "rejected"]}})
    pending_total = active_refill + active_restock
    if pending_total > 0:
        raise HTTPException(status_code=400, detail=f"Masih ada {pending_total} pengiriman (refill/restok) yang belum selesai diproses untuk cabang ini. Konfirmasi terima atau tolak semua pengiriman tersebut sebelum menyimpan closing.")
    pending_tr = await db.transfers.count_documents({"branch_id": branch_id, "status": "pending"})
    if pending_tr > 0:
        raise HTTPException(status_code=400, detail=f"Masih ada {pending_tr} transfer stok ke gudang yang belum dikonfirmasi. Tunggu konfirmasi gudang atau batalkan transfer tersebut sebelum closing.")
    now = now_iso()
    opening_map, refilled, restocked, transferred = await closing_basis(branch_id, now)
    prods = await product_map()
    submitted = {ci.product_id for ci in body.items}
    inactive = [pid for pid in submitted if not prods.get(pid, {}).get("active", False)]
    if inactive:
        raise HTTPException(status_code=409, detail=f"Daftar produk sudah berubah: {len(inactive)} produk yang dikirim sudah tidak aktif. Refresh halaman lalu kirim ulang closing. Isian Anda tersimpan otomatis.")
    missing = [pid for pid, p in prods.items() if p.get("active", True) and pid not in submitted]
    if missing:
        raise HTTPException(status_code=400, detail=f"Masih ada {len(missing)} produk yang belum diisi sisa stoknya. Isi semua produk (isi 0 jika habis) sebelum menyimpan closing.")
    items = []
    total_sold = 0
    total_omzet = 0.0
    total_hpp = 0.0
    for ci in body.items:
        p = prods.get(ci.product_id, {})
        price = p.get("price", 0)
        cost = p.get("cost_price", 0)
        opening = opening_map.get(ci.product_id, 0)
        ref = refilled.get(ci.product_id, 0)
        rst = restocked.get(ci.product_id, 0)
        tro = transferred.get(ci.product_id, 0)
        running = opening + ref + rst - tro
        sold = running - ci.closing_qty
        omzet = sold * price
        hpp = sold * cost
        disc_flag = sold < 0
        items.append({"product_id": ci.product_id, "name": p.get("name", "?"), "price": price, "cost": cost, "opening": opening, "refilled": ref, "restocked": rst, "transferred_out": tro, "closing": ci.closing_qty, "sold": sold, "omzet": omzet, "hpp": hpp, "gross_profit": omzet - hpp, "discrepancy": disc_flag, "discrepancy_qty": abs(sold) if disc_flag else 0})
        total_sold += sold
        total_omzet += omzet
        total_hpp += hpp
    omzet_system = total_omzet  # Σ(terjual × harga jual) — disimpan sebagai pembanding
    discrepancy_items = sum(1 for it in items if it.get("discrepancy"))
    cash = body.total_cash or 0
    qris = body.total_qris or 0
    b25 = body.bundling_25 or 0
    b29 = body.bundling_29 or 0
    partai = body.diskon_partai or 0
    disc = b25 * 1000 + b29 * 2000 + partai
    op_items = [{"amount": o.amount or 0, "note": (o.note or "").strip()} for o in (body.operational_items or [])]
    ops = sum(o["amount"] for o in op_items) if op_items else (body.operational_cost or 0)
    if not op_items and ops:
        op_items = [{"amount": ops, "note": ""}]
    omzet_real = cash + qris + disc + ops
    gross_profit = cash + qris - total_hpp
    net_profit = gross_profit - disc - ops
    selisih = omzet_real - omzet_system
    doc = {"id": str(uuid.uuid4()), "branch_id": branch_id, "branch_name": user.get("branch_name"), "date": d,
           "items": items, "total_sold": total_sold, "total_omzet": omzet_real, "total_omzet_system": omzet_system,
           "total_hpp": total_hpp, "total_gross_profit": gross_profit,
           "total_cash": cash, "total_qris": qris,
           "bundling_25": b25, "bundling_29": b29, "diskon_partai": partai,
           "discount": disc, "operational_cost": ops, "operational_items": op_items,
           "profit": gross_profit, "net_profit": net_profit, "selisih": selisih,
           "discrepancy_items": discrepancy_items, "synthetic": False,
           "created_by": user["name"], "created_by_id": user.get("id"), "created_at": now}
    try:
        await db.closings.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=400, detail="Anda sudah melakukan closing untuk cabang ini pada tanggal tersebut")
    for ci in body.items:
        await set_branch_stock(branch_id, ci.product_id, ci.closing_qty)
    await add_balance_move(doc["id"], "cash", "in", cash, d, "Closing Cabang", user.get("branch_name") or "")
    await add_balance_move(doc["id"], "bank", "in", qris, d, "Closing Cabang (QRIS)", user.get("branch_name") or "")
    doc.pop("_id", None)
    if user.get("role") == "branch_staff":
        return {"id": doc["id"], "date": doc["date"], "branch_name": doc.get("branch_name"), "selisih": doc["selisih"], "created_at": doc["created_at"]}
    return doc

@api.get("/closings/my-status")
async def my_closing_status(date: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_staff(user)
    d = date or today_str()
    dup = await db.closings.find_one({"branch_id": user["branch_id"], "date": d, "synthetic": {"$ne": True}, "$or": [{"created_by_id": user.get("id")}, {"created_by": user["name"]}]})
    return {"done": bool(dup), "date": d}

@api.put("/closings/{cid}")
async def edit_closing(cid: str, body: ClosingEditBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    c = await db.closings.find_one({"id": cid})
    if not c:
        raise HTTPException(status_code=404, detail="Closing tidak ditemukan")
    prods = await product_map()
    latest = await db.closings.find_one({"branch_id": c["branch_id"]}, sort=[("created_at", -1)])
    is_latest = bool(latest) and latest.get("id") == cid
    qty_map = {i.product_id: i.closing_qty for i in (body.items or [])}
    total_sold = 0
    total_omzet = 0.0
    total_hpp = 0.0
    for it in c["items"]:
        if it["product_id"] in qty_map:
            it["closing"] = qty_map[it["product_id"]]
        price = it.get("price", prods.get(it["product_id"], {}).get("price", 0))
        cost = it.get("cost", prods.get(it["product_id"], {}).get("cost_price", 0))
        it["cost"] = cost
        it["sold"] = it.get("opening", 0) + it.get("refilled", 0) + it.get("restocked", 0) - (it.get("transferred_out", 0) or 0) - it["closing"]
        it["omzet"] = it["sold"] * price
        it["hpp"] = it["sold"] * cost
        it["gross_profit"] = it["omzet"] - it["hpp"]
        it["discrepancy"] = it["sold"] < 0
        it["discrepancy_qty"] = abs(it["sold"]) if it["sold"] < 0 else 0
        # Stok live cabang HANYA diubah bila closing ini adalah closing TERAKHIR cabang.
        # Jika ada closing lebih baru setelahnya, catatan boleh diedit tapi stok live tidak disentuh.
        if is_latest:
            await set_branch_stock(c["branch_id"], it["product_id"], it["closing"])
        total_sold += it["sold"]
        total_omzet += it["omzet"]
        total_hpp += it["hpp"]
    omzet_system = total_omzet
    cash = body.total_cash if body.total_cash is not None else c.get("total_cash", 0)
    qris = body.total_qris if body.total_qris is not None else c.get("total_qris", 0)
    b25 = body.bundling_25 if body.bundling_25 is not None else (c.get("bundling_25", 0) or 0)
    b29 = body.bundling_29 if body.bundling_29 is not None else (c.get("bundling_29", 0) or 0)
    partai = body.diskon_partai if body.diskon_partai is not None else (c.get("diskon_partai", 0) or 0)
    disc = b25 * 1000 + b29 * 2000 + partai
    if body.operational_items is not None:
        op_items = [{"amount": o.amount or 0, "note": (o.note or "").strip()} for o in body.operational_items]
        ops = sum(o["amount"] for o in op_items)
    else:
        op_items = c.get("operational_items", [])
        ops = body.operational_cost if body.operational_cost is not None else c.get("operational_cost", 0)
        if not op_items and ops:
            op_items = [{"amount": ops, "note": ""}]
    omzet_real = cash + qris + disc + ops
    gross_profit = cash + qris - total_hpp
    net_profit = gross_profit - disc - ops
    selisih = omzet_real - omzet_system
    upd = {"items": c["items"], "total_sold": total_sold, "total_omzet": omzet_real, "total_omzet_system": omzet_system,
           "total_hpp": total_hpp, "total_gross_profit": gross_profit,
           "discrepancy_items": sum(1 for it in c["items"] if it.get("discrepancy")),
           "total_cash": cash, "total_qris": qris, "bundling_25": b25, "bundling_29": b29, "diskon_partai": partai, "discount": disc, "operational_cost": ops, "operational_items": op_items,
           "profit": gross_profit, "net_profit": net_profit, "selisih": selisih, "edited_by": user["name"], "edited_at": now_iso()}
    await db.closings.update_one({"id": cid}, {"$set": upd})
    if await db.balance_moves.count_documents({"ref": cid}):
        await clear_balance_moves(cid)
        await add_balance_move(cid, "cash", "in", cash, c["date"], "Closing Cabang", c.get("branch_name") or "")
        await add_balance_move(cid, "bank", "in", qris, c["date"], "Closing Cabang (QRIS)", c.get("branch_name") or "")
    return await db.closings.find_one({"id": cid}, {"_id": 0})

# ---------------- Penjualan Langsung Gudang (Direct Sale) ----------------
class DirectSaleItem(BaseModel):
    product_id: str
    qty: int
    price: Optional[float] = None
    disc: Optional[float] = 0

def _ds_build_items(body_items: list, prods: dict, old_prices: Optional[dict] = None):
    items, total = [], 0.0
    for i in body_items:
        if i.qty and i.qty > 0:
            p = prods.get(i.product_id, {})
            price = i.price if i.price is not None else (old_prices or {}).get(i.product_id, p.get("price", 0))
            disc = i.disc or 0
            if not math.isfinite(disc) or disc < 0 or disc > price:
                raise HTTPException(status_code=400, detail=f"Disc/pcs {p.get('name', '?')} harus antara 0 dan harga jual")
            net = price - disc
            sub = net * i.qty
            items.append({"product_id": i.product_id, "name": p.get("name", "?"), "qty": i.qty, "price": price, "disc": disc, "net_price": net, "subtotal": sub})
            total += sub
    if not items:
        raise HTTPException(status_code=400, detail="Isi minimal 1 barang dengan qty")
    items.sort(key=lambda x: (x["name"] or "").lower())
    return items, total

class DirectSaleBody(BaseModel):
    date: Optional[str] = None
    note: Optional[str] = ""
    discount: Optional[float] = 0
    payment_method: Optional[str] = "cash"  # "cash" | "transfer" | "tempo"
    buyer_name: Optional[str] = ""
    due_date: Optional[str] = None
    items: List[DirectSaleItem]

class DirectSalePaymentBody(BaseModel):
    amount: float
    account: str  # "cash" | "transfer"
    date: Optional[str] = None
    note: Optional[str] = ""

def _ds_payment_fields(body: DirectSaleBody, total: float, payments: list):
    method = body.payment_method if body.payment_method in ("cash", "transfer", "tempo") else "cash"
    if method == "tempo":
        buyer = (body.buyer_name or "").strip()
        if not buyer:
            raise HTTPException(status_code=400, detail="Nama pembeli wajib diisi untuk penjualan Tempo")
        paid = sum(p.get("amount", 0) for p in payments)
        if paid > total + 0.001:
            raise HTTPException(status_code=400, detail=f"Total penjualan tidak boleh lebih kecil dari pembayaran yang sudah masuk ({paid:,.0f})".replace(",", "."))
        return {"payment_method": "tempo", "buyer_name": buyer, "due_date": body.due_date or None, "paid_amount": paid,
                "payment_status": "paid" if paid >= total - 0.001 else "unpaid"}
    if payments:
        raise HTTPException(status_code=400, detail="Penjualan Tempo yang sudah ada pembayaran tidak bisa diubah ke Langsung")
    return {"payment_method": method, "buyer_name": (body.buyer_name or "").strip(), "due_date": None, "paid_amount": total, "payment_status": "paid"}

@api.post("/direct-sales")
async def create_direct_sale(body: DirectSaleBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    prods = await product_map()
    items, total = _ds_build_items(body.items, prods)
    discount = 0
    subtotal = total
    pay = _ds_payment_fields(body, total, [])
    for it in items:
        await adjust_warehouse(it["product_id"], -it["qty"])
    doc = {"id": str(uuid.uuid4()), "date": body.date or today_str(), "note": body.note or "",
           "items": items, "subtotal": subtotal, "discount": discount, "total": total, **pay, "payments": [],
           "created_by": user["name"], "created_at": now_iso()}
    await db.direct_sales.insert_one(doc)
    if pay["payment_method"] != "tempo":
        acct = "bank" if pay["payment_method"] == "transfer" else "cash"
        await add_balance_move(doc["id"], acct, "in", total, doc["date"], "Penjualan Langsung", body.note or "")
    doc.pop("_id", None)
    return doc

@api.get("/direct-sales")
async def list_direct_sales(month: Optional[str] = None, start: Optional[str] = None, end: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    q = {}
    if start and end:
        q["date"] = {"$gte": start, "$lte": end}
    elif month:
        q["date"] = {"$regex": f"^{month}"}
    return await db.direct_sales.find(q, {"_id": 0}).sort("created_at", -1).to_list(1000)

@api.put("/direct-sales/{sid}")
async def update_direct_sale(sid: str, body: DirectSaleBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    s = await db.direct_sales.find_one({"id": sid})
    if not s:
        raise HTTPException(status_code=404, detail="Penjualan tidak ditemukan")
    prods = await product_map()
    new_items, total = _ds_build_items(body.items, prods, {it["product_id"]: it.get("price", 0) for it in s.get("items", [])})
    pay = _ds_payment_fields(body, total, s.get("payments") or [])
    for it in s.get("items", []):
        await adjust_warehouse(it["product_id"], it.get("qty", 0))
    for it in new_items:
        await adjust_warehouse(it["product_id"], -it["qty"])
    discount = 0
    subtotal = total
    upd = {"date": body.date or s.get("date"), "note": body.note or "", "items": new_items,
           "subtotal": subtotal, "discount": discount, "total": total, **pay,
           "edited_by": user["name"], "edited_at": now_iso()}
    await db.direct_sales.update_one({"id": sid}, {"$set": upd})
    await clear_balance_moves(sid)
    if pay["payment_method"] != "tempo":
        acct = "bank" if pay["payment_method"] == "transfer" else "cash"
        await add_balance_move(sid, acct, "in", total, upd["date"], "Penjualan Langsung", body.note or "")
    return await db.direct_sales.find_one({"id": sid}, {"_id": 0})

@api.post("/direct-sales/{sid}/payments")
async def add_direct_sale_payment(sid: str, body: DirectSalePaymentBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    s = await db.direct_sales.find_one({"id": sid})
    if not s:
        raise HTTPException(status_code=404, detail="Penjualan tidak ditemukan")
    if s.get("payment_method") != "tempo":
        raise HTTPException(status_code=400, detail="Hanya penjualan Tempo yang bisa diinput pembayaran")
    if body.account not in ("cash", "transfer"):
        raise HTTPException(status_code=400, detail="Pilih Cash atau Transfer")
    paid = s.get("paid_amount", 0) or 0
    remaining = (s.get("total", 0) or 0) - paid
    if not math.isfinite(body.amount) or body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal pembayaran harus lebih dari 0")
    if body.date and body.date < (s.get("date") or ""):
        raise HTTPException(status_code=400, detail="Tanggal pembayaran tidak boleh sebelum tanggal penjualan")
    if body.amount > remaining + 0.001:
        raise HTTPException(status_code=400, detail=f"Nominal melebihi sisa piutang ({remaining:,.0f})".replace(",", "."))
    p = {"id": str(uuid.uuid4()), "amount": body.amount, "account": body.account, "date": body.date or today_str(),
         "note": (body.note or "").strip(), "by": user["name"], "at": now_iso()}
    new_paid = paid + body.amount
    status = "paid" if new_paid >= (s.get("total", 0) or 0) - 0.001 else "unpaid"
    claim = await db.direct_sales.update_one({"id": sid, "paid_amount": s.get("paid_amount", 0)},
                                             {"$push": {"payments": p}, "$set": {"paid_amount": new_paid, "payment_status": status}})
    if claim.modified_count == 0:
        raise HTTPException(status_code=409, detail="Data pembayaran berubah. Muat ulang halaman.")
    acct = "bank" if body.account == "transfer" else "cash"
    await add_balance_move(f"{sid}:pay", acct, "in", body.amount, p["date"], "Pembayaran Piutang", f"{s.get('buyer_name', '')} {p['note']}".strip())
    return await db.direct_sales.find_one({"id": sid}, {"_id": 0})

@api.delete("/direct-sales/{sid}")
async def delete_direct_sale(sid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    s = await db.direct_sales.find_one({"id": sid})
    if s:
        for it in s.get("items", []):
            await adjust_warehouse(it["product_id"], it.get("qty", 0))
        await db.direct_sales.delete_one({"id": sid})
        await clear_balance_moves(sid)
        await clear_balance_moves(f"{sid}:pay")
    return {"ok": True}


@api.post("/products/import")
async def import_products(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    require_warehouse(user)
    import pandas as pd
    import io
    content = await file.read()
    fname = (file.filename or "").lower()
    try:
        if fname.endswith(".csv"):
            df = pd.read_csv(io.BytesIO(content))
        else:
            df = pd.read_excel(io.BytesIO(content))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Gagal membaca file: {e}")
    cols = {str(c).strip().lower(): c for c in df.columns}

    def find_col(*names):
        for n in names:
            if n in cols:
                return cols[n]
        return None

    name_col = find_col("nama produk", "nama", "name", "product", "produk")
    sku_col = find_col("sku", "kode sku", "kode")
    unit_col = find_col("satuan", "unit", "uom")
    cost_col = find_col("harga beli", "harga_beli", "hargabeli", "cost", "modal", "hpp")
    price_col = find_col("harga jual", "harga", "price", "harga_jual", "hargajual")
    min_col = find_col("stok minimum", "stok min", "min stock", "minimum", "min_stock", "stok_minimum")
    cat_col = find_col("kategori", "category", "kategori produk")
    if not name_col:
        raise HTTPException(status_code=400, detail="Kolom 'Nama Produk' tidak ditemukan di file")

    def num(row, col):
        try:
            return float(row[col]) if col is not None and not pd.isna(row[col]) else 0
        except Exception:
            return 0

    def txt(row, col, default=""):
        return str(row[col]).strip() if col is not None and not pd.isna(row[col]) else default

    created = updated = skipped = 0
    for _, row in df.iterrows():
        raw = row[name_col]
        nm = "" if pd.isna(raw) else str(raw).strip()
        if not nm or nm.lower() == "nan":
            skipped += 1
            continue
        price = num(row, price_col)
        cost = num(row, cost_col)
        minstk = int(num(row, min_col))
        unit = txt(row, unit_col, "pcs") or "pcs"
        sku = txt(row, sku_col, "")
        cat = txt(row, cat_col, "Umum") or "Umum"
        fields = {"price": price, "cost_price": cost, "min_stock": minstk, "unit": unit, "category": cat, "active": True}
        if sku:
            fields["sku_code"] = sku
        existing = await db.products.find_one({"name": nm})
        if existing:
            await db.products.update_one({"name": nm}, {"$set": fields})
            updated += 1
        else:
            await db.products.insert_one({"id": str(uuid.uuid4()), "name": nm, "sku_code": sku, **fields, "created_at": now_iso()})
            created += 1
    return {"created": created, "updated": updated, "skipped": skipped, "total_rows": int(len(df))}

@api.get("/closings")
async def list_closings(branch_id: Optional[str] = None, date: Optional[str] = None, start: Optional[str] = None, end: Optional[str] = None, user: dict = Depends(get_current_user)):
    if user["role"] == "warehouse_admin":
        raise HTTPException(status_code=403, detail="Admin gudang tidak punya akses data keuangan / closing cabang")
    q = {}
    if user["role"] == "branch_staff":
        q["branch_id"] = user["branch_id"]
    elif branch_id:
        q["branch_id"] = branch_id
    if start and end:
        q["date"] = {"$gte": start, "$lte": end}
    elif date:
        q["date"] = date
    docs = dedup_closings(await db.closings.find(q, {"_id": 0}).sort("created_at", -1).to_list(1000))
    if user["role"] == "branch_staff":
        # staff hanya lihat daftar tanggal closing terkirim, tanpa detail keuangan/profit
        return [{"id": c["id"], "date": c["date"], "branch_name": c.get("branch_name"),
                 "created_by": c.get("created_by"), "created_at": c.get("created_at"),
                 "sku_count": len(c.get("items", []))} for c in docs]
    return docs

@api.get("/reports/products")
async def product_analysis(start: str, end: str, branch_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    q = {"date": {"$gte": start, "$lte": end}, "synthetic": {"$ne": True}}
    if branch_id:
        q["branch_id"] = branch_id
    docs = dedup_closings(await db.closings.find(q, {"_id": 0}).to_list(100000))
    agg = {}
    for c in docs:
        for it in c.get("items", []):
            sold = it.get("sold", 0) or 0
            omzet = sold * (it.get("price", 0) or 0)
            hpp = sold * (it.get("cost", 0) or 0)
            r = agg.setdefault(it["product_id"], {"product_id": it["product_id"], "name": it.get("name", "?"), "sold": 0, "omzet": 0.0, "hpp": 0.0, "gross_profit": 0.0})
            r["sold"] += sold; r["omzet"] += omzet; r["hpp"] += hpp; r["gross_profit"] += omzet - hpp
    rows = sorted(agg.values(), key=lambda r: (-r["sold"], (r["name"] or "").lower()))
    return {"closings": len(docs), "rows": rows}

@api.get("/reports/net-profit")
async def net_profit_report(start: Optional[str] = None, end: Optional[str] = None, branch_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    q = {}
    if start and end:
        q["date"] = {"$gte": start, "$lte": end}
    elif start:
        q["date"] = {"$gte": start}
    elif end:
        q["date"] = {"$lte": end}
    if branch_id:
        q["branch_id"] = branch_id
    branches = {b["id"]: b["name"] for b in await db.branches.find({}, {"_id": 0}).to_list(200)}
    per = {}
    for c in dedup_closings(await db.closings.find(q).to_list(5000)):
        bid = c.get("branch_id")
        a = per.setdefault(bid, {"branch_id": bid, "branch_name": c.get("branch_name") or branches.get(bid, "?"),
                                 "cash": 0.0, "qris": 0.0, "hpp": 0.0, "discount": 0.0, "operational": 0.0, "sold": 0, "omzet": 0.0, "closings": 0})
        a["cash"] += c.get("total_cash", 0) or 0
        a["qris"] += c.get("total_qris", 0) or 0
        a["hpp"] += c.get("total_hpp", 0) or 0
        a["discount"] += c.get("discount", 0) or 0
        a["operational"] += c.get("operational_cost", 0) or 0
        a["sold"] += c.get("total_sold", 0) or 0
        a["omzet"] += c.get("total_omzet", 0) or 0
        a["closings"] += 1
    rows = []
    for a in per.values():
        a["money_in"] = a["cash"] + a["qris"]
        a["net_profit"] = a["money_in"] - a["hpp"] - a["discount"] - a["operational"]
        rows.append(a)
    rows.sort(key=lambda x: x["branch_name"])
    keys = ("cash", "qris", "money_in", "hpp", "discount", "operational", "net_profit", "sold", "omzet", "closings")
    totals = {k: sum(r[k] for r in rows) for k in keys} if rows else {k: 0 for k in keys}
    return {"rows": rows, "totals": totals}

# ---------------- Dashboard ----------------
@api.get("/dashboard")
async def dashboard(user: dict = Depends(get_current_user)):
    total_skus = await db.products.count_documents({"active": True})
    role = user["role"]
    if role == "branch_staff":
        bid = user["branch_id"]
        br_rows = await db.branch_stock.find({"branch_id": bid}).to_list(2000)
        br_total = sum(r.get("qty", 0) for r in br_rows)
        pending = await db.refills.count_documents({"branch_id": bid, "status": "pending"})
        to_receive = await db.refills.count_documents({"branch_id": bid, "status": "shipped"})
        sold_today = omzet_today = profit_today = 0
        for c in dedup_closings(await db.closings.find({"branch_id": bid, "date": today_str()}).to_list(5000)):
            sold_today += c.get("total_sold", 0); omzet_today += c.get("total_omzet", 0); profit_today += c.get("profit", 0)
        return {"role": role, "total_skus": total_skus, "branch_total": br_total, "pending_refills": pending, "to_receive": to_receive, "sold_today": sold_today}

    # owner / warehouse_admin (whole business)
    wh_rows = await db.warehouse_stock.find({}).to_list(2000)
    wh_total = sum(r.get("qty", 0) for r in wh_rows)
    pending = await db.refills.count_documents({"status": "pending"})
    shipping = await db.refills.count_documents({"status": {"$in": ["shipped", "disputed"]}})
    pm = await product_map()
    low = len([r for r in wh_rows if r.get("qty", 0) <= pm.get(r["product_id"], {}).get("min_stock", 5)])
    sold_today = omzet_today = profit_today = selisih_today = gross_today = 0
    branches = await db.branches.find({}, {"_id": 0}).sort("name", 1).to_list(100)
    branch_stats = []
    stock_by_branch = {}
    for s in await db.branch_stock.find({}).to_list(5000):
        stock_by_branch[s["branch_id"]] = stock_by_branch.get(s["branch_id"], 0) + s.get("qty", 0)
    today_close = {}
    for c in dedup_closings(await db.closings.find({"date": today_str()}).to_list(5000)):
        b = c["branch_id"]
        agg = today_close.setdefault(b, {"sold": 0, "omzet": 0, "profit": 0, "selisih": 0, "gross": 0, "closed": False})
        agg["sold"] += c.get("total_sold", 0); agg["omzet"] += c.get("total_omzet", 0); agg["profit"] += c.get("profit", 0); agg["selisih"] += c.get("selisih", 0); agg["gross"] += c.get("total_gross_profit", 0); agg["closed"] = True
    for b in branches:
        agg = today_close.get(b["id"], {"sold": 0, "omzet": 0, "profit": 0, "selisih": 0, "gross": 0, "closed": False})
        pend_ship = await db.refills.count_documents({"branch_id": b["id"], "status": {"$in": ["pending", "shipped", "disputed"]}})
        branch_stats.append({"branch_id": b["id"], "name": b["name"], "stock": stock_by_branch.get(b["id"], 0),
                             "sold": agg["sold"], "omzet": agg["omzet"], "profit": agg["profit"], "gross": agg["gross"], "selisih": agg["selisih"], "closed": agg["closed"], "active_refills": pend_ship})
        sold_today += agg["sold"]; omzet_today += agg["omzet"]; profit_today += agg["profit"]; selisih_today += agg["selisih"]; gross_today += agg["gross"]
    if role != "owner":
        # admin gudang: tanpa data keuangan/closing cabang
        for b in branch_stats:
            for k in ("sold", "omzet", "profit", "gross", "selisih", "closed"):
                b.pop(k, None)
        return {"role": role, "total_skus": total_skus, "warehouse_total": wh_total, "pending_refills": pending,
                "in_transit": shipping, "low_stock": low, "branches": branch_stats}
    return {"role": role, "total_skus": total_skus, "warehouse_total": wh_total, "pending_refills": pending,
            "in_transit": shipping, "low_stock": low, "sold_today": sold_today, "omzet_today": omzet_today,
            "gross_today": gross_today, "profit_today": profit_today, "selisih_today": selisih_today, "branches": branch_stats}

# ---------------- OPEX & Reports ----------------
class OpexBody(BaseModel):
    date: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    description: str
    amount: float
    target: Optional[str] = "head_office"
    target_name: Optional[str] = "Head Office"
    payment_method: Optional[str] = "cash"  # "cash" | "transfer"

@api.post("/opex")
async def create_opex(body: OpexBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    sd = body.start_date or body.date or today_str()
    ed = body.end_date or end_of_month(sd)
    if ed < sd:
        raise HTTPException(status_code=400, detail="Tanggal selesai tidak boleh sebelum tanggal mulai")
    doc = {"id": str(uuid.uuid4()), "date": sd, "start_date": sd, "end_date": ed, "description": body.description, "amount": body.amount, "target": body.target or "head_office", "target_name": body.target_name or "Head Office", "payment_method": body.payment_method or "cash", "created_by": user["name"], "created_at": now_iso()}
    await db.opex.insert_one(doc)
    acct = "bank" if (body.payment_method == "transfer") else "cash"
    await add_balance_move(doc["id"], acct, "out", body.amount, sd, "OPEX", body.description)
    doc.pop("_id", None)
    return doc

@api.get("/opex")
async def list_opex(month: Optional[str] = None, start: Optional[str] = None, end: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    q = {}
    if start and end:
        q = {"start_date": {"$lte": end}, "end_date": {"$gte": start}}
    elif month:
        ms = f"{month}-01"
        me = end_of_month(ms)
        q = {"start_date": {"$lte": me}, "end_date": {"$gte": ms}}
    return await db.opex.find(q, {"_id": 0}).sort("start_date", -1).to_list(2000)

@api.put("/opex/{oid}")
async def update_opex(oid: str, body: OpexBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    o = await db.opex.find_one({"id": oid})
    if not o:
        raise HTTPException(status_code=404, detail="OPEX tidak ditemukan")
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    sd = body.start_date or body.date or o.get("start_date") or today_str()
    ed = body.end_date or end_of_month(sd)
    if ed < sd:
        raise HTTPException(status_code=400, detail="Tanggal selesai tidak boleh sebelum tanggal mulai")
    upd = {"date": sd, "start_date": sd, "end_date": ed, "description": body.description, "amount": body.amount,
           "target": body.target or "head_office", "target_name": body.target_name or "Head Office",
           "payment_method": body.payment_method or "cash", "edited_by": user["name"], "edited_at": now_iso()}
    await db.opex.update_one({"id": oid}, {"$set": upd})
    await clear_balance_moves(oid)
    acct = "bank" if (body.payment_method == "transfer") else "cash"
    await add_balance_move(oid, acct, "out", body.amount, sd, "OPEX", body.description)
    return await db.opex.find_one({"id": oid}, {"_id": 0})

@api.delete("/opex/{oid}")
async def delete_opex(oid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.opex.delete_one({"id": oid})
    await clear_balance_moves(oid)
    return {"ok": True}

@api.get("/reports/profit-summary")
async def profit_summary(user: dict = Depends(get_current_user)):
    require_owner(user)
    today = date.today()
    week_start = (today - timedelta(days=6)).isoformat()
    month_prefix = today.strftime("%Y-%m")

    async def agg(cond):
        gross = disc = ops = omzet = selisih = 0.0
        for c in dedup_closings(await db.closings.find(cond).to_list(5000)):
            gross += c.get("total_gross_profit", 0); disc += c.get("discount", 0); ops += c.get("operational_cost", 0); omzet += c.get("total_omzet", 0); selisih += c.get("selisih", 0)
        return gross, disc, ops, omzet, selisih

    async def opex_sum(cond):
        s = 0.0
        async for o in db.opex.find(cond):
            s += o.get("amount", 0)
        return s

    async def pack(dcond):
        gross, disc, ops, omzet, selisih = await agg(dcond)
        opx = await opex_sum(dcond)
        return {"omzet": omzet, "gross_profit": gross, "discount": disc, "operational": ops, "opex": opx, "net_profit": gross - disc - ops - opx, "selisih": selisih}

    return {
        "daily": await pack({"date": today.isoformat()}),
        "weekly": await pack({"date": {"$gte": week_start}}),
        "monthly": await pack({"date": {"$regex": f"^{month_prefix}"}}),
    }

@api.get("/reports/trend")
async def trend(days: int = 14, branch_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    today = date.today()
    start = today - timedelta(days=days - 1)
    cond = {"date": {"$gte": start.isoformat()}}
    if branch_id:
        cond["branch_id"] = branch_id
    buckets = {}
    for c in dedup_closings(await db.closings.find(cond).to_list(5000)):
        d = c["date"]
        bkt = buckets.setdefault(d, {"date": d, "omzet": 0, "gross_profit": 0, "net_profit": 0, "selisih": 0})
        bkt["omzet"] += c.get("total_omzet", 0); bkt["gross_profit"] += c.get("total_gross_profit", 0); bkt["net_profit"] += c.get("profit", 0); bkt["selisih"] += c.get("selisih", 0)
    out = []
    for i in range(days):
        d = (start + timedelta(days=i)).isoformat()
        out.append(buckets.get(d, {"date": d, "omzet": 0, "gross_profit": 0, "net_profit": 0, "selisih": 0}))
    return out

# ---------------- Finance (Owner only) ----------------
class OpeningBalanceBody(BaseModel):
    amount: float

class CashInBody(BaseModel):
    date: Optional[str] = None
    source: str = "Transfer"
    description: Optional[str] = ""
    amount: float

class PurchaseBody(BaseModel):
    date: Optional[str] = None
    supplier: str
    description: Optional[str] = ""
    total_amount: float
    payment_type: str  # "full" | "dp"
    dp_amount: Optional[float] = 0
    payment_method: Optional[str] = "cash"  # "cash" | "transfer"

class PayBody(BaseModel):
    date: Optional[str] = None
    amount: float
    payment_method: Optional[str] = "cash"  # "cash" | "transfer"

# ---------------- Cash / Rekening Balance Tracking ----------------
class BalanceInitBody(BaseModel):
    cash: float = 0
    bank: float = 0

class BalanceAdjustBody(BaseModel):
    account: str  # "cash" | "bank"
    target: float
    note: Optional[str] = ""

class SetorTunaiBody(BaseModel):
    date: Optional[str] = None
    amount: float
    note: Optional[str] = ""

class ManualMoveBody(BaseModel):
    account: str  # "cash" | "bank"
    direction: str  # "in" | "out"
    amount: float
    date: Optional[str] = None
    description: Optional[str] = ""

async def get_opening_balance() -> float:
    s = await db.settings.find_one({"key": "finance"})
    return (s or {}).get("opening_balance", 0.0)

async def finance_ledger():
    """Unified money-in / money-out ledger from all sources."""
    entries = []
    for c in dedup_closings(await db.closings.find({}).to_list(5000)):
        cash = c.get("total_cash") or 0
        qris = c.get("total_qris") or 0
        amt = cash + qris
        if amt:
            entries.append({"date": c.get("date"), "type": "in", "category": "Closing Cabang",
                            "description": f"{c.get('branch_name', 'Cabang')}", "amount": amt, "ref": c.get("id"),
                            "detail": {"cash": cash, "qris": qris,
                                       "bundling_15": (c.get("bundling_25") or 0) * 1000,
                                       "bundling_28": (c.get("bundling_29") or 0) * 2000,
                                       "partai": c.get("diskon_partai") or 0}})
    async for m in db.cash_in.find({}):
        entries.append({"date": m.get("date"), "type": "in", "category": m.get("source", "Lainnya"),
                        "description": m.get("description", ""), "amount": m.get("amount", 0), "ref": m.get("id")})
    async for o in db.opex.find({}):
        entries.append({"date": o.get("date"), "type": "out", "category": "OPEX",
                        "description": o.get("description", ""), "amount": o.get("amount", 0), "ref": o.get("id")})
    async for p in db.purchases.find({}):
        for pay in p.get("payments", []):
            kind = pay.get("kind")
            tag = " (DP)" if kind == "dp" else " (Pelunasan)" if kind == "settle" else ""
            entries.append({"date": pay.get("date"), "type": "out", "category": "Pembelian Supplier",
                            "description": f"{p.get('supplier', 'Supplier')}{tag} — {p.get('description', '')}".strip(" —"),
                            "amount": pay.get("amount", 0), "ref": p.get("id")})
    async for s in db.direct_sales.find({}):
        if s.get("payment_method") == "tempo":
            for pay in s.get("payments", []):
                entries.append({"date": pay.get("date"), "type": "in", "category": "Pembayaran Piutang",
                                "description": f"{s.get('buyer_name', '')} {pay.get('note', '')}".strip(), "amount": pay.get("amount", 0), "ref": s.get("id")})
            continue
        if s.get("total"):
            entries.append({"date": s.get("date"), "type": "in", "category": "Penjualan Langsung",
                            "description": s.get("note") or f"{len(s.get('items', []))} barang", "amount": s.get("total", 0), "ref": s.get("id"),
                            "detail": {"cash": s.get("total", 0), "qris": 0, "bundling_15": 0, "bundling_28": 0, "partai": s.get("discount") or 0}})
    return entries

@api.get("/finance/summary")
async def finance_summary(user: dict = Depends(get_current_user)):
    require_owner(user)
    opening = await get_opening_balance()
    entries = await finance_ledger()
    today = today_str()
    month = date.today().strftime("%Y-%m")
    total_in = total_out = 0.0
    today_in = today_out = 0.0
    month_in = month_out = 0.0
    breakdown_in, breakdown_out = {}, {}
    for e in entries:
        amt = e["amount"]
        d = e.get("date") or ""
        if e["type"] == "in":
            total_in += amt
            if d == today: today_in += amt
            if d.startswith(month):
                month_in += amt
                breakdown_in[e["category"]] = breakdown_in.get(e["category"], 0) + amt
        else:
            total_out += amt
            if d == today: today_out += amt
            if d.startswith(month):
                month_out += amt
                breakdown_out[e["category"]] = breakdown_out.get(e["category"], 0) + amt
    balance = opening + total_in - total_out
    outstanding = 0.0
    async for p in db.purchases.find({"status": "belum_lunas"}):
        outstanding += p.get("remaining", 0)
    return {
        "opening_balance": opening,
        "balance": balance,
        "total_in": total_in, "total_out": total_out,
        "today": {"in": today_in, "out": today_out, "net": today_in - today_out},
        "month": {"in": month_in, "out": month_out, "net": month_in - month_out, "label": month},
        "breakdown_in": breakdown_in, "breakdown_out": breakdown_out,
        "outstanding_supplier": outstanding,
    }

@api.get("/finance/ledger")
async def finance_ledger_report(month: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    entries = await finance_ledger()
    if month:
        entries = [e for e in entries if (e.get("date") or "").startswith(month)]
    entries.sort(key=lambda e: (e.get("date") or "", e["type"]), reverse=True)
    total_in = sum(e["amount"] for e in entries if e["type"] == "in")
    total_out = sum(e["amount"] for e in entries if e["type"] == "out")
    disc = {"bundling_15_qty": 0, "bundling_15": 0, "bundling_28_qty": 0, "bundling_28": 0, "partai": 0, "total": 0}
    for c in dedup_closings(await db.closings.find({}).to_list(5000)):
        d = c.get("date") or ""
        if month and not d.startswith(month):
            continue
        q15 = c.get("bundling_25", 0) or 0
        q28 = c.get("bundling_29", 0) or 0
        pt = c.get("diskon_partai", 0) or 0
        disc["bundling_15_qty"] += q15
        disc["bundling_15"] += q15 * 1000
        disc["bundling_28_qty"] += q28
        disc["bundling_28"] += q28 * 2000
        disc["partai"] += pt
    disc["total"] = disc["bundling_15"] + disc["bundling_28"] + disc["partai"]
    return {"entries": entries, "total_in": total_in, "total_out": total_out, "net": total_in - total_out,
            "discount_breakdown": disc}

@api.post("/finance/opening-balance")
async def set_opening_balance(body: OpeningBalanceBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.settings.update_one({"key": "finance"}, {"$set": {"opening_balance": body.amount}}, upsert=True)
    return {"opening_balance": body.amount}

@api.get("/finance/cash-in")
async def list_cash_in(month: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    q = {}
    if month:
        q["date"] = {"$regex": f"^{month}"}
    return await db.cash_in.find(q, {"_id": 0}).sort("date", -1).to_list(1000)

@api.post("/finance/cash-in")
async def create_cash_in(body: CashInBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    doc = {"id": str(uuid.uuid4()), "date": body.date or today_str(), "source": (body.source or "Lainnya").strip(),
           "description": body.description or "", "amount": body.amount, "created_by": user["name"], "created_at": now_iso()}
    await db.cash_in.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.delete("/finance/cash-in/{cid}")
async def delete_cash_in(cid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.cash_in.delete_one({"id": cid})
    return {"ok": True}

@api.get("/finance/purchases")
async def list_purchases(month: Optional[str] = None, status: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    q = {}
    if month:
        q["date"] = {"$regex": f"^{month}"}
    if status:
        q["status"] = status
    return await db.purchases.find(q, {"_id": 0}).sort("date", -1).to_list(1000)

@api.post("/finance/purchases")
async def create_purchase(body: PurchaseBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if not body.supplier.strip():
        raise HTTPException(status_code=400, detail="Nama supplier wajib diisi")
    if body.total_amount <= 0:
        raise HTTPException(status_code=400, detail="Total pembelian harus lebih dari 0")
    d = body.date or today_str()
    if body.payment_type == "full":
        paid = body.total_amount
        remaining = 0.0
        status = "lunas"
        payments = [{"date": d, "amount": paid, "kind": "full"}]
    elif body.payment_type == "dp":
        dp = body.dp_amount or 0
        if dp <= 0 or dp >= body.total_amount:
            raise HTTPException(status_code=400, detail="DP harus lebih dari 0 dan kurang dari total pembelian")
        paid = dp
        remaining = body.total_amount - dp
        status = "belum_lunas"
        payments = [{"date": d, "amount": dp, "kind": "dp"}]
    else:
        raise HTTPException(status_code=400, detail="Tipe pembayaran tidak valid")
    doc = {"id": str(uuid.uuid4()), "date": d, "supplier": body.supplier.strip(), "description": body.description or "",
           "total_amount": body.total_amount, "payment_type": body.payment_type, "paid_amount": paid,
           "remaining": remaining, "status": status, "payments": payments,
           "created_by": user["name"], "created_at": now_iso()}
    await db.purchases.insert_one(doc)
    acct = "bank" if (body.payment_method == "transfer") else "cash"
    await add_balance_move(doc["id"], acct, "out", paid, d, "Pembelian Supplier", body.supplier.strip())
    doc.pop("_id", None)
    return doc

@api.post("/finance/purchases/{pid}/pay")
async def pay_purchase(pid: str, body: PayBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    p = await db.purchases.find_one({"id": pid})
    if not p:
        raise HTTPException(status_code=404, detail="Pembelian tidak ditemukan")
    if p.get("status") == "lunas":
        raise HTTPException(status_code=400, detail="Pembelian ini sudah lunas")
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal pembayaran harus lebih dari 0")
    remaining = p.get("remaining", 0)
    if body.amount > remaining + 0.001:
        raise HTTPException(status_code=400, detail=f"Nominal melebihi sisa pembayaran ({remaining})")
    d = body.date or today_str()
    payments = p.get("payments", [])
    payments.append({"date": d, "amount": body.amount, "kind": "settle"})
    paid = p.get("paid_amount", 0) + body.amount
    new_remaining = max(0.0, p.get("total_amount", 0) - paid)
    status = "lunas" if new_remaining <= 0.001 else "belum_lunas"
    await db.purchases.update_one({"id": pid}, {"$set": {"payments": payments, "paid_amount": paid, "remaining": new_remaining, "status": status}})
    acct = "bank" if (body.payment_method == "transfer") else "cash"
    await add_balance_move(pid, acct, "out", body.amount, d, "Pembelian Supplier", p.get("supplier", ""))
    return await db.purchases.find_one({"id": pid}, {"_id": 0})

@api.delete("/finance/purchases/{pid}")
async def delete_purchase(pid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.purchases.delete_one({"id": pid})
    await clear_balance_moves(pid)
    return {"ok": True}

# ---------------- Purchase Orders (PO & Barang Masuk) ----------------
class POItemBody(BaseModel):
    product_id: str
    ordered_qty: float = 0
    cost_price: Optional[float] = None

class POCreateBody(BaseModel):
    supplier: str
    date: Optional[str] = None
    note: Optional[str] = ""
    items: List[POItemBody]

class POReceiveItem(BaseModel):
    product_id: str
    received_qty: float = 0

class POReceiveBody(BaseModel):
    items: List[POReceiveItem]

class POConfirmItem(BaseModel):
    product_id: str
    received_qty: float = 0
    cost_price: float = 0

class POConfirmBody(BaseModel):
    items: List[POConfirmItem]

class POCorrectItem(BaseModel):
    product_id: str
    received_qty: float = 0
    cost_price: float = 0

class POCorrectBody(BaseModel):
    items: List[POCorrectItem]

class POPayBody(BaseModel):
    amount: float
    payment_method: Optional[str] = "cash"
    date: Optional[str] = None

class POPayEditBody(BaseModel):
    amount: float
    payment_method: Optional[str] = "cash"
    date: Optional[str] = None

def _po_value(items):
    tot = 0.0
    for it in items:
        q = it.get("received_qty", 0) or 0
        if q <= 0:
            q = it.get("ordered_qty", 0) or 0
        tot += q * SLOP_PER * (it.get("cost_price", 0) or 0)
    return tot

def _po_recompute(po):
    po["total_value"] = _po_value(po["items"])
    paid = po.get("paid_amount", 0) or 0
    po["remaining"] = max(0.0, po["total_value"] - paid)
    po["payment_status"] = "unpaid" if paid <= 0.001 else ("paid" if po["remaining"] <= 0.001 else "dp")
    return po

def _strip_po_for_staff(po):
    return {"id": po["id"], "supplier": po.get("supplier", ""), "date": po.get("date"),
            "note": po.get("note", ""), "status": po.get("status"), "created_at": po.get("created_at"),
            "items": [{"product_id": it["product_id"], "name": it.get("name", "?"),
                       "ordered_qty": it.get("ordered_qty", 0), "received_qty": it.get("received_qty", 0),
                       "pending_qty": it.get("pending_qty", 0)} for it in po["items"]]}

@api.get("/purchase-orders")
async def list_purchase_orders(user: dict = Depends(get_current_user)):
    prods = await product_map()
    rows = await db.purchase_orders.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    for po in rows:
        for it in po["items"]:
            it["name"] = prods.get(it["product_id"], {}).get("name", it.get("name", "?"))
        _po_recompute(po)
    # Urutkan: tanggal PO terbaru → terlama, lalu PO aktif (Open/menunggu) di atas yang selesai/ditutup
    rows.sort(key=lambda po: po.get("date") or "", reverse=True)
    rows.sort(key=lambda po: 1 if po.get("status") in ("received", "closed") else 0)
    if user["role"] == "warehouse_admin":
        return [_strip_po_for_staff(po) for po in rows if po["status"] == "open"]
    return rows

@api.post("/purchase-orders")
async def create_purchase_order(body: POCreateBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if not body.supplier.strip():
        raise HTTPException(status_code=400, detail="Nama supplier wajib diisi")
    prods = await product_map()
    items = []
    for i in body.items:
        if i.ordered_qty <= 0:
            continue
        cost = i.cost_price if i.cost_price is not None else prods.get(i.product_id, {}).get("cost_price", 0)
        items.append({"product_id": i.product_id, "name": prods.get(i.product_id, {}).get("name", "?"),
                      "ordered_qty": i.ordered_qty, "received_qty": 0, "pending_qty": 0,
                      "cost_price": cost, "confirmed": False})
    if not items:
        raise HTTPException(status_code=400, detail="Isi minimal 1 item PO")
    po = {"id": str(uuid.uuid4()), "supplier": body.supplier.strip(), "date": body.date or today_str(),
          "note": body.note or "", "items": items, "status": "open", "paid_amount": 0.0, "payments": [],
          "created_by": user["name"], "created_at": now_iso()}
    _po_recompute(po)
    await db.purchase_orders.insert_one(po)
    po.pop("_id", None)
    return po

@api.put("/purchase-orders/{pid}")
async def edit_purchase_order(pid: str, body: POCreateBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        raise HTTPException(status_code=404, detail="PO tidak ditemukan")
    if po["status"] in ("received", "closed"):
        raise HTTPException(status_code=400, detail="PO sudah dikonfirmasi/ditutup — gunakan Koreksi")
    prods = await product_map()
    old = {it["product_id"]: it for it in po["items"]}
    items = []
    for i in body.items:
        if i.ordered_qty <= 0:
            continue
        ex = old.get(i.product_id, {})
        cost = i.cost_price if i.cost_price is not None else ex.get("cost_price", prods.get(i.product_id, {}).get("cost_price", 0))
        items.append({"product_id": i.product_id, "name": prods.get(i.product_id, {}).get("name", "?"),
                      "ordered_qty": i.ordered_qty, "received_qty": ex.get("received_qty", 0),
                      "pending_qty": ex.get("pending_qty", 0), "cost_price": cost, "confirmed": ex.get("confirmed", False)})
    if not items:
        raise HTTPException(status_code=400, detail="Isi minimal 1 item PO")
    upd = {"items": items, "supplier": body.supplier.strip(), "note": body.note or "", "date": body.date or po["date"]}
    po.update(upd); _po_recompute(po)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {**upd, "total_value": po["total_value"], "remaining": po["remaining"], "payment_status": po["payment_status"]}})
    return await db.purchase_orders.find_one({"id": pid}, {"_id": 0})

@api.post("/purchase-orders/{pid}/receive")
async def receive_purchase_order(pid: str, body: POReceiveBody, user: dict = Depends(get_current_user)):
    require_warehouse(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        raise HTTPException(status_code=404, detail="PO tidak ditemukan")
    if po["status"] != "open":
        raise HTTPException(status_code=400, detail="PO tidak dalam status Open")
    pend = {i.product_id: i.received_qty for i in body.items}
    any_pos = False
    for it in po["items"]:
        q = pend.get(it["product_id"], 0) or 0
        it["pending_qty"] = q
        if q > 0:
            any_pos = True
    if not any_pos:
        raise HTTPException(status_code=400, detail="Isi minimal 1 qty barang datang")
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"items": po["items"], "status": "awaiting_confirm", "received_by": user["name"], "received_at": now_iso()}})
    return {"ok": True}

async def _apply_confirm(po, ci_list, prods, absolute=False):
    by_id = {it["product_id"]: it for it in po["items"]}
    for ci in ci_list:
        it = by_id.get(ci.product_id)
        if not it:
            it = {"product_id": ci.product_id, "name": prods.get(ci.product_id, {}).get("name", "?"),
                  "ordered_qty": 0, "received_qty": 0, "pending_qty": 0, "cost_price": ci.cost_price, "confirmed": False}
            po["items"].append(it); by_id[ci.product_id] = it
        if absolute:
            delta = round((ci.received_qty - (it.get("received_qty", 0) or 0)) * SLOP_PER)
            if delta != 0:
                await adjust_warehouse(ci.product_id, delta)
            it["received_qty"] = ci.received_qty
        else:
            if ci.received_qty and ci.received_qty > 0:
                await adjust_warehouse(ci.product_id, round(ci.received_qty * SLOP_PER))
                it["received_qty"] = (it.get("received_qty", 0) or 0) + ci.received_qty
        it["cost_price"] = ci.cost_price
        it["pending_qty"] = 0
        it["confirmed"] = True
        if ci.cost_price and ci.cost_price > 0:
            await db.products.update_one({"id": ci.product_id}, {"$set": {"cost_price": ci.cost_price}})

@api.post("/purchase-orders/{pid}/confirm")
async def confirm_purchase_order(pid: str, body: POConfirmBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        raise HTTPException(status_code=404, detail="PO tidak ditemukan")
    if po["status"] not in ("open", "awaiting_confirm"):
        raise HTTPException(status_code=400, detail="PO tidak bisa dikonfirmasi pada status ini")
    prods = await product_map()
    await _apply_confirm(po, body.items, prods, absolute=False)
    fully = all((it.get("received_qty", 0) or 0) >= (it.get("ordered_qty", 0) or 0) for it in po["items"])
    po["status"] = "received" if fully else "open"
    _po_recompute(po)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"items": po["items"], "status": po["status"], "total_value": po["total_value"], "remaining": po["remaining"], "payment_status": po["payment_status"], "confirmed_by": user["name"], "confirmed_at": now_iso()}})
    return await db.purchase_orders.find_one({"id": pid}, {"_id": 0})

@api.post("/purchase-orders/{pid}/correct")
async def correct_purchase_order(pid: str, body: POCorrectBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        raise HTTPException(status_code=404, detail="PO tidak ditemukan")
    prods = await product_map()
    await _apply_confirm(po, body.items, prods, absolute=True)
    fully = all((it.get("received_qty", 0) or 0) >= (it.get("ordered_qty", 0) or 0) for it in po["items"])
    if po["status"] in ("open", "received"):
        po["status"] = "received" if fully else "open"
    _po_recompute(po)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"items": po["items"], "status": po["status"], "total_value": po["total_value"], "remaining": po["remaining"], "payment_status": po["payment_status"], "corrected_by": user["name"], "corrected_at": now_iso()}})
    return await db.purchase_orders.find_one({"id": pid}, {"_id": 0})

@api.post("/purchase-orders/{pid}/pay")
async def pay_purchase_order(pid: str, body: POPayBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        raise HTTPException(status_code=404, detail="PO tidak ditemukan")
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    d = body.date or today_str()
    payments = po.get("payments", [])
    pay_id = str(uuid.uuid4())
    kind = "DP PO" if (po.get("paid_amount", 0) or 0) <= 0.001 else "Pelunasan PO"
    payments.append({"id": pay_id, "date": d, "amount": body.amount, "method": body.payment_method or "cash", "kind": kind})
    paid = (po.get("paid_amount", 0) or 0) + body.amount
    po["payments"] = payments; po["paid_amount"] = paid
    _po_recompute(po)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"payments": payments, "paid_amount": paid, "total_value": po["total_value"], "remaining": po["remaining"], "payment_status": po["payment_status"]}})
    acct = "bank" if body.payment_method == "transfer" else "cash"
    await add_balance_move(f"po-pay-{pay_id}", acct, "out", body.amount, d, kind, po.get("supplier", ""))
    return await db.purchase_orders.find_one({"id": pid}, {"_id": 0})

@api.put("/purchase-orders/{pid}/pay/{pay_id}")
async def edit_po_payment(pid: str, pay_id: str, body: POPayEditBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        raise HTTPException(status_code=404, detail="PO tidak ditemukan")
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    payments = po.get("payments", [])
    target = next((p for p in payments if p.get("id") == pay_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Pembayaran tidak ditemukan")
    target["amount"] = body.amount
    target["method"] = body.payment_method or "cash"
    if body.date:
        target["date"] = body.date
    paid = sum(p.get("amount", 0) for p in payments)
    po["payments"] = payments; po["paid_amount"] = paid
    _po_recompute(po)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"payments": payments, "paid_amount": paid, "total_value": po["total_value"], "remaining": po["remaining"], "payment_status": po["payment_status"]}})
    await clear_balance_moves(f"po-pay-{pay_id}")
    acct = "bank" if target["method"] == "transfer" else "cash"
    await add_balance_move(f"po-pay-{pay_id}", acct, "out", body.amount, target.get("date") or today_str(), target.get("kind", "Pembayaran PO"), po.get("supplier", ""))
    return await db.purchase_orders.find_one({"id": pid}, {"_id": 0})

@api.delete("/purchase-orders/{pid}/pay/{pay_id}")
async def delete_po_payment(pid: str, pay_id: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        raise HTTPException(status_code=404, detail="PO tidak ditemukan")
    payments = po.get("payments", [])
    new_payments = [p for p in payments if p.get("id") != pay_id]
    if len(new_payments) == len(payments):
        raise HTTPException(status_code=404, detail="Pembayaran tidak ditemukan")
    paid = sum(p.get("amount", 0) for p in new_payments)
    po["payments"] = new_payments; po["paid_amount"] = paid
    _po_recompute(po)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"payments": new_payments, "paid_amount": paid, "total_value": po["total_value"], "remaining": po["remaining"], "payment_status": po["payment_status"]}})
    await clear_balance_moves(f"po-pay-{pay_id}")
    return await db.purchase_orders.find_one({"id": pid}, {"_id": 0})

@api.post("/purchase-orders/{pid}/close")
async def close_purchase_order(pid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"status": "closed"}})
    return {"ok": True}

@api.delete("/purchase-orders/{pid}")
async def delete_purchase_order(pid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    po = await db.purchase_orders.find_one({"id": pid})
    if not po:
        return {"ok": True}
    for it in po.get("items", []):
        rq = it.get("received_qty", 0) or 0
        if rq > 0:
            await adjust_warehouse(it["product_id"], -round(rq * SLOP_PER))
    for pay in po.get("payments", []):
        if pay.get("id"):
            await clear_balance_moves(f"po-pay-{pay['id']}")
    await db.purchase_orders.delete_one({"id": pid})
    await clear_balance_moves(pid)
    return {"ok": True}

@api.get("/finance/balances")
async def get_balances(user: dict = Depends(get_current_user)):
    require_owner(user)
    cash, bank, activated = await compute_balances()
    s = await db.settings.find_one({"key": "balance"}) or {}
    return {"activated": activated, "cash": cash, "bank": bank, "total": cash + bank,
            "cash_opening": float(s.get("cash_opening", 0.0)), "bank_opening": float(s.get("bank_opening", 0.0))}

@api.post("/finance/balances/init")
async def init_balances(body: BalanceInitBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.settings.update_one({"key": "balance"},
        {"$set": {"cash_opening": float(body.cash), "bank_opening": float(body.bank),
                  "activated": True, "activated_at": now_iso()}}, upsert=True)
    cash, bank, activated = await compute_balances()
    return {"activated": activated, "cash": cash, "bank": bank, "total": cash + bank}

@api.post("/finance/balances/adjust")
async def adjust_balance(body: BalanceAdjustBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if body.account not in ("cash", "bank"):
        raise HTTPException(status_code=400, detail="Akun tidak valid")
    if not await balance_activated():
        raise HTTPException(status_code=400, detail="Aktifkan pelacakan saldo terlebih dahulu")
    cash, bank, _ = await compute_balances()
    current = cash if body.account == "cash" else bank
    delta = float(body.target) - current
    if abs(delta) < 0.0001:
        return {"ok": True, "delta": 0}
    await db.balance_moves.insert_one({"id": str(uuid.uuid4()), "ref": f"adjust-{uuid.uuid4()}",
        "account": body.account, "direction": "in" if delta > 0 else "out", "amount": abs(delta),
        "date": today_str(), "category": "Penyesuaian Saldo", "description": body.note or "",
        "created_at": now_iso()})
    return {"ok": True, "delta": delta}

@api.post("/finance/setor-tunai")
async def setor_tunai(body: SetorTunaiBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if not await balance_activated():
        raise HTTPException(status_code=400, detail="Aktifkan pelacakan saldo terlebih dahulu")
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    ref = f"setor-{uuid.uuid4()}"
    d = body.date or today_str()
    await db.balance_moves.insert_one({"id": str(uuid.uuid4()), "ref": ref, "account": "cash",
        "direction": "out", "amount": float(body.amount), "date": d, "category": "Setor Tunai",
        "description": body.note or "", "created_at": now_iso()})
    await db.balance_moves.insert_one({"id": str(uuid.uuid4()), "ref": ref, "account": "bank",
        "direction": "in", "amount": float(body.amount), "date": d, "category": "Setor Tunai",
        "description": body.note or "", "created_at": now_iso()})
    return {"ok": True}

@api.get("/finance/balance-moves")
async def list_balance_moves(limit: int = 50, user: dict = Depends(get_current_user)):
    require_owner(user)
    return await db.balance_moves.find({}, {"_id": 0}).sort("created_at", -1).to_list(limit)

@api.get("/finance/setor-tunai")
async def list_setor_tunai(user: dict = Depends(get_current_user)):
    require_owner(user)
    moves = await db.balance_moves.find({"category": "Setor Tunai"}, {"_id": 0}).sort("created_at", -1).to_list(4000)
    grouped = {}
    for m in moves:
        if m["ref"] not in grouped:
            grouped[m["ref"]] = {"id": m["ref"], "date": m.get("date"), "amount": m.get("amount"),
                                 "note": m.get("description", ""), "created_at": m.get("created_at")}
    return list(grouped.values())

@api.put("/finance/setor-tunai/{ref}")
async def edit_setor_tunai(ref: str, body: SetorTunaiBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    if not await db.balance_moves.count_documents({"ref": ref, "category": "Setor Tunai"}):
        raise HTTPException(status_code=404, detail="Setor tunai tidak ditemukan")
    d = body.date or today_str()
    await clear_balance_moves(ref)
    await db.balance_moves.insert_one({"id": str(uuid.uuid4()), "ref": ref, "account": "cash",
        "direction": "out", "amount": float(body.amount), "date": d, "category": "Setor Tunai",
        "description": body.note or "", "created_at": now_iso()})
    await db.balance_moves.insert_one({"id": str(uuid.uuid4()), "ref": ref, "account": "bank",
        "direction": "in", "amount": float(body.amount), "date": d, "category": "Setor Tunai",
        "description": body.note or "", "created_at": now_iso()})
    return {"ok": True}

@api.delete("/finance/setor-tunai/{ref}")
async def delete_setor_tunai(ref: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    await clear_balance_moves(ref)
    return {"ok": True}

@api.get("/finance/manual-moves")
async def list_manual_moves(month: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    q = {"category": {"$in": ["Uang Masuk Manual", "Uang Keluar Manual"]}}
    if month:
        q["date"] = {"$regex": f"^{month}"}
    return await db.balance_moves.find(q, {"_id": 0}).sort("created_at", -1).to_list(4000)

@api.post("/finance/manual-moves")
async def create_manual_move(body: ManualMoveBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    if body.account not in ("cash", "bank"):
        raise HTTPException(status_code=400, detail="Akun tidak valid")
    if body.direction not in ("in", "out"):
        raise HTTPException(status_code=400, detail="Tipe tidak valid")
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    if not await balance_activated():
        raise HTTPException(status_code=400, detail="Aktifkan pelacakan saldo terlebih dahulu")
    ref = f"manual-{uuid.uuid4()}"
    cat = "Uang Masuk Manual" if body.direction == "in" else "Uang Keluar Manual"
    d = body.date or today_str()
    await db.balance_moves.insert_one({"id": str(uuid.uuid4()), "ref": ref, "account": body.account,
        "direction": body.direction, "amount": float(body.amount), "date": d, "category": cat,
        "description": body.description or "", "created_at": now_iso()})
    return {"ok": True, "ref": ref}

@api.put("/finance/manual-moves/{ref}")
async def update_manual_move(ref: str, body: ManualMoveBody, user: dict = Depends(get_current_user)):
    require_owner(user)
    m = await db.balance_moves.find_one({"ref": ref})
    if not m:
        raise HTTPException(status_code=404, detail="Catatan tidak ditemukan")
    if body.account not in ("cash", "bank") or body.direction not in ("in", "out"):
        raise HTTPException(status_code=400, detail="Data tidak valid")
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Nominal harus lebih dari 0")
    cat = "Uang Masuk Manual" if body.direction == "in" else "Uang Keluar Manual"
    await db.balance_moves.update_one({"ref": ref}, {"$set": {"account": body.account, "direction": body.direction,
        "amount": float(body.amount), "date": body.date or m.get("date"), "category": cat, "description": body.description or ""}})
    return {"ok": True}

@api.delete("/finance/manual-moves/{ref}")
async def delete_manual_move(ref: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    await clear_balance_moves(ref)
    return {"ok": True}

@api.get("/finance/mutasi")
async def balance_mutasi(account: Optional[str] = None, start: Optional[str] = None, end: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_owner(user)
    s = await db.settings.find_one({"key": "balance"}) or {}
    cash_open = float(s.get("cash_opening", 0.0))
    bank_open = float(s.get("bank_opening", 0.0))
    moves = await db.balance_moves.find({}, {"_id": 0}).to_list(100000)
    moves.sort(key=lambda m: (m.get("date") or "", m.get("created_at") or ""))
    run = {"cash": cash_open, "bank": bank_open}
    for m in moves:
        acct = m.get("account")
        delta = m.get("amount", 0) if m.get("direction") == "in" else -m.get("amount", 0)
        run[acct] = run.get(acct, 0) + delta
        m["balance_after"] = run[acct]
    out = moves
    if account in ("cash", "bank"):
        out = [m for m in out if m.get("account") == account]
    if start:
        out = [m for m in out if (m.get("date") or "") >= start]
    if end:
        out = [m for m in out if (m.get("date") or "") <= end]
    out.sort(key=lambda m: (m.get("date") or "", m.get("created_at") or ""), reverse=True)
    return {"moves": out, "cash_opening": cash_open, "bank_opening": bank_open,
            "activated": bool(s.get("activated"))}

# ---------------- Perbaikan Data (Owner) ----------------
class RecomputeBody(BaseModel):
    reread_opening: bool = False

async def _recompute_closing(c: dict, reread_opening: bool):
    """Baca ulang Restok (dan opsional Stok Awal) dari data untuk window closing ini; hitung ulang sold & total."""
    opening_map, _, restocked, _ = await closing_basis(c["branch_id"], c["created_at"])
    items, diffs, before = [], [], {}
    total_sold, omzet_system, total_hpp = 0, 0.0, 0.0
    for it in c["items"]:
        it = dict(it)
        pid = it["product_id"]
        before[pid] = {"opening": it.get("opening", 0), "restocked": it.get("restocked", 0) or 0, "sold": it.get("sold", 0)}
        if reread_opening:
            it["opening"] = opening_map.get(pid, 0)
        it["restocked"] = restocked.get(pid, 0)
        it["sold"] = it.get("opening", 0) + it.get("refilled", 0) + it["restocked"] - (it.get("transferred_out", 0) or 0) - it.get("closing", 0)
        it["omzet"] = it["sold"] * (it.get("price", 0) or 0)
        it["hpp"] = it["sold"] * (it.get("cost", 0) or 0)
        it["gross_profit"] = it["omzet"] - it["hpp"]
        it["discrepancy"] = it["sold"] < 0
        it["discrepancy_qty"] = abs(it["sold"]) if it["sold"] < 0 else 0
        b = before[pid]
        if b["opening"] != it.get("opening", 0) or b["restocked"] != it["restocked"] or b["sold"] != it["sold"]:
            diffs.append({"product_id": pid, "name": it.get("name"), "opening_before": b["opening"], "opening_after": it.get("opening", 0),
                          "restocked_before": b["restocked"], "restocked_after": it["restocked"], "sold_before": b["sold"], "sold_after": it["sold"]})
        total_sold += it["sold"]; omzet_system += it["omzet"]; total_hpp += it["hpp"]
        items.append(it)
    cash, qris = c.get("total_cash", 0) or 0, c.get("total_qris", 0) or 0
    disc, ops = c.get("discount", 0) or 0, c.get("operational_cost", 0) or 0
    omzet_real = cash + qris + disc + ops
    gross = cash + qris - total_hpp
    upd = {"items": items, "total_sold": total_sold, "total_omzet": omzet_real, "total_omzet_system": omzet_system,
           "total_hpp": total_hpp, "total_gross_profit": gross, "profit": gross, "net_profit": gross - disc - ops,
           "selisih": omzet_real - omzet_system, "discrepancy_items": sum(1 for i in items if i.get("discrepancy"))}
    keys = ("total_sold", "total_omzet", "total_omzet_system", "total_hpp", "total_gross_profit", "net_profit", "selisih")
    totals = {k: {"before": c.get(k, 0) or 0, "after": upd[k]} for k in keys}
    return upd, diffs, totals, before

@api.post("/admin/closings/{cid}/recompute")
async def recompute_closing(cid: str, body: RecomputeBody, apply: bool = False, user: dict = Depends(get_current_user)):
    require_owner(user)
    c = await db.closings.find_one({"id": cid})
    if not c:
        raise HTTPException(status_code=404, detail="Closing tidak ditemukan")
    if c.get("synthetic"):
        raise HTTPException(status_code=400, detail="Closing Set Stok Awal tidak bisa dihitung ulang")
    upd, diffs, totals, before = await _recompute_closing(c, body.reread_opening)
    if apply:
        log = {"at": now_iso(), "by": user["name"], "reread_opening": body.reread_opening, "before": before,
               "totals_before": {k: v["before"] for k, v in totals.items()}}
        await db.closings.update_one({"id": cid}, {"$set": {**upd, "recomputed_by": user["name"], "recomputed_at": log["at"]}, "$push": {"recompute_history": log}})
    return {"applied": apply, "closing": {"id": cid, "branch_name": c.get("branch_name"), "date": c.get("date"), "created_by": c.get("created_by"), "created_at": c.get("created_at")},
            "diffs": diffs, "totals": totals}

async def _find_restock(rid: str):
    if len(rid) < 6:
        raise HTTPException(status_code=400, detail="ID restok minimal 6 karakter")
    rows = await db.restocks.find({"id": {"$regex": f"^{re.escape(rid)}"}}).to_list(5)
    if not rows:
        raise HTTPException(status_code=404, detail="Restok tidak ditemukan")
    if len(rows) > 1:
        raise HTTPException(status_code=400, detail="ID restok cocok dengan lebih dari 1 data, tulis ID lebih lengkap")
    return rows[0]

@api.post("/admin/restocks/{rid}/reconcile")
async def reconcile_restock(rid: str, apply: bool = False, user: dict = Depends(get_current_user)):
    """Kembalikan stok cabang yang terpotong karena koreksi restok setelah closing tersimpan."""
    require_owner(user)
    r = await _find_restock(rid)
    if r.get("reconciled_at"):
        raise HTTPException(status_code=400, detail=f"Restok ini sudah direkonsiliasi pada {r['reconciled_at'][:16].replace('T', ' ')} UTC oleh {r.get('reconciled_by')}")
    if r.get("status") != "completed" or not r.get("completed_at") or not r.get("corrected_at"):
        raise HTTPException(status_code=400, detail="Restok ini belum completed atau belum pernah dikoreksi")
    c = await db.closings.find_one({"branch_id": r["branch_id"], "created_at": {"$gte": r["completed_at"]}}, sort=[("created_at", 1)])
    if not c or c["created_at"] >= r["corrected_at"]:
        raise HTTPException(status_code=400, detail="Koreksi restok ini tidak terjadi setelah closing tersimpan, tidak perlu rekonsiliasi")
    hist = c.get("recompute_history") or []
    old_rst = {pid: v.get("restocked", 0) for pid, v in hist[0]["before"].items()} if hist else {it["product_id"]: it.get("restocked", 0) or 0 for it in c["items"]}
    _, _, fresh, _ = await closing_basis(r["branch_id"], c["created_at"])
    reclosed = set()
    async for lc in db.closings.find({"branch_id": r["branch_id"], "created_at": {"$gt": r["corrected_at"]}}):
        for it in lc.get("items", []):
            reclosed.add(it["product_id"])
    stock = {s["product_id"]: s.get("qty", 0) for s in await db.branch_stock.find({"branch_id": r["branch_id"]}).to_list(5000)}
    rows = []
    for it in r["items"]:
        pid = it["product_id"]
        delta = old_rst.get(pid, 0) - fresh.get(pid, 0)
        skip = pid in reclosed
        rows.append({"product_id": pid, "name": it.get("name"), "restocked_in_closing": old_rst.get(pid, 0), "restocked_now": fresh.get(pid, 0),
                     "delta": delta, "stock_before": stock.get(pid, 0), "stock_after": stock.get(pid, 0) + (0 if skip else delta), "skipped_reclosed": skip})
    if apply:
        claim = await db.restocks.update_one({"id": r["id"], "reconciled_at": {"$exists": False}}, {"$set": {"reconciled_at": now_iso(), "reconciled_by": user["name"], "reconcile_log": rows}})
        if claim.modified_count == 0:
            raise HTTPException(status_code=409, detail="Restok ini sudah direkonsiliasi. Muat ulang halaman.")
        for row in rows:
            if not row["skipped_reclosed"] and row["delta"]:
                await adjust_branch(r["branch_id"], row["product_id"], row["delta"])
    return {"applied": apply, "restock": {"id": r["id"], "branch_name": r.get("branch_name"), "completed_at": r.get("completed_at"), "corrected_at": r.get("corrected_at")},
            "closing": {"id": c["id"], "date": c.get("date"), "created_by": c.get("created_by"), "created_at": c.get("created_at")}, "rows": rows}

async def _archive_closing(c: dict, user: dict, reason: str):
    c.pop("_id", None)
    moves = await db.balance_moves.find({"ref": c["id"]}, {"_id": 0}).to_list(2000)
    await db.closings_archive.insert_one({**c, "archived_at": now_iso(), "archived_by": user["name"],
                                          "archive_reason": reason, "archived_balance_moves": moves})
    await db.closings.delete_one({"id": c["id"]})
    await clear_balance_moves(c["id"])

@api.post("/admin/cleanup-duplicate-closings")
async def cleanup_duplicate_closings(user: dict = Depends(get_current_user)):
    require_owner(user)
    docs = await db.closings.find({}).to_list(100000)
    groups = {}
    for c in docs:
        if c.get("synthetic"):
            continue
        groups.setdefault((c.get("branch_id"), c.get("date"), c.get("created_by_id") or c.get("created_by")), []).append(c)
    archived = 0
    for arr in groups.values():
        if len(arr) <= 1:
            continue
        arr.sort(key=lambda c: (c.get("edited_at") or c.get("created_at") or ""), reverse=True)
        for c in arr[1:]:
            await _archive_closing(c, user, "Duplikat (cabang+tanggal+akun sama)")
            archived += 1
    return {"ok": True, "removed": archived, "archived": archived}

@api.get("/admin/archived-closings")
async def list_archived_closings(user: dict = Depends(get_current_user)):
    require_owner(user)
    return await db.closings_archive.find({}, {"_id": 0, "archived_balance_moves": 0}).sort("archived_at", -1).to_list(2000)

@api.post("/admin/archived-closings/{aid}/restore")
async def restore_archived_closing(aid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    a = await db.closings_archive.find_one({"id": aid})
    if not a:
        raise HTTPException(status_code=404, detail="Arsip closing tidak ditemukan")
    if await db.closings.find_one({"id": aid}):
        raise HTTPException(status_code=400, detail="Closing dengan id ini sudah aktif")
    a.pop("_id", None)
    moves = a.pop("archived_balance_moves", []) or []
    a.pop("archived_at", None); a.pop("archived_by", None); a.pop("archive_reason", None)
    await db.closings.insert_one(a)
    for m in moves:
        m.pop("_id", None)
        await db.balance_moves.insert_one(m)
    await db.closings_archive.delete_one({"id": aid})
    return {"ok": True}

@api.delete("/admin/archived-closings/{aid}")
async def delete_archived_closing(aid: str, user: dict = Depends(get_current_user)):
    require_owner(user)
    await db.closings_archive.delete_one({"id": aid})
    return {"ok": True}

@api.post("/admin/reset-data")
async def reset_data(user: dict = Depends(get_current_user)):
    require_owner(user)
    for coll in ("closings", "closings_archive", "refills", "restocks", "direct_sales", "inbounds", "opex", "branch_stock", "warehouse_stock", "purchases", "purchase_orders", "cash_in", "opname_logs", "balance_moves"):
        await db[coll].delete_many({})
    await db.settings.update_one({"key": "finance"}, {"$set": {"opening_balance": 0.0}}, upsert=True)
    await db.settings.update_one({"key": "balance"}, {"$set": {"activated": False, "cash_opening": 0.0, "bank_opening": 0.0}}, upsert=True)
    return {"ok": True}


# ---------------- Seed ----------------
CATALOG = [
    ("Air Mineral 600ml", "Minuman", 3000), ("Air Mineral 1500ml", "Minuman", 6000),
    ("Teh Celup", "Minuman", 500), ("Kopi Sachet - Original", "Minuman", 1500),
    ("Kopi Sachet - Cappuccino", "Minuman", 2000), ("Kopi Sachet - Mocha", "Minuman", 2000),
    ("Susu Kental Manis", "Minuman", 3000),
    ("Indomie Goreng", "Makanan", 3500), ("Indomie Kuah Ayam", "Makanan", 3000),
    ("Mie Ayam Instan", "Makanan", 3000), ("Sarden Kaleng", "Makanan", 12000),
    ("Roti Tawar", "Makanan", 15000), ("Kecap Manis 275ml", "Makanan", 12000),
    ("Biskuit Coklat", "Snack", 5000), ("Cokelat Batang", "Snack", 8000),
    ("Snack Kentang - Original", "Snack", 10000), ("Snack Kentang - BBQ", "Snack", 10000),
    ("Snack Kentang - Pedas", "Snack", 10000), ("Kacang Atom", "Snack", 6000), ("Permen Mint", "Snack", 1000),
    ("Beras Premium 5kg", "Sembako", 65000), ("Gula Pasir 1kg", "Sembako", 15000),
    ("Minyak Goreng 2L", "Sembako", 35000), ("Tepung Terigu 1kg", "Sembako", 12000),
    ("Buku Tulis 38 Lembar", "ATK", 4000), ("Pensil 2B", "ATK", 2500), ("Pulpen Hitam", "ATK", 3000),
    ("Isolasi Bening", "ATK", 5000), ("Lem Kertas", "ATK", 6000), ("Gunting Sedang", "ATK", 12000),
    ("Deterjen Bubuk 800g", "Rumah Tangga", 18000), ("Sabun Mandi Batang", "Rumah Tangga", 4000),
    ("Sampo Sachet", "Rumah Tangga", 1000), ("Pasta Gigi 190g", "Rumah Tangga", 15000),
    ("Sikat Gigi", "Rumah Tangga", 8000), ("Tisu Wajah", "Rumah Tangga", 12000),
    ("Baterai AA", "Rumah Tangga", 10000), ("Masker Kain", "Rumah Tangga", 5000),
]

async def seed():
    await db.users.create_index("email", unique=True)
    # Partial unique index: cegah closing operasional ganda per (cabang, tanggal, user)
    await db.closings.update_many({"synthetic": {"$exists": False}}, {"$set": {"synthetic": False}})
    # one-time: hapus closing operasional duplikat (branch_id+date+created_by_id), simpan created_at terkecil
    if not await db.settings.find_one({"key": "closing_dedupe_v1"}):
        groups = {}
        async for c in db.closings.find({"synthetic": False}):
            key = (c.get("branch_id"), c.get("date"), c.get("created_by_id"))
            groups.setdefault(key, []).append(c)
        removed = 0
        for docs in groups.values():
            if len(docs) <= 1:
                continue
            docs.sort(key=lambda d: (d.get("created_at") or ""))
            for extra in docs[1:]:
                await db.balance_moves.delete_many({"ref": extra.get("id")})
                await db.closings.delete_one({"_id": extra["_id"]})
                removed += 1
        if removed:
            logging.warning(f"Dedupe closing: {removed} dokumen duplikat dihapus beserta balance_move terkait")
        await db.settings.update_one({"key": "closing_dedupe_v1"}, {"$set": {"value": True, "at": now_iso()}}, upsert=True)
    try:
        await db.closings.create_index(
            [("branch_id", 1), ("date", 1), ("created_by_id", 1)],
            unique=True,
            partialFilterExpression={"synthetic": False},
            name="uniq_branch_date_user",
        )
    except Exception as e:
        logging.warning(f"Lewati pembuatan unique index closings (kemungkinan ada duplikat lama): {e}")
    if await db.branches.count_documents({}) == 0:
        for i in range(1, 6):
            await db.branches.insert_one({"id": f"branch-{i}", "name": f"Cabang {i}", "code": f"CB{i}"})
    sample = await db.products.find_one({})
    if sample is None or "cost_price" not in sample:
        await db.products.delete_many({})
        for name, cat, price in CATALOG:
            await db.products.insert_one({"id": str(uuid.uuid4()), "name": name, "category": cat, "sku_code": "", "unit": "pcs", "price": price, "cost_price": int(price * 0.7), "min_stock": 5, "active": True, "created_at": now_iso()})
    # users
    async def ensure_user(email, pw, name, role, branch_id=None, branch_name=None):
        existing = await db.users.find_one({"email": email})
        if not existing:
            await db.users.insert_one({"email": email, "password_hash": hash_password(pw), "name": name, "role": role, "branch_id": branch_id, "branch_name": branch_name, "created_at": now_iso()})
        else:
            update = {"name": name, "role": role, "branch_id": branch_id, "branch_name": branch_name}
            if not verify_password(pw, existing["password_hash"]):
                update["password_hash"] = hash_password(pw)
            await db.users.update_one({"email": email}, {"$set": update})

    await ensure_user(os.environ["ADMIN_EMAIL"].lower(), os.environ["ADMIN_PASSWORD"], "Owner", "owner")

    # One-time purge of legacy dummy accounts. These are NEVER recreated on republish.
    dummy_emails = ["gudang@gagahjaya.com"] + [f"cabang{i}@gagahjaya.com" for i in range(1, 6)]
    if not await db.settings.find_one({"key": "dummy_users_purged"}):
        await db.users.delete_many({"email": {"$in": dummy_emails}})
        await db.settings.update_one({"key": "dummy_users_purged"}, {"$set": {"value": True, "at": now_iso()}}, upsert=True)

    # migrate legacy OPEX to period allocation: start_date = tanggal input, end_date = akhir bulan
    async for o in db.opex.find({"start_date": {"$exists": False}}):
        sd = o.get("date") or today_str()
        await db.opex.update_one({"_id": o["_id"]}, {"$set": {"start_date": sd, "end_date": end_of_month(sd)}})
    # migrate legacy OPEX target: default Head Office
    await db.opex.update_many({"target": {"$exists": False}}, {"$set": {"target": "head_office", "target_name": "Head Office"}})

    # one-time: recompute closings to Omzet Real / Gross Profit baru (CASH+QRIS based)
    if not await db.settings.find_one({"key": "omzet_real_v1"}):
        for coll in (db.closings, db.closings_archive):
            async for c in coll.find({}):
                if c.get("synthetic"):
                    continue
                items = c.get("items", [])
                omzet_system = sum((it.get("sold", 0) or 0) * (it.get("price", 0) or 0) for it in items)
                total_hpp = c.get("total_hpp")
                if total_hpp is None:
                    total_hpp = sum((it.get("sold", 0) or 0) * (it.get("cost", 0) or 0) for it in items)
                cash = c.get("total_cash", 0) or 0
                qris = c.get("total_qris", 0) or 0
                disc = c.get("discount", 0) or 0
                ops = c.get("operational_cost", 0) or 0
                omzet_real = cash + qris + disc + ops
                gross_profit = cash + qris - total_hpp
                net_profit = gross_profit - disc - ops
                selisih = omzet_real - omzet_system
                await coll.update_one({"_id": c["_id"]}, {"$set": {
                    "total_omzet": omzet_real, "total_omzet_system": omzet_system,
                    "total_hpp": total_hpp, "total_gross_profit": gross_profit,
                    "profit": gross_profit, "net_profit": net_profit, "selisih": selisih}})
        await db.settings.update_one({"key": "omzet_real_v1"}, {"$set": {"value": True, "at": now_iso()}}, upsert=True)

    # backfill payment id + kind for legacy PO payments so they can be edited/deleted.
    # Only assign ids when it stays SAFE for balance integrity:
    #  - no legacy balance moves under ref=po.id (nothing to re-point), or
    #  - move count matches payment count (re-point each move to its own per-payment ref).
    async for po in db.purchase_orders.find({"payments": {"$exists": True, "$ne": []}}):
        payments = po.get("payments", [])
        if all(p.get("id") for p in payments):
            continue
        legacy_moves = await db.balance_moves.find({"ref": po["id"]}).sort("created_at", 1).to_list(1000)
        if len(legacy_moves) == 0 or len(legacy_moves) == len(payments):
            for idx, p in enumerate(payments):
                if not p.get("id"):
                    p["id"] = str(uuid.uuid4())
                if not p.get("kind"):
                    p["kind"] = "DP PO" if idx == 0 else "Pelunasan PO"
            if len(legacy_moves) == len(payments):
                for mv, p in zip(legacy_moves, payments):
                    await db.balance_moves.update_one({"id": mv["id"]}, {"$set": {"ref": f"po-pay-{p['id']}", "category": p.get("kind", "Pembayaran PO")}})
            await db.purchase_orders.update_one({"id": po["id"]}, {"$set": {"payments": payments}})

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
