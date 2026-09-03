"""Backend tests for GJC Workflow 5 fixes.

FIX #1: Receive restok tidak diblokir walau cabang sudah closing hari ini.
FIX #2: Atomik receive restok & refill (double receive -> 409, stok tidak dobel).
FIX #3: Edit closing pakai bundling_25/29/diskon_partai; discount dihitung ulang.
FIX #5: Edit closing NON-terakhir tidak mengubah branch_stock; edit closing terakhir MENGUBAH.
Regresi: closing baru masih pakai Awal+Restok+Refill-SisaFisik.
"""
import os
import uuid
import requests
import pytest
from datetime import datetime, timezone, timedelta
from pymongo import MongoClient

def _read_env(path, key):
    try:
        for line in open(path):
            if line.startswith(key + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    except Exception:
        return None
    return None

BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or _read_env("/app/frontend/.env", "REACT_APP_BACKEND_URL")).rstrip("/")
API = BASE_URL + "/api"
MONGO_URL = os.environ.get("MONGO_URL") or _read_env("/app/backend/.env", "MONGO_URL")
DB_NAME = os.environ.get("DB_NAME") or _read_env("/app/backend/.env", "DB_NAME")

OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}
ADMIN = {"email": "gudang@gagahjaya.com", "password": "gudang123"}
STAFF = {"email": "cabang1@gagahjaya.com", "password": "cabang123"}

CREATED_CLOSINGS = []
CREATED_RESTOCKS = []
CREATED_REFILLS = []
STOCK_DELTAS_WH = {}   # product_id -> delta to reverse
STOCK_DELTAS_BR = {}   # (branch_id, product_id) -> delta to reverse
BRANCH_STOCK_SNAPSHOT = {}  # (branch, pid) -> qty to restore


def _login(creds):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json=creds, timeout=30)
    assert r.status_code == 200, f"login {creds['email']}: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def owner():
    return _login(OWNER)


@pytest.fixture(scope="module")
def admin():
    return _login(ADMIN)


@pytest.fixture(scope="module")
def staff():
    return _login(STAFF)


@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    yield client[DB_NAME]
    client.close()


@pytest.fixture(scope="module")
def branch_id(staff):
    r = staff.get(f"{API}/auth/me", timeout=30).json()
    return r["branch_id"]


@pytest.fixture(scope="module")
def products(staff):
    r = staff.get(f"{API}/products", timeout=30)
    assert r.status_code == 200
    arr = r.json()
    assert len(arr) >= 2
    return arr[:2]  # ambil 2 produk saja untuk kesederhanaan


def _ensure_wh_stock(mongo, pid, min_qty=1000):
    """Pastikan stok gudang cukup; naikkan bila kurang."""
    doc = mongo.warehouse_stock.find_one({"product_id": pid})
    cur = (doc or {}).get("qty", 0)
    if cur < min_qty:
        delta = min_qty - cur
        mongo.warehouse_stock.update_one({"product_id": pid}, {"$inc": {"qty": delta}}, upsert=True)
        STOCK_DELTAS_WH[pid] = STOCK_DELTAS_WH.get(pid, 0) + delta


def _snapshot_branch_stock(mongo, branch, pids):
    for pid in pids:
        key = (branch, pid)
        if key in BRANCH_STOCK_SNAPSHOT:
            continue
        doc = mongo.branch_stock.find_one({"branch_id": branch, "product_id": pid})
        BRANCH_STOCK_SNAPSHOT[key] = (doc or {}).get("qty", 0)


def _wh_qty(mongo, pid):
    d = mongo.warehouse_stock.find_one({"product_id": pid})
    return (d or {}).get("qty", 0)


def _br_qty(mongo, branch, pid):
    d = mongo.branch_stock.find_one({"branch_id": branch, "product_id": pid})
    return (d or {}).get("qty", 0)


