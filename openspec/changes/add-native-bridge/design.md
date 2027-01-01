# Design

## Context

See `proposal.md` for motivation and `specs/native-bridge/spec.md` for behaviour. Today `web/app.js` raises message and
meeting notifications through Web Notifications and a service worker, and sets the badge with `navigator.setAppBadge`.
The four web views offer different ways for a page to send a message to its host. `clients/AGENTS.md` requires fixes to
live in `web/`, not in scripts patched in by a shell.

## Goals / Non-Goals

**Goals:**

- One message format, and a small adapter in the page, so shells contain no JavaScript.
- A plain browser behaves exactly as before.

**Non-Goals:**

- Shell code, including the Windows 11 shell.
- A protocol version number, notification sounds, or dismissing notifications when a chat is read.

## Decisions

### Page to shell: the web view's own message channel

The page uses the first channel present and sends each message as a JSON string:

| Shell | Channel |
|---|---|
| Windows (WebView2) | `window.chrome.webview.postMessage` |
| iOS and Linux (WebKit) | `window.webkit.messageHandlers.pmNative.postMessage` |
| Android | `window.pmNative.postMessage`, created by `addWebMessageListener` |

A single `window` object injected by each shell was rejected: it needs JavaScript in four shells, which can drift apart.
Custom URL schemes and `prompt()` were rejected: the page's security policy or the asynchronous rule gets in the way.

### Shell to page: one function

Every shell evaluates `window.pmFromShell("<JSON string>")`, which all four engines can do. The shell must build the
argument with a JSON encoder, never by joining strings. Using each engine's own reply channel was rejected, as it would
give the page three receive paths for no gain.

### Messages

| Direction | `type` | Fields |
|---|---|---|
| page → shell | `hello` | none |
| shell → page | `features` | `features` (any of `notify`, `flag`), `permission` (`default`, `granted`, `denied`) |
| page → shell | `permission` | none |
| shell → page | `permission` | `granted` |
| page → shell | `notify` | `chat`, `kind` (`message` or `call`), `title`, `body` |
| page → shell | `flag` | `on` |
| shell → page | `open` | `chat` |

`protocol/bridge.md` holds the exact definition. `chat` is the contact's account id. Unknown types and fields are ignored
on both sides, which is enough to extend the bridge while no native app is released.

Only `hello` and `permission` are answered, and only one of each is ever outstanding, so messages carry no request ids.
`notify` and `flag` are sent without waiting, so a shell that fails them cannot block the page.

### Feature detection does not block start-up

The page sends `hello` when it loads and behaves as in a plain browser until `features` arrives. It then sends the current
flag, which may have been computed already. A channel that never answers, such as a basic shell without the bridge,
simply leaves browser behaviour in place. An unanswered `permission` request counts as refused after 60 seconds, long
enough for a system prompt.

### One bridge block in `app.js`

All channel and message handling lives in one block. Existing code calls it in three places: the two notification
functions and the badge update. The permission prompts ask the shell instead of the browser when `notify` is offered.
`open` is handled like the service worker's notification click.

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

- [WebKitGTK's message signal, as documented, does not say which frame sent a message] → The server's policy
  (`default-src 'none'`) stops the page loading outside content in frames, so checking the top-level address is enough.
  Confirm this when the Linux shell is written.
- [With "Allow invalid certificates" on, an attacker in the network can serve a page that uses the bridge] → The bridge
  can only show notifications and set a flag. Nothing it offers reads data or files.
- [No real shell has used this API] → Breaking changes are allowed until an app is released.
- [The stand-in checks cannot show how a real web view behaves] → Check again with the Windows 11 shell.

## Open Questions

- Does the Windows 11 web view allow browser notifications on its own? If so, users may see each notification twice, and
  the shell can refuse the web view's permission.
