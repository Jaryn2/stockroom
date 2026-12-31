"""Run with websockets >= 15 and the normal integration test settings."""
from test_workflows import client, create_order, product, BASE
from websockets.sync.client import connect
from websockets.exceptions import InvalidStatus
import pytest

def test_live_refresh_follows_commit():
    url = BASE['stockroom'].replace('http', 'ws', 1)+'/api/live'
    with pytest.raises(InvalidStatus):
        with connect(url):
            pass
    with client('stockroom', 'worker') as writer, client('stockroom','manager') as viewer:
        cookie = '; '.join(f'{k}={v}' for k,v in viewer.cookies.items())
        with connect(url,additional_headers={'Cookie':cookie}) as sock:
            before = viewer.get('/api/orders').json()
            order = create_order(writer,product())
            assert sock.recv(timeout=5)=='refresh'
            after = viewer.get('/api/orders').json()
            assert len(after) > len(before)
            assert order['id'] in [o['id'] for o in after]
            assert viewer.get('/api/orders').json()==after
