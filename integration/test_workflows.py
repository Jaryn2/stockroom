"""HTTP and database tests. Use the separate test databases on ports 5511-5503."""
import concurrent.futures
from contextlib import contextmanager
import json
import os
import re
from pathlib import Path
import subprocess
import sys
import uuid
import httpx
import psycopg
import pytest
PROJECTS = Path(__file__).resolve().parents[1]
CONFIG = dict((line.split('=', 1) for line in (PROJECTS / os.getenv('TEST_ENV_FILE', '.env.test')).read_text().splitlines() if '=' in line and (not line.startswith('#'))))
PASSWORD = CONFIG['DEMO_PASSWORD']
BASE = {name: os.getenv(name.upper() + '_TEST_URL', f'http://127.0.0.1:{port}') for name, port in (('stockroom', 5511), ('importdesk', 5502), ('sourcenotes', 5503))}

def database(name):
    return psycopg.connect(host=os.getenv('TEST_DB_HOST', '127.0.0.1'), port=int(os.getenv('TEST_DB_PORT', '54401')), user='portfolio', password=CONFIG['DB_PASSWORD'], dbname=name + '_test')

@contextmanager
def client(name, user='demo'):
    c = httpx.Client(base_url=BASE[name], timeout=20)
    session = c.get('/api/session').json()
    if name == 'stockroom':
        r = c.post('/api/login', data={'username': user, 'password': PASSWORD}, headers={'X-CSRF-TOKEN': session['csrf']})
        assert r.status_code == 204, r.text
        session = c.get('/api/session').json()
    else:
        r = c.post('/api/login', json={'username': user, 'password': PASSWORD})
        assert r.status_code == 200, r.text
        session = r.json()
    c.headers['X-CSRF-TOKEN'] = session['csrf']
    try:
        yield c
    finally:
        c.close()

@pytest.fixture
def worker():
    with client('stockroom', 'worker') as c:
        yield c

def product(count=5):
    sku = 'TEST-' + uuid.uuid4().hex[:12]
    with database('stockroom') as db:
        db.execute("INSERT INTO products(sku,name,aisle,on_hand) VALUES (%s,'Test boxes','TEST',%s)", (sku, count))
    return sku

def create_order(c, sku, quantity=3):
    r = c.post('/api/orders', json={'customer': 'Integration check', 'items': [{'sku': sku, 'quantity': quantity}], 'key': str(uuid.uuid4())})
    assert r.status_code == 200, r.text
    return r.json()

@pytest.mark.parametrize('app,path', [('stockroom', '/api/orders')])
def test_private_data_needs_sign_in(app, path):
    assert httpx.get(BASE[app] + path).status_code == 401

@pytest.mark.parametrize('app,user,path,payload', [('stockroom', 'worker', '/api/orders', {})])
def test_writes_need_csrf(app, user, path, payload):
    with client(app, user) as c:
        del c.headers['X-CSRF-TOKEN']
        assert c.post(path, json=payload).status_code == 403

def test_mixed_order_only_decrements_available_stock_once(worker):
    first, second = product(7), product(1)
    lines = [{"sku": second, "quantity": 4}, {"sku": first, "quantity": 2}]
    payload = {"customer": "Two aisles", "items": lines, "key": str(uuid.uuid4())}
    order = worker.post("/api/orders", json=payload).raise_for_status().json()
    assert [r["sku"] for r in order["items"]] == sorted([first, second])
    path = f"/api/orders/{order['id']}/pick"
    for version in (0, 1):
        move = {"version": version, "key": str(uuid.uuid4())}
        picked = worker.post(path, json=move).raise_for_status().json()
        assert picked["status"] == "shortage"
        assert {r["sku"]: r["picked"] for r in picked["items"]} == {first: 2, second: 1}
        assert worker.post(path, json=move).json() == picked
    with database("stockroom") as db:
        quantities = db.execute("SELECT sku,on_hand,version FROM products WHERE sku IN (%s,%s)",
                                (first, second)).fetchall()
        assert {sku: (count, version) for sku, count, version in quantities} == {first: (5, 1), second: (0, 1)}


def test_unrecognized_sku_does_not_create_an_order(worker):
    key = str(uuid.uuid4())
    lines = [{"sku": product(), "quantity": 1}, {"sku": "x-" + key, "quantity": 1}]
    result = worker.post("/api/orders", json={"customer": key, "key": key, "items": lines})
    assert result.status_code == 400
    assert lines[1]["sku"] in result.json()["detail"]
    with database("stockroom") as db:
        assert not db.execute("SELECT id FROM orders WHERE customer=%s", (key,)).fetchone()


