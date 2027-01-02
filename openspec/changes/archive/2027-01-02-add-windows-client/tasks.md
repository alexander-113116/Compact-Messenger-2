# Tasks

Verification needs Windows 11, MSVC, CMake 3.24 or later and a running server. A task stays unchecked until it has been
verified there. "Console" means the DevTools console (F12) of the application window.

## 1. Build and connect

- [ ] 1.1 Add `clients/windows/app.ico`, converted from `web/icon.svg`, at 16, 24, 32, 48, 64 and 256 px; verify
  Windows shows the icon sharply at small and large sizes
- [ ] 1.2 Add `CMakeLists.txt` (pinned WebView2 package, static loader and runtime, generated resource script); verify a
  clean configure and Release build give `win_client.exe` with the icon, and `dumpbin /dependents` lists neither
  `WebView2Loader.dll` nor a Visual C++ runtime DLL
- [ ] 1.3 Add `win_client.cpp` with a window that loads the address in `win_client.ini`, and messages for a missing
  runtime or an unwritable folder; verify sign-in and a message exchange with a real server, the message for a read-only
  folder, and the one for a missing runtime (`WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` set to an empty folder)
- [ ] 1.4 Write the build and run commands in `clients/windows/README.md` and update "not started" in the root
  `AGENTS.md`; verify the commands work as written from a fresh clone

## 2. Settings

- [ ] 2.1 Add server address handling, origin comparison and `--selftest`, covering an address without a scheme, a
  default port, another scheme, an empty address and a pasted link with a path and fragment; verify
  `start /wait win_client.exe --selftest` leaves `%errorlevel%` at 0, and not 0 when a case is broken on purpose
- [ ] 2.2 Store all settings in `win_client.ini` with the spec's defaults and the interval range check, and add the range
  cases to `--selftest`; verify the self-test passes and settings survive a restart
- [ ] 2.3 Add the settings dialog, opened at first start and from the title bar menu; verify the `.exe` copied alone
  opens it, Cancel changes nothing, a new server loads without a restart, bad input is refused, and every control works
  from the keyboard at 100% and 200% scaling

## 3. Web view

- [ ] 3.1 Allow invalid certificates for the configured origin; verify a self-signed server loads and messages arrive
  over its WebSocket, and that switching the setting off refuses it without a restart
- [ ] 3.2 Send other origins to the system browser and block other schemes; verify from the console that
  `window.open('https://example.com')` and `location.href='https://example.com'` open the browser, and that `file:` and
  `mailto:` addresses start nothing
- [ ] 3.3 Open same-origin new windows as application popups with the same rules; verify joining a meeting on a
  self-signed server, leaving it with the Leave button, closing it with the title bar, that changing the server closes it,
  and that an external link from it opens in the browser
- [ ] 3.4 Add automatic retries; verify the page loads by itself when the server starts after the application, also
  behind a proxy answering 502, that nothing retries with the setting off, and that opening an external link does not
  reload the page
- [ ] 3.5 Recover from `ProcessFailed`; verify that ending the page's process, and then the WebView2 browser process, in
  Task Manager brings the page back
- [ ] 3.6 Check what WebView2 does by itself; verify a video call, screen sharing, downloading a received file and saving
  a backup

## 4. Tray and unread mark

- [ ] 4.1 Add tray mode with its Open, Settings and Exit menu; verify close hides and reopen restores the page, a meeting
  window stays open, normal mode exits, switching tray mode off while hidden shows the window, and the icon returns after
  Explorer restarts
- [ ] 4.2 Handle `flag` messages from the main window and show the unread mark, with message matching in `--selftest`;
  verify from the console that `chrome.webview.postMessage(JSON.stringify({type:'flag',on:true}))` marks the taskbar
  button and tray icon and `on:false` clears them, that the mark survives hiding and reopening, and that changing the
  server clears it
- [ ] 4.3 Verify a pinned shortcut shows the messenger icon, with the mark while unread and without it once closed

## 5. Sound

- [ ] 5.1 Play the scaled notification sound for `sound` messages, with sample scaling in `--selftest`; verify two
  requests in quick succession are both heard, also minimised and in the tray, 30% is quieter while the page's chime is
  not, and nothing plays with the notification sound off or the Windows sound set to none
- [ ] 5.2 Add repeats; verify with a 5-second interval that the sound repeats while the flag is set, a repeated flag does
  not delay it, clearing the flag stops it, and 0 or the sound off gives no sound repeats
- [x] 5.3 Note in `protocol/bridge.md` that shell settings may silence, adjust or repeat the sound; verify it agrees with
  the `native-bridge` spec delta

## 6. Desktop notification

- [ ] 6.1 Send the `sender` message from `web/app.js` for incoming messages and fresh meeting invitations, whatever the
  page's settings are; verify `pytest` passes, a plain browser behaves as before, and in the shell a breakpoint receives
  the contact's name for a direct message, a queued one and a meeting, but not for a reminder
- [x] 6.2 Add `sender` to `protocol/bridge.md`, and allow its notification under "For `sound`, show no popup"; verify it
  agrees with the `native-bridge` spec delta
- [ ] 6.3 Read the name from `sender` messages, with quotes, backslashes, `\uXXXX`, non-Latin text and a name containing
  `"type":"flag"` in `--selftest`; verify the self-test passes
- [ ] 6.4 Add the "Desktop notifications" checkbox (key `desktop`, on by default) and rename the old one to
  "Notification sound"; verify both default to on, survive a restart and work separately
- [ ] 6.5 Show the notification while the main window is not active, and open the window on a click; verify it while
  minimised, in the tray and behind another application, none while active, no second sound, the name shown as plain
  text, and nothing under Do not disturb
- [ ] 6.6 Keep the tray icon out of tray mode only while unread or notifying, and repeat the notification; verify the
  icon comes and goes in normal mode, a 5-second interval shows the latest name again until read, reading removes it, 0
  shows it once, and record what stays in the notification centre

## 7. Integration

- [ ] 7.1 On a Windows 11 machine without developer tools, run the `.exe` copied alone and walk through every scenario in
  both specs with real messages from a second account; verify each passes or record the failure
- [ ] 7.2 Open and read a chat, then minimise the window and send a message to that chat; repeat with the window hidden in
  the tray; verify the unread mark appears both times and clears after reading

## Workflow follow-up

- Mark the pull request ready for review.
- Archive the change after review.
