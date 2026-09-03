"""Iteration 24 — Bug #4: Form 'Perlu Adjust' harus menampilkan received_qty (bukan shipped_qty).

Backend guarantee yang diuji:
  1. Admin siapkan restok dengan shipped_qty berbeda per item (5, 8, 8).
  2. Staff dispute dengan received_qty berbeda dari shipped (5, 5, 5) + note.
  3. GET /api/restocks/{id} MENYIMPAN received_qty per item persis input staff
     (5, 5, 5) — deterministik, dipanggil beberapa kali harus SAMA.
  4. Reship (PUT /ship) mengembalikan status 'prepared' dan meng-update shipped_qty.

Isolasi penuh: cabang + staff + produk sintetis. Cleanup teardown.
"""
import os
import uuid
import pytest
import requests
from pymongo import MongoClient


def _read_frontend_env():
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    return line.split("=", 1)[1].strip().strip('"')
    except Exception:
        pass
    return None


BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or _read_frontend_env() or "").rstrip("/")
assert BASE_URL, "REACT_APP_BACKEND_URL must be configured"
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

OWNER = ("gagahjayacorp@gmail.com", "gudang123")
GUDANG = ("gudang@gagahjaya.com", "gudang123")


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, f"Login gagal {email}: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def mongo():
    return MongoClient(MONGO_URL)[DB_NAME]


@pytest.fixture(scope="module")
def ctx(mongo):
    owner = _login(*OWNER)
    gudang = _login(*GUDANG)
    tag = uuid.uuid4().hex[:8]

    r = owner.post(f"{BASE_URL}/api/branches", json={"name": f"TEST_BR_{tag}", "code": f"T{tag[:4]}"}, timeout=30)
    assert r.status_code == 200, r.text
    branch = r.json()

    email = f"test_staff_{tag}@test.local"
    password = "testpass1"
    r = owner.post(f"{BASE_URL}/api/users", json={
        "email": email, "password": password, "name": f"TEST Staff {tag}",
        "role": "branch_staff", "branch_id": branch["id"],
    }, timeout=30)
    assert r.status_code == 200, r.text
    user_id = r.json()["id"]
    staff = _login(email, password)

    products = []
    for name in ["A", "B", "C"]:
        r = gudang.post(f"{BASE_URL}/api/products", json={
            "name": f"TEST_{name}_{tag}", "sku_code": f"TEST_{name}_{tag}", "category": "TEST",
            "unit": "pcs", "price": 10000, "cost_price": 5000, "min_stock": 0, "active": True,
        }, timeout=30)
        assert r.status_code == 200, r.text
        products.append(r.json())

    # seed warehouse stock
    r = gudang.post(f"{BASE_URL}/api/inbounds", json={
        "supplier": f"TEST_SUP_{tag}", "note": "iter24 seed",
        "items": [{"product_id": p["id"], "qty": 5} for p in products],  # 50 pcs each
    }, timeout=30)
    assert r.status_code == 200, r.text

    yield {"owner": owner, "gudang": gudang, "staff": staff,
           "branch_id": branch["id"], "products": products,
           "email": email, "user_id": user_id}

    # Cleanup
    try:
        pids = [p["id"] for p in products]
        mongo.restocks.delete_many({"branch_id": branch["id"]})
        mongo.closings.delete_many({"branch_id": branch["id"]})
        mongo.refills.delete_many({"branch_id": branch["id"]})
        mongo.branch_stock.delete_many({"branch_id": branch["id"]})
        mongo.inbounds.delete_many({"items.product_id": {"$in": pids}})
        mongo.warehouse_stock.delete_many({"product_id": {"$in": pids}})
        mongo.products.delete_many({"id": {"$in": pids}})
        mongo.branches.delete_many({"id": branch["id"]})
        mongo.users.delete_one({"email": email})
    except Exception as e:
        print(f"cleanup err: {e}")


def test_dispute_persists_received_qty_per_item_deterministic(ctx):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    pA, pB, pC = ctx["products"]

    # 1) Prepare with shipped 5/8/8
    r = gudang.post(f"{BASE_URL}/api/restocks", json={
        "branch_id": branch_id, "note": "iter24 dispute",
        "items": [
            {"product_id": pA["id"], "shipped_qty": 5},
            {"product_id": pB["id"], "shipped_qty": 8},
            {"product_id": pC["id"], "shipped_qty": 8},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]

    # 2) Staff dispute with received 5/5/5
    r = staff.put(f"{BASE_URL}/api/restocks/{rid}/receive", json={
        "action": "dispute", "note": "B dan C kurang 3",
        "items": [
            {"product_id": pA["id"], "received_qty": 5},
            {"product_id": pB["id"], "received_qty": 5},
            {"product_id": pC["id"], "received_qty": 5},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["status"] == "disputed"

    # 3) GET restock 5 times — deterministik received_qty
    for i in range(5):
        r = gudang.get(f"{BASE_URL}/api/restocks/{rid}", timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["status"] == "disputed", f"iter {i}: status berubah"
        by_pid = {it["product_id"]: it for it in d["items"]}
        assert by_pid[pA["id"]]["received_qty"] == 5, f"iter {i} A"
        assert by_pid[pA["id"]]["shipped_qty"] == 5
        assert by_pid[pB["id"]]["received_qty"] == 5, f"iter {i} B received harus 5, got {by_pid[pB['id']]['received_qty']}"
        assert by_pid[pB["id"]]["shipped_qty"] == 8
        assert by_pid[pC["id"]]["received_qty"] == 5, f"iter {i} C received harus 5, got {by_pid[pC['id']]['received_qty']}"
        assert by_pid[pC["id"]]["shipped_qty"] == 8

    # 4) Reship dengan qty berbeda → prepared, shipped_qty terupdate
    r = gudang.put(f"{BASE_URL}/api/restocks/{rid}/ship", json={
        "note": "kirim ulang",
        "items": [
            {"product_id": pA["id"], "shipped_qty": 5},
            {"product_id": pB["id"], "shipped_qty": 5},
            {"product_id": pC["id"], "shipped_qty": 6},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["status"] == "prepared"
    by_pid = {it["product_id"]: it for it in doc["items"]}
    assert by_pid[pA["id"]]["shipped_qty"] == 5
    assert by_pid[pB["id"]]["shipped_qty"] == 5
    assert by_pid[pC["id"]]["shipped_qty"] == 6
    # NB: backend restock reship tidak reset received_qty, tapi frontend sudah
    # status-aware (prepared → shipped_qty), jadi tidak masalah untuk bug ini.
