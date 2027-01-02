# Proposal

## Why

Windows users can currently access the messenger only through a browser. A lightweight native shell provides a dedicated window, system tray presence, native notification sounds, desktop notifications with the sender's name, and an unread indicator on the application icon. It also enables taskbar pinning, persistent page storage, and more flexible notification and certificate handling, including self-signed certificates.

## What Changes

- Add a Windows shell in `clients/windows/`: one `win_client.cpp`, `CMakeLists.txt`, `README.md` and `app.ico`.
- Use only Win32, WebView2, and built-in Windows components.
- Build a standalone `.exe` that needs no installation, for Windows 11 and later.
- Keep `CMakeLists.txt` extremely small: it fetches only WebView2 and requires CMake 3.24.
- The window shows only the web client, loaded from the server address the user enters in the primitive settings dialog.
- The application icon is the messenger icon, with an unread mark while the page reports unread messages.
- A `sound` bridge message plays the Windows notification sound.
- A new bridge message carries the contact's name for each incoming message or meeting invitation. The shell shows a
  desktop notification with that name, and no message text or picture.
  - It appears only while the main window is not the active window.
  - With a repeat interval, it reappears with the sound while messages are unread, showing the latest sender.
  - Clicking it opens the window, not that sender's chat.
  - Windows needs a tray icon to show it, so in normal window mode an icon is in the tray while messages are unread.
- Native settings dialog:
  - Server address.
  - Allow invalid or self-signed certificates, on by default.
  - Notification sound, on by default. Off silences the shell's sounds; the unread mark stays.
  - Desktop notifications, on by default. Off hides them; the unread mark stays.
  - Notification volume.
  - Repeat interval: 1–10,000 seconds, the sound and the desktop notification repeat while
    messages are unread; 0, they come only once.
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

The page's own sounds, notifications and reminders stay as they are, so a message may be heard or shown twice. The native
settings control only the shell's sound and desktop notification.

The contact's name goes to Windows, which may keep it in the notification centre and show it during screen sharing.
Neither the page nor the shell logs it.

Out of scope:

- Anything while the application is not running, including closed-app push. Notifications come only from the running web
  client.
- Android, iOS and Linux shells.
- Opening contact and room links in the app, installer, code signing and distribution.
- Starting with Windows, session restoration and limiting the app to one running copy.


## Capabilities

### New Capabilities

- `windows-client`: the Windows shell: its windows and tray mode, settings, certificate handling, automatic retries,
  which pages it trusts, unread mark, notification sound with volume, desktop notification and repeats.

### Modified Capabilities

- `native-bridge`: a shell currently must play the sound for every `sound` request. Its own settings may now silence it,
  set its volume and repeat it while the unread flag is set. A new message carries the contact's name, which the bridge
  so far never passes, and a shell may show it in a desktop notification.

## Impact

- `clients/windows/`: new code and build files; `README.md` gets the build and run commands.
- `protocol/bridge.md`: the new message, and what shell settings may change for `sound`.
- `web/app.js`: sends the new message. Other shells ignore it.
- `server/` and the client-server protocol: no changes.
- Dependencies: the WebView2 SDK to build, the WebView2 Runtime to run.
- Testing: needs Windows. The repository's tests do not cover the shell.
