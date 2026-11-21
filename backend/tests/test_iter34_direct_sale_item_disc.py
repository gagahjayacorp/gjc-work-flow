"""Iteration 34: Direct sale per-item Disc/pcs (net price, subtotal, validation, update, balance moves)."""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}
CREATED = []


@pytest.fixture(scope="module")
def owner():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json=OWNER, timeout=30)
    assert r.status_code == 200, r.text
    yield s
    for sid in CREATED:
        s.delete(f"{API}/direct-sales/{sid}", timeout=30)


@pytest.fixture(scope="module")
def activated(owner):
    return owner.get(f"{API}/finance/balances", timeout=30).json()["activated"]


@pytest.fixture(scope="module")
def prods(owner):
    stock = {r["product_id"]: r.get("qty", 0) for r in owner.get(f"{API}/warehouse/stock", timeout=30).json()}
    plist = [p for p in owner.get(f"{API}/products", timeout=30).json() if (p.get("price") or 0) >= 5000 and stock.get(p["id"], 0) >= 20]
    assert len(plist) >= 2, "need 2 products with price>=5000 & stock>=20"
    return plist[0], plist[1]


def wh(s, pid):
    for r in s.get(f"{API}/warehouse/stock", timeout=30).json():
        if r["product_id"] == pid:
            return r.get("qty", 0)
    return 0


def moves(s, ref):
    return [m for m in s.get(f"{API}/finance/balance-moves", params={"limit": 5000}, timeout=60).json() if m.get("ref") == ref]


def body(items, method="cash", buyer=""):
    return {"date": "2026-01-16", "note": f"TEST_disc_{uuid.uuid4().hex[:6]}", "payment_method": method,
            "buyer_name": buyer, "items": items}


def post(s, b):
    r = s.post(f"{API}/direct-sales", json=b, timeout=30)
    if r.status_code == 200:
        CREATED.append(r.json()["id"])
    return r


def get_sale(s, sid):
    return next((x for x in s.get(f"{API}/direct-sales", params={"month": "2026-01"}).json() if x["id"] == sid), None)


# create cash with disc on two items
def test_create_cash_with_disc(owner, prods, activated):
    a, b = prods
    pa, pb = a["price"], b["price"]
    before_a, before_b = wh(owner, a["id"]), wh(owner, b["id"])
    r = post(owner, body([{"product_id": a["id"], "qty": 3, "disc": 1000}, {"product_id": b["id"], "qty": 2, "disc": 0}]))
    assert r.status_code == 200, r.text
    d = r.json()
    exp = (pa - 1000) * 3 + pb * 2
    assert d["total"] == exp and d["subtotal"] == exp and d["discount"] == 0
    ia = next(i for i in d["items"] if i["product_id"] == a["id"])
    assert ia["price"] == pa and ia["disc"] == 1000 and ia["net_price"] == pa - 1000 and ia["subtotal"] == (pa - 1000) * 3
    ib = next(i for i in d["items"] if i["product_id"] == b["id"])
    assert ib["disc"] == 0 and ib["net_price"] == pb
    assert wh(owner, a["id"]) == before_a - 3 and wh(owner, b["id"]) == before_b - 2
    persisted = get_sale(owner, d["id"])
    assert persisted["total"] == exp
    if activated:
        mv = moves(owner, d["id"])
        assert len(mv) == 1 and mv[0]["amount"] == exp and mv[0]["account"] == "cash"


# invalid disc -> 400 and stock unchanged
@pytest.mark.parametrize("disc", [-1, "over"])
def test_invalid_disc(owner, prods, disc):
    a, b = prods
    dv = a["price"] + 1 if disc == "over" else disc
    before_a, before_b = wh(owner, a["id"]), wh(owner, b["id"])
    r = post(owner, body([{"product_id": b["id"], "qty": 2, "disc": 0}, {"product_id": a["id"], "qty": 2, "disc": dv}]))
    assert r.status_code == 400, r.text
    assert "Disc" in r.json().get("detail", "")
    assert wh(owner, a["id"]) == before_a and wh(owner, b["id"]) == before_b


def test_disc_equal_price_allowed(owner, prods):
    a, _ = prods
    r = post(owner, body([{"product_id": a["id"], "qty": 1, "disc": a["price"]}]))
    assert r.status_code == 200
    assert r.json()["total"] == 0


def test_tempo_total_after_disc_and_payment(owner, prods):
    a, _ = prods
    r = post(owner, body([{"product_id": a["id"], "qty": 2, "disc": 500}], "tempo", "TEST_DiscBuyer"))
    assert r.status_code == 200
    d = r.json()
    exp = (a["price"] - 500) * 2
    assert d["total"] == exp and d["payment_status"] == "unpaid"
    assert moves(owner, d["id"]) == []
    # over remaining -> 400 ; exact remaining -> paid
    assert owner.post(f"{API}/direct-sales/{d['id']}/payments", json={"amount": exp + 1, "account": "cash"}).status_code == 400
    p = owner.post(f"{API}/direct-sales/{d['id']}/payments", json={"amount": exp, "account": "transfer", "date": "2026-01-17"})
    assert p.status_code == 200 and p.json()["payment_status"] == "paid"


def test_update_with_disc(owner, prods, activated):
    a, b = prods
    before_a, before_b = wh(owner, a["id"]), wh(owner, b["id"])
    bd = body([{"product_id": a["id"], "qty": 4, "disc": 0}])
    r = post(owner, bd)
    sid = r.json()["id"]
    assert wh(owner, a["id"]) == before_a - 4
    # invalid update -> 400 and stock unchanged
    bad = dict(bd, items=[{"product_id": a["id"], "qty": 1, "disc": a["price"] + 10}])
    assert owner.put(f"{API}/direct-sales/{sid}", json=bad).status_code == 400
    assert wh(owner, a["id"]) == before_a - 4
    # valid update
    upd = dict(bd, items=[{"product_id": a["id"], "qty": 2, "disc": 700}, {"product_id": b["id"], "qty": 1, "disc": 300}])
    u = owner.put(f"{API}/direct-sales/{sid}", json=upd)
    assert u.status_code == 200, u.text
    d = u.json()
    exp = (a["price"] - 700) * 2 + (b["price"] - 300)
    assert d["total"] == exp and d["subtotal"] == exp and d["discount"] == 0
    assert wh(owner, a["id"]) == before_a - 2 and wh(owner, b["id"]) == before_b - 1
    ia = next(i for i in get_sale(owner, sid)["items"] if i["product_id"] == a["id"])
    assert ia["disc"] == 700 and ia["net_price"] == a["price"] - 700
    if activated:
        mv = moves(owner, sid)
        assert len(mv) == 1 and mv[0]["amount"] == exp


def test_delete_restores(owner, prods):
    a, _ = prods
    before = wh(owner, a["id"])
    r = post(owner, body([{"product_id": a["id"], "qty": 5, "disc": 100}]))
    sid = r.json()["id"]
    assert owner.delete(f"{API}/direct-sales/{sid}").status_code == 200
    CREATED.remove(sid)
    assert wh(owner, a["id"]) == before and moves(owner, sid) == [] and get_sale(owner, sid) is None
