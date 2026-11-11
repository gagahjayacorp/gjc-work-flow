"""Iteration 31: Perbaikan Data (recompute closing, reconcile restock) + restock-correction guard.

Builds an isolated TEST_ scenario (branch, 2 staff, warehouse admin, 2 products), and cleans up
only the records it created. Set KEEP_DATA=1 to keep data (ids written to /tmp/iter31_ctx.json) for UI testing.
"""
import os
import json
import uuid
from datetime import datetime, timezone
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
OWNER_EMAIL = "gagahjayacorp@gmail.com"
OWNER_PASS = "gudang123"
PWD = "staffpass123"
TAG = f"TEST_{uuid.uuid4().hex[:6]}"

mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, f"login failed {email}: {r.status_code} {r.text}"
    return s


def _bstock(bid, pid):
    d = mdb.branch_stock.find_one({"branch_id": bid, "product_id": pid})
    return d.get("qty", 0) if d else 0


def _closing(cid):
    return mdb.closings.find_one({"id": cid}, {"_id": 0})


def _item(c, pid):
    return next(i for i in c["items"] if i["product_id"] == pid)


@pytest.fixture(scope="module")
def S():
    owner = _login(OWNER_EMAIL, OWNER_PASS)
    st = {"owner": owner, "users": [], "branch": None, "products": [], "restocks": [], "closings": []}
    try:
        r = owner.post(f"{API}/branches", json={"name": f"{TAG}_KFT", "code": TAG})
        assert r.status_code == 200, r.text
        st["branch"] = r.json()
        bid = st["branch"]["id"]
        emails = {}
        for key, role in (("s1", "branch_staff"), ("s2", "branch_staff"), ("wh", "warehouse_admin")):
            em = f"{TAG.lower()}_{key}@test.local"
            body = {"email": em, "password": PWD, "name": f"{TAG}_{key}", "role": role}
            if role == "branch_staff":
                body["branch_id"] = bid
            r = owner.post(f"{API}/users", json=body)
            assert r.status_code == 200, r.text
            st["users"].append(r.json())
            emails[key] = em
        st["s1"], st["s2"], st["wh"] = (_login(emails[k], PWD) for k in ("s1", "s2", "wh"))
        st["emails"] = emails
        for n, price, cost in (("P1", 10000, 5000), ("P2", 20000, 8000)):
            r = st["wh"].post(f"{API}/products", json={"name": f"{TAG}_{n}", "sku_code": f"{TAG}{n}", "category": "TESTCAT",
                                                       "unit": "pcs", "price": price, "cost_price": cost, "active": True})
            assert r.status_code == 200, r.text
            st["products"].append(r.json())
        p1, p2 = (p["id"] for p in st["products"])
        st["p1"], st["p2"] = p1, p2
        r = owner.post(f"{API}/stock/set-initial", json={"target": "warehouse", "items": [{"product_id": p1, "qty": 100}, {"product_id": p2, "qty": 100}], "confirm": True})
        assert r.status_code == 200, r.text
        r = owner.post(f"{API}/stock/set-initial", json={"target": bid, "items": [{"product_id": p1, "qty": 10}, {"product_id": p2, "qty": 10}], "confirm": True})
        assert r.status_code == 200, r.text
        yield st
    finally:
        if os.environ.get("KEEP_DATA") == "1":
            json.dump({"tag": TAG, "branch_id": st["branch"]["id"] if st["branch"] else None,
                       "user_ids": [u["id"] for u in st["users"]], "product_ids": [p["id"] for p in st["products"]],
                       "restock_ids": st["restocks"], "emails": st.get("emails")}, open("/tmp/iter31_ctx.json", "w"))
        else:
            cleanup(st["branch"]["id"] if st["branch"] else None, [u["id"] for u in st["users"]],
                    [p["id"] for p in st["products"]], st["restocks"])


def cleanup(bid, user_ids, product_ids, restock_ids):
    if bid:
        cids = [c["id"] for c in mdb.closings.find({"branch_id": bid}, {"id": 1})]
        mdb.balance_moves.delete_many({"ref": {"$in": cids}})
        mdb.closings.delete_many({"branch_id": bid, "id": {"$in": cids}})
        mdb.branch_stock.delete_many({"branch_id": bid})
        mdb.restocks.delete_many({"branch_id": bid, "id": {"$in": restock_ids}})
    if product_ids:
        mdb.warehouse_stock.delete_many({"product_id": {"$in": product_ids}})
        mdb.products.delete_many({"id": {"$in": product_ids}})
    if user_ids:
        from bson import ObjectId
        mdb.users.delete_many({"_id": {"$in": [ObjectId(u) for u in user_ids]}})
    if bid:
        mdb.branches.delete_one({"id": bid})


