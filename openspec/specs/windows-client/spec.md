# windows-client Specification

## Purpose

The Windows shell: a standalone application that shows the web client in its own window, with native settings, a tray
mode, an unread mark on its icon, a system notification sound and desktop notifications with the sender's name.

## Requirements

### Requirement: Standalone application
The application SHALL be a single `.exe` that runs on Windows 11 and later without installation. It SHALL keep its
settings and the page's storage in its own folder, across restarts.

#### Scenario: First start
- **WHEN** the `.exe` is copied alone into a writable folder and started with no server address saved
- **THEN** it runs and opens the settings dialog

#### Scenario: Restart
- **WHEN** the application is closed and started again
- **THEN** it loads the saved server with the same settings and page storage

#### Scenario: Cannot run
- **WHEN** the WebView2 Runtime is missing or the folder cannot be written
- **THEN** the application says which, and does not show the web client

### Requirement: The window shows only the web client
The window SHALL show the page of the configured server and no native controls around it apart from the title bar.

#### Scenario: Normal start
- **WHEN** the application starts with a saved server address
- **THEN** the window shows that server's web client

#### Scenario: Server unreachable
- **WHEN** the configured server cannot be loaded
- **THEN** the settings dialog can still be opened

### Requirement: Settings dialog
The application SHALL provide a settings dialog for the server address, allowing invalid certificates, notification
sound, desktop notifications, notification volume, repeat interval, tray mode and automatic retries. It SHALL open from the main
window's title bar menu and from the tray icon's menu. Saved changes SHALL apply without a restart.

#### Scenario: Defaults
- **WHEN** no settings have been saved
- **THEN** invalid certificates are allowed, the notification sound and desktop notifications are on, the volume is 100%, the repeat interval is 0, tray
  mode is off and automatic retries are on

#### Scenario: Cancel
- **WHEN** the user changes settings and cancels the dialog
- **THEN** nothing changes

### Requirement: Server address
The application SHALL accept only `http` and `https` server addresses, and SHALL treat an address without a scheme as
`https`.

#### Scenario: Host and port only
- **WHEN** the user saves `chat.example.org:8443`
- **THEN** the application loads `https://chat.example.org:8443`

#### Scenario: Unusable address
- **WHEN** the user saves an empty address or one with another scheme
- **THEN** the dialog says so and keeps the saved address

#### Scenario: Another server
- **WHEN** the user saves a different server address
- **THEN** the application closes its meeting windows, loads the server, clears the unread mark, removes its desktop
  notification and stops repeating

### Requirement: Automatic retries
While automatic retries are on and the main window could not load the server's page, the application SHALL try again
every 10 seconds until the page loads.

#### Scenario: Server not yet reachable
- **WHEN** the application starts before the network or the server is up
- **THEN** the web client loads by itself once the server can be reached

#### Scenario: Retries off
- **WHEN** automatic retries are off and the page cannot be loaded
- **THEN** the application does not try again by itself

#### Scenario: Page loaded
- **WHEN** the page has loaded
- **THEN** the application does not reload it on a timer

### Requirement: Invalid certificates
While allowed, the application SHALL load the configured server despite certificate errors, including a self-signed
certificate. While not allowed, it SHALL verify certificates as usual.

#### Scenario: Self-signed server
- **WHEN** invalid certificates are allowed and the server's certificate is self-signed
- **THEN** the web client loads without a warning

#### Scenario: Switched off
- **WHEN** the user switches the setting off after such a server was loaded
- **THEN** the certificate is refused, without a restart

### Requirement: Meeting windows
A new window for an address of the configured server, such as a meeting, SHALL open as a popup window of the application,
with the same page storage, certificate setting and link rules as the main window.

#### Scenario: Joining a meeting
- **WHEN** the user opens a meeting on a server with a self-signed certificate that is allowed
- **THEN** the meeting loads in a new window of the application

#### Scenario: Leaving a meeting
- **WHEN** the user leaves the meeting or closes its window
- **THEN** that window closes and the main window stays as it was

#### Scenario: Main window hidden
- **WHEN** the main window is closed to the tray during a meeting
- **THEN** the meeting window stays open

#### Scenario: Exit
- **WHEN** the application exits
- **THEN** its meeting windows close too

### Requirement: Other origins open in the system browser
A link or new window for an `http` or `https` address of another origin, in any window, SHALL open in the system browser
and not in the application. The application SHALL NOT pass addresses with other schemes to Windows.

#### Scenario: External link
- **WHEN** the user follows a link to another web site
- **THEN** it opens in the system browser and the window still shows the web client

#### Scenario: Other scheme
- **WHEN** the page tries to open a `file:` address or an address of another application
- **THEN** nothing is started

### Requirement: Media and downloads
Camera, microphone, screen sharing and downloads SHALL work in the window as WebView2 provides them.

#### Scenario: Video call
- **WHEN** the user starts a video call and allows the camera and microphone
- **THEN** the other side receives video and sound

#### Scenario: Received file
- **WHEN** the user downloads a received file
- **THEN** it is saved to the file system

### Requirement: Application icon
The messenger icon SHALL be embedded in the `.exe` and shown for the file, the window, its taskbar button, a pinned
shortcut and the tray icon. An open window SHALL have a taskbar button in both modes.

