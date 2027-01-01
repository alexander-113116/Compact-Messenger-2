# Design

## Context

See `proposal.md` for motivation and `specs/native-bridge/spec.md` for behaviour. Today `web/app.js` plays its chime and
ringtone with Web Audio and sets the badge with `navigator.setAppBadge`. The four web views offer different ways for a page
to send a message to its host. `clients/AGENTS.md` requires fixes to live in `web/`, not in scripts patched in by a shell.

## Goals / Non-Goals

**Goals:**

- One message format, and a small adapter in the page, so shells contain no JavaScript.
- A plain browser behaves exactly as before.

**Non-Goals:**

- Shell code, including the Windows 11 shell.
- A protocol version number, a choice of sounds in the web client, or anything sent from the shell to the page.

## Decisions

### The web view's own message channel

The page uses the first channel present and sends each message as a JSON string:

| Shell | Channel |
|---|---|
| Windows (WebView2) | `window.chrome.webview.postMessage` |
| iOS and Linux (WebKit) | `window.webkit.messageHandlers.pmNative.postMessage` |
| Android | `window.pmNative.postMessage`, created by `addWebMessageListener` |

A single `window` object injected by each shell was rejected: it needs JavaScript in four shells, which can drift apart.
Custom URL schemes and `prompt()` were rejected: the page's security policy or the asynchronous rule gets in the way.

### One-way messages, no feature query

| `type` | Fields |
|---|---|
| `sound` | `kind` (`message` or `call`) |
| `flag` | `on` |

Both only add to what the page already does, so the page does not need to know what the shell supports. A handshake that
lists features was rejected for this reason; it can be added with the first feature that replaces browser behaviour.
Shells ignore unknown types and fields, which is enough to extend the bridge while no native app is released.

`protocol/bridge.md` holds the exact definition.

### One bridge block in `app.js`

Channel handling lives in one block. Existing code calls it in three places: the message notification function (next to the
chime), the incoming meeting function (not the ringtone itself, which the settings also use for a test ring) and the badge
update. The shell sound has its own call, so unread reminders, which reuse the chime, stay out.

Two paths never reached the badge update, which would leave the flag set. With no account (after deleting the only one)
the contact list now runs the update, which also clears the browser's title count and app badge. Erasing all data reloads
the page, so it clears the flag first.

### Checking the sender

| Shell | Check |
|---|---|
| Windows | Source address of the top-level document's message event |
| iOS | `frameInfo.isMainFrame` and `frameInfo.securityOrigin` |
| Android | Allowed-origin rule, plus `isMainFrame` |
| Linux | Address of the top-level page (see Risks) |

### Testing

The web side is checked in headless Chrome with a stand-in for each of the three channels, using a temporary script.
Adding a committed browser test was rejected to keep dependencies minimal.

## Risks / Trade-offs

- [The web view may raise browser notifications with their own sound] → The user hears that sound too. Accepted: the web
  client's behaviour stays as it is.
- [Android has no direct way to mark an icon; its dot comes with a notification] → The Android shell may need a
  notification to show the flag. Decide when that shell is written.
- [iOS shows a number as its badge and asks the user for permission] → The iOS shell asks for it itself and may show a
  fixed number. Decide when that shell is written.
- [WebKitGTK's message signal, as documented, does not say which frame sent a message] → The server's policy
  (`default-src 'none'`) stops the page loading outside content in frames, so checking the top-level address is enough.
  Confirm this when the Linux shell is written.
- [With "Allow invalid certificates" on, an attacker in the network can serve a page that uses the bridge] → The bridge
  can only play a sound and set a flag.
- [The stand-in checks cannot show how a real web view behaves] → Check again with the Windows 11 shell.

## Open Questions

None. Whether the Windows 11 web view shows browser notifications on its own no longer affects the design: the user may
get alerts from both the web client and the shell, and later work adds options to switch each source on and off. Until
then the web client's sound settings also control the shell's sound.
