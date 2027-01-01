import threading
import time

import pytest
from fastapi.websockets import WebSocketDisconnect

from conftest import Account, expect, nothing_pending, tick

ENDPOINT = "https://fcm.googleapis.com/fcm/send/x"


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

    def __init__(self, status=201):
        self.sent, self.called, self.status = [], threading.Event(), status

    def post(self, endpoint):
        self.sent.append(endpoint)
        self.called.set()
        return self.status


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


def test_unreadable_and_unknown_messages_are_ignored(client):
    with Account().connect(client) as a:
        expect(a, "sessions")
        for junk in ("not json", "[1]", "5", "{}", '{"type": "no-such-type"}'):
            a.send_text(junk)
        nothing_pending(a)


def test_flood_closes_account_connection(client):
    with Account().connect(client) as a:
        expect(a, "sessions")
        for _ in range(599):
            a.send_text("x")
        nothing_pending(a)  # the 600th message is still answered
        a.send_text("x")
        assert closed(a) == 1008


def test_flood_closes_room_connection(client):
    with Account().connect(client) as owner:
        expect(owner, "sessions")
        url = "/ws/room/" + create_room(owner)["id"]
    with client.websocket_connect(url) as guest:
        expect(guest, "welcome")
        for _ in range(601):
            guest.send_text("x")
        assert closed(guest) == 1008


@pytest.mark.parametrize("first", ['{"type": "watch", "ids": []}', "not json"])
def test_first_message_must_be_auth(client, first):
    with client.websocket_connect("/ws") as ws:
        expect(ws, "challenge")
        ws.send_text(first)
        assert expect(ws, "error")["reason"] == "auth failed"
        assert closed(ws) == 1008


def test_authentication_has_a_deadline(clock, make_client):
    client, start = make_client(), time.monotonic()
    with client.websocket_connect("/ws") as ws:
        expect(ws, "challenge")
        assert expect(ws, "error")["reason"] == "auth failed"
        assert 0.15 <= time.monotonic() - start < 3  # 15 s, at the clock's 100x speed
        assert closed(ws) == 1008


def test_account_id_comes_from_the_key(client):
    alice = Account()
    with alice.connect(client, build="ancient") as one, alice.connect(client) as two:
        assert one.id == two.id == alice.id
        assert one.sess != two.sess


def sessions(why, *sockets):
    """Every socket is told about the change; returns what the last one was told."""
    for ws in sockets:
        msg = expect(ws, "sessions")
        assert msg["why"] == why, msg
    return msg


def test_oldest_policy_and_take_main(make_client):
    client, alice = make_client(sessions={"main": "oldest"}), Account()
    with Account().connect(client) as b:
        expect(b, "sessions")
        b.send_json({"type": "watch", "ids": [alice.id]})
        assert expect(b, "online")["ids"] == []
        with alice.connect(client) as one:
            sessions("joined", one)
            assert expect(b, "presence")["online"]
            with alice.connect(client) as two:
                assert one.main and not two.main
                assert sessions("joined", one, two)["main"] == one.sess
                b.send_json({"type": "watch", "ids": [alice.id]})
                assert expect(b, "online")["ids"] == [alice.id]  # next in line: no presence for an extra session
                two.send_json({"type": "take-main"})
                assert sessions("main", one, two)["main"] == two.sess
                assert [expect(b, "presence")["online"] for _ in range(2)] == [False, True]
                two.send_json({"type": "take-main"})
                expect(two, "main-ok")


@pytest.mark.parametrize("policy, leaving, successor", [("oldest", 0, 1), ("newest", 2, 1)])
def test_who_takes_over_when_main_leaves(make_client, policy, leaving, successor):
    client, alice = make_client(sessions={"main": policy}), Account()
    with alice.connect(client) as one:
        sessions("joined", one)
        with alice.connect(client) as two:
            sessions("joined", one, two)
            with alice.connect(client) as three:
                all_three = [one, two, three]
                sessions("joined", *all_three)
                gone = all_three.pop(leaving)
                gone.close()
                assert sessions("main", *all_three)["main"] == [one, two, three][successor].sess


