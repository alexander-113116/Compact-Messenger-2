# Web client

The same page runs in browsers and in every native shell. See [README.md](README.md) for how it is assembled.

- Plain JavaScript in one `app.js`. No build step, framework or new dependency.
- `server/assets.py` replaces the exact `<link>` and `<script>` tags in `index.html`; changing them stops the server.
- CSP allows only the hashed inline blocks: no `on...=` or `style=` attributes in markup, no external resources, no `eval`.
- Every feature must still work in a plain browser. Detect the native bridge or feature; do not sniff the user agent.
- Keep all bridge calls in one place in `app.js`, matching [bridge.md](../protocol/bridge.md). Add nothing to the bridge
  that is not written there.
- Shells lack some browser APIs. Handle a missing one the way the code already does (check, then hide or explain).

## After a change

1. Bump `BUILD` in `server/config.py`. Open pages compare it to show the "newer version" banner.
2. `UPDATE_SNAPSHOT=1 pytest tests/test_http.py`, then review the diff of `tests/http_snapshot.json`.
3. Restart the server and try the change in a browser. No test runs `app.js`.