@pytest.fixture(scope="module", autouse=True)
def cleanup_all(mongo, branch_id, products):
    _snapshot_branch_stock(mongo, branch_id, [p["id"] for p in products])
    yield
    # Delete synthetic docs
    if CREATED_CLOSINGS:
        mongo.closings.delete_many({"id": {"$in": CREATED_CLOSINGS}})
    if CREATED_RESTOCKS:
        mongo.restocks.delete_many({"id": {"$in": CREATED_RESTOCKS}})
    if CREATED_REFILLS:
        mongo.refills.delete_many({"id": {"$in": CREATED_REFILLS}})
    # Restore warehouse deltas we added
    for pid, d in STOCK_DELTAS_WH.items():
        mongo.warehouse_stock.update_one({"product_id": pid}, {"$inc": {"qty": -d}})
    # Restore branch_stock to snapshot
    for (br, pid), qty in BRANCH_STOCK_SNAPSHOT.items():
        mongo.branch_stock.update_one({"branch_id": br, "product_id": pid}, {"$set": {"qty": qty}}, upsert=True)


# ---------------- FIX #1: receive restok setelah cabang sudah closing hari ini ----------------
class TestFix1ReceiveAfterClosing:
    def test_receive_restok_allowed_after_closing_today(self, staff, admin, mongo, branch_id, products):
        p = products[0]
        _ensure_wh_stock(mongo, p["id"], 500)

        # 1) Staff closing hari ini (jika sudah ada duplicate skip create -> hapus dulu utk memastikan clean)
        today = datetime.now(timezone.utc).date().isoformat()
        # Buat closing untuk hari ini (bila sudah ada, hapus dulu utk membuat state deterministik)
        existing = list(mongo.closings.find({"branch_id": branch_id, "date": today}))
        # We only remove ours if any (avoid touching real data). Use synthetic flag on new only.
        # If duplicate exists, we can't create new. Skip create if already exists (still valid to test guard removal).
        if not existing:
            body = {
                "date": today,
                "items": [{"product_id": p["id"], "closing_qty": 0} for p in products],
                "total_cash": 0, "total_qris": 0,
            }
            r = staff.post(f"{API}/closings", json=body, timeout=30)
            assert r.status_code == 200, r.text
            cid = r.json()["id"]
            CREATED_CLOSINGS.append(cid)
        # 2) Admin buat restok prepared
        rbody = {"branch_id": branch_id, "note": "TEST-FIX1",
                 "items": [{"product_id": p["id"], "shipped_qty": 5}]}
        r = admin.post(f"{API}/restocks", json=rbody, timeout=30)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        CREATED_RESTOCKS.append(rid)

        wh_before = _wh_qty(mongo, p["id"])
        br_before = _br_qty(mongo, branch_id, p["id"])

        # 3) Staff receive confirm — TIDAK boleh diblokir 'sudah closing'
        rec = {"action": "confirm", "note": "ok",
               "items": [{"product_id": p["id"], "received_qty": 5}]}
        rr = staff.put(f"{API}/restocks/{rid}/receive", json=rec, timeout=30)
        assert rr.status_code == 200, f"receive blocked: {rr.status_code} {rr.text}"

        wh_after = _wh_qty(mongo, p["id"])
        br_after = _br_qty(mongo, branch_id, p["id"])
        assert wh_after == wh_before - 5, f"wh delta: {wh_before}->{wh_after}"
        assert br_after == br_before + 5, f"br delta: {br_before}->{br_after}"


# ---------------- FIX #2 restok: atomicity ----------------
class TestFix2AtomicRestock:
    def test_double_receive_restok_returns_409(self, staff, admin, mongo, branch_id, products):
        p = products[0]
        _ensure_wh_stock(mongo, p["id"], 500)
        rbody = {"branch_id": branch_id, "note": "TEST-FIX2R",
                 "items": [{"product_id": p["id"], "shipped_qty": 3}]}
        r = admin.post(f"{API}/restocks", json=rbody, timeout=30)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        CREATED_RESTOCKS.append(rid)

        wh_before = _wh_qty(mongo, p["id"])
        br_before = _br_qty(mongo, branch_id, p["id"])
        rec = {"action": "confirm", "items": [{"product_id": p["id"], "received_qty": 3}]}
        r1 = staff.put(f"{API}/restocks/{rid}/receive", json=rec, timeout=30)
        assert r1.status_code == 200, r1.text
        r2 = staff.put(f"{API}/restocks/{rid}/receive", json=rec, timeout=30)
        assert r2.status_code in (400, 409), f"expected 400/409, got {r2.status_code} {r2.text}"

        wh_after = _wh_qty(mongo, p["id"])
        br_after = _br_qty(mongo, branch_id, p["id"])
        assert wh_after == wh_before - 3, f"double subtracted wh: {wh_before}->{wh_after}"
        assert br_after == br_before + 3, f"double added br: {br_before}->{br_after}"


