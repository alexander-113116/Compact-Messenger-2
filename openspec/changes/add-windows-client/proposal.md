# Proposal

## Why

Windows users can currently access the messenger only through a browser. A lightweight native shell provides a dedicated window, system tray presence, native notification sounds, and an unread indicator on the application icon. It also enables taskbar pinning, persistent page storage, and more flexible notification and certificate handling, including self-signed certificates.

## What Changes

- Add a Windows shell in `clients/windows/`: one `win_client.cpp`, `CMakeLists.txt`, `README.md` and `app.ico`.
- Use only Win32, WebView2, and built-in Windows components.
- Build a standalone `.exe` that needs no installation, for Windows 11 and later.
- Keep `CMakeLists.txt` extremely small: it fetches only WebView2 and requires CMake 3.24.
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
  - Retry automatically, on by default: while the server's page cannot be loaded, the application tries again.
- Meetings open in a popup window of the application, with the same certificate and link rules as the main window.
- Embed the messenger icon in the executable at build time, so it shows in the window, taskbar and system tray, also when
  pinned. `app.ico` is converted from `web/icon.svg`, because Windows cannot embed SVG as an application icon. When the
  application is closed, the icon has no unread mark.
- The page handles messaging and media. Camera, microphone, screen share and downloads rely on WebView2 defaults, with no
  shell code.
- Page storage, which holds the account keys, stays in WebView2's default folder next to the `.exe`.
- Other origins open in the system browser.

The page's own sounds, notifications and reminders stay as they are, so a message may be heard twice. The native settings
control only the shell's sound.

Out of scope:

- Anything while the application is not running, including closed-app push. Notifications come only from the running web
  client.
- Android, iOS and Linux shells.
- Opening contact and room links in the app, installer, code signing and distribution.
- Starting with Windows, session restoration and limiting the app to one running copy.

## Known Limitations

Accepted for now, to be tested and revisited. It falls short of what `clients/AGENTS.md` asks of every shell.

- The shell does not tell the page that its window is minimised or in the tray, as `protocol/bridge.md` requires. A
  message in the open chat is then likely to count as read: the sound plays, but there is no unread mark or repeat.

## Capabilities

### New Capabilities

- `windows-client`: the Windows shell: its windows and tray mode, settings, certificate handling, automatic retries,
  which pages it trusts, unread mark and notification sound with volume and repeats.

### Modified Capabilities

- `native-bridge`: a shell currently must play the sound for every `sound` request. Its own settings may now silence it,
  set its volume and repeat it while the unread flag is set.

## Impact

- `clients/windows/`: new code and build files; `README.md` gets the build and run commands.
- `protocol/bridge.md`: the `sound` message notes what shell settings may change. The messages stay the same.
- `web/`, `server/` and the client-server protocol: no changes.
- Dependencies: the WebView2 SDK to build, the WebView2 Runtime to run.
- Testing: needs Windows. The repository's tests do not cover the shell.
