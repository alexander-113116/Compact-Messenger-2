# Protocol

What the code does today, written for someone building another client. Where this text and the code differ, the code wins.

- `messages.schema.json`: client-server messages and `/api/config`. The server tests validate every message against it.
- [peer.md](peer.md): what two clients say to each other (chat, files, sync, offline queue). Not covered by tests.
- [bridge.md](bridge.md): the native shell bridge. Not designed yet.

## Identity

An account is an ECDSA P-256 key pair. The public key travels as the 65-byte uncompressed point, base64url without padding.
The account id is the first 16 bytes of SHA-256 of that point, in hex.

## HTTP

`GET /api/config` returns the ICE servers and server settings. It answers 403 if `Origin` is present and its host differs
from `Host`, or if `Sec-Fetch-Site` is present and is not `same-origin` or `none`.

## `/ws` (accounts)

One JSON object per text frame, told apart by `type`. A foreign `Origin` is refused (close 1008); no `Origin` is accepted.

1. Server sends `challenge {nonce}`.
2. Client has 15 s to send `auth {pub, sig, build, info}`. `sig` is ECDSA/SHA-256 over `pm-auth-v1|<nonce>`, as 64 bytes r||s.
3. Server sends `ready {id, sess, main}`, then any `queued`, then `sessions`.

- One account can have several sessions. Only the **main** one may send `signal`, `queue`, `qack`, `wake` and `push-*`;
  others get `secondary`. `take-main` moves the role, at most once per 3 s.
- When the main session changes, watchers see `presence` offline then online, and must rebuild their peer connections.
- Over the session limit the oldest gets `replaced` and is closed (1000).
- More than 600 messages in 10 s closes the connection (1008). Frames are limited to 262144 bytes.
- The server logs `build` but does not reject old clients.

## `/ws/room/{id}` (meeting guests)

No authentication: the room id is the secret. Rooms are made with `create-room` on `/ws`.
The server answers `welcome {id, peers}` and tells the others `peer-joined`. The newcomer sends the offers.
`signal {to, data}` is relayed within the room. The creator sends `host {key}` and may then send `end`.

## Signalling `data`

`{description: {type, sdp}}` or `{candidate: {...}}`, as produced by WebRTC. `{poke: true}` asks the other side to connect.
