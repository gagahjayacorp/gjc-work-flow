"""Iteration 20 backend tests — Snapshot-based closing logic (opening drift-free).

Skenario (sesuai requirement iter20):
  (1) SNAPSHOT OPENING closing#1: belum ada closing sebelumnya → opening=0.
      Refill/Restok completed sebelum closing#1 masuk running closing#1.
  (2) WINDOW TIMESTAMP closing#2: opening#2 == closing_qty snapshot dari closing#1.
      Restok/refill dengan completed_at ∈ (T1, T2] SAJA yang dihitung; yang lama
      TIDAK dobel dihitung.
  (3) SNAPSHOT TIDAK BERGESER: setelah closing#2 tersimpan, aksi apapun yang
      mengubah stok live cabang (termasuk edit closing#1) TIDAK boleh mengubah
      angka opening di closing#2 doc (drift-free).
  (4) /api/closings/running: opening dari snapshot closing terakhir, running =
      opening + refilled + restocked (window sejak closing terakhir).
  (5) KONSISTENSI LAPORAN: /api/closings, /api/reports/net-profit memakai
      angka yang tersimpan di closing doc.
  (6) REGRESI edit_closing: PUT /api/closings/{id} pakai opening/refilled/restocked
      TERSIMPAN untuk hitung sold; branch stock live ikut ter-set ke sisa revisi.

Isolasi total: cabang/staff/produk sintetis. Cleanup semua data di teardown.

Cara membuat multi-closing sama cabang: pakai `body.date` yang berbeda-beda
(guard dedup: branch_id+date+user). Guard restock confirm memakai date=today,
jadi memakai date closing yang bukan hari ini (mis. 2020-01-01) supaya
confirmasi restok berikutnya tetap bisa dilakukan.
"""
import os
import time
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
def owner():
    return _login(*OWNER)


@pytest.fixture(scope="module")
def gudang():
    return _login(*GUDANG)


@pytest.fixture(scope="module")
def ctx(owner, gudang, mongo):
    tag = uuid.uuid4().hex[:8]
    created = {"branch_id": None, "user_id": None, "products": [], "email": None, "tag": tag}

    # Cabang test
    r = owner.post(f"{BASE_URL}/api/branches", json={"name": f"TEST_BR20_{tag}", "code": f"T{tag[:4]}"}, timeout=30)
    assert r.status_code == 200, r.text
    branch = r.json()
    created["branch_id"] = branch["id"]

    email = f"test_staff20_{tag}@test.local"
    password = "testpass1"
    r = owner.post(f"{BASE_URL}/api/users", json={
        "email": email, "password": password, "name": f"TEST Staff20 {tag}",
        "role": "branch_staff", "branch_id": branch["id"],
    }, timeout=30)
    assert r.status_code == 200, r.text
    created["user_id"] = r.json()["id"]
    created["email"] = email
    staff = _login(email, password)

    # 2 produk sintetis
    for name, price, cost in [("TEST20_A", 10000, 6000), ("TEST20_B", 20000, 12000)]:
        r = gudang.post(f"{BASE_URL}/api/products", json={
            "name": f"{name}_{tag}", "sku_code": f"{name}_{tag}", "category": "TEST",
            "unit": "pcs", "price": price, "cost_price": cost, "min_stock": 0, "active": True,
        }, timeout=30)
        assert r.status_code == 200, r.text
        created["products"].append(r.json())

    # Isi gudang: 5 slop = 50 pcs per produk
    r = gudang.post(f"{BASE_URL}/api/inbounds", json={
        "supplier": f"TEST_SUP20_{tag}", "note": "iter20 seed",
        "items": [{"product_id": p["id"], "qty": 5} for p in created["products"]],
    }, timeout=30)
    assert r.status_code == 200, r.text

    state = {"owner": owner, "gudang": gudang, "staff": staff,
             "branch_id": branch["id"], "products": created["products"],
             "email": email, "created": created}
    yield state

    # ---------- Cleanup ----------
    try:
        pids = [p["id"] for p in created["products"]]
        mongo.restocks.delete_many({"branch_id": branch["id"]})
        mongo.closings.delete_many({"branch_id": branch["id"]})
        mongo.refills.delete_many({"branch_id": branch["id"]})
        mongo.branch_stock.delete_many({"branch_id": branch["id"]})
        mongo.inbounds.delete_many({"items.product_id": {"$in": pids}})
        mongo.warehouse_stock.delete_many({"product_id": {"$in": pids}})
        mongo.products.delete_many({"id": {"$in": pids}})
        mongo.branches.delete_many({"id": branch["id"]})
        mongo.users.delete_many({"email": email})
    except Exception as e:
        print(f"Cleanup error: {e}")


