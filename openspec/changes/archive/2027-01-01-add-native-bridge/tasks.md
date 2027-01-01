# Tasks

Browser checks use headless Chrome and a temporary stand-in script (see `design.md`, Testing); the script is not committed.
If the web code cannot meet a spec scenario, report it before changing the spec.

## 1. Bridge definition

- [x] 1.1 Rewrite `protocol/bridge.md`: the channels and the `sound` and `flag` messages with their fields and an example
  each; verify that `hello`, `features`, `permission`, `notify`, `open` and `pmFromShell` are gone
- [x] 1.2 State in `protocol/bridge.md` what a shell must do (sender check per platform, system sound without a popup,
  the flag, ignoring unknown messages) and keep the browser-feature list where it still applies; verify each "shell SHALL"
  statement in the spec has a matching line
- [x] 1.3 Update the "Not designed yet" text in `protocol/README.md` and "Before the first shell" in `clients/AGENTS.md`;
  verify `grep -rn "Not designed yet" protocol clients` no longer refers to the bridge

## 2. Web client

- [x] 2.1 Reduce the bridge block in `web/app.js` to picking the channel and sending `sound` and `flag`, and undo the
  permission, tap and notification-text changes; verify `git diff main -- web/app.js` shows only the block and its three
  calls
- [x] 2.2 Send `sound` for messages and meetings; verify with the stand-in, on all three channels: another chat, the open
  chat while visible, page not yet clicked, message sound off, a meeting, ringing off, a late invitation, test ring,
  unread reminder, and that no request holds a name or text
- [x] 2.3 Send `flag` when the unread state changes; verify with the stand-in: messages already unread at sign-in, first
  unread message, everything read, the only account deleted, all data erased
- [x] 2.4 Check a plain browser and a send that throws; verify sounds, notifications, the permission prompt and the badge
  behave as before, messages still arrive and there are no script errors

## 3. Release and integration

- [x] 3.1 Check `BUILD` in `server/config.py` is newer than on `main` and run `UPDATE_SNAPSHOT=1 pytest tests/test_http.py`;
  verify the snapshot diff from `main` changes only page hashes and length
- [x] 3.2 Run `pytest` and `openspec validate add-native-bridge --strict`; verify both pass and the only change under
  `server/` is `BUILD`

## Workflow follow-up

- Archive the change. The main spec will then hold shell requirements that no shell implements yet.
- When the Windows 11 shell implements the bridge, check it on a real device: the system sound next to the web chime, the
  flag, and whether the web view shows popups of its own.
