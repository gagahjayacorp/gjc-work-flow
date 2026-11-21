# Iteration 33: POST /api/closings response for branch_staff (no profit fields) + selisih formula
import os
import math
import uuid
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}

_created = {"branches": [], "users": [], "closing_ids": []}


def _login(creds):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json=creds, timeout=30)
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="module")
def owner():
    return _login(OWNER)


@pytest.fixture(scope="module")
def product(owner):
    prods = [p for p in owner.get(f"{API}/products", timeout=30).json() if p.get("active", True) and (p.get("price") or 0) > 0]
    assert prods
    return prods[0]


@pytest.fixture(scope="module", autouse=True)
def cleanup(owner):
    yield
    mc = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
    db = mc[os.environ.get("DB_NAME", "test_database")]
    for uid in _created["users"]:
        owner.delete(f"{API}/users/{uid}", timeout=30)
    for bid in _created["branches"]:
        ids = [c["id"] for c in db.closings.find({"branch_id": bid}, {"id": 1})]
        if ids:
            db.balance_moves.delete_many({"ref": {"$in": ids}})
        db.closings.delete_many({"branch_id": bid})
        owner.delete(f"{API}/branches/{bid}", timeout=30)
        db.branch_stock.delete_many({"branch_id": bid})


def _setup_staff(owner, product, n_sold):
    tag = uuid.uuid4().hex[:6]
    b = owner.post(f"{API}/branches", json={"name": f"TEST_Popup_{tag}", "code": f"T{tag}"}, timeout=30).json()
    _created["branches"].append(b["id"])
    email = f"test_popup_{tag}@example.com"
    u = owner.post(f"{API}/users", json={"email": email, "password": "test1234", "name": f"TEST_Staff_{tag}", "role": "branch_staff", "branch_id": b["id"]}, timeout=30)
    assert u.status_code == 200, u.text
    _created["users"].append(u.json()["id"])
    r = owner.post(f"{API}/stock/set-initial", json={"target": b["id"], "items": [{"product_id": product["id"], "qty": n_sold + 10}], "confirm": True}, timeout=30)
    assert r.status_code == 200, r.text
    return _login({"email": email, "password": "test1234"})


def _n_sold(product):
    return max(1, math.ceil(30000 / product["price"]))


# Staff closing: response contains only safe fields, and selisih matches formula
@pytest.mark.parametrize("delta", [5000, 15000, -15000, -20000, 20000, 0])
def test_staff_closing_response_and_selisih(owner, product, delta):
    n = _n_sold(product)
    staff = _setup_staff(owner, product, n)
    omzet_sys = n * product["price"]
    # mix: cash + qris + diskon partai + operasional
    qris, partai, ops = 1000, 500, 1500
    cash = omzet_sys + delta - qris - partai - ops
    assert cash >= 0
    body = {"items": [{"product_id": product["id"], "closing_qty": 10}], "total_cash": cash, "total_qris": qris,
            "bundling_25": 0, "bundling_29": 0, "diskon_partai": partai, "operational_cost": ops,
            "operational_items": [{"amount": ops, "note": "TEST_ops"}]}
    r = staff.post(f"{API}/closings", json=body, timeout=30)
    assert r.status_code == 200, r.text
    data = r.json()
    _created["closing_ids"].append(data["id"])
    assert set(data.keys()) == {"id", "date", "branch_name", "selisih", "created_at"}, data.keys()
    for k in ("profit", "total_gross_profit", "total_hpp", "net_profit", "items"):
        assert k not in data
    assert data["selisih"] == pytest.approx(delta)
    # owner view of the closing still has full fields
    lst = owner.get(f"{API}/closings", timeout=30).json()
    c = next((x for x in lst if x["id"] == data["id"]), None)
    assert c is not None
    assert "total_gross_profit" in c and "total_hpp" in c
    assert c["selisih"] == pytest.approx(delta)
    # duplicate closing same date rejected
    r2 = staff.post(f"{API}/closings", json=body, timeout=30)
    assert r2.status_code == 400


def test_owner_cannot_post_closing(owner, product):
    r = owner.post(f"{API}/closings", json={"items": [{"product_id": product["id"], "closing_qty": 1}], "total_cash": 0, "total_qris": 0}, timeout=30)
    assert r.status_code == 403