#### Scenario: Pinned and closed
- **WHEN** the application is pinned to the taskbar and not running
- **THEN** the pinned button shows the messenger icon without an unread mark

### Requirement: Unread mark
While the unread flag is set, the application SHALL show a mark on the taskbar button of the open main window and on the
tray icon. It SHALL remove the mark when the flag is cleared. The mark SHALL NOT depend on the sound or desktop notification settings.

#### Scenario: Unread message
- **WHEN** the page sets the unread flag
- **THEN** the icon shows the mark

#### Scenario: Everything read
- **WHEN** the page clears the unread flag
- **THEN** the icon shows no mark

#### Scenario: Notifications off
- **WHEN** the notification sound and desktop notifications are off and the page sets the unread flag
- **THEN** the icon shows the mark

### Requirement: Tray mode
In tray mode the application SHALL have a tray icon, and closing the main window SHALL hide it while the application
keeps running. The tray icon's menu SHALL offer Open, Settings and Exit. Out of tray mode, closing the main window SHALL
exit.

#### Scenario: Message while in the tray
- **WHEN** the window is hidden in the tray and the page asks for a sound
- **THEN** the sound plays

#### Scenario: Reopen
- **WHEN** the user clicks the tray icon or chooses Open
- **THEN** the window returns with the page as it was

#### Scenario: Normal mode
- **WHEN** tray mode is off and the user closes the window
- **THEN** the application exits and no tray icon remains

### Requirement: Notification sound
While the notification sound is on, the application SHALL play the Windows notification sound for every sound request,
for messages and meetings alike, whether the window is open, minimised or hidden. It SHALL NOT drop a request because
the sound is already playing.

#### Scenario: Messages close together
- **WHEN** a second request arrives while the sound is playing
- **THEN** the sound is heard for the second request too

#### Scenario: Sound off
- **WHEN** the notification sound is off and a sound is requested
- **THEN** the application plays nothing

### Requirement: Notification volume
The application SHALL play its notification sound at the volume set, from 0 to 100%. The setting SHALL NOT change the
system volume or the volume of the page's sounds.

#### Scenario: Lower volume
- **WHEN** the user sets the volume to 30% and a sound is requested
- **THEN** the shell's sound is quieter and the page's chime is as loud as before

### Requirement: Repeated sound
With a repeat interval of 1–10,000 seconds and the notification sound on, the application SHALL play the sound again after
each interval while the unread flag is set. An interval of 0 SHALL mean no repeats. Other values SHALL NOT be accepted.

#### Scenario: Unread message left alone
- **WHEN** the interval is 60 and the unread flag stays set
- **THEN** the sound repeats every 60 seconds

#### Scenario: Flag sent again
- **WHEN** the page sets a flag that is already set
- **THEN** the time to the next repeat does not change

#### Scenario: Read
- **WHEN** the page clears the unread flag
- **THEN** the repeats stop

#### Scenario: Notify once
- **WHEN** the interval is 0 and a message stays unread
- **THEN** the application does not repeat the sound

#### Scenario: Out of range
- **WHEN** the user enters 10,001 or something that is not a whole number
- **THEN** the dialog says so and keeps the saved interval

### Requirement: Desktop notification
While desktop notifications are on and the main window is not the active window, the application SHALL show a desktop
notification with the sender's name for each sender notice, as Windows allows. The notification SHALL have no message
text or picture and no sound of its own.

#### Scenario: Window not active
- **WHEN** a message arrives while the window is minimised, in the tray or behind another application
- **THEN** a notification in the corner of the screen shows the sender's name

#### Scenario: Window active
- **WHEN** a message arrives while the main window is the active window
- **THEN** no desktop notification is shown

#### Scenario: Notifications off
- **WHEN** desktop notifications are off and a message arrives
- **THEN** no notification is shown, and the sound and unread mark work as before

#### Scenario: Sound off
- **WHEN** the notification sound is off and desktop notifications are on
- **THEN** the notification is shown without a sound from the shell

### Requirement: Opening from a notification
Clicking the desktop notification SHALL show and activate the main window. It SHALL NOT change the chat the page shows.

#### Scenario: Click
- **WHEN** the user clicks the notification while the window is minimised or in the tray
- **THEN** the window comes to the front with the page as it was

### Requirement: Tray icon for notifications
Out of tray mode, the application SHALL have a tray icon only while the unread flag is set or its desktop notification
is on screen.

#### Scenario: Unread in normal mode
- **WHEN** tray mode is off and a message stays unread
- **THEN** the tray shows the icon with the unread mark

#### Scenario: Read in normal mode
- **WHEN** tray mode is off and everything has been read
- **THEN** the tray icon is gone

### Requirement: Repeated notification
With a repeat interval of 1–10,000 seconds and desktop notifications on, the application SHALL show the notification
again after each interval while the unread flag is set and the main window is not active, with the latest sender's name.

#### Scenario: Unread message left alone
- **WHEN** the interval is 60 and a message stays unread
- **THEN** the notification reappears every 60 seconds with the latest sender's name

#### Scenario: Read
- **WHEN** the page clears the unread flag
- **THEN** the notification is removed and does not reappear

#### Scenario: Notify once
- **WHEN** the interval is 0
- **THEN** each message shows the notification once

#### Scenario: No sender yet
- **WHEN** the unread flag is set and no sender notice has arrived since the application started
- **THEN** no notification is shown
