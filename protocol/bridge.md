# Native bridge API

Not designed yet: no shell exists and the web client calls no bridge.

It relies on these browser features, which each shell must provide or replace:

- WebRTC (data channels, camera, microphone, screen capture) and Web Crypto
- IndexedDB (the encrypted vault), Cache Storage, cookies and `navigator.storage`
- Service worker, Web Push, notifications and the app badge
- `BarcodeDetector` (QR scanning), clipboard, `window.open` (meeting rooms)
- A page served by the server: URLs come from `location.host`, and the server checks `Origin`
