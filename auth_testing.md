# Auth Testing

## MongoDB
```
mongosh
use test_database
db.users.find({role:"warehouse_admin"}).pretty()
```
bcrypt hash starts with `$2b$`.

## API
```
curl -c cookies.txt -X POST http://localhost:8001/api/auth/login -H "Content-Type: application/json" -d '{"email":"gagahjayacorp@gmail.com","password":"gudang123"}'
curl -b cookies.txt http://localhost:8001/api/auth/me
```
Login returns user + sets access_token/refresh_token cookies. /me returns same user.

Branch staff accounts: cabang1@gagahjaya.com .. cabang5@gagahjaya.com, password: cabang123 (role branch_staff, each tied to a branch).