def test_limit_removing_main_makes_newcomer_main_even_under_oldest(make_client):
    client, alice = make_client(sessions={"max": 2, "main": "oldest"}), Account()
    with alice.connect(client) as one:
        sessions("joined", one)
        with alice.connect(client) as two:
            sessions("joined", one, two)
            with alice.connect(client) as three:
                assert three.main
                expect(one, "replaced")
                assert sessions("joined", two, three)["main"] == three.sess


def test_secondary_may_not_send_contact_traffic(make_client):
    client, alice, bob = make_client(queue_max=2, push=FakePush()), Account(), Account()
    with alice.connect(client) as old:
        expect(old, "sessions")
        with alice.connect(client) as main:
            expect(old, "sessions")
            expect(main, "sessions")
            for msg in ({"type": "queue", "to": bob.id, "mid": "m", "blob": "b"},
                        {"type": "qack", "to": bob.id, "mids": []},
                        {"type": "wake", "to": bob.id},
                        {"type": "push-sub", "endpoint": ENDPOINT},
                        {"type": "push-unsub"},
                        {"type": "push-test"}):
                old.send_json(msg)
                assert expect(old, "secondary") == {"type": "secondary", "refused": msg["type"], "main": main.sess}
            main.send_json({"type": "push-test"})
            assert "no push address" in expect(main, "push-result")["result"]  # the push-sub did nothing
            create_room(old)  # not contact traffic
    with bob.connect(client) as b:
        expect(b, "sessions")  # and nothing was queued


def test_session_leaving_is_reported_to_the_rest(client):
    alice = Account()
    with alice.connect(client) as old:
        sessions("joined", old)
        with alice.connect(client) as main:
            sessions("joined", old, main)
            old.close()
            assert len(sessions("left", main)["list"]) == 1


@pytest.mark.parametrize("share_ip", [True, False])
def test_session_addresses_follow_the_setting(make_client, share_ip):
    with Account().connect(make_client(sessions={"share_ip": share_ip})) as a:
        entry = expect(a, "sessions")["list"][0]
        assert ("ip" in entry, "port" in entry) == (share_ip, share_ip)


def test_session_info_is_filtered(client):
    raw = {"name": "n" * 50, "contacts": 3, "messages": True, "pwa": True, "push": "yes", "secret": "x",
           "device": {"browser": "b" * 100, "secret": "x"}}
    clean = {"name": "n" * 40, "contacts": 3, "pwa": True, "device": {"browser": "b" * 80}}
    with Account().connect(client, info=raw) as a:
        assert expect(a, "sessions")["list"][0]["info"] == clean
        a.send_json({"type": "sess-info", "info": raw})
        nothing_pending(a)  # unchanged: no new list
        a.send_json({"type": "sess-info", "info": {"name": "phone", "other": 1}})
        assert sessions("info", a)["list"][0]["info"] == {"name": "phone"}


def test_sync_signalling_failures(client):
    alice = Account()
    with alice.connect(client) as a, Account().connect(client) as b:
        expect(a, "sessions")
        expect(b, "sessions")
        for target in ("gone", a.sess, b.sess):  # missing, itself, another account's session
            a.send_json({"type": "ssignal", "to": target, "data": {}})
            assert expect(a, "ssignal-fail") == {"type": "ssignal-fail", "to": target,
                                                 "reason": "that session is no longer online"}
        nothing_pending(b)


def test_sync_switched_off(make_client):
    client, alice = make_client(sessions={"sync": False}), Account()
    with alice.connect(client) as one:
        expect(one, "sessions")
        with alice.connect(client) as two:
            sessions("joined", one, two)
            one.send_json({"type": "ssignal", "to": two.sess, "data": {}})
            assert "switched off" in expect(one, "ssignal-fail")["reason"]
            nothing_pending(two)