def test_stock_shortage_then_approval_then_loading(worker):
    sku = product(2)
    order = create_order(worker, sku, 4)
    picked = worker.post(f"/api/orders/{order['id']}/pick", json={'version': 0, 'key': str(uuid.uuid4())}).json()
    assert picked['status'] == 'shortage' and picked['items'][0]['picked'] == 2
    assert worker.post('/api/adjustments', json={'sku': sku, 'delta': 2, 'reason': 'Recount found two boxes'}).status_code == 200
    change = next((a for a in worker.get('/api/adjustments').json() if a['sku'] == sku))
    assert worker.post(f"/api/adjustments/{change['id']}/review", json={'approve': True}).status_code == 403
    with client('stockroom', 'manager') as manager:
        assert manager.post(f"/api/adjustments/{change['id']}/review", json={'approve': True}).status_code == 200
        assert manager.post(f"/api/adjustments/{change['id']}/review", json={'approve': True}).status_code == 409
    ready = worker.post(f"/api/orders/{order['id']}/pick", json={'version': 1, 'key': str(uuid.uuid4())}).json()
    assert ready['status'] == 'ready'
    loaded = worker.post(f"/api/orders/{order['id']}/load", json={'version': 2, 'key': str(uuid.uuid4())}).json()
    assert loaded['status'] == 'loaded'

def test_same_pick_request_never_takes_stock_twice(worker):
    sku = product(10)
    order = create_order(worker, sku, 3)
    body = {'version': 0, 'key': str(uuid.uuid4())}
    assert worker.post(f"/api/orders/{order['id']}/pick", json=body).status_code == 200
    assert worker.post(f"/api/orders/{order['id']}/pick", json=body).status_code == 200
    with database('stockroom') as db:
        assert db.execute('SELECT on_hand FROM products WHERE sku=%s', (sku,)).fetchone()[0] == 7

def test_two_orders_cannot_overdraw_stock(worker):
    sku = product(5)
    orders = [create_order(worker, sku, 4) for _ in range(2)]

    def pick(order):
        with client('stockroom', 'worker') as c:
            return c.post(f"/api/orders/{order['id']}/pick", json={'version': 0, 'key': str(uuid.uuid4())}).json()
    with concurrent.futures.ThreadPoolExecutor() as pool:
        rows = list(pool.map(pick, orders))
    assert sorted((r['status'] for r in rows)) == ['ready', 'shortage']
    assert sum((r['items'][0]['picked'] for r in rows)) == 5
    with database('stockroom') as db:
        assert db.execute('SELECT on_hand FROM products WHERE sku=%s', (sku,)).fetchone()[0] == 0

def test_stale_order_version_is_rejected(worker):
    order = create_order(worker, product(10))
    path = f"/api/orders/{order['id']}/pick"
    assert worker.post(path, json={'version': 0, 'key': str(uuid.uuid4())}).status_code == 200
    assert worker.post(path, json={'version': 0, 'key': str(uuid.uuid4())}).status_code == 409

@pytest.mark.parametrize('quantity', [0, -1, 10001])
def test_invalid_order_quantities(worker, quantity):
    r = worker.post('/api/orders', json={'customer': 'Test', 'items': [{'sku': 'BX-101', 'quantity': quantity}], 'key': str(uuid.uuid4())})
    assert r.status_code == 400

def test_loading_unpicked_order_is_rejected(worker):
    order = create_order(worker, product(10))
    assert worker.post(f"/api/orders/{order['id']}/load", json={'version': 0, 'key': str(uuid.uuid4())}).status_code == 409

def test_stale_stock_adjustment_is_rejected(worker):
    sku = product(10)
    worker.post('/api/adjustments', json={'sku': sku, 'delta': 5, 'reason': 'Old count'})
    change = next((a for a in worker.get('/api/adjustments').json() if a['sku'] == sku))
    order = create_order(worker, sku)
    worker.post(f"/api/orders/{order['id']}/pick", json={'version': 0, 'key': str(uuid.uuid4())})
    with client('stockroom', 'manager') as manager:
        assert manager.post(f"/api/adjustments/{change['id']}/review", json={'approve': True}).status_code == 409

def test_order_create_key_cannot_change_its_meaning(worker):
    payload = {'customer': 'Original', 'items': [{'sku': product(), 'quantity': 1}], 'key': str(uuid.uuid4())}
    first = worker.post('/api/orders', json=payload)
    assert first.status_code == 200
    assert worker.post('/api/orders', json=payload).json()['id'] == first.json()['id']
    payload['customer'] = 'Changed'
    assert worker.post('/api/orders', json=payload).status_code == 409

def test_two_copies_of_the_same_pick_are_handled_once(worker):
    sku = product(10)
    order = create_order(worker, sku, 4)
    payload = {'version': 0, 'key': str(uuid.uuid4())}

    def pick(_):
        with client('stockroom', 'worker') as c:
            return c.post(f"/api/orders/{order['id']}/pick", json=payload).status_code
    with concurrent.futures.ThreadPoolExecutor() as pool:
        assert list(pool.map(pick, range(2))) == [200, 200]
    with database('stockroom') as db:
        assert db.execute('SELECT on_hand FROM products WHERE sku=%s', (sku,)).fetchone()[0] == 6

@pytest.mark.parametrize('name,title', [('stockroom', 'Stockroom')])
def test_sign_in_page_and_script_are_public(name, title):
    response = httpx.get(BASE[name] + '/')
    assert response.status_code == 200
    assert title in response.text
    script = re.search('<script[^>]*src="([^"]+)"', response.text)
    assert script
    asset = httpx.get(BASE[name] + script.group(1))
    assert asset.status_code == 200 and 'javascript' in asset.headers['content-type']
