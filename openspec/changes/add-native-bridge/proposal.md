# Proposal

## Why

The Windows, Linux, Android and iOS shells load the web client, but some web views are expected to lack things it uses:
notifications, the app badge and saving downloaded files. One bridge has to be defined before the first shell, so that all
four supply these the same way. `protocol/bridge.md` says it is not designed yet.

## What Changes

- Define a small JS ↔ native bridge, one API for all four shells:
  - ask which features the shell provides;
  - save a file (backups, exports, received files, diagnostics);
  - show a notification, and tell the page which chat to open when it is tapped, including any permission this needs;
  - set the unread count on the app icon.
- Make `web/app.js` use the bridge when a shell offers it, feature by feature. In a plain browser, nothing changes.
- Require that only the top frame of the configured server origin can use the bridge.
- Write the exact API in `protocol/bridge.md`. The spec holds the behaviour; each links to the other.

Out of scope:

- The native shells themselves.
- File picking: shells support the page's existing file input natively.
- Audio and video recording: the web client has no voice or video messages, and calls keep using `getUserMedia`.
- FCM and APNs, including push token handover, and any other notification while the app is closed.
- Camera and microphone permissions, screen sharing, QR scanning, clipboard, meeting-room windows and links that open
  the app.

## Capabilities

### New Capabilities

- `native-bridge`: how the page finds out what a shell provides and asks it to save files, notify and show the unread
  count; how the shell reports a tapped notification; who may use the bridge; and behaviour when a call fails.

### Modified Capabilities

None. The client-server protocol does not change.

## Impact

- `protocol/bridge.md`: rewritten from a list of needed browser features to the API. The list is kept where it still
  applies to shells.
- `web/app.js`: the bridge calls, kept in one place, behind the existing download, notification and badge code.
- `server/config.py` (`BUILD`) and `tests/http_snapshot.json`: updated because the served page changes. No change to
  server behaviour.
- `openspec/specs/`: one new spec once the change is archived.
- Testing: no test runs `app.js`, so the web side is checked in a browser with a stand-in bridge. Real shells may show
  that the API needs changes; none is released, so breaking changes are allowed.
