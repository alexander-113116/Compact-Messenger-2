import threading

import pytest
from fastapi.websockets import WebSocketDisconnect

from conftest import Account, expect, nothing_pending


def closed(ws):
    with pytest.raises(WebSocketDisconnect) as e:
        ws.receive_json()
    return e.value.code


@pytest.mark.parametrize("path", ["/ws", "/ws/room/" + "a" * 22])
@pytest.mark.parametrize("origin", ["https://elsewhere.example", "null", "file://"])
def test_foreign_origin_refused(client, path, origin):
    with pytest.raises(WebSocketDisconnect) as e:
        with client.websocket_connect(path, headers={"origin": origin}):
            pass
    assert e.value.code == 1008


def test_bad_signature_refused(client):
    with client.websocket_connect("/ws") as ws:
        nonce = expect(ws, "challenge")["nonce"]
        ws.send_json(Account().auth(nonce + "x"))
        assert expect(ws, "error")["reason"] == "auth failed"
        assert closed(ws) == 1008


def test_presence_signal_and_qack(client):
    alice, bob = Account(), Account()
    with alice.connect(client) as a:
        expect(a, "sessions")
        a.send_json({"type": "signal", "to": "0" * 32, "data": {}})
        assert expect(a, "undeliverable")["to"] == "0" * 32
        with bob.connect(client) as b:
            expect(b, "sessions")
            a.send_json({"type": "watch", "ids": [b.id]})
            assert expect(a, "online")["ids"] == [b.id]
            a.send_json({"type": "signal", "to": b.id, "data": {"candidate": "c"}})
            assert expect(b, "signal") == {"type": "signal", "from": a.id, "data": {"candidate": "c"}}
            b.send_json({"type": "qack", "to": a.id, "mids": ["m1"]})
            assert expect(a, "qack") == {"type": "qack", "from": b.id, "mids": ["m1"]}
            b.close()  # close inside the block: leaving it may cancel the server's cleanup
            assert expect(a, "presence") == {"type": "presence", "id": b.id, "online": False}


def test_offline_queue(client):
    alice, bob = Account(), Account()
    with bob.connect(client) as b:
        bob_id = b.id
    with alice.connect(client) as a:
        expect(a, "sessions")

        def queue(mid, to=bob_id):
            a.send_json({"type": "queue", "to": to, "mid": mid, "blob": "blob-" + mid})
            return a.receive_json()

        assert queue("m1")["type"] == "queue-ok"
        assert queue("m1")["type"] == "queue-ok"  # a retry is not stored twice
        assert queue("m2")["type"] == "queue-ok"
        assert queue("m3") == {"type": "queue-full", "mid": "m3", "reason": "full"}
        assert queue("m4", "nonsense")["reason"] == "invalid"
        with bob.connect(client) as b:
            assert expect(b, "queued")["items"] == [{"from": a.id, "mid": m, "blob": "blob-" + m} for m in ("m1", "m2")]
            expect(b, "sessions")
            assert queue("m5")["type"] == "queue-ok"  # online recipient: passed straight through
            assert expect(b, "queued")["items"][0]["mid"] == "m5"
        with bob.connect(client) as b:
            expect(b, "sessions")  # delivered once: nothing queued the second time


def test_queue_off_by_default(make_client):
    with Account().connect(make_client()) as a:
        expect(a, "sessions")
        a.send_json({"type": "queue", "to": "0" * 32, "mid": "m", "blob": "b"})
        assert expect(a, "queue-full")["reason"] == "disabled"


