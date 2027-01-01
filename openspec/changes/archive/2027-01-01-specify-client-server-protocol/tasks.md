# Tasks

No task changes `server/`, `web/` or existing test expectations. If a new test disagrees with a spec, report it and
correct the spec.

## 1. Test support

- [x] 1.1 Add to `tests/conftest.py` a fixture that shortens server limits (rooms, queue total) and whatever push tests
  need from the server code; verify `pytest` still passes

## 2. client-connection

- [x] 2.1 Test the configuration with queue and push off (`queue` 0, `vapid` empty), its `Cross-Origin-Resource-Policy`
  header and the 24-hour TURN username expiry; verify `pytest tests/test_http.py` passes
- [x] 2.2 Test that unreadable and unknown messages are ignored and that the 601st message in a window closes with 1008;
  verify `pytest tests/test_ws.py` passes

## 3. account-sessions

- [x] 3.1 Test authentication: a first message that is not `auth` is refused with 1008, and one key gets one `id` across
  two sessions; verify the tests pass
- [x] 3.2 Test policy `oldest`: newcomer is secondary, `take-main` succeeds, `main-ok` when already main, the oldest takes
  over when the main leaves, and the newcomer becomes main when the limit removes it; verify the tests pass
- [x] 3.3 Test that a secondary gets `secondary` for `queue`, `qack`, `wake` and `push-*`; verify the tests pass
- [x] 3.4 Test the session list: `left`, no `ip`/`port` when sharing is off, `info` filtered and cut, no message when
  unchanged, and `ssignal-fail` for a missing target or sync off; verify the tests pass

## 4. presence-signaling and offline-delivery

- [x] 4.1 Test `watch` with offline and malformed ids; verify the tests pass
- [x] 4.2 Test queue refusals and limits: sending to oneself, oversized `blob`, bad `mid` ignored, relay with the queue
  off and the server total; verify the tests pass
- [x] 4.3 Test that `qack` is discarded when the sender is offline and that its id list is filtered; verify the tests pass

## 5. push-wakeup

- [x] 5.1 Test registration: the `google.com/fcm/` endpoint, `push-unsub`, removal on a main change and on 404/410; verify
  the tests pass
- [x] 5.2 Test sending: no push to an online contact or within the wake interval, an empty request body and the
  `push-test` success result; verify the tests pass

## 6. meeting-rooms

- [x] 6.1 Test that a target outside the room and a wrong host key are ignored, an ended room cannot be joined, and
  leaving sends `peer-left`; verify the tests pass
- [x] 6.2 Test the per-account and server room limits; verify the tests pass

## 7. Time-based behaviour

- [x] 7.1 Test the 15-second authentication wait, queue expiry and room expiry if a small fixture can do it; otherwise
  list them as untested under Risks in `design.md`; verify `pytest` passes

## 8. Rules and review

- [x] 8.1 Add the two spec rules to `AGENTS.md`; verify they are under the `protocol/` rules
- [x] 8.2 The user reviews the recorded quirks: presence without consent, TURN credentials without login, and the newcomer
  becoming main under `oldest`; verify their decision on each (all three accepted)
- [x] 8.3 Run `pytest` and `openspec validate specify-client-server-protocol --strict`, and check that
  `git diff main -- server web` is empty

## Workflow follow-up

- Archive the change, which adds the specs to `openspec/specs/`.
- Then edit `protocol/README.md`: remove the Identity, HTTP, WebSocket and signalling sections, link to each of the six
  specs, and check that every link opens.
