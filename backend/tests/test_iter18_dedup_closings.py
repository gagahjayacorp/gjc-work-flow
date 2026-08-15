"""Iteration 18 backend tests — Deduplikasi closing di laporan.

BUG: Jika DB berisi >1 record closing untuk kombinasi (branch_id, date, created_by_id)
yang sama, semua endpoint laporan HARUS hanya menghitung 1 record (yang paling baru),
bukan menjumlahkan atau menghitung dobel.

Strategy:
  * Sisipkan 2 closing sintetis untuk (cabang-1, 2099-12-31, staff cabang1) — record LAMA
    (created_at 2099-12-31T00:00:00Z, cash=100k, qris=25k, hpp=60k, sold=10) dan record
    BARU (edited_at 2099-12-31T10:00:00Z, cash=200k, qris=50k, hpp=120k, sold=20).
  * Verifikasi endpoint dengan filter tanggal 2099-12-31:
      - GET /api/closings?date=2099-12-31 → 1 record (yang terbaru)
      - GET /api/reports/net-profit?start=2099-12-31&end=2099-12-31 → hitungan record baru
      - GET /api/reports/trend (custom days) → tidak applicable (future date)
      - GET /api/finance/ledger?month=2099-12 → 1 entry closing (yang terbaru)
  * REGRESI: hapus record lama, sisakan 1 → semua laporan tetap benar (tidak hilang).
  * Cleanup semua data uji.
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
STAFF = ("cabang1@gagahjaya.com", "cabang123")

FUTURE_DATE = "2099-12-31"
FUTURE_MONTH = "2099-12"


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, f"Login failed {email}: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def owner():
    return _login(*OWNER)


@pytest.fixture(scope="module")
def staff():
    return _login(*STAFF)


@pytest.fixture(scope="module")
def mongo():
    return MongoClient(MONGO_URL)[DB_NAME]


@pytest.fixture(scope="module")
def staff_ctx(mongo):
    u = mongo.users.find_one({"email": "cabang1@gagahjaya.com"})
    assert u and u.get("branch_id")
    return {"id": u.get("id"), "name": u.get("name"), "branch_id": u["branch_id"]}


def _make_closing_doc(branch_id: str, staff_id: str, staff_name: str, *,
                      cash: int, qris: int, hpp: int, omzet: int, sold: int,
                      gross: int, disc: int, ops: int, created_at: str,
                      edited_at: str | None = None):
    cid = str(uuid.uuid4())
    doc = {
        "id": cid, "branch_id": branch_id, "branch_name": "TEST_ITER18_BRANCH",
        "date": FUTURE_DATE,
        "items": [],
        "total_sold": sold, "total_omzet": omzet, "total_hpp": hpp,
        "total_gross_profit": gross,
        "total_cash": cash, "total_qris": qris,
        "bundling_25": 0, "bundling_29": 0, "diskon_partai": 0,
        "discount": disc, "operational_cost": ops,
        "profit": gross - disc - ops, "net_profit": gross - disc - ops,
        "selisih": (cash + qris + disc + ops) - omzet,
        "created_by": staff_name, "created_by_id": staff_id,
        "created_at": created_at,
    }
    if edited_at:
        doc["edited_at"] = edited_at
        doc["edited_by"] = "TEST_OWNER"
    return doc


@pytest.fixture
def seed_dupes(mongo, staff_ctx):
    """Insert two synthetic closings sharing (branch_id, date, created_by_id).

    Older: cash=100k, qris=25k, hpp=60k, omzet=150k, sold=10, gross=90k, disc=0, ops=5k.
    Newer: cash=200k, qris=50k, hpp=120k, omzet=280k, sold=20, gross=160k, disc=3k, ops=8k.
    Dedup MUST pick "Newer" (has edited_at later).
    """
    bid = staff_ctx["branch_id"]
    sid = staff_ctx["id"]
    sname = staff_ctx["name"]

    old = _make_closing_doc(bid, sid, sname,
                            cash=100000, qris=25000, hpp=60000, omzet=150000,
                            sold=10, gross=90000, disc=0, ops=5000,
                            created_at="2099-12-31T00:00:00Z")
    new = _make_closing_doc(bid, sid, sname,
                            cash=200000, qris=50000, hpp=120000, omzet=280000,
                            sold=20, gross=160000, disc=3000, ops=8000,
                            created_at="2099-12-31T00:30:00Z",
                            edited_at="2099-12-31T10:00:00Z")
    mongo.closings.insert_many([old, new])
    yield {"old_id": old["id"], "new_id": new["id"], "branch_id": bid}
    mongo.closings.delete_many({"date": FUTURE_DATE, "branch_name": "TEST_ITER18_BRANCH"})


@pytest.fixture
def seed_single(mongo, staff_ctx):
    """Insert a single normal closing (no duplicate) for regression check."""
    bid = staff_ctx["branch_id"]
    sid = staff_ctx["id"]
    sname = staff_ctx["name"]
    doc = _make_closing_doc(bid, sid, sname,
                            cash=200000, qris=50000, hpp=120000, omzet=280000,
                            sold=20, gross=160000, disc=3000, ops=8000,
                            created_at="2099-12-31T09:00:00Z")
    mongo.closings.insert_one(doc)
    yield {"id": doc["id"], "branch_id": bid}
    mongo.closings.delete_many({"date": FUTURE_DATE, "branch_name": "TEST_ITER18_BRANCH"})


# ---------------- DEDUP TESTS ----------------

def test_list_closings_dedup(owner, staff_ctx, seed_dupes):
    """GET /api/closings?branch_id=X&date=2099-12-31 must return 1 (newest) record."""
    bid = staff_ctx["branch_id"]
    r = owner.get(f"{BASE_URL}/api/closings",
                  params={"branch_id": bid, "date": FUTURE_DATE}, timeout=30)
    assert r.status_code == 200, r.text
    rows = r.json()
    ours = [c for c in rows if c.get("branch_name") == "TEST_ITER18_BRANCH"]
    assert len(ours) == 1, f"expected 1 deduped closing, got {len(ours)}: {ours}"
    c = ours[0]
    assert c["id"] == seed_dupes["new_id"], "dedup should pick the NEWER record (has edited_at)"
    assert c["total_cash"] == 200000
    assert c["total_qris"] == 50000
    assert c["total_omzet"] == 280000
    assert c["total_hpp"] == 120000


def test_net_profit_report_dedup(owner, staff_ctx, seed_dupes):
    """GET /api/reports/net-profit range 2099-12-31 must use only newer record."""
    bid = staff_ctx["branch_id"]
    r = owner.get(f"{BASE_URL}/api/reports/net-profit",
                  params={"start": FUTURE_DATE, "end": FUTURE_DATE, "branch_id": bid},
                  timeout=30)
    assert r.status_code == 200, r.text
    rep = r.json()
    t = rep["totals"]
    # If deduped: uses newer record only. If NOT deduped: values would be sums (300k cash, 75k qris, etc.)
    assert t["closings"] == 1, f"closings must be 1 after dedup, got {t['closings']}"
    assert t["cash"] == 200000, f"cash must be 200k (newer only), got {t['cash']}"
    assert t["qris"] == 50000, f"qris must be 50k (newer only), got {t['qris']}"
    assert t["hpp"] == 120000
    assert t["discount"] == 3000
    assert t["operational"] == 8000
    assert t["sold"] == 20
    assert t["omzet"] == 280000
    # net_profit = (cash+qris) - hpp - discount - operational = 250000 - 120000 - 3000 - 8000 = 119000
    assert t["net_profit"] == 119000, f"net_profit expected 119000, got {t['net_profit']}"


def test_finance_ledger_dedup(owner, staff_ctx, seed_dupes):
    """GET /api/finance/ledger?month=2099-12 must show 1 closing entry (newer)."""
    r = owner.get(f"{BASE_URL}/api/finance/ledger", params={"month": FUTURE_MONTH}, timeout=30)
    assert r.status_code == 200, r.text
    body = r.json()
    closing_entries = [e for e in body["entries"]
                       if e.get("category") == "Closing Cabang" and (e.get("date") or "").startswith(FUTURE_MONTH)]
    assert len(closing_entries) == 1, f"expected 1 closing ledger entry, got {len(closing_entries)}"
    e = closing_entries[0]
    # amount = cash + qris of NEWER record = 250000
    assert e["amount"] == 250000, f"ledger amount expected 250000, got {e['amount']}"
    assert e["detail"]["cash"] == 200000
    assert e["detail"]["qris"] == 50000


# ---------------- REGRESSION TESTS (single record, no duplicate) ----------------

def test_regression_single_closing_list(owner, staff_ctx, seed_single):
    """Regression: single closing (no duplicate) must still appear correctly."""
    bid = staff_ctx["branch_id"]
    r = owner.get(f"{BASE_URL}/api/closings",
                  params={"branch_id": bid, "date": FUTURE_DATE}, timeout=30)
    assert r.status_code == 200, r.text
    ours = [c for c in r.json() if c.get("branch_name") == "TEST_ITER18_BRANCH"]
    assert len(ours) == 1
    assert ours[0]["total_cash"] == 200000
    assert ours[0]["total_omzet"] == 280000


def test_regression_single_closing_net_profit(owner, staff_ctx, seed_single):
    """Regression: single closing → net-profit report unchanged (no missing data)."""
    bid = staff_ctx["branch_id"]
    r = owner.get(f"{BASE_URL}/api/reports/net-profit",
                  params={"start": FUTURE_DATE, "end": FUTURE_DATE, "branch_id": bid},
                  timeout=30)
    assert r.status_code == 200, r.text
    t = r.json()["totals"]
    assert t["closings"] == 1
    assert t["cash"] == 200000
    assert t["qris"] == 50000
    assert t["hpp"] == 120000
    assert t["net_profit"] == 119000  # 250k - 120k - 3k - 8k


def test_regression_single_closing_finance_ledger(owner, staff_ctx, seed_single):
    """Regression: single closing → ledger reports 1 entry with correct amount."""
    r = owner.get(f"{BASE_URL}/api/finance/ledger", params={"month": FUTURE_MONTH}, timeout=30)
    assert r.status_code == 200, r.text
    closing_entries = [e for e in r.json()["entries"]
                       if e.get("category") == "Closing Cabang" and (e.get("date") or "").startswith(FUTURE_MONTH)]
    assert len(closing_entries) == 1
    assert closing_entries[0]["amount"] == 250000


# ---------------- DEDUP LOGIC (unit-ish via helper import) ----------------

def test_dedup_helper_picks_latest_by_edited_at():
    """Direct test of dedup_closings helper: prefers doc with newer edited_at/created_at."""
    import sys
    sys.path.insert(0, "/app/backend")
    from server import dedup_closings
    a = {"branch_id": "b1", "date": "2099-12-31", "created_by_id": "s1",
         "total_cash": 100, "created_at": "2099-12-31T00:00:00Z"}
    b = {"branch_id": "b1", "date": "2099-12-31", "created_by_id": "s1",
         "total_cash": 200, "created_at": "2099-12-31T00:30:00Z",
         "edited_at": "2099-12-31T10:00:00Z"}
    out = dedup_closings([a, b])
    assert len(out) == 1
    assert out[0]["total_cash"] == 200

    # Different keys → both kept
    c = {"branch_id": "b2", "date": "2099-12-31", "created_by_id": "s1",
         "total_cash": 50, "created_at": "2099-12-31T00:00:00Z"}
    out2 = dedup_closings([a, b, c])
    assert len(out2) == 2

    # Fallback key: created_by used when created_by_id missing
    d = {"branch_id": "b3", "date": "2099-12-31", "created_by": "staff-x",
         "total_cash": 10, "created_at": "2099-12-31T00:00:00Z"}
    e = {"branch_id": "b3", "date": "2099-12-31", "created_by": "staff-x",
         "total_cash": 30, "created_at": "2099-12-31T02:00:00Z"}
    out3 = dedup_closings([d, e])
    assert len(out3) == 1
    assert out3[0]["total_cash"] == 30