def test_watch_keeps_only_valid_ids_and_replaces_the_list(client):
    alice, bob = Account(), Account()
    with alice.connect(client) as a:
        expect(a, "sessions")
        with bob.connect(client) as b:
            expect(b, "sessions")
            a.send_json({"type": "watch", "ids": [bob.id, "0" * 32, "nonsense", bob.id]})
            assert expect(a, "online")["ids"] == [bob.id]
            nothing_pending(a)  # sends an empty list, which replaces the one above
            b.close()
            nothing_pending(a)


def test_watch_list_is_capped(limits, client):
    limits(MAX_WATCH=1)
    alice, bob, carol = Account(), Account(), Account()
    with alice.connect(client) as a, bob.connect(client), carol.connect(client):
        expect(a, "sessions")
        a.send_json({"type": "watch", "ids": [bob.id, carol.id]})
        assert len(expect(a, "online")["ids"]) == 1


def queue_item(ws, to, mid="m", blob="b"):
    ws.send_json({"type": "queue", "to": to, "mid": mid, "blob": blob})
    return ws.receive_json()


def test_queue_refuses_invalid_items(client):
    alice, bob = Account(), Account()
    with alice.connect(client) as a:
        expect(a, "sessions")
        assert queue_item(a, alice.id)["reason"] == "invalid"
        assert queue_item(a, bob.id, blob="x" * 16385)["reason"] == "invalid"
        assert queue_item(a, bob.id, blob="x" * 16384) == {"type": "queue-ok", "mid": "m", "reason": ""}
        a.send_json({"type": "queue", "to": bob.id, "mid": "m" * 65, "blob": "b"})
        a.send_text('{"type": "queue", "to": "%s", "blob": "b"}' % bob.id)
        nothing_pending(a)  # an unusable message id gets no answer


def test_relay_to_online_contact_needs_no_queue(make_client):
    client, alice, bob = make_client(), Account(), Account()
    with alice.connect(client) as a, bob.connect(client) as b:
        expect(a, "sessions")
        expect(b, "sessions")
        assert queue_item(a, bob.id)["type"] == "queue-ok"
        assert expect(b, "queued")["items"] == [{"from": alice.id, "mid": "m", "blob": "b"}]


def test_queue_total_limit(limits, client):
    limits(MAX_QUEUED_TOTAL=1)
    with Account().connect(client) as a:
        expect(a, "sessions")
        assert queue_item(a, Account().id)["type"] == "queue-ok"
        assert queue_item(a, Account().id)["reason"] == "full"


def test_queued_items_expire_after_a_week(clock, make_client):
    client, alice, bob = make_client(queue_max=2), Account(), Account()
    day = 24 * 3600
    with alice.connect(client) as a:
        expect(a, "sessions")
        queue_item(a, bob.id, "old")
        clock(6 * day)
        queue_item(a, bob.id, "new")
        clock(day + 1)
        tick()
    with bob.connect(client) as b:
        assert [i["mid"] for i in expect(b, "queued")["items"]] == ["new"]


def test_qack_to_offline_sender_is_discarded(client):
    alice, bob = Account(), Account()
    with bob.connect(client) as b:
        expect(b, "sessions")
        b.send_json({"type": "qack", "to": alice.id, "mids": ["m"]})
        nothing_pending(b)
        with alice.connect(client) as a:
            expect(a, "sessions")
            nothing_pending(a)


def test_qack_ids_are_limited(client):
    alice, bob = Account(), Account()
    with alice.connect(client) as a, bob.connect(client) as b:
        expect(a, "sessions")
        expect(b, "sessions")
        b.send_json({"type": "qack", "to": alice.id, "mids": ["x" * 65] + [str(i) for i in range(1100)]})
        # the first 1000 are taken, then the over-long ones are dropped
        assert expect(a, "qack")["mids"] == [str(i) for i in range(999)]


