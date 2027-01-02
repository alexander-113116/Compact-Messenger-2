# Proposal

## Why

Windows users can currently access the messenger only through a browser. A lightweight native shell provides a dedicated window, system tray presence, native notification sounds, and an unread indicator on the application icon. It also enables taskbar pinning, persistent page storage, session restoration, startup with Windows, and more flexible notification and certificate handling, including self-signed certificates.

## What Changes

- Add a Windows shell in `clients/windows/`: one `win_client.cpp`, `CMakeLists.txt` and `README.md`. 
- Use only Win32, WebView2, and built-in Windows components.
- The window shows only the web client, loaded from the server address the user enters in the primitive settings dialog.
- The application icon is the messenger icon, with an unread mark while the page reports unread messages.
- A `sound` bridge message plays the Windows notification sound. No popup or text is shown.
- Native settings dialog:
  - Server address.
  - Allow invalid or self-signed certificates, on by default.
  - Enable native notifications. Off silences the shell's sounds and repeats; the unread mark stays.
  - Notification volume.
  - Repeat interval: 1–10,000 seconds, the sound repeats while messages are unread; 0, it plays only once.
  - Checkbox for Tray mode instead of a normal window. In tray mode the application keeps running when its window is closed.
- Do not cover what `clients/AGENTS.md` requires of every shell: camera, microphone and screen share, meeting-room windows,
  downloads, a persistent profile, reporting a hidden window as hidden, and other origins in the system browser. 
  This is handled by the web-page. This is not for native shell.
 - Keep CMakeLists.txt extremely small. Fetch only WebView2 and use DOWNLOAD_EXTRACT_TIMESTAMP TRUE. Verify that this is the appropriate approach.
 - Explain the icon implementation: embed the messenger icon into the executable at build time, ensuring it appears correctly in the window, taskbar, and system tray, including when pinned. When the application is closed, the icon can revert to its default state without the unread indicator.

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
