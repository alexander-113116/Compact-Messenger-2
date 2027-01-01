"""Characterisation tests: they record what the server does today, not what it should do.

The only place that knows where the server code lives.
"""
import asyncio
import base64
import contextlib
import hashlib
import json
import pathlib
import time
import types
import urllib.request

import jsonschema
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketTestSession

from server.app import build_app
from server.push import Push

ROOT = pathlib.Path(__file__).resolve().parent.parent

SCHEMA = json.loads((ROOT / "protocol" / "messages.schema.json").read_text())


def check_schema(kind, value):
    jsonschema.validate(value, {"$ref": "#/$defs/" + kind, "$defs": SCHEMA["$defs"]})


@pytest.fixture(autouse=True)
def conformance(monkeypatch):
    """Every WebSocket message in every test must match protocol/messages.schema.json."""
    send, receive = WebSocketTestSession.send_json, WebSocketTestSession.receive_json

    def send_json(ws, data, *a, **kw):
        check_schema("fromClient", data)
        send(ws, data, *a, **kw)

    def receive_json(ws, *a, **kw):
        data = receive(ws, *a, **kw)
        check_schema("fromServer", data)
        return data

    monkeypatch.setattr(WebSocketTestSession, "send_json", send_json)
    monkeypatch.setattr(WebSocketTestSession, "receive_json", receive_json)


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


@pytest.fixture
def make_client():
    """make_client(queue_max=..., push=..., sessions=...) -> a TestClient on a fresh server."""
    with contextlib.ExitStack() as stack:
        def make(ice=(), turn_rest=None, **kw):
            app = build_app(list(ice), turn_rest, 0, False, **kw)
            return stack.enter_context(TestClient(app))  # entered: all sockets share one event loop
        yield make


@pytest.fixture
def client(make_client):
    return make_client(queue_max=2)


@pytest.fixture
def limits(monkeypatch):
    """limits(MAX_ROOMS=1) shrinks server limits that are too large to reach in a test."""
    def shrink(**values):
        for name, value in values.items():
            monkeypatch.setattr("server.app." + name, value)
    return shrink


@pytest.fixture
def clock(monkeypatch):
    """clock(seconds) moves the server's clock forward. Its own waits also run 100 times faster: the authentication
    deadline and the 30 s clean-up round. Ask for this fixture before the server is made."""
    offset = [0.0]
    monkeypatch.setattr("server.app.time", types.SimpleNamespace(
        time=lambda: time.time() + offset[0], monotonic=lambda: time.monotonic() + offset[0]))
    monkeypatch.setattr("server.app.asyncio", types.SimpleNamespace(**{
        **vars(asyncio),
        "sleep": lambda s: asyncio.sleep(s / 100),
        "wait_for": lambda aw, timeout: asyncio.wait_for(aw, timeout / 100)}))

    def advance(seconds):
        offset[0] += seconds
    return advance


def tick():
    """Wait for at least one clean-up round of a server under `clock`."""
    time.sleep(0.7)


@pytest.fixture
def real_push(monkeypatch):
    """The real push sender, with the network replaced: (push, list of the requests it made)."""
    sent = []

    def urlopen(request, timeout):
        sent.append(request)
        return contextlib.nullcontext(types.SimpleNamespace(status=201))

    monkeypatch.setattr(urllib.request, "urlopen", urlopen)
    return Push(), sent


class Account:
    """A key pair, signing in the way the web client does."""

    def __init__(self):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.pub = self.key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)

    @property
    def id(self):
        return hashlib.sha256(self.pub).hexdigest()[:32]

    def auth(self, nonce):
        r, s = decode_dss_signature(self.key.sign(b"pm-auth-v1|" + nonce.encode(), ec.ECDSA(hashes.SHA256())))
        return {"type": "auth", "pub": b64u(self.pub), "sig": b64u(r.to_bytes(32, "big") + s.to_bytes(32, "big"))}

    @contextlib.contextmanager
    def connect(self, client, **extra):
        """Yields the socket after `ready`. The caller reads what follows (queued, sessions, ...).
        `extra` goes into the `auth` message."""
        with client.websocket_connect("/ws") as ws:
            ws.send_json({**self.auth(ws.receive_json()["nonce"]), **extra})
            ready = ws.receive_json()
            assert ready["type"] == "ready"
            ws.id, ws.sess, ws.main = ready["id"], ready["sess"], ready["main"]
            yield ws


def expect(ws, kind):
    msg = ws.receive_json()
    assert msg["type"] == kind, msg
    return msg


def nothing_pending(ws):
    """Assert the server has sent nothing unread: a harmless request must be answered next."""
    ws.send_json({"type": "watch", "ids": []})
    expect(ws, "online")
