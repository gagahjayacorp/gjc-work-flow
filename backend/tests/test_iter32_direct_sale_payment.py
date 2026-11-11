"""Iteration 32: Direct sale payment methods (cash / transfer / tempo) + receivable payments."""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}

CREATED_SALES = []
CREATED_USERS = []


@pytest.fixture(scope="module")
def owner():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json=OWNER, timeout=30)
    assert r.status_code == 200, r.text
    yield s
    for sid in CREATED_SALES:
        s.delete(f"{API}/direct-sales/{sid}", timeout=30)
    for uid in CREATED_USERS:
        s.delete(f"{API}/users/{uid}", timeout=30)


@pytest.fixture(scope="module")
def activated(owner):
    r = owner.get(f"{API}/finance/balances", timeout=30)
    assert r.status_code == 200
    return r.json()["activated"]


@pytest.fixture(scope="module")
def product(owner):
    stock = owner.get(f"{API}/warehouse/stock", timeout=30).json()
    stock = sorted(stock, key=lambda x: -x.get("qty", 0))
    assert stock and stock[0].get("qty", 0) >= 20, "need product with warehouse stock >=20"
    return stock[0]["product_id"]


def wh_qty(sess, pid):
    for r in sess.get(f"{API}/warehouse/stock", timeout=30).json():
        if r["product_id"] == pid:
            return r.get("qty", 0)
    return 0


def moves(sess, ref):
    r = sess.get(f"{API}/finance/balance-moves", params={"limit": 5000}, timeout=60)
    assert r.status_code == 200
    return [m for m in r.json() if m.get("ref") == ref]


def create(sess, pid, method, qty=1, price=10000, buyer="", **kw):
    body = {"date": "2026-01-15", "note": f"TEST_{method}_{uuid.uuid4().hex[:6]}", "discount": 0,
            "payment_method": method, "buyer_name": buyer, "items": [{"product_id": pid, "qty": qty, "price": price}]}
    body.update(kw)
    r = sess.post(f"{API}/direct-sales", json=body, timeout=30)
    if r.status_code == 200:
        CREATED_SALES.append(r.json()["id"])
    return r, body


def get_sale(sess, sid):
    for s in sess.get(f"{API}/direct-sales", params={"month": "2026-01"}, timeout=30).json():
        if s["id"] == sid:
            return s
    return None


# --- create with payment methods
def test_create_cash(owner, product, activated):
    r, _ = create(owner, product, "cash")
    assert r.status_code == 200
    d = r.json()
    assert d["payment_method"] == "cash" and d["payment_status"] == "paid" and d["paid_amount"] == 10000
    mv = moves(owner, d["id"])
    if activated:
        assert len(mv) == 1 and mv[0]["account"] == "cash" and mv[0]["amount"] == 10000 and mv[0]["direction"] == "in"
    else:
        assert mv == []


def test_create_transfer(owner, product, activated):
    r, _ = create(owner, product, "transfer")
    assert r.status_code == 200
    d = r.json()
    mv = moves(owner, d["id"])
    if activated:
        assert len(mv) == 1 and mv[0]["account"] == "bank" and mv[0]["amount"] == 10000


def test_tempo_without_buyer_400_stock_unchanged(owner, product):
    before = wh_qty(owner, product)
    r, _ = create(owner, product, "tempo", qty=3, buyer="  ")
    assert r.status_code == 400
    assert wh_qty(owner, product) == before


def test_tempo_create_unpaid_no_move(owner, product):
    before = wh_qty(owner, product)
    r, _ = create(owner, product, "tempo", qty=2, price=10000, buyer="TEST_Buyer", due_date="2026-02-01")
    assert r.status_code == 200
    d = r.json()
    assert d["payment_status"] == "unpaid" and d["paid_amount"] == 0 and d["buyer_name"] == "TEST_Buyer"
    assert d["due_date"] == "2026-02-01" and d["total"] == 20000
    assert moves(owner, d["id"]) == []
    assert wh_qty(owner, product) == before - 2


# --- payments
def test_payments_flow(owner, product, activated):
    r, _ = create(owner, product, "tempo", qty=3, price=10000, buyer="TEST_Cicil")
    sid = r.json()["id"]
    # validation
    assert owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 0, "account": "cash"}).status_code == 400
    assert owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 40000, "account": "cash"}).status_code == 400
    assert owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 1000, "account": "qris"}).status_code == 400
    # partial cash
    p1 = owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 10000, "account": "cash", "date": "2026-01-20", "note": "TEST_dp"})
    assert p1.status_code == 200, p1.text
    d = p1.json()
    assert d["payment_status"] == "unpaid" and d["paid_amount"] == 10000 and len(d["payments"]) == 1
    # over remaining
    assert owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 25000, "account": "cash"}).status_code == 400
    # final transfer
    p2 = owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 20000, "account": "transfer", "date": "2026-01-21"})
    assert p2.status_code == 200
    d = p2.json()
    assert d["payment_status"] == "paid" and d["paid_amount"] == 30000
    persisted = get_sale(owner, sid)
    assert persisted["payment_status"] == "paid" and len(persisted["payments"]) == 2
    mv = moves(owner, f"{sid}:pay")
    if activated:
        accts = sorted((m["account"], m["amount"], m["category"]) for m in mv)
        assert accts == [("bank", 20000, "Pembayaran Piutang"), ("cash", 10000, "Pembayaran Piutang")]
    assert moves(owner, sid) == []
    # paid -> any further payment 400
    assert owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 1, "account": "cash"}).status_code == 400