def push_test(ws):
    ws.send_json({"type": "push-test"})
    return expect(ws, "push-result")["result"]


def subscribe(ws, endpoint=ENDPOINT):
    ws.send_json({"type": "push-sub", "endpoint": endpoint})


def registered(ws):
    return "no push address" not in push_test(ws)


@pytest.mark.parametrize("endpoint, kept", [
    ("https://jmt17.google.com/fcm/send/x", True),
    ("https://web.push.apple.com/x", True),
    ("https://jmt17.google.com/other", False),
    ("http://fcm.googleapis.com/fcm/send/x", False),
    ("https://user@fcm.googleapis.com/x", False),
    ("https://fcm.googleapis.com/" + "x" * 700, False),
])
def test_push_endpoint_rules(make_client, endpoint, kept):
    with Account().connect(make_client(push=FakePush())) as a:
        expect(a, "sessions")
        subscribe(a, endpoint)
        assert registered(a) is kept


def test_push_registration_limit(limits, make_client):
    limits(MAX_PUSH_SUBS=1)
    client = make_client(push=FakePush())
    with Account().connect(client) as a, Account().connect(client) as b:
        expect(a, "sessions")
        expect(b, "sessions")
        subscribe(a)
        subscribe(b)
        assert not registered(b)
        subscribe(a, "https://web.push.apple.com/x")  # already registered: may still change
        assert registered(a)


def test_push_unsubscribe(make_client):
    with Account().connect(make_client(push=FakePush())) as a:
        expect(a, "sessions")
        subscribe(a)
        a.send_json({"type": "push-unsub"})
        assert not registered(a)


def test_push_registration_dropped_when_main_changes(make_client):
    client, alice = make_client(push=FakePush()), Account()
    with alice.connect(client) as old:
        expect(old, "sessions")
        subscribe(old)
        assert registered(old)
        with alice.connect(client) as main:
            expect(main, "sessions")
            assert not registered(main)


@pytest.mark.parametrize("status", [404, 410])
def test_push_registration_dropped_when_service_says_gone(make_client, status):
    with Account().connect(make_client(push=FakePush(status))) as a:
        expect(a, "sessions")
        subscribe(a)
        assert f"HTTP {status}: NOT accepted" in push_test(a)
        assert not registered(a)


def test_push_switched_off(make_client):
    with Account().connect(make_client()) as a:
        expect(a, "sessions")
        subscribe(a)
        assert "switched off" in push_test(a)


def pushed(push, within):
    seen = push.called.wait(within)
    push.called.clear()
    return seen


def test_no_wake_for_online_contact(make_client):
    push = FakePush()
    client, bob = make_client(push=push), Account()
    with bob.connect(client) as b, Account().connect(client) as a:
        expect(b, "sessions")
        expect(a, "sessions")
        subscribe(b)
        nothing_pending(b)
        a.send_json({"type": "wake", "to": bob.id})
        nothing_pending(a)  # no answer either
        assert not pushed(push, 0.3)


def test_wake_intervals(clock, make_client):
    push = FakePush()
    client, bob = make_client(push=push), Account()
    with bob.connect(client) as b:
        expect(b, "sessions")
        subscribe(b)
        nothing_pending(b)
    with Account().connect(client) as a, Account().connect(client) as c:
        expect(a, "sessions")
        expect(c, "sessions")

        def wake(ws, within):
            ws.send_json({"type": "wake", "to": bob.id})
            nothing_pending(ws)
            return pushed(push, within)

        assert wake(a, 5)
        assert not wake(c, 0.3)  # one per recipient per 5 s
        clock(6)
        assert not wake(a, 0.3)  # one per pair per 20 s
        assert wake(c, 5)
        clock(15)
        assert wake(a, 5)


