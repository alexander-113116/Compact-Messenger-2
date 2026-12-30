# Web client

`index.html` loads `style.css`, `qr.js` and `app.js`. The server inlines all three into one page at start-up, so the
Content-Security-Policy can allow exactly those blocks by hash. Restart the server after editing.

Bundling this folder into a native shell does not work yet:

- `app.js` contains `__BUILD__`, which only the server replaces.
- URLs are relative to the server (`/api/config`, `/ws`, `/sw.js`), and the server refuses a foreign `Origin`.
- The PNG icons are drawn by the server and are not in this folder.
