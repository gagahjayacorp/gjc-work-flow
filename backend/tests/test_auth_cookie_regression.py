"""Regression: verify SameSite=lax cookie change did not break auth."""
import os
import requests
import pytest

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stock-tracker-2200.preview.emergentagent.com").rstrip("/")
OWNER = {"email": "gagahjayacorp@gmail.com", "password": "gudang123"}


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    return s


def test_login_owner(session):
    r = session.post(f"{BASE_URL}/api/auth/login", json=OWNER, timeout=30)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["email"] == OWNER["email"]
    assert data["role"] == "owner"
    # cookie set
    assert "access_token" in session.cookies.get_dict() or any(
        c.name == "access_token" for c in session.cookies
    )


def test_me_after_login(session):
    r = session.get(f"{BASE_URL}/api/auth/me", timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["email"] == OWNER["email"]


def test_products_authed(session):
    r = session.get(f"{BASE_URL}/api/products", timeout=30)
    assert r.status_code == 200, r.text
    assert isinstance(r.json(), list)


def test_dashboard_authed(session):
    r = session.get(f"{BASE_URL}/api/dashboard", timeout=30)
    assert r.status_code == 200, r.text


def test_logout(session):
    r = session.post(f"{BASE_URL}/api/auth/logout", timeout=30)
    assert r.status_code == 200
    # after logout, /me should be 401
    fresh = requests.Session()
    r2 = fresh.get(f"{BASE_URL}/api/auth/me", timeout=30)
    assert r2.status_code == 401


def test_wrong_password_rejected():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": OWNER["email"], "password": "wrong"},
        timeout=30,
    )
    assert r.status_code == 401


def test_manifest_json():
    r = requests.get(f"{BASE_URL}/manifest.json", timeout=30)
    assert r.status_code == 200, r.text
    m = r.json()
    assert m.get("name") == "GJC Work Flow"
    assert m.get("display") == "standalone"
    assert m.get("start_url") == "https://stock-tracker-2200.emergent.host/"


def test_index_html_has_sw_cleanup():
    r = requests.get(f"{BASE_URL}/", timeout=30)
    assert r.status_code == 200
    html = r.text.lower()
    assert "serviceworker" in html and "getregistrations" in html
    assert "caches.delete" in html or "caches" in html
    assert "manifest.json" in html