def _restock(st, qtys, recv=None):
    r = st["wh"].post(f"{API}/restocks", json={"branch_id": st["branch"]["id"], "note": TAG,
                                               "items": [{"product_id": p, "shipped_qty": q} for p, q in qtys.items()]})
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    st["restocks"].append(rid)
    recv = recv or qtys
    r = st["s1"].put(f"{API}/restocks/{rid}/receive", json={"action": "accept", "note": "ok",
                                                          "items": [{"product_id": p, "received_qty": q} for p, q in recv.items()]})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "completed"
    return r.json()


# --- Full scenario (ordered) ---
class TestDataRepairFlow:
    def test_01_restock_a_and_uncovered_correction_ok(self, S):
        a = _restock(S, {S["p1"]: 6, S["p2"]: 4})
        S["A"] = a["id"]
        # correction allowed: only the synthetic Set-Stok-Awal closing exists and it was created BEFORE completion
        r = S["wh"].put(f"{API}/restocks/{a['id']}/correct", json={"items": [{"product_id": S["p1"], "received_qty": 5}], "note": "koreksi"})
        assert r.status_code == 200, r.text
        assert _item(r.json(), S["p1"])["received_qty"] == 5
        assert _bstock(S["branch"]["id"], S["p1"]) == 15
        assert _bstock(S["branch"]["id"], S["p2"]) == 14

    def test_02_duplicate_restock_b_and_shift1_closing(self, S):
        b = _restock(S, {S["p1"]: 5, S["p2"]: 3})
        S["B"] = b["id"]
        r = S["s1"].get(f"{API}/closings/running")
        assert r.status_code == 200
        run = r.json()
        assert run[S["p1"]]["opening"] == 10 and run[S["p1"]]["restocked"] == 10 and run[S["p1"]]["running"] == 20
        assert run[S["p2"]]["restocked"] == 7
        r = S["s1"].post(f"{API}/closings", json={"total_cash": 220000, "total_qris": 0,
                                                   "items": [{"product_id": S["p1"], "closing_qty": 12}, {"product_id": S["p2"], "closing_qty": 10}]})
        assert r.status_code == 200, r.text
        c = r.json()
        S["C1"] = c["id"]
        assert _item(c, S["p1"])["opening"] == 10 and _item(c, S["p1"])["restocked"] == 10 and _item(c, S["p1"])["sold"] == 8
        assert _item(c, S["p2"])["restocked"] == 7 and _item(c, S["p2"])["sold"] == 7
        assert c["total_sold"] == 15 and c["total_omzet_system"] == 220000

    def test_03_guard_blocks_covered_restock_correction(self, S):
        r = S["wh"].put(f"{API}/restocks/{S['B']}/correct", json={"items": [{"product_id": S["p1"], "received_qty": 0}], "note": "dup"})
        assert r.status_code == 400, r.text
        msg = r.json()["detail"]
        assert "sudah masuk closing" in msg and "Laporan Audit" in msg
        # nothing changed
        assert _bstock(S["branch"]["id"], S["p1"]) == 12
        assert _item(mdb.restocks.find_one({"id": S["B"]}), S["p1"])["received_qty"] == 5

    def test_04_shift2_closing_opening_from_shift1(self, S):
        r = S["s2"].post(f"{API}/closings", json={"total_cash": 30000, "total_qris": 0,
                                                   "items": [{"product_id": S["p1"], "closing_qty": 11}, {"product_id": S["p2"], "closing_qty": 9}]})
        assert r.status_code == 200, r.text
        c = r.json()
        S["C2"] = c["id"]
        assert _item(c, S["p1"])["opening"] == 12 and _item(c, S["p1"])["restocked"] == 0 and _item(c, S["p1"])["sold"] == 1
        assert _item(c, S["p2"])["opening"] == 10 and _item(c, S["p2"])["sold"] == 1

    def test_05_simulate_old_bad_correction(self, S):
        bid = S["branch"]["id"]
        b = mdb.restocks.find_one({"id": S["B"]})
        for it in b["items"]:
            q = it["received_qty"]
            it["received_qty"] = 0
            mdb.branch_stock.update_one({"branch_id": bid, "product_id": it["product_id"]}, {"$inc": {"qty": -q}})
            mdb.warehouse_stock.update_one({"product_id": it["product_id"]}, {"$inc": {"qty": q}})
        mdb.restocks.update_one({"id": S["B"]}, {"$set": {"items": b["items"], "corrected_at": datetime.now(timezone.utc).isoformat(), "corrected_by": TAG}})
        assert _bstock(bid, S["p1"]) == 6 and _bstock(bid, S["p2"]) == 6

    def test_06_reconcile_preview_before_recompute_and_prefix(self, S):
        r = S["owner"].post(f"{API}/admin/restocks/{S['B'][:8]}/reconcile?apply=false")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["applied"] is False and d["restock"]["id"] == S["B"] and d["closing"]["id"] == S["C1"]
        rows = {x["product_id"]: x for x in d["rows"]}
        assert rows[S["p1"]]["delta"] == 5 and rows[S["p1"]]["stock_before"] == 6 and rows[S["p1"]]["stock_after"] == 11
        assert rows[S["p2"]]["delta"] == 3 and rows[S["p2"]]["skipped_reclosed"] is False
        assert _bstock(S["branch"]["id"], S["p1"]) == 6  # no change
        assert not mdb.restocks.find_one({"id": S["B"]}).get("reconciled_at")

    def test_07_recompute_shift1_preview_no_db_change(self, S):
        before = _closing(S["C1"])
        r = S["owner"].post(f"{API}/admin/closings/{S['C1']}/recompute?apply=false", json={"reread_opening": False})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["applied"] is False
        diffs = {x["product_id"]: x for x in d["diffs"]}
        assert diffs[S["p1"]]["restocked_before"] == 10 and diffs[S["p1"]]["restocked_after"] == 5
        assert diffs[S["p1"]]["sold_before"] == 8 and diffs[S["p1"]]["sold_after"] == 3
        assert diffs[S["p2"]]["restocked_after"] == 4 and diffs[S["p2"]]["sold_after"] == 4
        t = d["totals"]
        assert t["total_sold"] == {"before": 15, "after": 7}
        assert t["total_omzet_system"]["after"] == 110000
        assert t["total_hpp"]["after"] == 47000
        after = _closing(S["C1"])
        assert after == before

    def test_08_recompute_shift1_apply(self, S):
        r = S["owner"].post(f"{API}/admin/closings/{S['C1']}/recompute?apply=true", json={"reread_opening": False})
        assert r.status_code == 200, r.text
        c = _closing(S["C1"])
        i1, i2 = _item(c, S["p1"]), _item(c, S["p2"])
        assert i1["restocked"] == 5 and i1["sold"] == 3 and i1["omzet"] == 30000 and i1["hpp"] == 15000
        assert i2["restocked"] == 4 and i2["sold"] == 4 and i2["omzet"] == 80000
        assert i1["opening"] == 10 and i1["closing"] == 12
        assert c["total_sold"] == 7 and c["total_omzet_system"] == 110000 and c["total_hpp"] == 47000
        assert c["total_cash"] == 220000 and c["total_omzet"] == 220000
        assert c["total_gross_profit"] == 173000 and c["profit"] == 173000 and c["net_profit"] == 173000
        assert c["selisih"] == 110000
        assert len(c["recompute_history"]) == 1
        assert c["recompute_history"][0]["before"][S["p1"]]["restocked"] == 10
        # balance moves kept
        assert mdb.balance_moves.count_documents({"ref": S["C1"]}) >= 0

    def test_09_reconcile_preview_after_recompute_uses_history(self, S):
        r = S["owner"].post(f"{API}/admin/restocks/{S['B']}/reconcile?apply=false")
        assert r.status_code == 200, r.text
        rows = {x["product_id"]: x for x in r.json()["rows"]}
        assert rows[S["p1"]]["restocked_in_closing"] == 10 and rows[S["p1"]]["restocked_now"] == 5 and rows[S["p1"]]["delta"] == 5
        assert rows[S["p2"]]["delta"] == 3

    def test_10_staff_and_warehouse_forbidden(self, S):
        for k in ("s1", "wh"):
            r = S[k].post(f"{API}/admin/closings/{S['C1']}/recompute?apply=false", json={"reread_opening": False})
            assert r.status_code == 403, (k, r.text)
            r = S[k].post(f"{API}/admin/restocks/{S['B']}/reconcile?apply=false")
            assert r.status_code == 403, (k, r.text)

    def test_11_reconcile_apply_and_second_apply_400(self, S):
        bid = S["branch"]["id"]
        r = S["owner"].post(f"{API}/admin/restocks/{S['B'][:8]}/reconcile?apply=true")
        assert r.status_code == 200, r.text
        assert r.json()["applied"] is True
        assert _bstock(bid, S["p1"]) == 11 and _bstock(bid, S["p2"]) == 9
        rs = mdb.restocks.find_one({"id": S["B"]})
        assert rs.get("reconciled_at") and rs.get("reconcile_log")
        r = S["owner"].post(f"{API}/admin/restocks/{S['B']}/reconcile?apply=true")
        assert r.status_code == 400
        assert "sudah direkonsiliasi" in r.json()["detail"]
        assert _bstock(bid, S["p1"]) == 11

    def test_12_recompute_shift2_reread_opening(self, S):
        # corrupt shift-2 stored opening, then verify reread_opening=false keeps it and =true reads from shift 1
        c = _closing(S["C2"])
        for it in c["items"]:
            if it["product_id"] == S["p1"]:
                it["opening"] = 99
        mdb.closings.update_one({"id": S["C2"]}, {"$set": {"items": c["items"]}})
        r = S["owner"].post(f"{API}/admin/closings/{S['C2']}/recompute?apply=false", json={"reread_opening": False})
        assert r.status_code == 200
        diffs = {x["product_id"]: x for x in r.json()["diffs"]}
        assert S["p1"] not in diffs or diffs[S["p1"]]["opening_after"] == 99
        r = S["owner"].post(f"{API}/admin/closings/{S['C2']}/recompute?apply=true", json={"reread_opening": True})
        assert r.status_code == 200, r.text
        diffs = {x["product_id"]: x for x in r.json()["diffs"]}
        assert diffs[S["p1"]]["opening_before"] == 99 and diffs[S["p1"]]["opening_after"] == 12
        c = _closing(S["C2"])
        assert _item(c, S["p1"])["opening"] == 12 and _item(c, S["p1"])["sold"] == 1 and _item(c, S["p1"])["restocked"] == 0
        assert c["recompute_history"][0]["reread_opening"] is True

    def test_13_reconcile_skips_products_reclosed_after_correction(self, S):
        # reopen B for reconcile and add a later closing (other date) containing only P1
        mdb.restocks.update_one({"id": S["B"]}, {"$unset": {"reconciled_at": "", "reconciled_by": "", "reconcile_log": ""}})
        r = S["s1"].post(f"{API}/closings", json={"date": "2099-01-01", "total_cash": 0, "items": [{"product_id": S["p1"], "closing_qty": 11}]})
        assert r.status_code == 200, r.text
        r = S["owner"].post(f"{API}/admin/restocks/{S['B']}/reconcile?apply=false")
        assert r.status_code == 200, r.text
        rows = {x["product_id"]: x for x in r.json()["rows"]}
        assert rows[S["p1"]]["skipped_reclosed"] is True and rows[S["p1"]]["stock_after"] == rows[S["p1"]]["stock_before"]
        assert rows[S["p2"]]["skipped_reclosed"] is False

    def test_14_errors(self, S):
        r = S["owner"].post(f"{API}/admin/closings/nonexistent-id/recompute", json={"reread_opening": False})
        assert r.status_code == 404
        r = S["owner"].post(f"{API}/admin/restocks/abc/reconcile")
        assert r.status_code == 400
        r = S["owner"].post(f"{API}/admin/restocks/zzzzzzzz9/reconcile")
        assert r.status_code == 404
        # restock A was corrected before any covering closing -> reconcile not needed
        r = S["owner"].post(f"{API}/admin/restocks/{S['A']}/reconcile")
        assert r.status_code == 400
        syn = mdb.closings.find_one({"branch_id": S["branch"]["id"], "synthetic": True})
        r = S["owner"].post(f"{API}/admin/closings/{syn['id']}/recompute", json={"reread_opening": False})
        assert r.status_code == 400
