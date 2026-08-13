"""Iteration 17 backend tests — Owner Closing Revision → Branch Stock Sync.

Focus:
  1. Owner edit_closing PUT /api/closings/{cid} re-syncs branch_stock to REVISED closing qty.
  2. Net profit report reflects revised numbers.
  3. Formula: sold = opening + refilled + restocked - closing holds.
  4. Unique ids (uuid) on closings/refills/restocks; single POST /refills => 1 record.
  5. Regression: Fresh create_closing still sets branch stock = sisa.

Strategy: Uses a real branch (cabang-1) but a fresh TEST_ product (uuid). Seeds a synthetic
closing doc via pymongo to bypass the "one closing per day per staff" dup check safely.
Restores branch_stock and removes test product + closing after.
"""
import os
import uuid
import time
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
ADMIN = ("gudang@gagahjaya.com", "gudang123")
STAFF = ("cabang1@gagahjaya.com", "cabang123")


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, f"Login failed for {email}: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def owner():
    return _login(*OWNER)


@pytest.fixture(scope="module")
def admin():
    return _login(*ADMIN)


@pytest.fixture(scope="module")
def staff():
    return _login(*STAFF)


@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    return client[DB_NAME]


@pytest.fixture(scope="module")
def branch_id(mongo):
    # cabang1 staff -> find their branch_id
    u = mongo.users.find_one({"email": "cabang1@gagahjaya.com"})
    assert u and u.get("branch_id"), "cabang1 staff or branch_id missing"
    return u["branch_id"]


@pytest.fixture(scope="module")
def test_product(admin, mongo):
    """Create TEST product and clean up at end."""
    name = f"TEST_ITER17_{uuid.uuid4().hex[:6]}"
    body = {"name": name, "sku_code": name, "category": "TEST", "unit": "pcs",
            "price": 10000, "cost_price": 6000, "active": True}
    r = admin.post(f"{BASE_URL}/api/products", json=body, timeout=30)
    assert r.status_code == 200, f"Create product failed: {r.status_code} {r.text}"
    prod = r.json()
    pid = prod["id"]
    yield prod
    # cleanup
    mongo.products.delete_one({"id": pid})
    mongo.branch_stock.delete_many({"product_id": pid})
    mongo.warehouse_stock.delete_many({"product_id": pid})
    mongo.closings.delete_many({"items.product_id": pid, "branch_name": {"$exists": True}, "date": "TEST_ITER17"})


# ----------------- Tests -----------------

def test_1_unique_ids_and_single_refill(staff, mongo):
    """Single POST /refills creates exactly one record with uuid id."""
    # need at least 1 real product to submit
    p = mongo.products.find_one({"active": True}, {"id": 1})
    assert p, "no active product to refill"
    note = f"TEST_ITER17_UNIQID_{uuid.uuid4().hex[:6]}"
    before = mongo.refills.count_documents({"note": note})
    assert before == 0
    r = staff.post(f"{BASE_URL}/api/refills",
                   json={"note": note, "items": [{"product_id": p["id"], "requested_qty": 1}]}, timeout=30)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert "id" in doc and len(doc["id"]) >= 32, "refill id not uuid-like"
    # verify uuid v4 format loosely
    uuid.UUID(doc["id"])
    time.sleep(0.3)
    count = mongo.refills.count_documents({"note": note})
    assert count == 1, f"expected 1 refill, got {count}"


