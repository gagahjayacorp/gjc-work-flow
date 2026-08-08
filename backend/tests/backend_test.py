"""End-to-end backend tests for StokFlow (Gagah Jaya) inventory app.

Covers 3-role setup (owner / warehouse_admin / branch_staff):
- Auth (login all 3 roles, /auth/me returns correct role, invalid creds 401)
- RBAC (staff cross-branch 403, staff on warehouse endpoints 403, admin cannot create refill)
- Products (admin gudang creates product with category+price, alpha-sorted list)
- Inbound increases warehouse stock
- Full refill handover: create -> ship (no stock movement) -> confirm (stock moves)
- Dispute -> re-ship -> confirm
- Closing profit calc: sold = current - closing_qty, omzet = sold*price,
    profit = total_omzet - discount - operational_cost, branch_stock updated to closing
- Dashboard: owner returns branches[] with stock/sold/omzet/profit; staff returns branch_total
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

OWNER = ("gagahjayacorp@gmail.com", "gudang123")
ADMIN = ("gudang@gagahjaya.com", "gudang123")
STAFF1 = ("cabang1@gagahjaya.com", "cabang123")
STAFF2 = ("cabang2@gagahjaya.com", "cabang123")


def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, f"login {email} failed: {r.status_code} {r.text}"
    at = r.cookies.get("access_token")
    assert at, "access_token cookie missing"
    return {"Authorization": f"Bearer {at}"}, r.json()


@pytest.fixture(scope="session")
def owner_h():
    h, u = login(*OWNER)
    assert u["role"] == "owner"
    return h


@pytest.fixture(scope="session")
def admin_h():
    h, u = login(*ADMIN)
    assert u["role"] == "warehouse_admin"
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
    def test_login_owner(self):
        _, u = login(*OWNER)
        assert u["role"] == "owner"

    def test_login_admin_gudang(self):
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

    def test_me_returns_role(self, staff1_h):
        r = requests.get(f"{API}/auth/me", headers=staff1_h)
        assert r.status_code == 200
        assert r.json()["role"] == "branch_staff"


# ---------------- RBAC ----------------
class TestRBAC:
    def test_staff_cannot_create_product(self, staff1_h):
        r = requests.post(f"{API}/products", headers=staff1_h, json={"name": "X", "price": 1000})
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

    def test_owner_cannot_create_refill(self, owner_h):
        r = requests.post(f"{API}/refills", headers=owner_h, json={"items": [{"product_id": "x", "requested_qty": 1}]})
        assert r.status_code == 403

    def test_owner_can_view_warehouse(self, owner_h):
        r = requests.get(f"{API}/warehouse/stock", headers=owner_h)
        assert r.status_code == 200


# ---------------- Products ----------------
class TestProducts:
    def test_admin_create_product_with_category_price(self, admin_h):
        name = f"TEST_Produk_{uuid.uuid4().hex[:6]}"
        r = requests.post(f"{API}/products", headers=admin_h, json={
            "name": name, "category": "Snack", "price": 5500, "unit": "pcs"
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["name"] == name
        assert body["category"] == "Snack"
        assert body["price"] == 5500
        # verify persistence + alphabetical (case-insensitive)
        lst = requests.get(f"{API}/products", headers=admin_h).json()
        assert any(p["name"] == name for p in lst)
        names = [p["name"].lower() for p in lst]
        assert names == sorted(names), "products not alphabetically sorted (case-insensitive)"


# ---------------- Helpers ----------------
@pytest.fixture(scope="module")
def two_products(admin_h):
    r = requests.get(f"{API}/products", headers=admin_h)
    prods = r.json()
    assert len(prods) >= 2
    return prods[0]["id"], prods[1]["id"], prods[0].get("price", 0), prods[1].get("price", 0)


def _wh(admin_h, pid):
    for r in requests.get(f"{API}/warehouse/stock", headers=admin_h).json():
        if r["product_id"] == pid:
            return r["qty"]
    return 0


def _br(headers, branch_id, pid):
    for r in requests.get(f"{API}/branch-stock/{branch_id}", headers=headers).json():
        if r["product_id"] == pid:
            return r["qty"]
    return 0


# ---------------- Full refill flow ----------------
class TestFullFlow:
    def test_inbound_increases_warehouse(self, admin_h, two_products):
        p1, p2, *_ = two_products
        b1 = _wh(admin_h, p1)
        b2 = _wh(admin_h, p2)
        r = requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_Supplier",
            "items": [{"product_id": p1, "qty": 100}, {"product_id": p2, "qty": 50}]
        })
        assert r.status_code == 200
        assert _wh(admin_h, p1) == b1 + 100
        assert _wh(admin_h, p2) == b2 + 50

    def test_refill_ship_no_movement_confirm_moves(self, admin_h, staff1_h, two_products):
        p1, p2, *_ = two_products
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_Supp2", "items": [{"product_id": p1, "qty": 200}, {"product_id": p2, "qty": 200}]
        })
        wh1, wh2 = _wh(admin_h, p1), _wh(admin_h, p2)
        br1, br2 = _br(staff1_h, "branch-1", p1), _br(staff1_h, "branch-1", p2)

        rid = requests.post(f"{API}/refills", headers=staff1_h, json={
            "items": [{"product_id": p1, "requested_qty": 20}, {"product_id": p2, "requested_qty": 10}]
        }).json()["id"]

        # ship with adjustment (p1: 20 -> 15)
        r = requests.put(f"{API}/refills/{rid}/ship", headers=admin_h, json={
            "items": [{"product_id": p1, "shipped_qty": 15}, {"product_id": p2, "shipped_qty": 10}]
        })
        assert r.status_code == 200 and r.json()["status"] == "shipped"
        # NO stock movement at ship
        assert _wh(admin_h, p1) == wh1
        assert _br(staff1_h, "branch-1", p1) == br1

        # confirm
        r = requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm",
            "items": [{"product_id": p1, "received_qty": 15}, {"product_id": p2, "received_qty": 10}]
        })
        assert r.status_code == 200 and r.json()["status"] == "completed"
        assert _wh(admin_h, p1) == wh1 - 15
        assert _wh(admin_h, p2) == wh2 - 10
        assert _br(staff1_h, "branch-1", p1) == br1 + 15
        assert _br(staff1_h, "branch-1", p2) == br2 + 10

    def test_dispute_reship_confirm(self, admin_h, staff1_h, two_products):
        p1, *_ = two_products
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_Supp3", "items": [{"product_id": p1, "qty": 100}]
        })
        wh_b, br_b = _wh(admin_h, p1), _br(staff1_h, "branch-1", p1)

        rid = requests.post(f"{API}/refills", headers=staff1_h, json={
            "items": [{"product_id": p1, "requested_qty": 10}]
        }).json()["id"]
        requests.put(f"{API}/refills/{rid}/ship", headers=admin_h,
                     json={"items": [{"product_id": p1, "shipped_qty": 10}]})
        r = requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "dispute", "note": "kurang 2",
            "items": [{"product_id": p1, "received_qty": 8}]
        })
        assert r.status_code == 200 and r.json()["status"] == "disputed"
        # no movement during dispute
        assert _wh(admin_h, p1) == wh_b
        assert _br(staff1_h, "branch-1", p1) == br_b

        # admin re-ships adjusted
        r = requests.put(f"{API}/refills/{rid}/ship", headers=admin_h,
                        json={"items": [{"product_id": p1, "shipped_qty": 8}]})
        assert r.status_code == 200 and r.json()["status"] == "shipped"

        r = requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm", "items": [{"product_id": p1, "received_qty": 8}]
        })
        assert r.status_code == 200 and r.json()["status"] == "completed"
        assert _wh(admin_h, p1) == wh_b - 8
        assert _br(staff1_h, "branch-1", p1) == br_b + 8


# ---------------- Closing profit calc ----------------
class TestClosing:
    def test_closing_profit_calc(self, admin_h, staff1_h, two_products):
        p1, _p2, price1, _ = two_products
        # ensure branch stock exists for p1
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_ClosingSupp", "items": [{"product_id": p1, "qty": 100}]
        })
        rid = requests.post(f"{API}/refills", headers=staff1_h, json={
            "items": [{"product_id": p1, "requested_qty": 20}]
        }).json()["id"]
        requests.put(f"{API}/refills/{rid}/ship", headers=admin_h,
                     json={"items": [{"product_id": p1, "shipped_qty": 20}]})
        requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm", "items": [{"product_id": p1, "received_qty": 20}]
        })

        current = _br(staff1_h, "branch-1", p1)
        closing_qty = max(current - 5, 0)  # sell 5
        expected_sold = current - closing_qty
        discount = 1000
        operational = 500
        r = requests.post(f"{API}/closings", headers=staff1_h, json={
            "discount": discount, "operational_cost": operational,
            "items": [{"product_id": p1, "closing_qty": closing_qty}]
        })
        assert r.status_code == 200, r.text
        data = r.json()
        item = next(i for i in data["items"] if i["product_id"] == p1)
        assert item["closing"] == closing_qty
        assert item["sold"] == expected_sold
        assert item["price"] == price1
        assert item["omzet"] == expected_sold * price1
        # totals
        assert data["total_sold"] == expected_sold
        assert data["total_omzet"] == expected_sold * price1
        assert data["discount"] == discount
        assert data["operational_cost"] == operational
        assert data["profit"] == data["total_omzet"] - discount - operational
        # branch stock now equal to closing
        assert _br(staff1_h, "branch-1", p1) == closing_qty


# ---------------- Dashboard ----------------
class TestDashboard:
    def test_owner_dashboard_has_branches(self, owner_h):
        r = requests.get(f"{API}/dashboard", headers=owner_h)
        assert r.status_code == 200
        d = r.json()
        assert d["role"] == "owner"
        assert "warehouse_total" in d
        assert "branches" in d and len(d["branches"]) == 5
        b = d["branches"][0]
        for k in ("branch_id", "name", "stock", "sold", "omzet", "profit", "closed", "active_refills"):
            assert k in b, f"missing {k} in branches summary"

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

    def test_closings_filter_by_date(self, owner_h):
        from datetime import date
        d = date.today().isoformat()
        r = requests.get(f"{API}/closings", headers=owner_h, params={"date": d})
        assert r.status_code == 200
        assert isinstance(r.json(), list)


# ---------------- NEW FEATURES (iteration 3) ----------------

# Feature 1 & 2: Import SKU from CSV (+ RBAC)
class TestImportSKU:
    def _csv(self, rows):
        import io
        buf = io.StringIO()
        buf.write("Nama Produk,Harga Jual,Kategori\n")
        for n, p, c in rows:
            buf.write(f"{n},{p},{c}\n")
        return buf.getvalue().encode("utf-8")

    def test_owner_import_csv_creates_products(self, owner_h):
        n1 = f"TEST_Import_{uuid.uuid4().hex[:6]}"
        n2 = f"TEST_Import_{uuid.uuid4().hex[:6]}"
        content = self._csv([(n1, 12345, "Snack"), (n2, 6789, "Minuman")])
        r = requests.post(f"{API}/products/import", headers=owner_h,
                          files={"file": ("test.csv", content, "text/csv")})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] >= 2 or (body["created"] + body["updated"]) >= 2
        # verify products appear in GET /api/products
        lst = requests.get(f"{API}/products", headers=owner_h).json()
        names = {p["name"]: p for p in lst}
        assert n1 in names and n2 in names
        assert names[n1]["price"] == 12345
        assert names[n1]["category"] == "Snack"
        assert names[n2]["price"] == 6789

    def test_admin_gudang_can_import(self, admin_h):
        n = f"TEST_Import_{uuid.uuid4().hex[:6]}"
        content = self._csv([(n, 5000, "ATK")])
        r = requests.post(f"{API}/products/import", headers=admin_h,
                          files={"file": ("t.csv", content, "text/csv")})
        assert r.status_code == 200

    def test_branch_staff_forbidden(self, staff1_h):
        content = self._csv([("TEST_NOPE", 1, "X")])
        r = requests.post(f"{API}/products/import", headers=staff1_h,
                          files={"file": ("t.csv", content, "text/csv")})
        assert r.status_code == 403

    def test_import_rejects_missing_name_column(self, owner_h):
        content = b"Harga Jual,Kategori\n1000,Snack\n"
        r = requests.post(f"{API}/products/import", headers=owner_h,
                          files={"file": ("bad.csv", content, "text/csv")})
        assert r.status_code == 400


# Feature 3 & 4: Closing money fields & selisih calc
class TestClosingSelisih:
    def test_closing_selisih_and_profit_math(self, admin_h, staff1_h, two_products):
        p1, _p2, price1, _ = two_products
        # Ensure branch stock via refill
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_SelisihSupp", "items": [{"product_id": p1, "qty": 200}]
        })
        rid = requests.post(f"{API}/refills", headers=staff1_h, json={
            "items": [{"product_id": p1, "requested_qty": 30}]
        }).json()["id"]
        requests.put(f"{API}/refills/{rid}/ship", headers=admin_h,
                     json={"items": [{"product_id": p1, "shipped_qty": 30}]})
        requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm", "items": [{"product_id": p1, "received_qty": 30}]
        })
        current = _br(staff1_h, "branch-1", p1)
        sold_qty = 10
        closing_qty = current - sold_qty
        expected_omzet = sold_qty * price1
        cash = expected_omzet + 5000  # extra cash -> selisih positive
        qris = 0
        discount = 2000
        operational = 3000
        r = requests.post(f"{API}/closings", headers=staff1_h, json={
            "total_cash": cash, "total_qris": qris,
            "discount": discount, "operational_cost": operational,
            "items": [{"product_id": p1, "closing_qty": closing_qty}]
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["total_cash"] == cash
        assert d["total_qris"] == qris
        assert d["total_omzet"] == expected_omzet
        # selisih = (cash+qris+disc+ops) - omzet
        assert d["selisih"] == (cash + qris + discount + operational) - expected_omzet
        # profit = omzet - disc - ops
        assert d["profit"] == expected_omzet - discount - operational
        # verify persistence
        lst = requests.get(f"{API}/closings", headers=staff1_h).json()
        me = next(c for c in lst if c["id"] == d["id"])
        assert me["total_cash"] == cash and me["total_qris"] == qris and me["selisih"] == d["selisih"]


# Feature 5: Owner edit closing (recomputes) + RBAC
class TestOwnerEditClosing:
    def test_owner_edit_recomputes(self, admin_h, staff1_h, owner_h, two_products):
        p1, _p2, price1, _ = two_products
        # Fresh flow
        requests.post(f"{API}/inbounds", headers=admin_h, json={
            "supplier": "TEST_EditSupp", "items": [{"product_id": p1, "qty": 200}]
        })
        rid = requests.post(f"{API}/refills", headers=staff1_h, json={
            "items": [{"product_id": p1, "requested_qty": 40}]
        }).json()["id"]
        requests.put(f"{API}/refills/{rid}/ship", headers=admin_h,
                     json={"items": [{"product_id": p1, "shipped_qty": 40}]})
        requests.put(f"{API}/refills/{rid}/receive", headers=staff1_h, json={
            "action": "confirm", "items": [{"product_id": p1, "received_qty": 40}]
        })
        current = _br(staff1_h, "branch-1", p1)
        initial_closing = current - 5  # sold 5 initially
        c = requests.post(f"{API}/closings", headers=staff1_h, json={
            "total_cash": 100000, "total_qris": 0,
            "discount": 0, "operational_cost": 0,
            "items": [{"product_id": p1, "closing_qty": initial_closing}]
        }).json()
        cid = c["id"]
        orig_sold = c["total_sold"]
        # Owner corrects sisa fisik -> subtract 3 more from closing (sold 3 more)
        new_closing_qty = initial_closing - 3
        r = requests.put(f"{API}/closings/{cid}", headers=owner_h, json={
            "items": [{"product_id": p1, "closing_qty": new_closing_qty}]
        })
        assert r.status_code == 200, r.text
        upd = r.json()
        assert upd["total_sold"] == orig_sold + 3
        assert upd["total_omzet"] == (orig_sold + 3) * price1
        assert upd["profit"] == upd["total_omzet"]  # disc=0 ops=0
        assert upd["selisih"] == 100000 - upd["total_omzet"]
        assert upd.get("edited_by")  # edited_by set

    def test_staff_cannot_edit_closing(self, staff1_h, owner_h):
        # find any closing
        lst = requests.get(f"{API}/closings", headers=owner_h).json()
        if not lst:
            pytest.skip("no closing to test edit RBAC")
        cid = lst[0]["id"]
        r = requests.put(f"{API}/closings/{cid}", headers=staff1_h, json={"total_cash": 1})
        assert r.status_code == 403

    def test_admin_cannot_edit_closing(self, admin_h, owner_h):
        lst = requests.get(f"{API}/closings", headers=owner_h).json()
        if not lst:
            pytest.skip("no closing to test edit RBAC")
        cid = lst[0]["id"]
        r = requests.put(f"{API}/closings/{cid}", headers=admin_h, json={"total_cash": 1})
        assert r.status_code == 403


# Feature 6: Owner dashboard selisih fields
class TestDashboardSelisih:
    def test_owner_dashboard_has_selisih(self, owner_h):
        r = requests.get(f"{API}/dashboard", headers=owner_h)
        assert r.status_code == 200
        d = r.json()
        assert "selisih_today" in d
        assert isinstance(d["branches"], list)
        for b in d["branches"]:
            assert "selisih" in b, f"branches[] missing 'selisih' key"
