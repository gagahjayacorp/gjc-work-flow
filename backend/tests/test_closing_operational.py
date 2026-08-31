"""Backend tests: Multi-line Biaya Operasional in closings.

Covers:
- POST /api/closings with operational_items (multi-row) -> operational_cost = sum, items persisted, selisih uses total
- Backward compat: only operational_cost -> becomes single item
- GET /api/closings returns operational_items & operational_cost
- PUT /api/closings/{id} (owner) preserves multi-row operational_items and recomputes profit/selisih
- Cleanup: remove all synthetic test docs directly from Mongo
"""
import os
import asyncio
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
API = BASE_URL + "/api"
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}
STAFF = {"email": "cabang1@gagahjaya.com", "password": "cabang123"}

CREATED_IDS = []


def _login(session, creds):
    r = session.post(f"{API}/auth/login", json=creds, timeout=30)
    assert r.status_code == 200, f"login failed {creds['email']}: {r.status_code} {r.text}"
    return r.json()


@pytest.fixture(scope="module")
def staff_session():
    s = requests.Session()
    _login(s, STAFF)
    return s


@pytest.fixture(scope="module")
def owner_session():
    s = requests.Session()
    _login(s, OWNER)
    return s


@pytest.fixture(scope="module")
def products(staff_session):
    r = staff_session.get(f"{API}/products", timeout=30)
    assert r.status_code == 200, r.text
    data = r.json()
    assert isinstance(data, list) and len(data) > 0, "no products"
    return data


def _build_items(products, closing_qty=0):
    # Use closing_qty=0 to avoid affecting running stock too much; sold = running - 0
    return [{"product_id": p["id"], "closing_qty": closing_qty} for p in products]


def _cleanup():
    if not CREATED_IDS:
        return
    client = MongoClient(MONGO_URL)
    db = client[DB_NAME]
    res = db.closings.delete_many({"id": {"$in": CREATED_IDS}})
    print(f"Cleanup deleted {res.deleted_count} closings: {CREATED_IDS}")
    client.close()


@pytest.fixture(scope="module", autouse=True)
def teardown_cleanup():
    yield
    _cleanup()


class TestClosingOperational:
    def test_01_create_multi_op(self, staff_session, products):
        body = {
            "date": "2099-11-01",
            "items": _build_items(products, 0),
            "total_cash": 100000,
            "total_qris": 50000,
            "bundling_25": 0,
            "bundling_29": 0,
            "diskon_partai": 0,
            "operational_items": [
                {"amount": 50000, "note": "Listrik"},
                {"amount": 30000, "note": "Air"},
            ],
        }
        # Try; if guard blocks, iterate day
        for i in range(5):
            r = staff_session.post(f"{API}/closings", json=body, timeout=60)
            if r.status_code == 400 and "closing" in r.text.lower():
                body["date"] = f"2099-11-{2+i:02d}"
                continue
            break
        assert r.status_code == 200, f"create failed: {r.status_code} {r.text}"
        doc = r.json()
        CREATED_IDS.append(doc["id"])
        pytest.multi_id = doc["id"]

        assert doc["operational_cost"] == 80000, f"operational_cost={doc['operational_cost']}"
        assert len(doc["operational_items"]) == 2
        amounts = sorted([o["amount"] for o in doc["operational_items"]])
        assert amounts == [30000, 50000]
        notes = sorted([o["note"] for o in doc["operational_items"]])
        assert notes == ["Air", "Listrik"]

        # selisih = (cash+qris+discount+operational_cost) - total_omzet
        expected_sel = (doc["total_cash"] + doc["total_qris"] + doc["discount"] + doc["operational_cost"]) - doc["total_omzet"]
        assert doc["selisih"] == expected_sel, f"selisih mismatch {doc['selisih']} vs {expected_sel}"
        # profit
        expected_profit = doc["total_gross_profit"] - doc["discount"] - doc["operational_cost"]
        assert doc["profit"] == expected_profit
        assert doc["net_profit"] == expected_profit

    def test_02_backward_compat_single(self, staff_session, products):
        body = {
            "date": "2099-12-01",
            "items": _build_items(products, 0),
            "total_cash": 10000,
            "total_qris": 5000,
            "operational_cost": 25000,
        }
        for i in range(5):
            r = staff_session.post(f"{API}/closings", json=body, timeout=60)
            if r.status_code == 400 and "closing" in r.text.lower():
                body["date"] = f"2099-12-{2+i:02d}"
                continue
            break
        assert r.status_code == 200, r.text
        doc = r.json()
        CREATED_IDS.append(doc["id"])
        assert doc["operational_cost"] == 25000
        assert isinstance(doc["operational_items"], list) and len(doc["operational_items"]) == 1
        assert doc["operational_items"][0]["amount"] == 25000
        assert doc["operational_items"][0]["note"] == ""

    def test_03_get_list_includes_fields(self, owner_session):
        r = owner_session.get(f"{API}/closings", timeout=30)
        assert r.status_code == 200, r.text
        arr = r.json()
        found = [c for c in arr if c["id"] in CREATED_IDS]
        assert len(found) >= 2, f"expected 2 test closings, got {len(found)}"
        for c in found:
            assert "operational_items" in c
            assert "operational_cost" in c
            assert isinstance(c["operational_items"], list)

    def test_04_edit_multi_op(self, owner_session):
        cid = getattr(pytest, "multi_id", None) or CREATED_IDS[0]
        body = {
            "operational_items": [
                {"amount": 60000, "note": "Gaji"},
                {"amount": 10000, "note": "Transport"},
            ]
        }
        r = owner_session.put(f"{API}/closings/{cid}", json=body, timeout=30)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["operational_cost"] == 70000
        assert len(doc["operational_items"]) == 2
        notes = sorted([o["note"] for o in doc["operational_items"]])
        assert notes == ["Gaji", "Transport"]
        # profit recomputed
        expected_profit = doc["total_gross_profit"] - doc["discount"] - doc["operational_cost"]
        assert doc["profit"] == expected_profit
        expected_sel = (doc["total_cash"] + doc["total_qris"] + doc["discount"] + doc["operational_cost"]) - doc["total_omzet"]
        assert doc["selisih"] == expected_sel
