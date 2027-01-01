# Proposal

## Why

Windows users can only run the messenger in a browser. A small native shell gives it its own window and tray presence, a
system notification sound and an unread mark on the application icon, using the existing native bridge.

## What Changes

- Add a Windows shell in `clients/windows/`: one `win_client.cpp`, `CMakeLists.txt` and `README.md`. It uses Win32,
  WebView2 and Windows system components only.
- The window shows only the web client, loaded from the server address the user enters.
- The application icon is the messenger icon, with an unread mark while the page reports unread messages.
- A `sound` bridge message plays the Windows notification sound. No popup or text is shown.
- Native settings dialog:
  - Server address.
  - Allow invalid certificates, on by default.
  - Enable native notifications. Off silences the shell's sounds and repeats; the unread mark stays.
  - Notification volume.
  - Repeat interval: 1–10,000 seconds, the sound repeats while messages are unread; 0, it plays only once.
  - Tray mode instead of a normal window. In tray mode the application keeps running when its window is closed.
- Cover what `clients/AGENTS.md` requires of every shell: camera, microphone and screen share, meeting-room windows,
  downloads, a persistent profile, reporting a hidden window as hidden, and other origins in the system browser.

The page's own sounds, notifications and reminders stay as they are, so a message may be heard twice. The native settings
control only the shell's sound.

Out of scope:

- Anything while the application is not running, including closed-app push. Notifications come only from the running web
  client.
- Android, iOS and Linux shells.
- Opening contact and room links in the app, installer, code signing and distribution.

## Capabilities

### New Capabilities

- `windows-client`: the Windows shell: its window and tray mode, settings, certificate handling, which pages it trusts,
  unread mark and notification sound with volume and repeats.

### Modified Capabilities

- `native-bridge`: a shell currently must play the sound for every `sound` request. Its own settings may now silence it,
  set its volume and repeat it while the unread flag is set.

## Impact

- `clients/windows/`: new code and build files; `README.md` gets the build and run commands.
- `protocol/bridge.md`: the `sound` message notes what shell settings may change. The messages stay the same.
- `web/`, `server/` and the client-server protocol: no changes.
- Dependencies: the WebView2 SDK to build, the WebView2 Runtime to run.
- Testing: needs Windows. The repository's tests do not cover the shell.

## Open Questions

- Which is the oldest Windows version to support? Assumed: Windows 11.
