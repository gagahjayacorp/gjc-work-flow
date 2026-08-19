"""Iteration 19 backend tests — Two-phase restock (prepare → confirm) + closing guard.

Skenario yang diuji:
  1. Siapkan restok (Admin Gudang) → status 'prepared', TIDAK mengubah stok gudang/cabang.
  2. Konfirmasi terima (Staff Cabang) → status 'completed', completed_date=today,
     stok gudang -= received_qty, stok cabang += received_qty (pakai received_qty
     bukan shipped_qty).
  3. GUARD: Jika cabang sudah punya closing di tanggal today, konfirmasi HARUS
     diblokir HTTP 400 pesan 'sudah membuat closing untuk hari ini'; stok TIDAK
     boleh berubah.
  4. Dispute → Reship (kembali 'prepared') → Confirm.
  5. Regresi: closing setelah confirm menghitung item.restocked = received_qty
     dan opening = current - refilled - restocked (bukan double count).

Isolasi: seluruh test membuat cabang, staff, dan produk sintetis SENDIRI supaya
data produksi tidak terganggu. Semua data dibersihkan di teardown.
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


def _today():
    from datetime import date
    return date.today().isoformat()


@pytest.fixture(scope="module")
def mongo():
    return MongoClient(MONGO_URL)[DB_NAME]


@pytest.fixture(scope="module")
def owner():
    return _login(*OWNER)


@pytest.fixture(scope="module")
def gudang():
    return _login(*GUDANG)


@pytest.fixture(scope="module")
def ctx(owner, gudang, mongo):
    """Bangun cabang, staff, dan produk sintetis; isi stok gudang via inbound."""
    tag = uuid.uuid4().hex[:8]
    created = {"branch_id": None, "user_id": None, "products": [], "restocks": [], "tag": tag}

    # 1) Buat cabang test
    r = owner.post(f"{BASE_URL}/api/branches", json={"name": f"TEST_BR_{tag}", "code": f"T{tag[:4]}"}, timeout=30)
    assert r.status_code == 200, f"Create branch: {r.status_code} {r.text}"
    branch = r.json()
    created["branch_id"] = branch["id"]

    # 2) Buat staff cabang
    email = f"test_staff_{tag}@test.local"
    password = "testpass1"
    r = owner.post(f"{BASE_URL}/api/users", json={
        "email": email, "password": password, "name": f"TEST Staff {tag}",
        "role": "branch_staff", "branch_id": branch["id"],
    }, timeout=30)
    assert r.status_code == 200, f"Create user: {r.status_code} {r.text}"
    created["user_id"] = r.json()["id"]

    staff = _login(email, password)

    # 3) Buat 2 produk sintetis
    for name, price, cost in [("TEST_A", 10000, 6000), ("TEST_B", 20000, 12000)]:
        r = gudang.post(f"{BASE_URL}/api/products", json={
            "name": f"{name}_{tag}", "sku_code": f"{name}_{tag}", "category": "TEST",
            "unit": "pcs", "price": price, "cost_price": cost, "min_stock": 0, "active": True,
        }, timeout=30)
        assert r.status_code == 200, f"Create product: {r.status_code} {r.text}"
        created["products"].append(r.json())

    # 4) Isi stok gudang via inbound (qty*SLOP_PER=10 pcs)
    # Kita butuh setidaknya 20 pcs per produk → 2 slop.
    r = gudang.post(f"{BASE_URL}/api/inbounds", json={
        "supplier": f"TEST_SUP_{tag}", "note": "iter19 seed",
        "items": [{"product_id": p["id"], "qty": 3} for p in created["products"]],  # 30 pcs each
    }, timeout=30)
    assert r.status_code == 200, f"Inbound: {r.status_code} {r.text}"

    yield {
        "owner": owner,
        "gudang": gudang,
        "staff": staff,
        "branch_id": branch["id"],
        "products": created["products"],
        "email": email,
        "created": created,
    }

    # ---------------- Cleanup ----------------
    try:
        mongo.restocks.delete_many({"branch_id": branch["id"]})
        mongo.closings.delete_many({"branch_id": branch["id"]})
        mongo.refills.delete_many({"branch_id": branch["id"]})
        mongo.branch_stock.delete_many({"branch_id": branch["id"]})
        # inbounds hanya untuk produk test
        pids = [p["id"] for p in created["products"]]
        mongo.inbounds.delete_many({"items.product_id": {"$in": pids}})
        mongo.warehouse_stock.delete_many({"product_id": {"$in": pids}})
        mongo.products.delete_many({"id": {"$in": pids}})
        mongo.branches.delete_many({"id": branch["id"]})
        from bson import ObjectId
        try:
            mongo.users.delete_one({"_id": ObjectId(created["user_id"])})
        except Exception:
            mongo.users.delete_one({"email": created["email"] if "email" in created else email})
    except Exception as e:
        print(f"Cleanup error: {e}")


def _warehouse_qty(gudang_session, product_id):
    r = gudang_session.get(f"{BASE_URL}/api/warehouse/stock", timeout=30)
    assert r.status_code == 200
    for row in r.json():
        if row["product_id"] == product_id:
            return row["qty"]
    return 0


def _branch_qty(session, branch_id, product_id):
    r = session.get(f"{BASE_URL}/api/branch-stock/{branch_id}", timeout=30)
    assert r.status_code == 200, r.text
    for row in r.json():
        if row["product_id"] == product_id:
            return row["qty"]
    return 0


# =============================================================
# TAHAP 1 — siapkan restok tidak mengubah stok
# =============================================================
def test_phase1_prepare_does_not_move_stock(ctx):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    p_a, p_b = ctx["products"]

    wh_a_before = _warehouse_qty(gudang, p_a["id"])
    wh_b_before = _warehouse_qty(gudang, p_b["id"])
    br_a_before = _branch_qty(staff, branch_id, p_a["id"])
    br_b_before = _branch_qty(staff, branch_id, p_b["id"])

    assert wh_a_before >= 20 and wh_b_before >= 20, "seed inbound harus mengisi stok gudang"
    assert br_a_before == 0 and br_b_before == 0, "branch harus mulai kosong"

    r = gudang.post(f"{BASE_URL}/api/restocks", json={
        "branch_id": branch_id, "note": "iter19 prepare",
        "items": [
            {"product_id": p_a["id"], "shipped_qty": 5},
            {"product_id": p_b["id"], "shipped_qty": 3},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    doc = r.json()
    ctx["_rid_phase1"] = doc["id"]

    assert doc["status"] == "prepared", f"status harus 'prepared', got {doc['status']}"
    assert doc.get("prepared_date") == _today()
    assert doc["history"][0]["status"] == "prepared"
    assert doc["branch_id"] == branch_id

    # Stok gudang & cabang TIDAK berubah
    assert _warehouse_qty(gudang, p_a["id"]) == wh_a_before
    assert _warehouse_qty(gudang, p_b["id"]) == wh_b_before
    assert _branch_qty(staff, branch_id, p_a["id"]) == br_a_before
    assert _branch_qty(staff, branch_id, p_b["id"]) == br_b_before


# =============================================================
# TAHAP 2 — konfirmasi terima memindahkan stok (received_qty)
# =============================================================
def test_phase2_confirm_moves_stock_using_received_qty(ctx):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    p_a, p_b = ctx["products"]
    rid = ctx["_rid_phase1"]

    wh_a_before = _warehouse_qty(gudang, p_a["id"])
    wh_b_before = _warehouse_qty(gudang, p_b["id"])
    br_a_before = _branch_qty(staff, branch_id, p_a["id"])
    br_b_before = _branch_qty(staff, branch_id, p_b["id"])

    # received_qty berbeda dari shipped_qty untuk membuktikan yang dipakai adalah received_qty
    received_a, received_b = 4, 3  # A dikirim 5, diterima 4 (kurang 1)

    r = staff.put(f"{BASE_URL}/api/restocks/{rid}/receive", json={
        "action": "confirm", "note": "",
        "items": [
            {"product_id": p_a["id"], "received_qty": received_a},
            {"product_id": p_b["id"], "received_qty": received_b},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["status"] == "completed"
    assert doc.get("completed_date") == _today()
    assert any(h["status"] == "completed" for h in doc["history"])

    # Stok berpindah persis received_qty
    assert _warehouse_qty(gudang, p_a["id"]) == wh_a_before - received_a
    assert _warehouse_qty(gudang, p_b["id"]) == wh_b_before - received_b
    assert _branch_qty(staff, branch_id, p_a["id"]) == br_a_before + received_a
    assert _branch_qty(staff, branch_id, p_b["id"]) == br_b_before + received_b

    ctx["_after_phase2_wh"] = {p_a["id"]: _warehouse_qty(gudang, p_a["id"]),
                                p_b["id"]: _warehouse_qty(gudang, p_b["id"])}
    ctx["_after_phase2_br"] = {p_a["id"]: _branch_qty(staff, branch_id, p_a["id"]),
                                p_b["id"]: _branch_qty(staff, branch_id, p_b["id"])}


# =============================================================
# GUARD KONFLIK CLOSING
# =============================================================
def test_phase3_closing_guard_blocks_confirm(ctx, mongo):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    p_a, _ = ctx["products"]

    # 1) Sisipkan closing sintetis untuk cabang test tanggal HARI INI (langsung ke mongo)
    today = _today()
    closing_doc = {
        "id": str(uuid.uuid4()),
        "branch_id": branch_id,
        "date": today,
        "created_by": "TEST_GUARD",
        "created_by_id": "test_guard_id",
        "created_at": today + "T00:00:00Z",
        "items": [],
        "total_cash": 0, "total_qris": 0,
    }
    mongo.closings.insert_one(dict(closing_doc))
    ctx["_guard_closing_id"] = closing_doc["id"]

    # 2) Siapkan restok baru
    r = gudang.post(f"{BASE_URL}/api/restocks", json={
        "branch_id": branch_id, "note": "iter19 guard",
        "items": [{"product_id": p_a["id"], "shipped_qty": 2}],
    }, timeout=30)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    ctx["_rid_guard"] = rid

    wh_before = _warehouse_qty(gudang, p_a["id"])
    br_before = _branch_qty(staff, branch_id, p_a["id"])

    # 3) Staff coba confirm → HARUS 400
    r = staff.put(f"{BASE_URL}/api/restocks/{rid}/receive", json={
        "action": "confirm", "note": "",
        "items": [{"product_id": p_a["id"], "received_qty": 2}],
    }, timeout=30)
    assert r.status_code == 400, f"Guard harus blok, got {r.status_code} {r.text}"
    detail = (r.json().get("detail") or "").lower()
    assert "sudah membuat closing" in detail and "hari ini" in detail, f"Pesan guard tidak sesuai: {detail}"

    # Stok TIDAK berubah
    assert _warehouse_qty(gudang, p_a["id"]) == wh_before
    assert _branch_qty(staff, branch_id, p_a["id"]) == br_before

    # Status restok tetap prepared (bukan completed)
    r = gudang.get(f"{BASE_URL}/api/restocks/{rid}", timeout=30)
    assert r.status_code == 200
    assert r.json()["status"] == "prepared"

    # Hapus closing sintetis agar test berikutnya bisa jalan
    mongo.closings.delete_one({"id": closing_doc["id"]})


# =============================================================
# DISPUTE → RESHIP → CONFIRM
# =============================================================
def test_phase4_dispute_reship_confirm(ctx, mongo):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    p_a, _ = ctx["products"]
    rid = ctx["_rid_guard"]  # masih 'prepared'

    # Staff dispute (dengan note)
    r = staff.put(f"{BASE_URL}/api/restocks/{rid}/receive", json={
        "action": "dispute", "note": "kurang 1 pcs",
        "items": [{"product_id": p_a["id"], "received_qty": 1}],
    }, timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "disputed"

    # Admin gudang reship (kembali prepared)
    r = gudang.put(f"{BASE_URL}/api/restocks/{rid}/ship", json={
        "note": "kirim ulang", "items": [{"product_id": p_a["id"], "shipped_qty": 2}],
    }, timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "prepared"

    # Pastikan tidak ada closing di cabang untuk hari ini
    mongo.closings.delete_many({"branch_id": branch_id, "date": _today()})

    wh_before = _warehouse_qty(gudang, p_a["id"])
    br_before = _branch_qty(staff, branch_id, p_a["id"])

    # Staff confirm sekarang bisa
    r = staff.put(f"{BASE_URL}/api/restocks/{rid}/receive", json={
        "action": "confirm", "note": "",
        "items": [{"product_id": p_a["id"], "received_qty": 2}],
    }, timeout=30)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["status"] == "completed"
    assert doc.get("completed_date") == _today()

    assert _warehouse_qty(gudang, p_a["id"]) == wh_before - 2
    assert _branch_qty(staff, branch_id, p_a["id"]) == br_before + 2


# =============================================================
# REGRESI: restocked di closing = received_qty (bukan double count)
# =============================================================
def test_phase5_closing_counts_restocked_correctly(ctx, mongo):
    """Setelah TAHAP 2 & TAHAP 4 confirm sukses, buat closing hari ini untuk
    cabang test. Harus:
      restocked_A_total = 4 (phase2) + 2 (phase4) = 6
      restocked_B_total = 3 (phase2)
      opening = current - refilled - restocked (bukan double)
      sold = current - closing_qty
    """
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    p_a, p_b = ctx["products"]

    # Pastikan tidak ada closing hari ini
    mongo.closings.delete_many({"branch_id": branch_id, "date": _today()})

    current_a = _branch_qty(staff, branch_id, p_a["id"])
    current_b = _branch_qty(staff, branch_id, p_b["id"])
    # closing_qty berbeda dari current untuk menghasilkan sold
    closing_a = current_a - 1  # jual 1
    closing_b = current_b  # jual 0

    r = staff.post(f"{BASE_URL}/api/closings", json={
        "date": _today(),
        "total_cash": 10000, "total_qris": 0,
        "bundling_25": 0, "bundling_29": 0,
        "diskon_partai": 0, "discount": 0, "operational_cost": 0,
        "items": [
            {"product_id": p_a["id"], "closing_qty": closing_a},
            {"product_id": p_b["id"], "closing_qty": closing_b},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    closing = r.json()

    items_by_pid = {it["product_id"]: it for it in closing["items"]}
    ia = items_by_pid[p_a["id"]]
    ib = items_by_pid[p_b["id"]]

    assert ia["restocked"] == 6, f"restocked A harus 6 (4+2), got {ia['restocked']}"
    assert ib["restocked"] == 3, f"restocked B harus 3, got {ib['restocked']}"
    assert ia["refilled"] == 0
    assert ib["refilled"] == 0
    # opening = current - refilled - restocked
    assert ia["opening"] == current_a - 0 - 6
    assert ib["opening"] == current_b - 0 - 3
    # sold = current - closing_qty
    assert ia["sold"] == current_a - closing_a == 1
    assert ib["sold"] == current_b - closing_b == 0