def _confirm_restock(gudang, staff, branch_id, items):
    """Helper: siapkan restok lalu confirm terima sesuai items list of dict
    {product_id, shipped_qty, received_qty}. Return restock doc completed."""
    r = gudang.post(f"{BASE_URL}/api/restocks", json={
        "branch_id": branch_id, "note": "iter20",
        "items": [{"product_id": it["product_id"], "shipped_qty": it["shipped_qty"]} for it in items],
    }, timeout=30)
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    r = staff.put(f"{BASE_URL}/api/restocks/{rid}/receive", json={
        "action": "confirm", "note": "",
        "items": [{"product_id": it["product_id"], "received_qty": it["received_qty"]} for it in items],
    }, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()


# =============================================================
# (1) SNAPSHOT OPENING: closing#1 opening=0
# =============================================================
def test_1_first_closing_opening_zero_running_from_prior_restock(ctx):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    p_a, p_b = ctx["products"]

    # Restok#0 (sebelum closing#1) diterima: 10 A, 8 B
    _confirm_restock(gudang, staff, branch_id, [
        {"product_id": p_a["id"], "shipped_qty": 10, "received_qty": 10},
        {"product_id": p_b["id"], "shipped_qty": 8, "received_qty": 8},
    ])

    # tunggu supaya created_at closing#1 > completed_at restock#0
    time.sleep(1.1)

    # closing#1 pakai date past supaya guard restok besok tetap bisa
    r = staff.post(f"{BASE_URL}/api/closings", json={
        "date": "2020-01-01",
        "total_cash": 50000, "total_qris": 0,
        "bundling_25": 0, "bundling_29": 0,
        "diskon_partai": 0, "discount": 0, "operational_cost": 0,
        "items": [
            {"product_id": p_a["id"], "closing_qty": 5},
            {"product_id": p_b["id"], "closing_qty": 4},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    c1 = r.json()
    ctx["c1"] = c1

    by_pid = {it["product_id"]: it for it in c1["items"]}
    ia = by_pid[p_a["id"]]
    ib = by_pid[p_b["id"]]

    # Belum ada closing sebelumnya → opening=0
    assert ia["opening"] == 0, f"opening A harus 0, got {ia['opening']}"
    assert ib["opening"] == 0, f"opening B harus 0, got {ib['opening']}"
    # Restok#0 masuk running closing#1 (window prev=None..T1)
    assert ia["restocked"] == 10
    assert ib["restocked"] == 8
    assert ia["refilled"] == 0 and ib["refilled"] == 0
    # sold = 0+0+10-5 = 5 ; = 0+0+8-4 = 4
    assert ia["sold"] == 5
    assert ib["sold"] == 4
    # closing_qty snapshot tersimpan
    assert ia["closing"] == 5
    assert ib["closing"] == 4


# =============================================================
# (2) WINDOW TIMESTAMP + (3) SNAPSHOT SEBAGAI OPENING BERIKUTNYA
# =============================================================
def test_2_second_closing_uses_snapshot_and_window(ctx):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    branch_id = ctx["branch_id"]
    p_a, p_b = ctx["products"]

    # tunggu supaya restok berikut completed_at > closing#1.created_at
    time.sleep(1.1)

    # Restok#1 (setelah closing#1): 3 A, 2 B
    _confirm_restock(gudang, staff, branch_id, [
        {"product_id": p_a["id"], "shipped_qty": 3, "received_qty": 3},
        {"product_id": p_b["id"], "shipped_qty": 2, "received_qty": 2},
    ])

    time.sleep(1.1)

    r = staff.post(f"{BASE_URL}/api/closings", json={
        "date": "2020-01-02",
        "total_cash": 30000, "total_qris": 0,
        "bundling_25": 0, "bundling_29": 0,
        "diskon_partai": 0, "discount": 0, "operational_cost": 0,
        "items": [
            {"product_id": p_a["id"], "closing_qty": 6},
            {"product_id": p_b["id"], "closing_qty": 5},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    c2 = r.json()
    ctx["c2"] = c2

    by_pid = {it["product_id"]: it for it in c2["items"]}
    ia = by_pid[p_a["id"]]
    ib = by_pid[p_b["id"]]

    # opening = snapshot closing#1: closing_qty c1 (5 & 4)
    assert ia["opening"] == 5, f"opening A harus 5 (snapshot c1), got {ia['opening']}"
    assert ib["opening"] == 4, f"opening B harus 4 (snapshot c1), got {ib['opening']}"
    # window (T1, T2] hanya restok#1 → restocked = 3 & 2 (bukan 13/10!)
    assert ia["restocked"] == 3, f"restocked A harus 3 (window), got {ia['restocked']}"
    assert ib["restocked"] == 2, f"restocked B harus 2 (window), got {ib['restocked']}"
    assert ia["refilled"] == 0 and ib["refilled"] == 0
    # sold = 5+3-6 = 2 ; 4+2-5 = 1
    assert ia["sold"] == 2
    assert ib["sold"] == 1


# =============================================================
# (3) SNAPSHOT TIDAK BERGESER
# =============================================================
def test_3_snapshot_does_not_drift_after_live_stock_change(ctx, mongo):
    gudang = ctx["gudang"]
    staff = ctx["staff"]
    owner = ctx["owner"]
    branch_id = ctx["branch_id"]
    p_a, p_b = ctx["products"]
    c1 = ctx["c1"]
    c2 = ctx["c2"]

    # Snapshot values BEFORE live changes
    c2_db = mongo.closings.find_one({"id": c2["id"]}, {"_id": 0})
    by_pid = {it["product_id"]: it for it in c2_db["items"]}
    op_a_before = by_pid[p_a["id"]]["opening"]
    op_b_before = by_pid[p_b["id"]]["opening"]
    rs_a_before = by_pid[p_a["id"]]["restocked"]
    rs_b_before = by_pid[p_b["id"]]["restocked"]
    sold_a_before = by_pid[p_a["id"]]["sold"]
    assert op_a_before == 5 and op_b_before == 4

    # 3a) Confirm restok tambahan (SETELAH closing#2). Ini mengubah stok live.
    time.sleep(1.1)
    _confirm_restock(gudang, staff, branch_id, [
        {"product_id": p_a["id"], "shipped_qty": 4, "received_qty": 4},
    ])

    # 3b) Owner edit closing#1 (ubah sisa fisik).
    r = owner.put(f"{BASE_URL}/api/closings/{c1['id']}", json={
        "items": [
            {"product_id": p_a["id"], "closing_qty": 2},  # ubah dari 5 → 2
            {"product_id": p_b["id"], "closing_qty": 4},  # tetap
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text

    # Re-fetch closing#2 dari DB — angka opening/restocked/sold di doc HARUS
    # tetap sama (drift-free).
    c2_after = mongo.closings.find_one({"id": c2["id"]}, {"_id": 0})
    by_pid_after = {it["product_id"]: it for it in c2_after["items"]}
    assert by_pid_after[p_a["id"]]["opening"] == op_a_before, "opening A closing#2 tidak boleh berubah"
    assert by_pid_after[p_b["id"]]["opening"] == op_b_before, "opening B closing#2 tidak boleh berubah"
    assert by_pid_after[p_a["id"]]["restocked"] == rs_a_before, "restocked A closing#2 tidak boleh berubah"
    assert by_pid_after[p_b["id"]]["restocked"] == rs_b_before, "restocked B closing#2 tidak boleh berubah"
    assert by_pid_after[p_a["id"]]["sold"] == sold_a_before, "sold A closing#2 tidak boleh berubah"


# =============================================================
# (4) ENDPOINT /api/closings/running
# =============================================================
def test_4_closings_running_uses_last_closing_snapshot(ctx, mongo):
    staff = ctx["staff"]
    p_a, p_b = ctx["products"]

    # Closing terbaru = closing#2 (created_at paling belakangan).
    c2 = mongo.closings.find_one({"id": ctx["c2"]["id"]}, {"_id": 0})
    by_pid = {it["product_id"]: it for it in c2["items"]}
    open_a = by_pid[p_a["id"]]["closing"]  # snapshot dipakai sbg opening berikutnya
    open_b = by_pid[p_b["id"]]["closing"]

    # Restok setelah c2: dari test_3 kita confirm 4 A tambahan → restocked window = 4.
    r = staff.get(f"{BASE_URL}/api/closings/running", timeout=30)
    assert r.status_code == 200, r.text
    running = r.json()

    ra = running[p_a["id"]]
    rb = running[p_b["id"]]

    assert ra["opening"] == open_a, f"opening A running harus {open_a}, got {ra['opening']}"
    assert rb["opening"] == open_b, f"opening B running harus {open_b}, got {rb['opening']}"
    assert ra["restocked"] == 4, f"restocked A window harus 4, got {ra['restocked']}"
    assert rb["restocked"] == 0, f"restocked B window harus 0, got {rb['restocked']}"
    assert ra["running"] == ra["opening"] + ra["refilled"] + ra["restocked"]
    assert rb["running"] == rb["opening"] + rb["refilled"] + rb["restocked"]


# =============================================================
# (5) KONSISTENSI LAPORAN
# =============================================================
def test_5_reports_use_stored_closing_values(ctx, mongo):
    owner = ctx["owner"]
    branch_id = ctx["branch_id"]

    # GET /api/closings?branch_id=... (owner) — audit list, cek items sold/opening
    r = owner.get(f"{BASE_URL}/api/closings", params={"branch_id": branch_id}, timeout=30)
    assert r.status_code == 200, r.text
    docs = r.json()
    c1_api = next(c for c in docs if c["id"] == ctx["c1"]["id"])
    c2_api = next(c for c in docs if c["id"] == ctx["c2"]["id"])

    # Bandingkan ke DB (source of truth)
    for c_api in (c1_api, c2_api):
        c_db = mongo.closings.find_one({"id": c_api["id"]}, {"_id": 0})
        assert c_api["total_omzet"] == c_db["total_omzet"]
        assert c_api["total_sold"] == c_db["total_sold"]
        assert c_api["total_hpp"] == c_db["total_hpp"]
        assert c_api["total_gross_profit"] == c_db["total_gross_profit"]
        for it_api, it_db in zip(c_api["items"], c_db["items"]):
            assert it_api["opening"] == it_db["opening"]
            assert it_api["refilled"] == it_db["refilled"]
            assert it_api["restocked"] == it_db["restocked"]
            assert it_api["sold"] == it_db["sold"]

    # GET /api/reports/net-profit dengan date range yg mencakup 2020-01-01..02
    r = owner.get(f"{BASE_URL}/api/reports/net-profit",
                  params={"start": "2020-01-01", "end": "2020-01-02", "branch_id": branch_id},
                  timeout=30)
    assert r.status_code == 200, r.text
    data = r.json()
    rows = data["rows"]
    assert len(rows) == 1, f"harus 1 row untuk cabang test, got {rows}"
    row = rows[0]
    # Harus sama dengan sum stored dari c1+c2
    c1_db = mongo.closings.find_one({"id": ctx["c1"]["id"]}, {"_id": 0})
    c2_db = mongo.closings.find_one({"id": ctx["c2"]["id"]}, {"_id": 0})
    expected_cash = (c1_db.get("total_cash") or 0) + (c2_db.get("total_cash") or 0)
    expected_omzet = (c1_db.get("total_omzet") or 0) + (c2_db.get("total_omzet") or 0)
    expected_hpp = (c1_db.get("total_hpp") or 0) + (c2_db.get("total_hpp") or 0)
    expected_sold = (c1_db.get("total_sold") or 0) + (c2_db.get("total_sold") or 0)
    assert row["cash"] == expected_cash
    assert row["omzet"] == expected_omzet
    assert row["hpp"] == expected_hpp
    assert row["sold"] == expected_sold
    assert row["closings"] == 2


# =============================================================
# (6) REGRESI edit_closing pakai snapshot tersimpan
# =============================================================
def test_6_edit_closing_uses_stored_snapshot(ctx, mongo):
    owner = ctx["owner"]
    branch_id = ctx["branch_id"]
    p_a, p_b = ctx["products"]
    c2 = mongo.closings.find_one({"id": ctx["c2"]["id"]}, {"_id": 0})
    by_pid = {it["product_id"]: it for it in c2["items"]}
    op_a = by_pid[p_a["id"]]["opening"]
    rf_a = by_pid[p_a["id"]]["refilled"]
    rs_a = by_pid[p_a["id"]]["restocked"]
    price_a = by_pid[p_a["id"]]["price"]
    cost_a = by_pid[p_a["id"]]["cost"]

    # PUT ubah closing_qty c2 → A=4 (dari 6)
    new_closing_a = 4
    new_closing_b = 5  # tetap
    r = owner.put(f"{BASE_URL}/api/closings/{ctx['c2']['id']}", json={
        "items": [
            {"product_id": p_a["id"], "closing_qty": new_closing_a},
            {"product_id": p_b["id"], "closing_qty": new_closing_b},
        ],
    }, timeout=30)
    assert r.status_code == 200, r.text
    updated = r.json()

    by_pid_u = {it["product_id"]: it for it in updated["items"]}
    ua = by_pid_u[p_a["id"]]

    # sold pakai stored opening/refilled/restocked (BUKAN dihitung ulang dari live)
    expected_sold_a = op_a + rf_a + rs_a - new_closing_a
    assert ua["sold"] == expected_sold_a, f"sold A: expected {expected_sold_a}, got {ua['sold']}"
    assert ua["opening"] == op_a, "opening di doc tetap snapshot"
    assert ua["refilled"] == rf_a
    assert ua["restocked"] == rs_a
    assert ua["closing"] == new_closing_a
    assert ua["omzet"] == expected_sold_a * price_a
    assert ua["hpp"] == expected_sold_a * cost_a

    # Branch stock live A sekarang == new_closing_a
    r = owner.get(f"{BASE_URL}/api/branch-stock/{branch_id}", timeout=30)
    assert r.status_code == 200
    live = {row["product_id"]: row["qty"] for row in r.json()}
    assert live.get(p_a["id"]) == new_closing_a, f"branch stock live A harus {new_closing_a}, got {live.get(p_a['id'])}"
    assert live.get(p_b["id"]) == new_closing_b
