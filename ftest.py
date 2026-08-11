import requests, os
from dotenv import dotenv_values
from pymongo import MongoClient
API = os.popen("grep REACT_APP_BACKEND_URL /app/frontend/.env | cut -d '=' -f2").read().strip() + "/api"
env = dotenv_values("/app/backend/.env")
dbc = MongoClient(env["MONGO_URL"])[env["DB_NAME"]]

def login(c):
    s = requests.Session(); s.post(f"{API}/auth/login", json=c); return s

owner = login({"email": "gagahjayacorp@gmail.com", "password": "gudang123"})
def bal():
    return owner.get(f"{API}/finance/summary").json()["balance"]

bid = pid = None
try:
    p = owner.post(f"{API}/products", json={"name": "FT_SKU", "price": 10000, "cost_price": 6000, "unit": "pcs"}).json(); pid = p["id"]
    b = owner.post(f"{API}/branches", json={"name": "FT Branch", "code": "FTB"}).json(); bid = b["id"]
    owner.post(f"{API}/users", json={"email": "ft_s@test.local", "password": "test1234", "name": "FT Staff", "role": "branch_staff", "branch_id": bid})
    staff = login({"email": "ft_s@test.local", "password": "test1234"})
    # inbound 10 slop -> 100 bks warehouse
    owner.post(f"{API}/inbounds", json={"supplier": "FT_SUP", "items": [{"product_id": pid, "qty": 10}]})
    # restock 20 to branch
    rs = owner.post(f"{API}/restocks", json={"branch_id": bid, "items": [{"product_id": pid, "shipped_qty": 20}]}).json()
    staff.put(f"{API}/restocks/{rs['id']}/receive", json={"action": "complete", "items": [{"product_id": pid, "received_qty": 20}]})

    print("=== TEST 1: CLOSING (omzet != cash+qris) ===")
    b0 = bal()
    # sold=20 omzet=200000 ; staff reports cash 150000 + qris 30000 = 180000
    c = staff.post(f"{API}/closings", json={"items": [{"product_id": pid, "closing_qty": 0}], "total_cash": 150000, "total_qris": 30000, "operational_cost": 0}).json()
    b1 = bal()
    print(f"omzet sistem      = {c['total_omzet']} (expect 200000)")
    print(f"cash+qris (staff) = {c['total_cash']+c['total_qris']} (expect 180000)")
    print(f"selisih tercatat  = {c['selisih']} (expect -20000)")
    print(f"balance delta     = {b1-b0} (expect 180000 = cash+qris, BUKAN 200000 omzet)")
    t1 = (c['total_omzet']==200000 and (b1-b0)==180000 and c['selisih']==-20000)
    print("TEST 1:", "PASS" if t1 else "FAIL")

    print("\n=== TEST 2: PENJUALAN LANGSUNG (dengan diskon) ===")
    b2 = bal()
    ds = owner.post(f"{API}/direct-sales", json={"items": [{"product_id": pid, "qty": 5, "price": 10000}], "discount": 5000}).json()
    b3 = bal()
    print(f"subtotal={ds['subtotal']} discount={ds['discount']} total(net)={ds['total']} (expect 50000/5000/45000)")
    print(f"balance delta = {b3-b2} (expect 45000 = pembayaran net, BUKAN 50000)")
    t2 = (ds['total']==45000 and (b3-b2)==45000)
    print("TEST 2:", "PASS" if t2 else "FAIL")

    print("\n=== TEST 3: SELISIH muncul di data audit (GET /closings?date) ===")
    audit = staff.get(f"{API}/closings", params={"date": c['date']}).json()
    mine = [x for x in audit if x['id']==c['id']]
    print(f"selisih di audit  = {mine[0]['selisih'] if mine else 'NOT FOUND'} (expect -20000)")
    t3 = bool(mine) and mine[0]['selisih']==-20000
    print("TEST 3:", "PASS" if t3 else "FAIL")

    print("\nOVERALL:", "PASS ALL ✅" if (t1 and t2 and t3) else "FAIL ❌")
finally:
    if bid:
        dbc.closings.delete_many({"branch_id": bid}); dbc.restocks.delete_many({"branch_id": bid})
        dbc.branch_stock.delete_many({"branch_id": bid}); dbc.branches.delete_one({"id": bid})
    dbc.users.delete_many({"email": "ft_s@test.local"})
    dbc.direct_sales.delete_many({"note": "", "items.0.name": "FT_SKU"})
    dbc.direct_sales.delete_many({"items": {"$elemMatch": {"name": "FT_SKU"}}})
    dbc.inbounds.delete_many({"supplier": "FT_SUP"})
    if pid:
        dbc.products.delete_one({"id": pid}); dbc.warehouse_stock.delete_many({"product_id": pid})
    print("cleanup remaining:",
          dbc.branches.count_documents({"name": "FT Branch"}),
          dbc.products.count_documents({"name": "FT_SKU"}),
          dbc.direct_sales.count_documents({"items": {"$elemMatch": {"name": "FT_SKU"}}}))
