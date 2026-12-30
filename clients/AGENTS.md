# Native shells

| Folder | Stack |
|---|---|
| `windows/` | C++ Win32 + WebView2 |
| `linux/` | C + GTK + webkitgtk |
| `android/` | Kotlin + Android WebView |
| `ios/` | Swift + WKWebView |

A shell asks for the server address, loads that page and supplies only what its web view lacks. Fix UI and logic in
`web/`, never with scripts patched in from a shell. Each shell keeps its build files in its own folder and documents
build and run commands in its `README.md`. Add an `AGENTS.md` there only for rules that apply to that platform alone.

## Before the first shell

Design the bridge in [protocol/bridge.md](../protocol/bridge.md): one API for all four platforms, asynchronous,
JSON-serialisable values, with a way for the page to ask which features exist. A shell implements that document; change
the document first.

## Security

- Every shell has an "Allow invalid certificates" setting, **on by default**, so that self-signed servers work. On:
  bypass the certificate error. Off: verify normally. This is the project owner's decision.
- With a bypassed certificate, expect service worker registration and Web Push to fail. `navigator.serviceWorker.ready`
  then never resolves, so the `new Notification` fallbacks in `app.js` do not run either.
- Use `https://`. Over plain `http://` the page has no `crypto.subtle` (except on localhost) and does not start.
- Expose the bridge only to the top frame of the configured server origin. Check the origin on every message.
  On Android use `addWebMessageListener` with an origin rule, not `addJavascriptInterface`.
- Open other origins in the system browser.
- Never log or report URLs: `#add=` and `#n=...&h=...` fragments hold contact codes and room host keys.
- Never commit signing keys, keystores, provisioning profiles, APNs keys or FCM service accounts.

## Each shell must cover

Check every item on a real device or the oldest supported OS. The listed gaps are expectations, not test results.

| Need | Watch for |
|---|---|
| WebRTC, camera, microphone | Permission prompts must be wired up natively. WebKitGTK: enable the settings, and confirm `RTCPeerConnection` exists in each target distro's build |
| Screen share | Expected missing in Android WebView and WKWebView |
| Vault (IndexedDB), Cache Storage, cookies | Use a persistent profile. Data is per origin: a new server address starts empty. Uninstall deletes the keys |
| Service worker | In WKWebView expected only for app-bound domains, which are fixed at build time and so cannot list a user's server |
| Notifications, badge | Web Notification and Web Push are expected missing in mobile web views; go through the bridge |
| Page visibility | `app.js` uses `document.visibilityState` to mark messages read and to decide whether to notify. A minimised or tray-hidden window must report `hidden` |
| Meeting rooms (`window.open`) | Handle the new-window request and keep same-origin `/r/...` inside the app |
| Downloads (`blob:` links), file picker, drag and drop | Backups and received files must reach the file system |
| `BarcodeDetector`, clipboard | The scan button stays hidden without `BarcodeDetector` |

## Closed-app notifications (Android, iOS)

Not designed. Constraints from the current server:

- Keep general web-browser notifications alongside platform-specific notifications. It is acceptable for a message notification to be delivered through multiple notification mechanisms in parallel.
- Today it only does VAPID Web Push to an allow-list of endpoints (`server/push.py`). FCM and APNs tokens need new
  messages and credentials.
- The page owns the authenticated WebSocket, so the shell hands the token to the page over the bridge.
- Only the main session may register, subscriptions live in RAM, and they are dropped when the main session changes.
- **Ask the user first:** FCM and APNs credentials belong to whoever publishes the app, but anyone can run a server.
  Choose between a publisher-run push relay and per-operator app builds.

## Also open (ask before choosing)

Closed-app notifications on Windows and Linux; how contact and room links open the apps when the server domain is not
known at build time; minimum OS versions; packaging and distribution.

## Git

The root `.gitignore` ignores `Makefile`, `build/`, `*.app` and `*.lib` among others. Check `git status` shows your new
files, and add ignores for each platform's build output (for example `.gradle/`, `local.properties`, `DerivedData/`).
