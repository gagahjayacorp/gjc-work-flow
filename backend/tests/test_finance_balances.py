"""Backend tests for Cash & Rekening balance tracking feature (iteration 26)."""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}


@pytest.fixture(scope="module")
def owner():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json=OWNER, timeout=30)
    assert r.status_code == 200, f"Owner login failed: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def product_id(owner):
    r = owner.get(f"{API}/products", timeout=30)
    assert r.status_code == 200
    products = r.json()
    assert products, "No products in system"
    # pick one with positive warehouse stock
    for p in products:
        # ensure warehouse stock
        pass
    # try to pick with stock > 0
    stock_r = owner.get(f"{API}/warehouse/stock", timeout=30)
    stocks = {s["product_id"]: s.get("qty", 0) for s in stock_r.json()} if stock_r.status_code == 200 else {}
    for p in products:
        if stocks.get(p["id"], 0) >= 5:
            return p["id"]
    return products[0]["id"]


def _get_balances(sess):
    r = sess.get(f"{API}/finance/balances", timeout=30)
    assert r.status_code == 200, r.text
    return r.json()


# --- Reset & activation flow ---
class TestBalanceActivation:
    def test_initial_inactive_or_reset(self, owner):
        # Reset the balance settings so we can test activation flow.
        # We cannot fully reset without admin endpoint side-effects; instead we just
        # ensure current activated state is known and re-init works idempotently.
        b = _get_balances(owner)
        assert "activated" in b
        assert "cash" in b and "bank" in b
        assert b["total"] == pytest.approx(b["cash"] + b["bank"])

    def test_init_balances(self, owner):
        r = owner.post(f"{API}/finance/balances/init", json={"cash": 1_000_000, "bank": 5_000_000}, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["activated"] is True
        # After init, opening=1M/5M. Existing balance_moves may already exist from prior tests,
        # so cash/bank should be >= opening amounts.
        b = _get_balances(owner)
        assert b["activated"] is True
        assert b["cash_opening"] == 1_000_000
        assert b["bank_opening"] == 5_000_000
        assert b["total"] == pytest.approx(b["cash"] + b["bank"])


# --- Direct Sale ---
class TestDirectSaleBalance:
    def test_direct_sale_cash_increases_cash(self, owner, product_id):
        before = _get_balances(owner)
        payload = {
            "note": "TEST_ds_cash",
            "discount": 0,
            "payment_method": "cash",
            "items": [{"product_id": product_id, "qty": 1, "price": 100_000}],
        }
        r = owner.post(f"{API}/direct-sales", json=payload, timeout=30)
        assert r.status_code == 200, r.text
        total = r.json()["total"]
        after = _get_balances(owner)
        assert after["cash"] == pytest.approx(before["cash"] + total)
        assert after["bank"] == pytest.approx(before["bank"])

    def test_direct_sale_transfer_increases_bank(self, owner, product_id):
        before = _get_balances(owner)
        payload = {
            "note": "TEST_ds_transfer",
            "discount": 0,
            "payment_method": "transfer",
            "items": [{"product_id": product_id, "qty": 1, "price": 150_000}],
        }
        r = owner.post(f"{API}/direct-sales", json=payload, timeout=30)
        assert r.status_code == 200, r.text
        total = r.json()["total"]
        after = _get_balances(owner)
        assert after["bank"] == pytest.approx(before["bank"] + total)
        assert after["cash"] == pytest.approx(before["cash"])


# --- OPEX ---
class TestOpexBalance:
    def test_opex_cash_decreases_cash(self, owner):
        before = _get_balances(owner)
        r = owner.post(f"{API}/opex", json={"description": "TEST_opex_cash", "amount": 50_000, "payment_method": "cash"}, timeout=30)
        assert r.status_code == 200, r.text
        after = _get_balances(owner)
        assert after["cash"] == pytest.approx(before["cash"] - 50_000)
        assert after["bank"] == pytest.approx(before["bank"])

    def test_opex_transfer_decreases_bank(self, owner):
        before = _get_balances(owner)
        r = owner.post(f"{API}/opex", json={"description": "TEST_opex_transfer", "amount": 75_000, "payment_method": "transfer"}, timeout=30)
        assert r.status_code == 200, r.text
        after = _get_balances(owner)
        assert after["bank"] == pytest.approx(before["bank"] - 75_000)
        assert after["cash"] == pytest.approx(before["cash"])


# --- Supplier Purchase ---
class TestPurchaseBalance:
    def test_purchase_full_transfer_decreases_bank(self, owner):
        before = _get_balances(owner)
        r = owner.post(f"{API}/finance/purchases", json={
            "supplier": "TEST_Supplier_A",
            "description": "TEST_full_purchase",
            "total_amount": 200_000,
            "payment_type": "full",
            "payment_method": "transfer",
        }, timeout=30)
        assert r.status_code == 200, r.text
        after = _get_balances(owner)
        assert after["bank"] == pytest.approx(before["bank"] - 200_000)
        assert after["cash"] == pytest.approx(before["cash"])

    def test_purchase_dp_then_pay_cash_decreases_cash(self, owner):
        # Create DP purchase with transfer for DP portion
        before1 = _get_balances(owner)
        r = owner.post(f"{API}/finance/purchases", json={
            "supplier": "TEST_Supplier_B",
            "description": "TEST_dp_purchase",
            "total_amount": 300_000,
            "payment_type": "dp",
            "dp_amount": 100_000,
            "payment_method": "transfer",
        }, timeout=30)
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        after1 = _get_balances(owner)
        assert after1["bank"] == pytest.approx(before1["bank"] - 100_000)

        # Pay remaining 200k with cash
        before2 = _get_balances(owner)
        r2 = owner.post(f"{API}/finance/purchases/{pid}/pay", json={
            "amount": 200_000, "payment_method": "cash"
        }, timeout=30)
        assert r2.status_code == 200, r2.text
        after2 = _get_balances(owner)
        assert after2["cash"] == pytest.approx(before2["cash"] - 200_000)
        assert after2["bank"] == pytest.approx(before2["bank"])


# --- Setor Tunai ---
class TestSetorTunai:
    def test_setor_tunai_moves_cash_to_bank(self, owner):
        before = _get_balances(owner)
        r = owner.post(f"{API}/finance/setor-tunai", json={"amount": 200_000}, timeout=30)
        assert r.status_code == 200, r.text
        after = _get_balances(owner)
        assert after["cash"] == pytest.approx(before["cash"] - 200_000)
        assert after["bank"] == pytest.approx(before["bank"] + 200_000)
        assert after["total"] == pytest.approx(before["total"])


# --- Penyesuaian Saldo ---
class TestAdjustBalance:
    def test_adjust_cash_to_target(self, owner):
        target = 1_234_567
        r = owner.post(f"{API}/finance/balances/adjust", json={
            "account": "cash", "target": target, "note": "TEST_adjust_cash"
        }, timeout=30)
        assert r.status_code == 200, r.text
        after = _get_balances(owner)
        assert after["cash"] == pytest.approx(target)

    def test_adjust_bank_to_target(self, owner):
        target = 9_999_999
        r = owner.post(f"{API}/finance/balances/adjust", json={
            "account": "bank", "target": target, "note": "TEST_adjust_bank"
        }, timeout=30)
        assert r.status_code == 200, r.text
        after = _get_balances(owner)
        assert after["bank"] == pytest.approx(target)
        assert after["total"] == pytest.approx(after["cash"] + after["bank"])

    def test_adjust_invalid_account(self, owner):
        r = owner.post(f"{API}/finance/balances/adjust", json={
            "account": "xyz", "target": 1000
        }, timeout=30)
        assert r.status_code == 400


# --- Regression: direct sale still decrements warehouse stock ---
class TestRegressionStock:
    def test_direct_sale_decrements_stock(self, owner, product_id):
        s1 = owner.get(f"{API}/warehouse/stock", timeout=30).json()
        before_qty = next((x["qty"] for x in s1 if x["product_id"] == product_id), 0)
        payload = {"note": "TEST_regression", "discount": 0, "payment_method": "cash",
                   "items": [{"product_id": product_id, "qty": 1, "price": 50_000}]}
        r = owner.post(f"{API}/direct-sales", json=payload, timeout=30)
        assert r.status_code == 200
        s2 = owner.get(f"{API}/warehouse/stock", timeout=30).json()
        after_qty = next((x["qty"] for x in s2 if x["product_id"] == product_id), 0)
        assert after_qty == before_qty - 1


# --- Balance moves listing ---
class TestBalanceMoves:
    def test_balance_moves_list(self, owner):
        r = owner.get(f"{API}/finance/balance-moves?limit=10", timeout=30)
        assert r.status_code == 200
        moves = r.json()
        assert isinstance(moves, list)
        for m in moves:
            assert "_id" not in m
            assert m["account"] in ("cash", "bank")
            assert m["direction"] in ("in", "out")
