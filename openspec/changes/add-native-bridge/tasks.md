# Tasks

Browser checks use headless Chrome and a temporary stand-in script (see `design.md`, Testing); the script is not committed.
If the web code cannot meet a spec scenario, report it before changing the spec.

## 1. Bridge definition

- [ ] 1.1 Rewrite `protocol/bridge.md`: the channels, `window.pmFromShell`, each message with its fields, and the
  60-second permission limit; verify every message in the design's table is there with an example
- [ ] 1.2 Add what a shell must do to `protocol/bridge.md` (sender check per platform, JSON encoding, replacing
  notifications by chat and kind, tap handling, the flag, no logging) and keep the browser-feature list where it still
  applies; verify each "shell SHALL" statement in the spec has a matching line
- [ ] 1.3 Update the "Not designed yet" text in `protocol/README.md` and "Before the first shell" in `clients/AGENTS.md`;
  verify `grep -rn "Not designed yet" protocol clients` no longer refers to the bridge

## 2. Channel and feature detection

- [ ] 2.1 Add the bridge block to `web/app.js`: pick the channel, send `hello`, receive through `window.pmFromShell`, and
  ignore unknown or malformed input; verify in the browser that each of the three stand-in channels gets `hello`
- [ ] 2.2 Check the fallbacks: no channel, a channel that never answers, one feature only, an unknown feature, a send that
  throws and junk input; verify browser behaviour remains for each missing feature and no script error is raised

## 3. Notifications

- [ ] 3.1 Send `notify` from the message and meeting notifications, without depending on Web Notifications or the service
  worker; verify with the stand-in: another chat, the open chat while visible, previews off, notifications off, a meeting,
  and that no request contains the room link
- [ ] 3.2 Keep browser notifications where the web view already allows them, and leave reminders, "opened elsewhere" and
  Sync-up out of the bridge; verify with the stand-in that only `message` and `call` requests are ever sent
- [ ] 3.3 Open the chat on `open`, ignoring an unknown chat or a signed-out page; verify all three with the stand-in

## 4. Notification permission

- [ ] 4.1 When `notify` is offered, make the prompt bar, its button and the settings checkbox use the shell's permission
  instead of the browser's; verify undecided, granted, refused and unanswered, and that the browser prompt never appears

## 5. Unread flag

- [ ] 5.1 Send `flag` when the unread state changes and again once `features` arrives; verify with the stand-in: messages
  already unread at start, first unread message, everything read

## 6. Release and integration

- [ ] 6.1 Bump `BUILD` in `server/config.py` and run `UPDATE_SNAPSHOT=1 pytest tests/test_http.py`; verify the snapshot
  diff changes only page hashes and length
- [ ] 6.2 Check the page in a plain browser: notifications, the permission prompt and the badge behave as before; verify
  there are no script errors
- [ ] 6.3 Run `pytest` and `openspec validate add-native-bridge --strict`; verify both pass and the only change under
  `server/` is `BUILD`

## Workflow follow-up

- Archive the change. The main spec will then hold shell requirements that no shell implements yet.
- When the Windows 11 shell implements the bridge, check it on a real device, including whether notifications appear twice.
