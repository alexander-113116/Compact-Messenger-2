# Windows shell

Also read [../AGENTS.md](../AGENTS.md).

## WebView2 pitfalls

- WebView2 does not learn about minimising or hiding by itself. Call `put_IsVisible(FALSE)` when the window is minimised
  or hidden, and `TRUE` on restore.
- Certificates (`ServerCertificateErrorDetected`): name and expiry errors have their own status codes, not only
  `CERTIFICATE_IS_INVALID`. The allow decision is cached, so turning the setting off also needs
  `ClearServerCertificateErrorActions`.
- Without a `NewWindowRequested` handler, meeting rooms open in a default popup that lacks the shell's handlers.
- `WebMessageReceived`: check the sender's origin and never log the message.
- The default user data folder is next to the exe. It holds the vault (the account keys), and an install under
  `Program Files` cannot write there. Choose a folder under `%LOCALAPPDATA%`.
- The server has no `/favicon.ico`. It serves `/icon.svg` and `/icon-192.png`.
- Settings should include: Server address, A checkbox to choose between application default mode and system tray mode, An option to skip certificate validation or enable certificate warnings and your suggestions.