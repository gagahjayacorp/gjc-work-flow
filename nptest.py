import requests, os
from dotenv import dotenv_values
from pymongo import MongoClient
from datetime import date
API = os.popen("grep REACT_APP_BACKEND_URL /app/frontend/.env | cut -d '=' -f2").read().strip() + "/api"
env = dotenv_values("/app/backend/.env")
dbc = MongoClient(env["MONGO_URL"])[env["DB_NAME"]]

def login(c):
    s = requests.Session(); s.post(f"{API}/auth/login", json=c); return s
owner = login({"email": "gagahjayacorp@gmail.com", "password": "gudang123"})
today = date.today().isoformat()

bids = []; pid = None
try:
    p = owner.post(f"{API}/products", json={"name": "NP_SKU", "price": 10000, "cost_price": 6000, "unit": "pcs"}).json(); pid = p["id"]
    owner.post(f"{API}/inbounds", json={"supplier": "NP_SUP", "items": [{"product_id": pid, "qty": 20}]})  # 200 bks
    results = {}
    for name, sisa, cash, qris, b15, ops in [("NP A", 0, 150000, 30000, 5, 10000), ("NP B", 0, 90000, 10000, 0, 0)]:
        b = owner.post(f"{API}/branches", json={"name": name, "code": name[-1]}).json(); bids.append(b["id"])
        owner.post(f"{API}/users", json={"email": f"{name.replace(' ','').lower()}@t.local", "password": "test1234", "name": name+" Staff", "role": "branch_staff", "branch_id": b["id"]})
        st = login({"email": f"{name.replace(' ','').lower()}@t.local", "password": "test1234"})
        rs = owner.post(f"{API}/restocks", json={"branch_id": b["id"], "items": [{"product_id": pid, "shipped_qty": 20}]}).json()
        st.put(f"{API}/restocks/{rs['id']}/receive", json={"action": "complete", "items": [{"product_id": pid, "received_qty": 20}]})
        st.post(f"{API}/closings", json={"items": [{"product_id": pid, "closing_qty": sisa}], "total_cash": cash, "total_qris": qris, "bundling_25": b15, "operational_cost": ops})
        results[b["id"]] = (name, cash, qris, b15, ops)

    rep = owner.get(f"{API}/reports/net-profit", params={"start": today, "end": today}).json()
    print("Rows:", len(rep["rows"]))
    okall = True
    for r in rep["rows"]:
        if r["branch_id"] not in results:
            continue
        name, cash, qris, b15, ops = results[r["branch_id"]]
        sold = 20; hpp = sold * 6000; disc = b15 * 1000
        expected = (cash + qris) - hpp - disc - ops
        ok = abs(r["net_profit"] - expected) < 0.01 and abs(r["money_in"] - (cash+qris)) < 0.01 and abs(r["hpp"]-hpp)<0.01 and abs(r["discount"]-disc)<0.01
        okall = okall and ok
        print(f"{name}: money_in={r['money_in']} hpp={r['hpp']} disc={r['discount']} ops={r['operational']} net={r['net_profit']} (expect {expected}) -> {'OK' if ok else 'FAIL'}")
    # branch filter test
    one = owner.get(f"{API}/reports/net-profit", params={"start": today, "end": today, "branch_id": bids[0]}).json()
    print("Branch filter rows (expect 1):", len(one["rows"]))
    print("\nRESULT:", "PASS ALL" if okall and len(one["rows"])==1 else "FAIL")
finally:
    for bid in bids:
        dbc.closings.delete_many({"branch_id": bid}); dbc.restocks.delete_many({"branch_id": bid})
        dbc.branch_stock.delete_many({"branch_id": bid}); dbc.branches.delete_one({"id": bid})
    dbc.users.delete_many({"email": {"$regex": "@t.local$"}})
    dbc.inbounds.delete_many({"supplier": "NP_SUP"})
    if pid:
        dbc.products.delete_one({"id": pid}); dbc.warehouse_stock.delete_many({"product_id": pid})
    print("cleanup remaining:", dbc.products.count_documents({"name": "NP_SKU"}), dbc.branches.count_documents({"name": {"$in": ["NP A","NP B"]}}))