# ---------------- FIX #2 refill atomicity ----------------
class TestFix2AtomicRefill:
    def test_double_receive_refill_returns_409(self, staff, admin, mongo, branch_id, products):
        p = products[0]
        _ensure_wh_stock(mongo, p["id"], 500)
        # 1) Staff bikin refill request
        body = {"note": "TEST-FIX2F",
                "items": [{"product_id": p["id"], "requested_qty": 4}]}
        r = staff.post(f"{API}/refills", json=body, timeout=30)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        CREATED_REFILLS.append(rid)
        # 2) Admin ship
        sh = {"note": "kirim", "items": [{"product_id": p["id"], "shipped_qty": 4}]}
        r = admin.put(f"{API}/refills/{rid}/ship", json=sh, timeout=30)
        assert r.status_code == 200, r.text
        # 3) Staff receive dua kali
        wh_before = _wh_qty(mongo, p["id"])
        br_before = _br_qty(mongo, branch_id, p["id"])
        rec = {"action": "confirm", "items": [{"product_id": p["id"], "received_qty": 4}]}
        r1 = staff.put(f"{API}/refills/{rid}/receive", json=rec, timeout=30)
        assert r1.status_code == 200, r1.text
        r2 = staff.put(f"{API}/refills/{rid}/receive", json=rec, timeout=30)
        # Refill endpoint returns 400 if not shipped (already completed) OR 409 depending on order
        assert r2.status_code in (400, 409), f"expected 400/409, got {r2.status_code}"

        wh_after = _wh_qty(mongo, p["id"])
        br_after = _br_qty(mongo, branch_id, p["id"])
        assert wh_after == wh_before - 4
        assert br_after == br_before + 4


# ---------------- FIX #5: edit closing terakhir vs bukan terakhir ----------------
class TestFix5EditLatestOnlyAffectsStock:
    def test_edit_non_latest_does_not_touch_branch_stock(self, owner, staff, mongo, branch_id, products):
        p = products[0]
        # Buat 2 closing berurutan dengan tanggal berbeda supaya lolos guard
        d_a = "2098-06-01"
        d_b = "2098-06-02"
        # Bersihkan bila kebetulan ada
        mongo.closings.delete_many({"branch_id": branch_id, "date": {"$in": [d_a, d_b]}})

        items_a = [{"product_id": p["id"], "closing_qty": 7} for p in products]
        # closing A
        ra = staff.post(f"{API}/closings", json={"date": d_a, "items": items_a, "total_cash": 0, "total_qris": 0}, timeout=30)
        assert ra.status_code == 200, ra.text
        cid_a = ra.json()["id"]
        CREATED_CLOSINGS.append(cid_a)

        # closing B dengan qty berbeda
        items_b = [{"product_id": p["id"], "closing_qty": 3} for p in products]
        rb = staff.post(f"{API}/closings", json={"date": d_b, "items": items_b, "total_cash": 0, "total_qris": 0}, timeout=30)
        assert rb.status_code == 200, rb.text
        cid_b = rb.json()["id"]
        CREATED_CLOSINGS.append(cid_b)

        # Snapshot branch_stock setelah B (closing terakhir)
        br_after_b = _br_qty(mongo, branch_id, p["id"])
        # closing B set stock ke 3, jadi harus 3
        assert br_after_b == 3, f"after B expected 3, got {br_after_b}"

        # Edit closing A (BUKAN terakhir) ubah sisa fisik ke 99
        edit_a = {"items": [{"product_id": p["id"], "closing_qty": 99}]}
        r_edit = owner.put(f"{API}/closings/{cid_a}", json=edit_a, timeout=30)
        assert r_edit.status_code == 200, r_edit.text
        # branch_stock TIDAK boleh berubah (tetap 3)
        br_after_edit_a = _br_qty(mongo, branch_id, p["id"])
        assert br_after_edit_a == 3, f"non-latest edit changed stock: {br_after_edit_a}"

        # Namun catatan closing A ter-update: closing_qty berubah, total_sold dihitung ulang
        doc_a = mongo.closings.find_one({"id": cid_a})
        item_a = next(it for it in doc_a["items"] if it["product_id"] == p["id"])
        assert item_a["closing"] == 99

        # Sekarang edit closing B (TERAKHIR) ubah sisa fisik ke 50
        edit_b = {"items": [{"product_id": p["id"], "closing_qty": 50}]}
        r_edit_b = owner.put(f"{API}/closings/{cid_b}", json=edit_b, timeout=30)
        assert r_edit_b.status_code == 200, r_edit_b.text
        br_after_edit_b = _br_qty(mongo, branch_id, p["id"])
        assert br_after_edit_b == 50, f"latest edit should set stock to 50, got {br_after_edit_b}"


