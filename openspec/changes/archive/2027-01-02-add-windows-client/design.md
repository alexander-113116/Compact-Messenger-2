# Design

## Context

See proposal.md for motivation and the specs for behaviour. The page already sends the `sound` and `flag` messages of
`protocol/bridge.md`. Apart from the new sender notice in `web/app.js`, all the work is in `clients/windows/`. `clients/windows/AGENTS.md` lists WebView2 pitfalls.

## Goals / Non-Goals

**Goals:** one `win_client.cpp` with as little code as the specs allow, and an `.exe` that runs when copied on its own.

**Non-Goals:** builds with compilers other than MSVC, ARM64 builds, and any JSON, GUI or helper library.

## Decisions

### Build

- MSVC, x64, C++17. COM callbacks use WRL from the Windows SDK, not WIL, which would be another dependency.
- `FetchContent` downloads the NuGet package `Microsoft.Web.WebView2` 1.0.4443.33, pinned with
  `URL_HASH SHA256=a570cb0767db31c525040c4f889aa32cedbd71ff92d5fc2e0e98b85f9530d44b`. It needs
  `DOWNLOAD_NAME webview2.zip`, because CMake 3.24 chooses how to unpack from the file name.
  `DOWNLOAD_EXTRACT_TIMESTAMP` is left at its default, false.
- The WebView2 loader (`WebView2LoaderStatic.lib`) and the C++ runtime are linked statically, so neither a DLL nor the
  Visual C++ Redistributable is needed beside the `.exe`.

### Icon

- `app.ico` holds the messenger icon at 16 to 256 px and is committed. CMake writes the one-line resource script, so no
  `.rc` file is added to the repository. Embedding it as the first icon resource gives the file, window, taskbar and
  pinned shortcut their icon.
- The unread mark is drawn at run time as a red dot, so no second icon file is needed: as an overlay on the taskbar
  button (`ITaskbarList3::SetOverlayIcon`), and on a copy of the icon for the tray.
- Windows drops the overlay when it creates a new taskbar button, and drops tray icons when Explorer restarts. Both are
  restored on the `TaskbarButtonCreated` and `TaskbarCreated` messages.
- Alternative: rendering `icon.svg` at run time would not give the `.exe` or a pinned shortcut an icon.

### Settings

- Stored in `win_client.ini` next to the `.exe` (UTF-16, through the Windows profile functions). The registry would not
  move with the `.exe`.
- The dialog is an empty in-memory dialog template whose controls are created in code. This keeps keyboard navigation and
  DPI scaling without a dialog resource. Volume is a slider, the interval a number field.
- Opened from an added item in the title bar menu and from the tray menu, one at a time. At first start it opens before
  the web view, and cancelling it there exits.
- Switching tray mode off while the window is hidden shows the window, so that the application stays reachable.
- Only the origin of the address is kept. Path, query and fragment are dropped: the server is used at its root, and a
  pasted link may carry a contact code.

### Web view

- The user data folder is left at WebView2's default. A missing runtime or a folder that cannot be written is reported in
  a message box.
- One function compares origins (scheme, host, port, parsed by Windows) for the bridge, navigation and certificates.
- `NavigationStarting` and `NewWindowRequested` cancel `http` and `https` addresses of other origins and pass them to
  `ShellExecute`. `LaunchingExternalUriScheme` is cancelled, so no other application is started. Same-origin new windows
  get a popup window of the application.
- Meeting windows: one function sets up a web view for the main and popup windows, so both get the rules above and below.
  A popup uses the same environment and is handed to the page with `put_NewWindow`, so that it behaves as a
  script-opened window. `WindowCloseRequested` closes it: the page's Leave button calls `window.close()` and otherwise
  loads `/`, which would run a second client in the popup. Alternative: WebView2's default popup needs no code, but has
  none of the shell's handlers.
- Retries: a main-window navigation that fails (`IsSuccess` false, except `OPERATION_CANCELED`, which the shell's own
  cancelling causes) or returns HTTP 500 or higher starts a 10-second timer that navigates to the server again. A
  successful navigation stops it. This also covers an allowed certificate error, which WebView2 first reports as a
  failed navigation. Once the page has loaded, reconnecting is the page's job.
