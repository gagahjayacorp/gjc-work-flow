"""Backend tests for new features (iteration 14):
1) Inbound slop calc: qty 1.5 -> +15 pcs
2) Inbound correction: delta-only stock adjust; item=0 removes and reverts
3) Opname log: /warehouse/opname/logs after adjustment
4) Finance discount_breakdown: bundling_15=q*1000, bundling_28=q*2000, partai, total
"""
import os
import requests
import pytest

BASE = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
API = f"{BASE}/api"


def _login(email, pw):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="module")
def gudang():
    return _login("gudang@gagahjaya.com", "gudang123")


@pytest.fixture(scope="module")
def owner():
    return _login("gagahjayacorp@gmail.com", "gudang123")


def _wh_qty(s, pid):
    for r in s.get(f"{API}/warehouse/stock").json():
        if r["product_id"] == pid:
            return r["qty"]
    return 0


# -------- Feature 1: Slop calculation (qty is slop; pcs = qty*10) --------
def test_inbound_slop_calc_15(gudang):
    prods = gudang.get(f"{API}/products").json()
    pid = prods[0]["id"]
    before = _wh_qty(gudang, pid)
    r = gudang.post(f"{API}/inbounds", json={
        "supplier": "TEST_SLOP", "note": "slop-1.5",
        "items": [{"product_id": pid, "qty": 1.5}],
    })
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["items"][0]["qty"] == 1.5
    assert doc["items"][0]["pcs"] == 15
    after = _wh_qty(gudang, pid)
    assert after == before + 15, f"expected {before+15}, got {after}"

    # ---- Feature 2: correction: 1.5 slop -> 2 slop = +5 delta ----
    iid = doc["id"]
    r2 = gudang.put(f"{API}/inbounds/{iid}/correct", json={
        "items": [{"product_id": pid, "qty": 2}]
    })
    assert r2.status_code == 200, r2.text
    upd = r2.json()
    it = next(i for i in upd["items"] if i["product_id"] == pid)
    assert it["qty"] == 2 and it["pcs"] == 20
    assert upd.get("corrected_by")
    after2 = _wh_qty(gudang, pid)
    assert after2 == before + 20, f"expected {before+20}, got {after2}"

    # ---- Feature 2b: set qty=0 removes item and reverts stock ----
    r3 = gudang.put(f"{API}/inbounds/{iid}/correct", json={
        "items": [{"product_id": pid, "qty": 0}]
    })
    assert r3.status_code == 200, r3.text
    upd3 = r3.json()
    remaining = [i for i in upd3["items"] if i["product_id"] == pid]
    assert remaining == [], f"item with qty=0 should be removed, got {remaining}"
    after3 = _wh_qty(gudang, pid)
    assert after3 == before, f"stock should be reverted to {before}, got {after3}"

    print(f"CLEANUP inbound_id={iid} (already zeroed, stock restored)")


# -------- Feature 3: Opname log --------
def test_opname_creates_log(gudang):
    prods = gudang.get(f"{API}/products").json()
    pid = prods[0]["id"]
    before = _wh_qty(gudang, pid)
    target = before + 7  # arbitrary distinct value
    # get log count before
    logs_before = gudang.get(f"{API}/warehouse/opname/logs").json()
    r = gudang.post(f"{API}/warehouse/opname", json={
        "items": [{"product_id": pid, "qty": target}]
    })
    assert r.status_code == 200, r.text
    logs_after = gudang.get(f"{API}/warehouse/opname/logs").json()
    assert len(logs_after) == len(logs_before) + 1, "expected 1 new opname log"
    latest = logs_after[0]
    assert latest.get("by") and latest.get("role") and latest.get("at")
    match = next((it for it in latest["items"] if it["product_id"] == pid), None)
    assert match is not None
    assert match["old"] == before
    assert match["new"] == target
    assert match["delta"] == target - before

    # restore
    gudang.post(f"{API}/warehouse/opname", json={"items": [{"product_id": pid, "qty": before}]})


# -------- Feature 4: discount_breakdown in ledger --------
def test_finance_ledger_discount_breakdown(owner):
    r = owner.get(f"{API}/finance/ledger")
    assert r.status_code == 200, r.text
    body = r.json()
    assert "discount_breakdown" in body
    d = body["discount_breakdown"]
    for k in ("bundling_15_qty", "bundling_15", "bundling_28_qty", "bundling_28", "partai", "total"):
        assert k in d, f"missing {k}"
    # relationship: bundling_15 = qty * 1000, bundling_28 = qty * 2000
    assert d["bundling_15"] == d["bundling_15_qty"] * 1000
    assert d["bundling_28"] == d["bundling_28_qty"] * 2000
    assert d["total"] == d["bundling_15"] + d["bundling_28"] + d["partai"]