# ---------------- FIX #3: edit closing bundling fields ----------------
class TestFix3EditBundlingDiscount:
    def test_edit_closing_bundling_components(self, owner, staff, mongo, branch_id, products):
        # Buat closing baru
        d = "2098-07-15"
        mongo.closings.delete_many({"branch_id": branch_id, "date": d})
        body = {"date": d, "items": [{"product_id": p["id"], "closing_qty": 0} for p in products],
                "total_cash": 100000, "total_qris": 0}
        r = staff.post(f"{API}/closings", json=body, timeout=30)
        assert r.status_code == 200, r.text
        cid = r.json()["id"]
        CREATED_CLOSINGS.append(cid)

        edit = {"bundling_25": 5, "bundling_29": 3, "diskon_partai": 10000}
        r = owner.put(f"{API}/closings/{cid}", json=edit, timeout=30)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["bundling_25"] == 5
        assert doc["bundling_29"] == 3
        assert doc["diskon_partai"] == 10000
        expected_disc = 5 * 1000 + 3 * 2000 + 10000
        assert doc["discount"] == expected_disc, f"discount {doc['discount']} vs {expected_disc}"
        expected_sel = doc["total_cash"] + doc["total_qris"] + doc["discount"] + doc["operational_cost"] - doc["total_omzet"]
        assert doc["selisih"] == expected_sel

        # GET returns stored values
        rlist = owner.get(f"{API}/closings", timeout=30).json()
        found = next(c for c in rlist if c["id"] == cid)
        assert found["discount"] == expected_disc
        assert found["bundling_25"] == 5
        assert found["bundling_29"] == 3
        assert found["diskon_partai"] == 10000


# ---------------- Regresi: closing baru hitung Awal+Restok+Refill-SisaFisik ----------------
class TestRegressionClosingCalc:
    def test_new_closing_uses_running_minus_closing(self, staff, mongo, branch_id, products):
        # Cek closing yang paling baru dari test lain (mis. dari TestFix3)
        # Cari closing terakhir untuk branch, verifikasi sold=opening+refill+restok-closing per item
        docs = list(mongo.closings.find({"branch_id": branch_id, "id": {"$in": CREATED_CLOSINGS}}).sort("created_at", -1))
        assert docs, "no synthetic closings to verify"
        c = docs[0]
        for it in c["items"]:
            expected = it.get("opening", 0) + it.get("refilled", 0) + it.get("restocked", 0) - it.get("closing", 0)
            assert it["sold"] == expected, f"sold mismatch pid={it['product_id']}: {it['sold']} vs {expected}"
        # net_profit = gross - discount - operational_cost
        assert c["net_profit"] == c["total_gross_profit"] - c.get("discount", 0) - c.get("operational_cost", 0)
