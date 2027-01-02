# Windows client

A Win32 + WebView2 shell for the web client. It is a standalone `.exe` for Windows 11: nothing is installed.
**Built and tried on Windows, not yet fully tested.** To do: the unchecked tasks in
[tasks.md](../../openspec/changes/add-windows-client/tasks.md) (after archiving, under `openspec/changes/archive/`),
including a missing WebView2 Runtime, 200% scaling and a machine without developer tools.

## Build

Needs Visual Studio 2022 or its Build Tools (C++), and CMake 3.24 or later. The first configure downloads the WebView2
SDK. In `clients/windows/`:

```
cmake -S . -B build -A x64
cmake --build build --config Release
start /wait build\Release\win_client.exe --selftest
echo %errorlevel%
```

`0` means the self-test passed. Any other number is the line in `win_client.cpp` of the check that failed.

## Run

Copy `build\Release\win_client.exe` to a folder you can write to and start it. The first start asks for the server
address. Later, open the settings from the title bar menu, or from the tray icon in tray mode.

Next to the `.exe` it keeps `win_client.ini` (settings) and `win_client.exe.WebView2\` (the page's storage, **including
the account keys**). Move them together with the `.exe`.

