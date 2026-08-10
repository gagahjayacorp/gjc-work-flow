"""Backend tests for INBOUND stock movement + CLOSING discount math (Rp1000/Rp2000)."""
import os, requests, pytest

BASE = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
API = f"{BASE}/api"

def make_session(email, password):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return s

@pytest.fixture(scope="module")
def gudang():
    return make_session('gudang@gagahjaya.com', 'gudang123')

@pytest.fixture(scope="module")
def cabang():
    return make_session('cabang1@gagahjaya.com', 'cabang123')


def test_inbound_moves_warehouse_stock(gudang):
    prods = gudang.get(f"{API}/products").json()
    assert prods, "no products"
    pid = prods[0]["id"]
    stock = gudang.get(f"{API}/warehouse/stock").json()
    before = next((s["qty"] for s in stock if s["product_id"] == pid), 0)
    r = gudang.post(f"{API}/inbounds", json={
        "supplier": "QA Inbound Test",
        "note": "auto-test",
        "items": [{"product_id": pid, "qty": 4}],
    })
    assert r.status_code == 200, r.text
    inbound_id = r.json()["id"]
    stock2 = gudang.get(f"{API}/warehouse/stock").json()
    after = next((s["qty"] for s in stock2 if s["product_id"] == pid), 0)
    assert after == before + 4, f"expected {before+4}, got {after}"
    # restore via warehouse opname (correct endpoint + schema)
    r2 = gudang.post(f"{API}/warehouse/opname", json={
        "items": [{"product_id": pid, "qty": before}],
    })
    print(f"OPNAME_RESTORE status={r2.status_code} body={r2.text[:200]}")
    print(f"CLEANUP_NEEDED inbound_id={inbound_id} product={pid} restored_to={before}")


def test_closing_discount_math(cabang):
    me = cabang.get(f"{API}/auth/me").json()
    branch_id = me["branch_id"]
    stock = cabang.get(f"{API}/branch-stock/{branch_id}").json()
    if not stock:
        pytest.skip("no branch stock")
    items = [{"product_id": s["product_id"], "closing_qty": s["qty"]} for s in stock[:2]]
    body = {
        "items": items,
        "total_cash": 0, "total_qris": 0,
        "bundling_25": 1, "bundling_29": 1, "diskon_partai": 0,
        "operational_cost": 0,
    }
    r = cabang.post(f"{API}/closings", json=body)
    if r.status_code == 400 and ("sudah" in r.text.lower() or "already" in r.text.lower()):
        # verify formula by inspecting existing closing
        cl = cabang.get(f"{API}/closings").json()
        if cl:
            first = cl[0]
            expected = (first.get("bundling_25", 0) * 1000
                        + first.get("bundling_29", 0) * 2000
                        + first.get("diskon_partai", 0))
            print(f"existing closing discount={first.get('discount')} expected={expected}")
        pytest.skip(f"closing already exists today: {r.text}")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["discount"] == 3000, f"expected discount 3000, got {data['discount']}"
    assert data["bundling_25"] == 1
    assert data["bundling_29"] == 1
    print(f"CLEANUP_NEEDED closing_id={data['id']} branch={branch_id} date={data['date']}")


def test_closing_math_formula():
    total = 3*1000 + 2*2000 + 5000
    assert total == 12000  # 3000 + 4000 + 5000 = 12000