def test_push_request_is_empty(make_client, real_push):
    push, sent = real_push
    with Account().connect(make_client(push=push)) as a:
        expect(a, "sessions")
        subscribe(a)
        assert push_test(a) == "push service answered HTTP 201: accepted, the device should receive it now"
    [request] = sent  # wake-ups are sent by the same code
    assert request.full_url == ENDPOINT and request.get_method() == "POST" and request.data == b""


def new_rooms(client, count):
    """The join URLs and host keys of `count` fresh rooms."""
    with Account().connect(client) as owner:
        expect(owner, "sessions")
        rooms = [create_room(owner) for _ in range(count)]
    return [("/ws/room/" + r["id"], r["host"]) for r in rooms]


def test_signals_stay_inside_the_room(client):
    (one, _), (two, _) = new_rooms(client, 2)
    with client.websocket_connect(one) as a, client.websocket_connect(two) as outsider:
        expect(a, "welcome")
        other = expect(outsider, "welcome")["id"]
        a.send_json({"type": "signal", "to": other, "data": {"x": 1}})
        a.send_text('{"type": "no-such-type"}')
        with client.websocket_connect(one) as b:
            b_id = expect(b, "welcome")["id"]
            expect(a, "peer-joined")
            a.send_json({"type": "signal", "to": b_id, "data": {"x": 2}})
            assert expect(b, "signal")["data"] == {"x": 2}  # so everything sent before it was handled
        with client.websocket_connect(two):
            expect(outsider, "peer-joined")  # and no signal reached the other room before this


def test_wrong_host_key_is_ignored_and_ended_room_is_gone(client):
    [(url, key)] = new_rooms(client, 1)
    with client.websocket_connect(url) as host:
        expect(host, "welcome")
        host.send_json({"type": "host", "key": "wrong"})
        host.send_json({"type": "end"})
        host.send_json({"type": "host", "key": key})
        expect(host, "host-ok")  # the first answer: neither of the two above did anything
        host.send_json({"type": "end"})
        expect(host, "ended")
        assert closed(host) == 1000
    with client.websocket_connect(url) as late:
        assert expect(late, "error")["reason"] == "not-found"


def test_leaving_and_rejoining_a_room(client):
    [(url, _)] = new_rooms(client, 1)
    with client.websocket_connect(url) as stays:
        expect(stays, "welcome")
        with client.websocket_connect(url) as guest:
            first = expect(guest, "welcome")["id"]
            expect(stays, "peer-joined")
            guest.close()
            assert expect(stays, "peer-left")["id"] == first
        with client.websocket_connect(url) as guest:
            second = expect(guest, "welcome")["id"]
            assert expect(stays, "peer-joined")["id"] == second != first


def refused_room(ws):
    ws.send_json({"type": "create-room"})
    return expect(ws, "error")["reason"] == "too many rooms"


def test_rooms_per_account_limit(client):
    with Account().connect(client) as owner:
        expect(owner, "sessions")
        for _ in range(10):
            create_room(owner)
        assert refused_room(owner)


def test_rooms_server_limit(limits, client):
    limits(MAX_ROOMS=1)
    new_rooms(client, 1)
    with Account().connect(client) as other:
        expect(other, "sessions")
        assert refused_room(other)


def test_room_expiry(clock, make_client):
    client = make_client()
    used, used_longer, unused, unused_longer, occupied = [url for url, _ in new_rooms(client, 5)]

    def visit(url):
        with client.websocket_connect(url) as guest:
            answer = guest.receive_json()["type"]
            guest.close()
            tick()
        return answer

    with client.websocket_connect(occupied) as stays:
        expect(stays, "welcome")
        visit(used)
        visit(used_longer)
        clock(50)
        tick()
        assert visit(used) == "welcome"
        clock(11)  # 61 s after it emptied
        tick()
        assert visit(used_longer) == "error"
        clock(479)  # 9 minutes after creation
        tick()
        assert visit(unused) == "welcome"
        clock(61)  # over 10 minutes
        tick()
        assert visit(unused_longer) == "error"
        with client.websocket_connect(occupied) as guest:
            expect(guest, "welcome")