def test_payment_non_tempo_400(owner, product):
    r, _ = create(owner, product, "cash")
    sid = r.json()["id"]
    assert owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 1000, "account": "cash"}).status_code == 400


def test_payment_404(owner):
    assert owner.post(f"{API}/direct-sales/nope-{uuid.uuid4()}/payments", json={"amount": 1, "account": "cash"}).status_code == 404


def test_payment_forbidden_for_warehouse_admin(owner, product):
    r, _ = create(owner, product, "tempo", buyer="TEST_403")
    sid = r.json()["id"]
    email = f"test_wa_{uuid.uuid4().hex[:6]}@example.com"
    u = owner.post(f"{API}/users", json={"email": email, "password": "test1234", "name": "TEST_WA", "role": "warehouse_admin"})
    assert u.status_code == 200, u.text
    CREATED_USERS.append(u.json()["id"])
    wa = requests.Session()
    assert wa.post(f"{API}/auth/login", json={"email": email, "password": "test1234"}).status_code == 200
    assert wa.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 1000, "account": "cash"}).status_code == 403
    assert get_sale(owner, sid)["paid_amount"] == 0


# --- update
def test_update_rules(owner, product, activated):
    r, body = create(owner, product, "tempo", qty=3, price=10000, buyer="TEST_Upd")
    sid = r.json()["id"]
    assert owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 15000, "account": "cash"}).status_code == 200
    # switch to cash with payments -> 400
    b = dict(body, payment_method="cash")
    assert owner.put(f"{API}/direct-sales/{sid}", json=b).status_code == 400
    # total below paid -> 400
    b = dict(body, items=[{"product_id": product, "qty": 1, "price": 10000}])
    before = wh_qty(owner, product)
    assert owner.put(f"{API}/direct-sales/{sid}", json=b).status_code == 400
    assert wh_qty(owner, product) == before
    # valid tempo edit keeps payments
    b = dict(body, items=[{"product_id": product, "qty": 2, "price": 10000}], buyer_name="TEST_Upd2")
    u = owner.put(f"{API}/direct-sales/{sid}", json=b)
    assert u.status_code == 200, u.text
    d = u.json()
    assert d["paid_amount"] == 15000 and len(d["payments"]) == 1 and d["payment_status"] == "unpaid" and d["total"] == 20000
    assert wh_qty(owner, product) == before + 1
    if activated:
        assert len(moves(owner, f"{sid}:pay")) == 1
    assert moves(owner, sid) == []
    # edit to exactly paid total -> paid
    b = dict(body, items=[{"product_id": product, "qty": 1, "price": 15000}], buyer_name="TEST_Upd2")
    d = owner.put(f"{API}/direct-sales/{sid}", json=b).json()
    assert d["payment_status"] == "paid"


def test_switch_cash_to_tempo_removes_move(owner, product, activated):
    r, body = create(owner, product, "cash")
    sid = r.json()["id"]
    if activated:
        assert len(moves(owner, sid)) == 1
    b = dict(body, payment_method="tempo", buyer_name="TEST_Sw")
    u = owner.put(f"{API}/direct-sales/{sid}", json=b)
    assert u.status_code == 200
    d = u.json()
    assert d["payment_status"] == "unpaid" and d["paid_amount"] == 0
    assert moves(owner, sid) == []
    # tempo (no payments) -> transfer: move created on bank
    b = dict(body, payment_method="transfer")
    d = owner.put(f"{API}/direct-sales/{sid}", json=b).json()
    assert d["payment_status"] == "paid"
    if activated:
        mv = moves(owner, sid)
        assert len(mv) == 1 and mv[0]["account"] == "bank"


# --- delete
def test_delete_removes_all_moves_restores_stock(owner, product):
    before = wh_qty(owner, product)
    r, _ = create(owner, product, "tempo", qty=4, price=10000, buyer="TEST_Del")
    sid = r.json()["id"]
    owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 5000, "account": "cash"})
    assert wh_qty(owner, product) == before - 4
    assert owner.delete(f"{API}/direct-sales/{sid}").status_code == 200
    CREATED_SALES.remove(sid)
    assert wh_qty(owner, product) == before
    assert moves(owner, sid) == [] and moves(owner, f"{sid}:pay") == []
    assert get_sale(owner, sid) is None


# --- finance ledger
def test_finance_ledger_tempo_only_payments(owner, product):
    r, _ = create(owner, product, "tempo", qty=2, price=10000, buyer="TEST_Ledger")
    sid = r.json()["id"]
    lg = owner.get(f"{API}/finance/ledger", params={"month": "2026-01"}, timeout=60)
    assert lg.status_code == 200
    data = lg.json()
    entries = data["entries"] if isinstance(data, dict) and "entries" in data else data
    assert [e for e in entries if e.get("ref") == sid] == []
    owner.post(f"{API}/direct-sales/{sid}/payments", json={"amount": 7000, "account": "transfer", "date": "2026-01-22"})
    data = owner.get(f"{API}/finance/ledger", params={"month": "2026-01"}, timeout=60).json()
    entries = data["entries"] if isinstance(data, dict) and "entries" in data else data
    mine = [e for e in entries if e.get("ref") == sid]
    assert len(mine) == 1 and mine[0]["category"] == "Pembayaran Piutang" and mine[0]["amount"] == 7000
    assert owner.get(f"{API}/finance/summary").status_code == 200
