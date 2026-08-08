"""End-to-end backend tests for Gagah Jaya inventory app.
Covers: auth, RBAC, product creation, inbound, refill handover flow (pending -> shipped -> completed and dispute loop),
closing calculation, and stock conservation.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN = ("gagahjayacorp@gmail.com", "gudang123")
STAFF1 = ("cabang1@gagahjaya.com", "cabang123")
STAFF2 = ("cabang2@gagahjaya.com", "cabang123")


def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    # bearer token from cookie
    at = r.cookies.get("access_token")
    assert at, "access_token cookie missing"
    return {"Authorization": f"Bearer {at}"}, r.json()


@pytest.fixture(scope="session")
def admin_h():
    h, _ = login(*ADMIN)
    return h


@pytest.fixture(scope="session")
def staff1_h():
    h, u = login(*STAFF1)
    assert u["branch_id"] == "branch-1"
    return h


@pytest.fixture(scope="session")
def staff2_h():
    h, _ = login(*STAFF2)
    return h


# ---------------- Auth ----------------
class TestAuth:
    def test_login_admin(self):
        _, u = login(*ADMIN)
        assert u["role"] == "warehouse_admin"

    def test_login_staff(self):
        _, u = login(*STAFF1)
        assert u["role"] == "branch_staff"
        assert u["branch_id"] == "branch-1"

    def test_login_invalid(self):
        r = requests.post(f"{API}/auth/login", json={"email": "x@y.z", "password": "wrong"})
        assert r.status_code == 401

    def test_me_requires_auth(self):
        r = requests.get(f"{API}/auth/me")
        assert r.status_code == 401


# ---------------- RBAC ----------------
class TestRBAC:
    def test_staff_cannot_create_product(self, staff1_h):
        r = requests.post(f"{API}/products", headers=staff1_h, json={"name": "X"})
        assert r.status_code == 403

    def test_staff_cannot_create_inbound(self, staff1_h):
        r = requests.post(f"{API}/inbounds", headers=staff1_h, json={"supplier": "S", "items": []})
        assert r.status_code == 403

    def test_staff_cannot_view_warehouse_stock(self, staff1_h):
        r = requests.get(f"{API}/warehouse/stock", headers=staff1_h)
        assert r.status_code == 403

    def test_staff_cannot_view_other_branch_stock(self, staff1_h):
        r = requests.get(f"{API}/branch-stock/branch-2", headers=staff1_h)
        assert r.status_code == 403

    def test_staff_can_view_own_branch_stock(self, staff1_h):
        r = requests.get(f"{API}/branch-stock/branch-1", headers=staff1_h)
        assert r.status_code == 200

    def test_admin_cannot_create_refill(self, admin_h):
        r = requests.post(f"{API}/refills", headers=admin_h, json={"items": [{"product_id": "x", "requested_qty": 1}]})
        assert r.status_code == 403


# ---------------- Products ----------------
class TestProducts:
    def test_admin_create_product(self, admin_h):
        name = f"TEST_Produk_{uuid.uuid4().hex[:6]}"
        r = requests.post(f"{API}/products", headers=admin_h, json={"name": name, "sku_code": "T001", "unit": "pcs"})
        assert r.status_code == 200
        assert r.json()["name"] == name
        # verify GET
        lst = requests.get(f"{API}/products", headers=admin_h).json()
        assert any(p["name"] == name for p in lst)
        # alphabetical
        names = [p["name"].lower() for p in lst]
        assert names == sorted(names)


# ---------------- Full flow: inbound -> refill -> receive -> closing ----------------
@pytest.fixture(scope="module")
def two_products(admin_h):
    """Get 2 existing product ids to work with (from seeded)."""
    r = requests.get(f"{API}/products", headers=admin_h)
    prods = r.json()
    assert len(prods) >= 2
    return prods[0]["id"], prods[1]["id"]


def _get_warehouse_qty(admin_h, pid):
    rows = requests.get(f"{API}/warehouse/stock", headers=admin_h).json()
    for r in rows:
        if r["product_id"] == pid:
            return r["qty"]
    return 0


def _get_branch_qty(headers, branch_id, pid):
    rows = requests.get(f"{API}/branch-stock/{branch_id}", headers=headers).json()
    for r in rows:
        if r["product_id"] == pid:
            return r["qty"]
    return 0


class TestFullFlow:
    def test_inbound_increases_warehouse(self, admin_h, two_products):
        p1, p2 = two_products
        wh_before_p1 = _get_warehouse_qty(admin_h, p1)
        wh_before_p2 = _get_warehouse_qty(admin_h, p2)
        r = requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_Supplier",
            "items": [{"product_id": p1, "qty": 100}, {"product_id": p2, "qty": 50}]
        })
        assert r.status_code == 200
        assert _get_warehouse_qty(admin_h, p1) == wh_before_p1 + 100
        assert _get_warehouse_qty(admin_h, p2) == wh_before_p2 + 50

    def test_refill_flow_complete(self, admin_h, staff1_h, two_products):
        p1, p2 = two_products
        # ensure some warehouse stock
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_Supplier2",
            "items": [{"product_id": p1, "qty": 200}, {"product_id": p2, "qty": 200}]
        })
        wh_p1_before = _get_warehouse_qty(admin_h, p1)
        wh_p2_before = _get_warehouse_qty(admin_h, p2)
        br_p1_before = _get_branch_qty(staff1_h, "branch-1", p1)
        br_p2_before = _get_branch_qty(staff1_h, "branch-1", p2)

        # staff creates refill
        r = requests.post(f"{API}/refills", headers=staff1_h, json={
            "note": "TEST refill",
            "items": [{"product_id": p1, "requested_qty": 20}, {"product_id": p2, "requested_qty": 10}]
        })
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        assert r.json()["status"] == "pending"

        # admin ships (adjust p1 to 15)
        r = requests.put(f"{API}/refills/{rid}/ship", headers=admin_h, json={
            "note": "shipping",
            "items": [{"product_id": p1, "shipped_qty": 15}, {"product_id": p2, "shipped_qty": 10}]
        })
        assert r.status_code == 200
        assert r.json()["status"] == "shipped"
        # CRITICAL: stock must NOT change at ship
        assert _get_warehouse_qty(admin_h, p1) == wh_p1_before, "warehouse changed at ship (should not)"
        assert _get_branch_qty(staff1_h, "branch-1", p1) == br_p1_before, "branch changed at ship (should not)"

        # staff confirms receipt
        r = requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm",
            "items": [{"product_id": p1, "received_qty": 15}, {"product_id": p2, "received_qty": 10}]
        })
        assert r.status_code == 200
        assert r.json()["status"] == "completed"
        # Stock should move now
        assert _get_warehouse_qty(admin_h, p1) == wh_p1_before - 15
        assert _get_warehouse_qty(admin_h, p2) == wh_p2_before - 10
        assert _get_branch_qty(staff1_h, "branch-1", p1) == br_p1_before + 15
        assert _get_branch_qty(staff1_h, "branch-1", p2) == br_p2_before + 10

    def test_dispute_flow(self, admin_h, staff1_h, two_products):
        p1, _ = two_products
        # ensure stock
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_Supplier3", "items": [{"product_id": p1, "qty": 100}]
        })
        wh_before = _get_warehouse_qty(admin_h, p1)
        br_before = _get_branch_qty(staff1_h, "branch-1", p1)

        # create + ship
        rid = requests.post(f"{API}/refills", headers=staff1_h, json={
            "items": [{"product_id": p1, "requested_qty": 10}]
        }).json()["id"]
        requests.put(f"{API}/refills/{rid}/ship", headers=admin_h, json={
            "items": [{"product_id": p1, "shipped_qty": 10}]
        })
        # dispute: received only 8
        r = requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "dispute", "note": "kurang 2",
            "items": [{"product_id": p1, "received_qty": 8}]
        })
        assert r.status_code == 200
        assert r.json()["status"] == "disputed"
        # No stock movement during dispute
        assert _get_warehouse_qty(admin_h, p1) == wh_before
        assert _get_branch_qty(staff1_h, "branch-1", p1) == br_before

        # admin re-ships adjusted
        r = requests.put(f"{API}/refills/{rid}/ship", headers=admin_h, json={
            "items": [{"product_id": p1, "shipped_qty": 8}]
        })
        assert r.status_code == 200
        assert r.json()["status"] == "shipped"

        # staff confirms
        r = requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm",
            "items": [{"product_id": p1, "received_qty": 8}]
        })
        assert r.status_code == 200
        assert r.json()["status"] == "completed"
        assert _get_warehouse_qty(admin_h, p1) == wh_before - 8
        assert _get_branch_qty(staff1_h, "branch-1", p1) == br_before + 8


class TestClosing:
    def test_closing_computation(self, admin_h, staff1_h, two_products):
        p1, _ = two_products
        # Ensure inbound & a completed refill today so opening/refilled works.
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_ClosingSupp", "items": [{"product_id": p1, "qty": 100}]
        })
        rid = requests.post(f"{API}/refills", headers=staff1_h, json={
            "items": [{"product_id": p1, "requested_qty": 20}]
        }).json()["id"]
        requests.put(f"{API}/refills/{rid}/ship", headers=admin_h, json={
            "items": [{"product_id": p1, "shipped_qty": 20}]
        })
        requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm", "items": [{"product_id": p1, "received_qty": 20}]
        })

        br_before = _get_branch_qty(staff1_h, "branch-1", p1)
        closing_qty = max(br_before - 5, 0)  # simulate 5 sold since opening
        r = requests.post(f"{API}/closings", headers=staff1_h, json={
            "items": [{"product_id": p1, "closing_qty": closing_qty}]
        })
        assert r.status_code == 200, r.text
        data = r.json()
        item = next(i for i in data["items"] if i["product_id"] == p1)
        # sold = current - closing = br_before - closing_qty
        assert item["closing"] == closing_qty
        assert item["sold"] == br_before - closing_qty
        # opening = current - refilled_today
        assert item["opening"] == br_before - item["refilled"]
        # branch stock updates to closing
        assert _get_branch_qty(staff1_h, "branch-1", p1) == closing_qty


class TestDashboard:
    def test_admin_dashboard(self, admin_h):
        r = requests.get(f"{API}/dashboard", headers=admin_h)
        assert r.status_code == 200
        d = r.json()
        assert d["role"] == "warehouse_admin"
        assert "warehouse_total" in d and "pending_refills" in d

    def test_staff_dashboard(self, staff1_h):
        r = requests.get(f"{API}/dashboard", headers=staff1_h)
        assert r.status_code == 200
        d = r.json()
        assert d["role"] == "branch_staff"
        assert "branch_total" in d