- Invalid certificates: `ServerCertificateErrorDetected` allows them for the configured origin only. WebView2 caches the
  decision, so switching the setting off calls `ClearServerCertificateErrorActions` and reloads.
- So that a hidden window does not go silent, `ProcessFailed` reloads the page when its process fails, and recreates the
  web view when the browser process exits.
- The shell writes no log.

### Bridge messages

Only the main window's top-level `WebMessageReceived` is handled, so that a meeting page cannot clear the unread mark.
It is checked against the configured origin. The message is matched on its
`"type"` and `"on"` fields as text, as the page produces them with `JSON.stringify`. Unknown types are ignored.
Alternative: a JSON parser is far more code for three fixed messages.

The sender notice is `{"type":"sender","name":"..."}`, a separate message, so that `sound` stays as it is and neither
depends on the page's sound settings. The page sends it where it handles an incoming message or a fresh meeting
invitation, before checking its own settings. The name is the only free text: the shell takes the string after
`"name":"` and undoes the JSON escapes. A name cannot pass for another field, because its quotes arrive escaped.

### Sound

- The WAV file of the Windows notification sound is read from the current sound scheme, its samples are scaled by the
  volume, and it is played from memory with `PlaySound`. A new call restarts the sound. A sound set to none in Windows
  stays silent. A format other than 16-bit PCM is played unscaled.
- Alternative: `waveOutSetVolume` is shorter, but changes the volume of the whole audio session, which the page's sounds
  may share.
- Repeats use one window timer for the sound and the desktop notification. It starts when the flag goes from clear to
  set and stops when it is cleared.

### Desktop notification

- Shown with `Shell_NotifyIcon` (`NIF_INFO`) on the tray icon, which Windows 11 presents as a toast. The name is the
  whole text, with no title; it is plain text there. `NIIF_NOSOUND` leaves sound to the shell, and
  `NIIF_RESPECT_QUIET_TIME` is set.
- Alternative: WinRT toasts need a Start menu shortcut with an application ID, which a copied `.exe` does not have.
- "Active" means the main window is the foreground window. A focused meeting window therefore does not suppress it.
- The tray icon exists in tray mode, while the flag is set, or while a notification is up. `NIN_BALLOONTIMEOUT`,
  `NIN_BALLOONUSERCLICK` (which opens the window), activating the window and clearing the flag end the last case.
  `NIN_BALLOONHIDE` is ignored: it follows the shell's own removal and could end the notification that replaced it.
- A repeat removes the previous notification before showing it again, so that it reappears instead of queueing.
- The latest name is held in memory only, never written or logged, and forgotten when the server address changes.
- The new setting is the key `desktop` in the `.ini`; `notifications` keeps meaning the sound.

### Testing

`win_client.exe --selftest` checks the pure parts (address, origin, message matching, name unescaping, sample scaling, interval range) and
returns a non-zero exit code on failure. Everything else is checked by hand on Windows 11, following the spec scenarios.

## Risks / Trade-offs

- None of this has run on Windows → the task list starts with a build and a connection to a real server.
- With a self-signed certificate, the WebSocket may not follow the allowed decision, and an open connection may outlive
  switching the setting off → test both. If a reload is not enough, recreate the web view.
- The page opens meetings with `noopener`, and WebView2 may treat such a popup differently → test joining and leaving a
  meeting first.
- With automatic retries off, a server that cannot be loaded at start leaves the error page until the user reloads with
  F5.
- WebView2 does not see the window minimised or hidden by itself → the shell sets the controller's `IsVisible`, so that the
  page reports `hidden` and a message in the open chat sets the unread flag.
- Windows decides whether and how long a notification is shown (Do not disturb, per-application switch), and may keep
  it in the notification centre → accepted; test what is left there after the tray icon is removed.
- A contact chooses their own name, including someone not yet accepted → it is shown as plain text and nothing else.
- Two running copies share settings and page storage → limiting to one copy is out of scope.

## Migration Plan

Nothing to migrate: no native application has been released. `protocol/bridge.md` gets the `sender` message and the
note on shell settings, and `clients/windows/README.md` the build and run commands. The server must be restarted to
serve the changed page; with an older page the shell shows no notifications and everything else works.
