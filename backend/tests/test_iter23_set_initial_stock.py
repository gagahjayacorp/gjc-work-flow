"""Tests for POST /api/stock/set-initial (iteration 23)."""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}
ADMIN_GUDANG = {"email": "gudang@gagahjaya.com", "password": "gudang123"}
STAFF_CABANG = {"email": "cabang1@gagahjaya.com", "password": "cabang123"}


def _login(creds):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json=creds, timeout=30)
    assert r.status_code == 200, f"login {creds['email']} failed: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def owner():
    return _login(OWNER)


@pytest.fixture(scope="module")
def admin_gudang():
    return _login(ADMIN_GUDANG)


@pytest.fixture(scope="module")
def staff_cabang():
    return _login(STAFF_CABANG)


@pytest.fixture(scope="module")
def products(owner):
    r = owner.get(f"{API}/products", timeout=30)
    assert r.status_code == 200
    prods = [p for p in r.json() if p.get("active", True)]
    assert len(prods) >= 2, "need at least 2 active products"
    return prods


@pytest.fixture(scope="module")
def branches(owner):
    r = owner.get(f"{API}/branches", timeout=30)
    assert r.status_code == 200
    br = r.json()
    assert len(br) >= 1
    return br


def _get_warehouse_qty(sess, pid):
    r = sess.get(f"{API}/warehouse/stock", timeout=30)
    assert r.status_code == 200
    for row in r.json():
        if row["product_id"] == pid:
            return row["qty"]
    return 0


def _get_branch_qty(sess, bid, pid):
    r = sess.get(f"{API}/branch-stock/{bid}", timeout=30)
    assert r.status_code == 200
    for row in r.json():
        if row["product_id"] == pid:
            return row["qty"]
    return 0


def test_set_initial_warehouse_absolute(owner, products):
    p = products[0]
    original = _get_warehouse_qty(owner, p["id"])
    target_qty = 12345
    try:
        r = owner.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": p["id"], "qty": target_qty}]}, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True and data.get("updated") == 1
        assert _get_warehouse_qty(owner, p["id"]) == target_qty
    finally:
        owner.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": p["id"], "qty": original}]}, timeout=30)


def test_set_initial_branch_absolute(owner, products, branches):
    p = products[0]
    b = branches[0]
    original = _get_branch_qty(owner, b["id"], p["id"])
    target_qty = 777
    try:
        r = owner.post(f"{API}/stock/set-initial", json={"target": b["id"], "items": [{"product_id": p["id"], "qty": target_qty}]}, timeout=30)
        assert r.status_code == 200, r.text
        assert _get_branch_qty(owner, b["id"], p["id"]) == target_qty
    finally:
        owner.post(f"{API}/stock/set-initial", json={"target": b["id"], "items": [{"product_id": p["id"], "qty": original}]}, timeout=30)


def test_set_initial_no_restock_or_closing_doc(owner, products):
    """Verify counts of restocks and closings do not change after set-initial."""
    def _count(path):
        r = owner.get(f"{API}/{path}", timeout=30)
        if r.status_code != 200:
            return None
        return len(r.json())

    before_restocks = _count("restocks")
    before_closings = _count("closings")

    p = products[0]
    original = _get_warehouse_qty(owner, p["id"])
    try:
        r = owner.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": p["id"], "qty": original + 1}]}, timeout=30)
        assert r.status_code == 200
        after_restocks = _count("restocks")
        after_closings = _count("closings")
        if before_restocks is not None and after_restocks is not None:
            assert after_restocks == before_restocks, "restocks count changed unexpectedly"
        if before_closings is not None and after_closings is not None:
            assert after_closings == before_closings, "closings count changed unexpectedly"
    finally:
        owner.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": p["id"], "qty": original}]}, timeout=30)


def test_set_initial_forbidden_admin_gudang(admin_gudang, products):
    p = products[0]
    r = admin_gudang.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": p["id"], "qty": 1}]}, timeout=30)
    assert r.status_code == 403, f"expected 403 got {r.status_code} {r.text}"


def test_set_initial_forbidden_staff_cabang(staff_cabang, products):
    p = products[0]
    r = staff_cabang.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": p["id"], "qty": 1}]}, timeout=30)
    assert r.status_code == 403


def test_set_initial_branch_not_found(owner, products):
    p = products[0]
    r = owner.post(f"{API}/stock/set-initial", json={"target": "nonexistent-branch-xyz", "items": [{"product_id": p["id"], "qty": 1}]}, timeout=30)
    assert r.status_code == 404


def test_set_initial_multiple_items(owner, products):
    items_orig = [(p["id"], _get_warehouse_qty(owner, p["id"])) for p in products[:3]]
    try:
        payload = {"target": "warehouse", "items": [{"product_id": pid, "qty": 50 + i} for i, (pid, _) in enumerate(items_orig)]}
        r = owner.post(f"{API}/stock/set-initial", json=payload, timeout=30)
        assert r.status_code == 200
        for i, (pid, _) in enumerate(items_orig):
            assert _get_warehouse_qty(owner, pid) == 50 + i
    finally:
        owner.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": pid, "qty": q} for pid, q in items_orig]}, timeout=30)
