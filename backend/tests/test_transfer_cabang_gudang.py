"""Tests for Transfer Stok Cabang -> Gudang feature.

Creates only TEST_-prefixed branches/users/products and tears them down at the end.
"""
import os
import time
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

OWNER_EMAIL = "gagahjayacorp@gmail.com"
OWNER_PASS = "gudang123"

TAG = f"TEST_{uuid.uuid4().hex[:6]}"


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, f"login failed {email}: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def owner():
    return _login(OWNER_EMAIL, OWNER_PASS)


@pytest.fixture(scope="module")
def ctx(owner):
    """Create TEST_ branch, two staff users (branch A & B), one warehouse_admin, one product with initial branch stock."""
    data = {"created": [], "branches": [], "users": [], "products": []}

    # Create TEST_ branch A
    r = owner.post(f"{API}/branches", json={"name": f"{TAG}_BranchA", "code": TAG + "A"})
    assert r.status_code == 200, r.text
    branch_a = r.json()
    data["branches"].append(branch_a)

    # Branch B (for cross-branch cancel test)
    r = owner.post(f"{API}/branches", json={"name": f"{TAG}_BranchB", "code": TAG + "B"})
    assert r.status_code == 200
    branch_b = r.json()
    data["branches"].append(branch_b)

    # Staff A
    staff_a_email = f"{TAG.lower()}_sa@test.local"
    staff_pass = "staffpass123"
    r = owner.post(f"{API}/users", json={
        "email": staff_a_email, "password": staff_pass, "name": f"{TAG}_StaffA",
        "role": "branch_staff", "branch_id": branch_a["id"],
    })
    assert r.status_code == 200, r.text
    data["users"].append(r.json())

    # Staff B
    staff_b_email = f"{TAG.lower()}_sb@test.local"
    r = owner.post(f"{API}/users", json={
        "email": staff_b_email, "password": staff_pass, "name": f"{TAG}_StaffB",
        "role": "branch_staff", "branch_id": branch_b["id"],
    })
    assert r.status_code == 200, r.text
    data["users"].append(r.json())

    # Warehouse admin
    wh_email = f"{TAG.lower()}_wh@test.local"
    r = owner.post(f"{API}/users", json={
        "email": wh_email, "password": staff_pass, "name": f"{TAG}_WH",
        "role": "warehouse_admin",
    })
    assert r.status_code == 200, r.text
    data["users"].append(r.json())

    # Create product (needs warehouse role). Use warehouse admin session
    wh = _login(wh_email, staff_pass)
    r = wh.post(f"{API}/products", json={
        "name": f"{TAG}_Prod", "sku_code": TAG, "category": "TESTCAT", "unit": "pcs",
        "price": 10000, "cost_price": 5000, "active": True,
    })
    assert r.status_code == 200, r.text
    product = r.json()
    data["products"].append(product)

    # Set initial branch stock = 100 for branch A, and 50 for branch B via owner
    r = owner.post(f"{API}/stock/set-initial", json={
        "target": branch_a["id"], "items": [{"product_id": product["id"], "qty": 100}], "confirm": True,
    })
    assert r.status_code == 200, r.text
    r = owner.post(f"{API}/stock/set-initial", json={
        "target": branch_b["id"], "items": [{"product_id": product["id"], "qty": 50}], "confirm": True,
    })
    assert r.status_code == 200, r.text

    # Warehouse stock init = 0 (default), set to 0 explicitly
    r = owner.post(f"{API}/stock/set-initial", json={
        "target": "warehouse", "items": [{"product_id": product["id"], "qty": 0}], "confirm": True,
    })
    assert r.status_code == 200, r.text

    ctx = {
        "data": data, "owner": owner, "wh": wh,
        "branch_a": branch_a, "branch_b": branch_b, "product": product,
        "staff_a_email": staff_a_email, "staff_b_email": staff_b_email,
        "wh_email": wh_email, "pwd": staff_pass,
    }
    yield ctx

    # ------ Teardown ------
    try:
        pid = product["id"]
        ba, bb = branch_a["id"], branch_b["id"]
        # Delete transfers created for these branches
        for b in (ba, bb):
            r = owner.get(f"{API}/transfers")
            if r.status_code == 200:
                for t in r.json():
                    if t.get("branch_id") == b:
                        # No API for deletion; best effort via direct db not available. Leave as TEST_ tagged.
                        pass
        # Delete products (bulk)
        wh.post(f"{API}/products/bulk-delete", json={"ids": [pid]})
        # Delete users
        for u in data["users"]:
            owner.delete(f"{API}/users/{u['id']}")
        # Try delete branches (requires no users)
        for b in data["branches"]:
            owner.delete(f"{API}/branches/{b['id']}")
    except Exception as e:
        print("teardown error:", e)


