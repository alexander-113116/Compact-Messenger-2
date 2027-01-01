# Proposal

## Why

The small native applications (i.e. shells) for Windows, Linux, Android, and iOS load the web client using the browser engine provided by the operating system.

The web client's own sounds and browser notifications work in a shell as in a browser. A shell should add, alongside them:
 - The system's own notification sound.
 - An unread flag on the application icon.

A common JS ↔ native bridge must be defined before the first shell is implemented, so that all shells provide these through the same interface. The Windows 11 shell is the first to use it. `protocol/bridge.md` says it is not designed yet.

## What Changes

- Define a small JS ↔ native bridge with a common API for all four platforms. The page sends two messages:
  - Play the system notification sound, for an incoming message or an invitation to a meeting room (e.g. a call);
  - Set or clear the unread flag on the application icon.
- Make `web/app.js` send them when a shell is there. The web client's own behaviour does not change, in a shell or in a
  plain browser.
- Require that only the top frame of the configured server origin can use the bridge.
- Write the exact API in `protocol/bridge.md`. The spec holds the behaviour; each links to the other.

Out of scope:

- The native shells themselves.
- Text notifications from the shell (the popup in the corner of the screen), with their notification permission and
  opening a chat on tap. They can be added later.
- Shell-specific settings, such as the server address and certificate checks. Each shell has its own options panel or
  window for them; the bridge cannot read or change them. Everything else stays in the web client.
- Saving files, file picking, audio and video recording, camera and microphone permissions, screen sharing, QR scanning,
  clipboard, meeting-room windows and links that open the app. The web client handles these as in a usual browser.
- System sounds for unread reminders, "account opened elsewhere" and Sync-up requests. They can be added later.
- An unread count on the icon. It can be added later next to the flag.
- Anything while the application is closed, including FCM, APNs, push token handover and any other push functionality.

## Capabilities

### New Capabilities

- `native-bridge`: how the page asks a shell to play the system notification sound and show the unread flag; who may use
  the bridge; and behaviour when a call fails.

### Modified Capabilities

None. The client-server protocol does not change.

## Impact

- `protocol/bridge.md`: rewritten from a list of needed browser features to the API. The list is kept where it still
  applies to shells.
- `web/app.js`: the bridge calls, kept in one place, next to the existing sound and badge code.
- `server/config.py` (`BUILD`) and `tests/http_snapshot.json`: updated because the served page changes. No change to
  server behaviour.
- `openspec/specs/`: one new spec once the change is archived.
- Dependencies: kept to a minimum; none added to `web/`.
- Testing: no test runs `app.js`, so the web side is checked in a browser with a stand-in bridge. A very basic Windows
  shell handled the out-of-scope features like a usual browser; the other platforms are untested. Real shells may show
  that the API needs changes; none is released, so breaking changes are allowed.
