# Proposal

## Why

The small native applications (e.g. shells) for Windows, Linux, Android, and iOS load the web client using the browser engine provided by the operating system.

However, these browser engines are expected to lack some of the capabilities the web client needs or to impose platform-specific restrictions on them:
 - Native system notifications.
 - Address and self-signed certificate policies.
 - Application icon badges.
 - Saving downloaded files.

A common JS ↔ native bridge must be defined before the first shell is implemented, so that all shells provide these capabilities through the same interface.

One bridge (for Windows 11) has to be defined before the first shell, so that all supply these the same way. `protocol/bridge.md` says it is not designed yet.

## What Changes

- Define a small JS ↔ native bridge with a common API for all four platforms:
  - Query which capabilities the shell provides;
  - Show notifications about incoming messages and invitations to meeting rooms (e.g. calls), and inform the web client which chat to open when a notification is tapped. Include any required permission handling.
  - Save files (backups, exports, received files, and diagnostics) alongside with provided buildin browser.
  - Set or clear the unread indicator on the application icon.
- Make `web/app.js` use the bridge when a shell offers it, feature by feature. In a plain browser, nothing changes.
- Require that only the top frame of the configured server origin can use the bridge.
- Write the exact API in `protocol/bridge.md`. The spec holds the behaviour; each links to the other.
- keep minimum dependencies.

Out of scope:

- The native shells themselves.
- FCM and APNs, including push token handover, and any other notification while the app is closed.
- Notifications delivered while the application is closed, and any other push-notification functionality.

## Capabilities

### New Capabilities

- `native-bridge`: how the page finds out what a shell provides and asks it to save files, notify and show the unread
  flag; how the shell reports a tapped notification; who may use the bridge; and behaviour when a call fails.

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
