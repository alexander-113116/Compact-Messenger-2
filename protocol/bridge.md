# Native bridge API

How the web page talks to a native shell. Behaviour is specified in the
[native-bridge spec](../openspec/specs/native-bridge/spec.md); this file holds the exact API. The page side is the
`Shell` block in `web/app.js`.

The bridge adds three things to what the page does itself: the system notification sound, an unread flag on the app
icon, and the sender's name for a shell's desktop notification. The page's own sounds, notifications and app badge stay as they are.

## Transport

Messages go from the page to the shell only, and get no answer. Each is one JSON object, told apart by `type`, sent as a
string. The page uses the first channel that exists:

| Shell | Channel |
|---|---|
| Windows (WebView2) | `window.chrome.webview.postMessage(string)`; read it with `TryGetWebMessageAsString` |
| iOS and Linux (WebKit) | `window.webkit.messageHandlers.pmNative.postMessage(string)` |
| Android | `window.pmNative.postMessage(string)`, created by `addWebMessageListener` with the name `pmNative` |

## Messages

### `sound`

Play the system's notification sound once. `kind` is `message` (an incoming message) or `call` (a meeting invitation).
The page has already applied the user's sound settings.
A shell's own settings may also silence this sound, set its volume, or repeat it while the unread flag is on.

```json
{"type": "sound", "kind": "message"}
```

### `flag`

Set (`on: true`) or clear the unread flag on the app icon. No count is sent. The page may repeat the current state.
Nothing is sent while the page is locked, so keep the last state.

```json
{"type": "flag", "on": true}
```

### `sender`

The contact's name, once for each incoming message or meeting invitation, whatever the page's sound and notification
settings are. A shell may show it in a desktop notification, as plain text and with no message text or picture. Never log
it. Nothing else about the contact or the message is sent.

```json
{"type": "sender", "name": "Alice"}
```

## What a shell must do

- **Accept messages only from the top frame of the configured server origin**, and check this for every message:

  | Shell | Check |
  |---|---|
  | Windows | `Source` of the top-level `CoreWebView2.WebMessageReceived` event. Do not subscribe to frame messages |
  | iOS | `frameInfo.isMainFrame` and `frameInfo.securityOrigin` of the script message |
  | Android | The allowed-origin rule of `addWebMessageListener`, plus `isMainFrame`. Do not use `addJavascriptInterface` |
  | Linux | The origin of the web view's current address. WebKitGTK's message signal does not say which frame sent it; the server's `default-src 'none'` policy stops outside content loading in frames. Confirm this when writing the shell |

- Ignore types and fields it does not know, and messages for a feature it does not support.
- For `sound`, show no popup or other text; only `sender` may bring up a notification. Leave notifications that the web
  view raises itself as they are.
- Show the flag on the app icon in the platform's own way.
- Offer no way for the page to read or change shell settings such as the server address or certificate checks.
- Report a hidden or minimised window as `hidden` (`document.visibilityState`): otherwise a message in the open chat
  counts as read and sets no flag.

## Browser features the page still relies on

The bridge does not replace these. Each shell must provide them through its web view, or the feature is unavailable.

- WebRTC (data channels, camera, microphone, screen capture), Web Audio and Web Crypto
- IndexedDB (the encrypted vault), Cache Storage, cookies and `navigator.storage`
- Service worker, Web Push, notifications and the app badge
- Downloads and the file picker, `BarcodeDetector` (QR scanning), clipboard, `window.open` (meeting rooms)
- A page served by the server: URLs come from `location.host`, and the server checks `Origin`
