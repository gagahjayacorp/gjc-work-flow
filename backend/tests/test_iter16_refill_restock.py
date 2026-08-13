"""Iteration 16: Backend regression for refill dedupe + branches list for warehouse_admin."""
import os
import time
import requests
import pytest

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE}/api"

STAFF = ("cabang1@gagahjaya.com", "cabang123")
ADMIN = ("gudang@gagahjaya.com", "gudang123")


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=20)
    assert r.status_code == 200, f"login failed {email}: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def staff():
    return _login(*STAFF)


@pytest.fixture(scope="module")
def admin():
    return _login(*ADMIN)


# BUG FIX #2 — /branches for warehouse_admin must return all 5 branches
def test_branches_for_warehouse_admin(admin):
    r = admin.get(f"{API}/branches", timeout=15)
    assert r.status_code == 200, r.text
    data = r.json()
    assert isinstance(data, list)
    names = [b["name"] for b in data]
    # Must include all 5 branches
    for i in range(1, 6):
        assert any(f"Cabang {i}" == n for n in names), f"Missing Cabang {i} in {names}"


def test_branches_for_owner():
    s = _login("gagahjayacorp@gmail.com", "gudang123")
    r = s.get(f"{API}/branches", timeout=15)
    assert r.status_code == 200
    assert len(r.json()) >= 5


# BUG FIX #1 — single POST /refills creates exactly one record
def test_refill_single_create(staff):
    # Get one product with warehouse stock > 0
    prods = staff.get(f"{API}/products", timeout=15).json()
    assert prods, "no products"
    pid = prods[0]["id"]

    # Count before
    before = staff.get(f"{API}/refills", timeout=15).json()
    n_before = len(before)

    note = f"TEST_ITER16_{int(time.time())}"
    body = {"note": note, "items": [{"product_id": pid, "requested_qty": 1}]}
    r = staff.post(f"{API}/refills", json=body, timeout=20)
    assert r.status_code in (200, 201), r.text

    after = staff.get(f"{API}/refills", timeout=15).json()
    matches = [x for x in after if x.get("note") == note]
    assert len(matches) == 1, f"Expected exactly 1 refill with note, got {len(matches)}"
    assert len(after) == n_before + 1


# NEW — restock prefill endpoint works for admin (needed for draft feature)
def test_restock_prefill_admin(admin):
    branches = admin.get(f"{API}/branches", timeout=15).json()
    bid = branches[0]["id"]
    r = admin.get(f"{API}/restocks/prefill/{bid}", timeout=20)
    assert r.status_code == 200, r.text
    data = r.json()
    assert "products" in data
    assert isinstance(data["products"], list)
