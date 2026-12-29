# Peer-to-peer protocol

Source of truth: `web/app.js` (`Link`, `Xfer`, `queueSeal`, `sync*`). The server never sees any of this in the clear.

## Connection

Two pre-negotiated data channels: `ctl` (id 0) and `file` (id 1). Offer collisions use the "perfect negotiation" pattern.

Each side first sends on `ctl`: `{t:"hello", name, device, extra, build, pub, sig}`. `sig` covers
`pm-link-v1|<fpA>|<fpB>`: the two SDP certificate fingerprints, upper case, sorted. Guests in rooms omit `pub` and `sig`.
The receiver checks `pub` against the saved contact (or, for a stranger, that it hashes to the sender id) and the signature.
Nothing else is processed until this succeeds.

## Chat (`ctl`)

- `{t:"msg", id, text, kind:"text"|"invite", ts}` answered by `{t:"ack", id}`. `id` is cut to 32 chars, `text` to 4000.
- In meeting rooms: `{t:"chat", text}` and `{t:"screen", id}` (stream id of a screen share, or null).

## File transfer (`file`)

`id` is a number chosen by the sender, starting at 1 on each connection.

| Direction | Message |
|---|---|
| sender | `{t:"offer", id, name, size, mime}` |
| receiver | `{t:"accept", id}` or `{t:"reject", id}` |
| sender | binary frames: 4-byte big-endian `id`, then up to 32 KiB of data, in order |
| sender | `{t:"end", id}` |
| receiver | `{t:"done", id}`, only if the byte count equals `size` |
| either | `{t:"cancel", id, by:"tx"|"rx"}` |

The web client refuses offers over 2 GiB and pauses sending while more than 4 MiB is buffered. There is no resume and no checksum.

## Offline queue blob

The `blob` of a `queue` message is a JSON string `{e, iv, ct, sig, pub}`, all base64url:

- `e`: ephemeral ECDH P-256 public key. The 256-bit shared secret with the recipient's account key is the AES-GCM key (no KDF).
- `iv`: 12 bytes. Additional data: `pm-q1|<recipient id>|<e>|<iv>`.
- `ct`: AES-GCM of `{id, text, kind, ts, name}`.
- `sig`: sender's ECDSA/SHA-256 over `pm-q1|<recipient id>|<e>|<iv>|<ct>`.

The recipient confirms with `qack {to, mids}` through the server. The whole `queue` blob is limited to 16384 characters.

## Sync-up (`ctl`, between two sessions of one account)

Set up through `ssignal`. After `hello`:

1. `{t:"sync-req", acct, contacts, messages, ...}` answered by `{t:"sync-ok"}` or `{t:"sync-no", why}`.
2. Both sides send `{t:"sync-begin", n, len}`, then `n` times `{t:"sync-part", i, d}` (12000 characters each), then `{t:"sync-end"}`.
3. After merging, each sends `{t:"sync-done", nc, nm, upd}`.

The joined `d` strings are JSON with `acct`, `contacts` and `convs`. Limit 64 million characters.

## Contact code

`pm1.` + base64url of `{"n": name, "k": public key}`. Shared as `<server origin>/#add=<code>`.
