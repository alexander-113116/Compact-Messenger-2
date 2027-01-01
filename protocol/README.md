# Protocol

Written for someone building another client.

- `messages.schema.json`: shapes of the client-server messages and `/api/config`. The server tests validate every message against it.
- [peer.md](peer.md): what two clients say to each other (chat, files, sync, offline queue). Not covered by tests.
- [bridge.md](bridge.md): the API between the page and a native shell.

Where `peer.md` and the code differ, the code wins.

## Client-server behaviour

Message order, permissions, limits and refusals are in the OpenSpec specs. Where a spec and the code differ, ask which one
is wrong.

| Spec | Covers |
|---|---|
| [client-connection](../openspec/specs/client-connection/spec.md) | `/api/config`, origin checks, framing, rate and size limits |
| [account-sessions](../openspec/specs/account-sessions/spec.md) | Identity and authentication on `/ws`, multiple sessions, the main session |
| [presence-signaling](../openspec/specs/presence-signaling/spec.md) | Online status and WebRTC signalling between contacts |
| [offline-delivery](../openspec/specs/offline-delivery/spec.md) | Relaying and queueing encrypted items |
| [push-wakeup](../openspec/specs/push-wakeup/spec.md) | Web Push wake-ups |
| [meeting-rooms](../openspec/specs/meeting-rooms/spec.md) | Guest rooms on `/ws/room/{id}` |
