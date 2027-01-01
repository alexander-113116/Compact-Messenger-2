# Proposal

## Why

The small native applications (i.e. shells) for Windows, Linux, Android, and iOS load the web client using the browser engine provided by the operating system.

However, these browser engines are expected to lack some of the capabilities the web client needs or to impose platform-specific restrictions on them:
 - Native system notifications.
 - Application icon badges.

A common JS ↔ native bridge must be defined before the first shell is implemented, so that all shells provide these capabilities through the same interface. The Windows 11 shell is the first to use it. `protocol/bridge.md` says it is not designed yet.

## What Changes

- Define a small JS ↔ native bridge with a common API for all four platforms:
  - Query which capabilities the shell provides;
  - Show notifications about incoming messages and invitations to meeting rooms (e.g. calls), and inform the web client which chat to open when a notification is tapped. Include any required permission handling.
  - Set or clear the unread flag on the application icon.
- Make `web/app.js` use the bridge when a shell offers it, feature by feature. In a plain browser, nothing changes.
- Require that only the top frame of the configured server origin can use the bridge.
- Write the exact API in `protocol/bridge.md`. The spec holds the behaviour; each links to the other.

Out of scope:

- The native shells themselves.
- Shell-specific settings, such as the server address and certificate checks. Each shell has its own options panel or window for them; the bridge cannot read or change them. Everything else stays in the web client.
- Saving files, file picking, audio and video recording, camera and microphone permissions, screen sharing, QR scanning, clipboard, meeting-room windows and links that open the app. The web client handles these as in a usual browser.
- Other notifications (unread reminders, "account opened elsewhere", Sync-up requests). They can be added later.
- An unread count on the icon. It can be added later next to the flag.
- Notifications while the application is closed, including FCM, APNs, push token handover and any other push functionality.

## Capabilities

### New Capabilities

- `native-bridge`: how the page finds out what a shell provides and asks it to notify and show the unread flag; how the
  shell reports a tapped notification; who may use the bridge; and behaviour when a call fails.

### Modified Capabilities

None. The client-server protocol does not change.

## Impact

- `protocol/bridge.md`: rewritten from a list of needed browser features to the API. The list is kept where it still
  applies to shells.
- `web/app.js`: the bridge calls, kept in one place, behind the existing notification and badge code.
- `server/config.py` (`BUILD`) and `tests/http_snapshot.json`: updated because the served page changes. No change to
  server behaviour.
- `openspec/specs/`: one new spec once the change is archived.
- Dependencies: kept to a minimum; none added to `web/`.
- Testing: no test runs `app.js`, so the web side is checked in a browser with a stand-in bridge. A very basic Windows
  shell handled the out-of-scope features like a usual browser; the other platforms are untested. Real shells may show
  that the API needs changes; none is released, so breaking changes are allowed.