def test_second_session_takes_over_and_sync(client):
    """What happens when the same account opens another client, e.g. a phone next to the browser."""
    alice, bob = Account(), Account()
    with bob.connect(client) as b, alice.connect(client) as web:
        expect(b, "sessions")
        expect(web, "sessions")
        b.send_json({"type": "watch", "ids": [web.id]})
        expect(b, "online")
        with alice.connect(client) as phone:
            assert phone.main
            assert [expect(b, "presence")["online"] for _ in range(2)] == [False, True]  # contacts relink
            seen = expect(web, "sessions")
            assert seen["main"] == phone.sess and seen["me"] == web.sess and len(seen["list"]) == 2
            expect(phone, "sessions")

            web.send_json({"type": "signal", "to": b.id, "data": {}})
            assert expect(web, "secondary") == {"type": "secondary", "refused": "signal", "main": phone.sess}
            b.send_json({"type": "signal", "to": web.id, "data": {"poke": 1}})
            expect(phone, "signal")
            nothing_pending(web)

            web.send_json({"type": "ssignal", "to": phone.sess, "data": {"x": 1}})
            assert expect(phone, "ssignal") == {"type": "ssignal", "from": web.sess, "data": {"x": 1}}
            web.send_json({"type": "take-main"})  # within MAIN_GAP of the last change
            assert expect(web, "error")["reason"].startswith("the main session was changed")
            phone.close()  # close inside the block: leaving it may cancel the server's cleanup
            assert expect(web, "sessions")["main"] == web.sess  # main leaves: the other one takes over


def test_session_limit_replaces_oldest(make_client):
    client, alice = make_client(sessions={"max": 1}), Account()
    with alice.connect(client) as old:
        expect(old, "sessions")
        with alice.connect(client):
            assert expect(old, "replaced")["max"] == 1
            assert closed(old) == 1000


class FakePush:
    pub = "key"

    def __init__(self):
        self.sent, self.called = [], threading.Event()

    def post(self, endpoint):
        self.sent.append(endpoint)
        self.called.set()
        return 201


def test_push_wakes_offline_contact(make_client):
    push = FakePush()
    client, bob = make_client(push=push), Account()
    endpoint = "https://fcm.googleapis.com/fcm/send/x"
    with bob.connect(client) as b:
        expect(b, "sessions")
        b.send_json({"type": "push-sub", "endpoint": "https://elsewhere.example/x"})  # host not allowed
        b.send_json({"type": "push-test"})
        assert "no push address" in expect(b, "push-result")["result"]
        b.send_json({"type": "push-sub", "endpoint": endpoint})
        nothing_pending(b)
    with Account().connect(client) as a:
        expect(a, "sessions")
        a.send_json({"type": "wake", "to": b.id})
        assert push.called.wait(5)
    assert push.sent == [endpoint]


def create_room(ws):
    ws.send_json({"type": "create-room"})
    return expect(ws, "room")


def test_meeting_room(client):
    with Account().connect(client) as owner:
        expect(owner, "sessions")
        room = create_room(owner)
    url = "/ws/room/" + room["id"]  # the room outlives its owner's connection
    with client.websocket_connect(url) as host, client.websocket_connect(url) as guest:
        h, g = expect(host, "welcome"), expect(guest, "welcome")
        assert h["peers"] == [] and g["peers"] == [h["id"]]
        assert expect(host, "peer-joined")["id"] == g["id"]
        guest.send_json({"type": "signal", "to": h["id"], "data": {"x": 1}})
        assert expect(host, "signal") == {"type": "signal", "from": g["id"], "data": {"x": 1}}
        guest.send_json({"type": "end"})  # ignored: not the host
        host.send_json({"type": "host", "key": room["host"]})
        expect(host, "host-ok")
        host.send_json({"type": "end"})
        for ws in (host, guest):
            expect(ws, "ended")
            assert closed(ws) == 1000


def test_room_full_and_missing(client):
    with client.websocket_connect("/ws/room/" + "a" * 22) as ws:
        assert expect(ws, "error")["reason"] == "not-found"
        assert closed(ws) == 1008
    with Account().connect(client) as owner:
        expect(owner, "sessions")
        url = "/ws/room/" + create_room(owner)["id"]
    guests = [client.websocket_connect(url) for _ in range(7)]
    try:
        for ws in guests[:6]:
            ws.__enter__()
            expect(ws, "welcome")
        with guests[6] as extra:
            assert expect(extra, "error")["reason"] == "full"
    finally:
        for ws in guests[:6]:
            ws.__exit__(None, None, None)