# -------------- Tests --------------

def test_staff_available(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    r = staff.get(f"{API}/transfers/available")
    assert r.status_code == 200, r.text
    data = r.json()
    assert ctx["product"]["id"] in data
    assert data[ctx["product"]["id"]] == 100


def test_create_over_available_400(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    r = staff.post(f"{API}/transfers", json={
        "note": "over", "items": [{"product_id": ctx["product"]["id"], "qty": 500}]
    })
    assert r.status_code == 400
    assert "melebihi" in r.text.lower() or "stok" in r.text.lower()


def test_create_valid_pending_and_stock_unchanged(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    r = staff.post(f"{API}/transfers", json={
        "note": "p1", "items": [{"product_id": ctx["product"]["id"], "qty": 10}]
    })
    assert r.status_code == 200, r.text
    t = r.json()
    assert t["status"] == "pending"
    ctx["transfer_pending_1"] = t["id"]

    # available should decrease by 10
    r = staff.get(f"{API}/transfers/available")
    assert r.json()[ctx["product"]["id"]] == 90

    # branch_stock unchanged (still 100) - check via owner
    r = ctx["owner"].get(f"{API}/branch-stock/{ctx['branch_a']['id']}")
    rows = {x["product_id"]: x["qty"] for x in r.json()}
    assert rows[ctx["product"]["id"]] == 100

    # warehouse_stock unchanged (still 0)
    r = ctx["wh"].get(f"{API}/warehouse/stock")
    whrows = {x["product_id"]: x["qty"] for x in r.json()}
    assert whrows[ctx["product"]["id"]] == 0


def test_closing_blocked_while_pending(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    r = staff.post(f"{API}/closings", json={
        "items": [{"product_id": ctx["product"]["id"], "closing_qty": 90}],
        "total_cash": 0, "total_qris": 0, "operational_items": [],
    })
    assert r.status_code == 400
    assert "transfer" in r.text.lower()


def test_cancel_pending_as_staff(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    tid = ctx["transfer_pending_1"]
    r = staff.put(f"{API}/transfers/{tid}/cancel")
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "cancelled"
    # second cancel -> 409
    r = staff.put(f"{API}/transfers/{tid}/cancel")
    assert r.status_code == 409


def test_cross_branch_cannot_cancel(ctx):
    staff_a = _login(ctx["staff_a_email"], ctx["pwd"])
    staff_b = _login(ctx["staff_b_email"], ctx["pwd"])
    r = staff_a.post(f"{API}/transfers", json={
        "note": "cross", "items": [{"product_id": ctx["product"]["id"], "qty": 5}]
    })
    assert r.status_code == 200
    tid = r.json()["id"]
    ctx["transfer_cross"] = tid
    # Staff B tries to cancel A's transfer -> should be 409 (not found by branch filter)
    r = staff_b.put(f"{API}/transfers/{tid}/cancel")
    assert r.status_code == 409
    # Clean up: staff A cancel
    r = staff_a.put(f"{API}/transfers/{tid}/cancel")
    assert r.status_code == 200


def test_warehouse_confirm_with_diff(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    r = staff.post(f"{API}/transfers", json={
        "note": "to-confirm", "items": [{"product_id": ctx["product"]["id"], "qty": 20}]
    })
    assert r.status_code == 200
    tid = r.json()["id"]
    ctx["confirmed_tid"] = tid

    # Staff cannot confirm
    r = staff.put(f"{API}/transfers/{tid}/confirm", json={"note": "", "items": []})
    assert r.status_code == 403

    # Warehouse confirm with received_qty = 18
    r = ctx["wh"].put(f"{API}/transfers/{tid}/confirm", json={
        "note": "received short", "items": [{"product_id": ctx["product"]["id"], "received_qty": 18}]
    })
    assert r.status_code == 200, r.text
    t = r.json()
    assert t["status"] == "completed"
    assert t["has_discrepancy"] is True
    item = t["items"][0]
    assert item["qty"] == 20
    assert item["received_qty"] == 18
    assert item["diff"] == -2

    # branch_stock -= 20 (sent): 100 -> 80
    r = ctx["owner"].get(f"{API}/branch-stock/{ctx['branch_a']['id']}")
    rows = {x["product_id"]: x["qty"] for x in r.json()}
    assert rows[ctx["product"]["id"]] == 80, rows

    # warehouse_stock += 18
    r = ctx["wh"].get(f"{API}/warehouse/stock")
    whrows = {x["product_id"]: x["qty"] for x in r.json()}
    assert whrows[ctx["product"]["id"]] == 18, whrows

    # Second confirm -> 409
    r = ctx["wh"].put(f"{API}/transfers/{tid}/confirm", json={
        "note": "", "items": [{"product_id": ctx["product"]["id"], "received_qty": 18}]
    })
    assert r.status_code == 409


def test_reject_requires_note_and_role(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    # Create pending transfer
    r = staff.post(f"{API}/transfers", json={
        "note": "to-reject", "items": [{"product_id": ctx["product"]["id"], "qty": 3}]
    })
    assert r.status_code == 200
    tid = r.json()["id"]

    # staff cannot reject
    r = staff.put(f"{API}/transfers/{tid}/reject", json={"note": "no"})
    assert r.status_code == 403

    # Owner reject without note -> 400
    r = ctx["owner"].put(f"{API}/transfers/{tid}/reject", json={"note": "   "})
    assert r.status_code == 400

    # Owner reject with note -> OK
    r = ctx["owner"].put(f"{API}/transfers/{tid}/reject", json={"note": "stok cukup"})
    assert r.status_code == 200
    assert r.json()["status"] == "rejected"


def test_running_includes_transferred(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    r = staff.get(f"{API}/closings/running")
    assert r.status_code == 200
    data = r.json()
    row = data[ctx["product"]["id"]]
    # opening 100, refilled 0, restocked 0, transferred_out 20 -> running 80
    assert row["transferred"] == 20
    assert row["running"] == row["opening"] + row["refilled"] + row["restocked"] - row["transferred"]
    assert row["running"] == 80


def test_closing_uses_transferred_and_omzet(ctx):
    staff = _login(ctx["staff_a_email"], ctx["pwd"])
    # Create closing with closing_qty 70 -> sold = 100+0+0-20-70 = 10
    r = staff.post(f"{API}/closings", json={
        "items": [{"product_id": ctx["product"]["id"], "closing_qty": 70}],
        "total_cash": 100000, "total_qris": 0, "operational_items": [],
    })
    assert r.status_code == 200, r.text
    c = r.json()
    ctx["closing_id"] = c["id"]
    item = c["items"][0]
    assert item["transferred_out"] == 20
    assert item["sold"] == 10
    assert item["omzet"] == 10 * 10000  # 100,000
    # Transfer is NOT omzet: total_omzet_system should equal only sold*price
    assert c["total_omzet_system"] == 100000


def test_owner_edit_closing_keeps_transferred_formula(ctx):
    cid = ctx["closing_id"]
    r = ctx["owner"].put(f"{API}/closings/{cid}", json={
        "items": [{"product_id": ctx["product"]["id"], "closing_qty": 60}],
    })
    assert r.status_code == 200, r.text
    c = r.json()
    item = c["items"][0]
    assert item["transferred_out"] == 20
    # sold = 100 + 0 + 0 - 20 - 60 = 20
    assert item["sold"] == 20
    assert item["omzet"] == 20 * 10000
