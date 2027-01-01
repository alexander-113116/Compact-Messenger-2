"""Everything served over HTTP must stay byte-identical while the web client is moved out of the Python file.

After an intended change to the client:  UPDATE_SNAPSHOT=1 pytest tests/test_http.py  and review the diff.
"""
import base64
import hashlib
import hmac
import json
import os
import pathlib
import time

from conftest import check_schema

SNAPSHOT = pathlib.Path(__file__).with_name("http_snapshot.json")
PATHS = ["/", "/r/" + "a" * 22, "/r/short", "/sw.js", "/manifest.webmanifest", "/icon.svg",
         "/icon-192.png", "/icon-512.png", "/icon-64.png", "/no-such-page", "/docs", "/openapi.json"]


def test_served_files_and_headers(client):
    got = {}
    for path in PATHS:
        r = client.get(path)
        # shortcut: PNG bytes depend on the zlib build; compare decoded pixels if another platform differs.
        got[path] = {"status": r.status_code, "headers": dict(r.headers), "sha256": hashlib.sha256(r.content).hexdigest()}
    if os.environ.get("UPDATE_SNAPSHOT"):
        SNAPSHOT.write_text(json.dumps(got, indent=1, sort_keys=True) + "\n")
    want = json.loads(SNAPSHOT.read_text())
    for path in PATHS:
        assert got[path] == want[path], path


def test_config(client):
    r = client.get("/api/config")
    assert r.headers["cache-control"] == "no-store"
    cfg = r.json()
    check_schema("config", cfg)
    assert cfg.pop("build")
    assert cfg == {"iceServers": [], "maxPeers": 6, "queue": 2, "vapid": "", "version": "1",
                   "maxSessions": 5, "mainSession": "newest", "sync": True, "sessionIp": True}


def test_config_turn_credentials(make_client):
    ice = make_client(turn_rest=("turn:example:3478", "secret")).get("/api/config").json()["iceServers"]
    user, cred = ice[0]["username"], ice[0]["credential"]
    assert ice[0]["urls"] == "turn:example:3478"
    assert cred == base64.b64encode(hmac.new(b"secret", user.encode(), hashlib.sha1).digest()).decode()


def test_config_origin_rules(client):
    status = lambda headers: client.get("/api/config", headers=headers).status_code
    assert status({}) == 200  # a native client sending neither header
    assert status({"origin": "http://testserver", "sec-fetch-site": "same-origin"}) == 200
    assert status({"origin": "https://elsewhere.example"}) == 403
    assert status({"sec-fetch-site": "cross-site"}) == 403


def test_config_with_queue_and_push_off(make_client):
    r = make_client().get("/api/config")
    assert r.json()["queue"] == 0 and r.json()["vapid"] == ""
    assert r.headers["cross-origin-resource-policy"] == "same-origin"


def test_turn_credentials_are_new_each_time_and_last_a_day(make_client):
    client = make_client(turn_rest=("turn:example:3478", "secret"))
    before = int(time.time())
    users = [client.get("/api/config").json()["iceServers"][0]["username"] for _ in range(2)]
    assert users[0] != users[1]
    for user in users:
        assert before + 86400 <= int(user.split(":")[0]) <= time.time() + 86400
