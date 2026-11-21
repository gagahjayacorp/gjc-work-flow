# Setup/cleanup TEST_ branches + staff for UI popup testing (iteration 33)
import os, sys, json, math, uuid, requests
from pymongo import MongoClient

API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
STATE = "/tmp/iter33_ui.json"
s = requests.Session()
assert s.post(f"{API}/auth/login", json={"email": "gagahjayacorp@gmail.com", "password": "gudang123"}).status_code == 200

if sys.argv[1] == "setup":
    p = sorted([p for p in s.get(f"{API}/products").json() if p.get("active", True) and (p.get("price") or 0) > 0], key=lambda x: x["name"])[0]
    n = max(1, math.ceil(30000 / p["price"]))
    cases = []
    for delta in [5000, 15000, -15000, -20000, 20000, 0]:
        tag = uuid.uuid4().hex[:6]
        b = s.post(f"{API}/branches", json={"name": f"TEST_UI_{tag}", "code": tag}).json()
        email = f"test_ui_{tag}@example.com"
        u = s.post(f"{API}/users", json={"email": email, "password": "test1234", "name": f"TEST_UI_{tag}", "role": "branch_staff", "branch_id": b["id"]}).json()
        s.post(f"{API}/stock/set-initial", json={"target": b["id"], "items": [{"product_id": p["id"], "qty": n + 10}], "confirm": True})
        cases.append({"delta": delta, "branch_id": b["id"], "user_id": u["id"], "email": email, "cash": n * p["price"] + delta, "closing_qty": 10})
    json.dump({"product_id": p["id"], "cases": cases}, open(STATE, "w"))
    print(json.dumps({"product_id": p["id"], "price": p["price"], "n": n, "cases": cases}))
else:
    st = json.load(open(STATE))
    db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
    for c in st["cases"]:
        s.delete(f"{API}/users/{c['user_id']}")
        ids = [x["id"] for x in db.closings.find({"branch_id": c["branch_id"]}, {"id": 1})]
        if ids:
            db.balance_moves.delete_many({"ref": {"$in": ids}})
        db.closings.delete_many({"branch_id": c["branch_id"]})
        print(s.delete(f"{API}/branches/{c['branch_id']}").status_code)
        db.branch_stock.delete_many({"branch_id": c["branch_id"]})