def test_2_owner_revision_syncs_branch_stock(owner, staff, mongo, branch_id, test_product):
    """
    Seed a synthetic closing (branch cabang-1, TEST product) with initial sisa=10 and
    branch_stock=10. Then owner PUT edits closing_qty->4, expect branch_stock=4 and
    totals recomputed.
    """
    pid = test_product["id"]
    price = 10000
    cost = 6000

    # Snapshot original branch_stock for pid (should be non-existent)
    orig = mongo.branch_stock.find_one({"branch_id": branch_id, "product_id": pid})
    assert orig is None, "test product should not pre-exist in branch_stock"

    # Set the "as-if-closed" branch_stock = 10 (staff would have set this)
    mongo.branch_stock.update_one({"branch_id": branch_id, "product_id": pid},
                                  {"$set": {"branch_id": branch_id, "product_id": pid, "qty": 10}}, upsert=True)

    # Build synthetic closing doc: opening=30, refilled=0, restocked=0, closing=10 => sold=20
    cid = str(uuid.uuid4())
    opening = 30
    initial_closing = 10
    sold = opening - initial_closing  # 20
    omzet = sold * price   # 200000
    hpp = sold * cost      # 120000
    gross = omzet - hpp    # 80000
    cash = 150000
    qris = 50000
    disc = 0
    ops = 5000
    net = gross - disc - ops  # 75000

    doc = {
        "id": cid, "branch_id": branch_id, "branch_name": "TEST_BRANCH_LABEL",
        "date": "2099-12-31",  # far-future date to avoid mixing with real reports
        "items": [{"product_id": pid, "name": test_product["name"], "price": price, "cost": cost,
                   "opening": opening, "refilled": 0, "restocked": 0, "closing": initial_closing,
                   "sold": sold, "omzet": omzet, "hpp": hpp, "gross_profit": gross}],
        "total_sold": sold, "total_omzet": omzet, "total_hpp": hpp, "total_gross_profit": gross,
        "total_cash": cash, "total_qris": qris,
        "bundling_25": 0, "bundling_29": 0, "diskon_partai": 0,
        "discount": disc, "operational_cost": ops,
        "profit": net, "net_profit": net, "selisih": (cash + qris + disc + ops) - omzet,
        "created_by": "TEST", "created_by_id": "test", "created_at": "2099-12-31T00:00:00Z",
    }
    mongo.closings.insert_one(doc)

    try:
        # ---- BEFORE: verify branch_stock == 10 and net-profit report picks up initial numbers
        r = owner.get(f"{BASE_URL}/api/branch-stock/{branch_id}", timeout=30)
        assert r.status_code == 200
        rows = r.json()
        pre = next((x for x in rows if x["product_id"] == pid), None)
        assert pre is not None and pre["qty"] == 10, f"branch_stock pre-revision expected 10, got {pre}"

        r = owner.get(f"{BASE_URL}/api/reports/net-profit",
                      params={"start": "2099-12-31", "end": "2099-12-31", "branch_id": branch_id}, timeout=30)
        assert r.status_code == 200
        rep = r.json()
        assert rep["totals"]["closings"] == 1
        assert rep["totals"]["sold"] == 20
        assert rep["totals"]["omzet"] == 200000
        assert rep["totals"]["hpp"] == 120000
        pre_net = rep["totals"]["net_profit"]  # (150000+50000) - 120000 - 0 - 5000 = 75000
        assert pre_net == 75000, f"pre-revision net_profit expected 75000, got {pre_net}"

        # ---- REVISION: owner changes closing to 4, ops=8000, discount=3000
        new_closing = 4
        payload = {
            "items": [{"product_id": pid, "closing_qty": new_closing}],
            "total_cash": 200000,
            "total_qris": 60000,
            "discount": 3000,
            "operational_cost": 8000,
        }
        r = owner.put(f"{BASE_URL}/api/closings/{cid}", json=payload, timeout=30)
        assert r.status_code == 200, f"PUT closings failed: {r.status_code} {r.text}"
        edited = r.json()

        # Verify item recomputed
        it = edited["items"][0]
        expected_sold = opening + 0 + 0 - new_closing  # 26
        assert it["closing"] == new_closing
        assert it["sold"] == expected_sold, f"sold expected {expected_sold}, got {it['sold']}"
        assert it["omzet"] == expected_sold * price  # 260000
        assert it["hpp"] == expected_sold * cost    # 156000
        assert it["gross_profit"] == it["omzet"] - it["hpp"]

        # Totals
        assert edited["total_sold"] == expected_sold
        assert edited["total_omzet"] == expected_sold * price
        assert edited["total_hpp"] == expected_sold * cost
        exp_gross = expected_sold * price - expected_sold * cost  # 104000
        assert edited["total_gross_profit"] == exp_gross
        exp_net = exp_gross - 3000 - 8000  # 93000
        assert edited["net_profit"] == exp_net and edited["profit"] == exp_net
        assert edited.get("edited_by") and edited.get("edited_at")

        # ---- AFTER: branch_stock must equal REVISED 4 (not 10)
        r = owner.get(f"{BASE_URL}/api/branch-stock/{branch_id}", timeout=30)
        assert r.status_code == 200
        rows = r.json()
        post = next((x for x in rows if x["product_id"] == pid), None)
        assert post is not None, "branch_stock row for TEST product missing after revision"
        assert post["qty"] == new_closing, f"branch_stock post-revision expected {new_closing}, got {post['qty']}"

        # ---- Net profit report reflects revised numbers
        r = owner.get(f"{BASE_URL}/api/reports/net-profit",
                      params={"start": "2099-12-31", "end": "2099-12-31", "branch_id": branch_id}, timeout=30)
        assert r.status_code == 200
        rep2 = r.json()
        t2 = rep2["totals"]
        assert t2["sold"] == expected_sold
        assert t2["omzet"] == expected_sold * price
        assert t2["hpp"] == expected_sold * cost
        assert t2["discount"] == 3000
        assert t2["operational"] == 8000
        assert t2["cash"] == 200000
        assert t2["qris"] == 60000
        # net_profit report formula: (cash+qris) - hpp - discount - operational
        exp_report_net = (200000 + 60000) - (expected_sold * cost) - 3000 - 8000
        assert t2["net_profit"] == exp_report_net, f"report net_profit expected {exp_report_net}, got {t2['net_profit']}"
        assert t2["net_profit"] != pre_net, "net_profit did not change after revision!"

    finally:
        # ---- cleanup
        mongo.closings.delete_one({"id": cid})
        mongo.branch_stock.delete_many({"branch_id": branch_id, "product_id": pid})


def test_3_regression_create_closing_untouched(mongo):
    """Regression: verify create_closing still exists and code path sets branch stock = sisa.
    (Full end-to-end create would collide with cabang1 today's closing; assert code presence.)"""
    with open("/app/backend/server.py") as f:
        code = f.read()
    # create path calls set_branch_stock inside the item loop
    assert "await set_branch_stock(branch_id, ci.product_id, ci.closing_qty)" in code
    # edit path calls set_branch_stock as well
    assert 'await set_branch_stock(c["branch_id"], it["product_id"], it["closing"])' in code


def test_4_uuid_on_new_refill_and_restock_docs(mongo):
    """Sanity: recent refills/restocks/closings all have uuid ids."""
    for coll in ("refills", "restocks", "closings"):
        for doc in mongo[coll].find({}, {"id": 1}).sort("_id", -1).limit(20):
            assert "id" in doc and doc["id"], f"{coll} doc missing id"
            uuid.UUID(doc["id"])  # raises if not uuid
