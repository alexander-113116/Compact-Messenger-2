# Proposal

## Why

Native Windows, Linux, Android and iOS clients are planned, and each will run the full client-server protocol through
the web client it loads. Today the message shapes are in `protocol/messages.schema.json`, but the behaviour around them
(order, permissions, limits, refusals) is mostly only in the server code. It should be written down as testable
requirements before shells and new features start depending on it.

## What Changes

- Add specs for the current client-server behaviour: `GET /api/config`, `/ws` and `/ws/room/{id}`.
- Specs describe behaviour and refer to `protocol/messages.schema.json` for message shapes, without copying them.
- After the change is archived, point `protocol/README.md` to the specs and remove the behaviour text they replace, so it
  is not maintained twice.
- Add rules to `AGENTS.md`: behaviour changes update the matching spec, through an OpenSpec change for new messages,
  permission, security and breaking changes and directly otherwise. A code/spec mismatch is raised, not assumed.
- No change to behaviour of the server or web client. Where a document and the code differ, the code wins.

Out of scope:

- Peer-to-peer messages (`protocol/peer.md`).
- The native bridge (`protocol/bridge.md`), planned as a separate change.
- FCM and APNs push, which is not designed yet.
- Served page assets (`/`, `/sw.js`, manifest, icons) and their security headers.
- A native implementation of the protocol. Shells load `web/` and do not speak the protocol themselves.

## Capabilities

### New Capabilities

- `client-connection`: `/api/config` (including TURN credentials) and the rules every connection obeys: origin checks,
  framing, rate and size limits.
- `account-sessions`: key-based authentication, several sessions per account, the main session, session list and limit,
  and WebRTC set-up between an account's own sessions.
- `presence-signaling`: watching contacts, online/offline notices and relaying WebRTC set-up between accounts.
- `offline-delivery`: relaying or holding encrypted items in RAM, delivery, expiry and acknowledgements.
- `push-wakeup`: registering a Web Push endpoint, waking a closed app and testing delivery, with no content in the push.
- `meeting-rooms`: room creation, guest joining, signalling within a room, host control and expiry.

### Modified Capabilities

None. `openspec/specs/` is empty.

## Impact

- `openspec/specs/`: six new specs once the change is archived.
- `protocol/README.md`: replaced behaviour text becomes links to the specs.
- `AGENTS.md`: two rules under `protocol/`.
- `tests/`: new tests for server scenarios that have none.
- No change to `server/`, `web/`, `protocol/messages.schema.json` or existing test expectations. No new dependencies.
