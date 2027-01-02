# Compact-Messenger-2

A P2P messenger: a small Python rendezvous server, a browser client, and planned native shells around that client.

| Folder | Contents |
|---|---|
| `server/` | Python server (FastAPI). Also inlines `web/` into the served page |
| `web/` | The only UI and client logic. Read [web/AGENTS.md](web/AGENTS.md) before editing |
| `protocol/` | Client-server schema, peer protocol, native bridge |
| `clients/` | Native shells (only `windows/`, not yet fully tested). Read [clients/AGENTS.md](clients/AGENTS.md) before working on one |
| `tests/` | Server and protocol tests. `tests/conftest.py` is the only place that knows where server code lives |

## Commands

Use a recent Python (tests pass on 3.12; an old system `python3` cannot install the pinned packages).

```
pip install -r requirements-dev.txt
pytest
python3 messenger.py -p 8443     # keep this entry point working: existing services use it
```

## Decisions (2026-12-30)

- Clients: web, Windows (WebView2), Linux (WebKitGTK), Android (WebView), iOS (WKWebView).
- Native clients are shells. They load the page from a server address the user enters; `web/` is not bundled into the apps.
- No native UI, apart from each shell's own window for shell settings (server address, certificate checks).
- No second implementation of crypto, storage, protocol or WebRTC.
- Mobile apps notify when closed, through FCM and APNs. Not designed yet.
- No native app is released, so breaking changes are allowed. Update server, web client and `protocol/` in the same change.
  Once an app ships, ask the user before any breaking change.

## Rules

- The server keeps no messages, contacts, files or history, on disk or in a database. Presence, rooms, queue and push
  subscriptions stay in RAM.
- Never log message content, keys, IP addresses, push tokens or room links in normal mode. Verbose mode is exempt from this restriction.
- Push wake-ups carry no message text, sender or other content.
- `protocol/` is what other clients build against:
  - Client-server message or `/api/config` changes go in `messages.schema.json`. Tests validate WebSocket traffic against it.
  - Peer messages (`peer.md`) have no tests. Update the doc by hand when `web/app.js` changes them.
  - Where a doc and the code differ, the code wins. Fix the doc.
  - A change to client-server behaviour also updates the matching spec. Use an OpenSpec change for new messages,
    permission or security changes and breaking changes; edit the spec directly for anything else.
  - Where the code and a spec differ, ask which one is wrong.
- Tests record current behaviour. Change an expectation only when the behaviour change is intended.
