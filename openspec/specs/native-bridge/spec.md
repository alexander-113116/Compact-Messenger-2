# native-bridge Specification

## Purpose

What the web page asks of a native shell: the system notification sound for messages and meeting invitations, and an
unread flag on the application icon. The exact API is in `protocol/bridge.md`.

## Requirements

### Requirement: One bridge for every shell
All shells SHALL accept the same bridge. Messages SHALL go from the page to the shell only, carry only JSON-serialisable
values and get no answer. The bridge SHALL offer only the notification sound and the unread flag.

#### Scenario: A second platform
- **WHEN** a shell for another platform implements the bridge
- **THEN** the page works with it unchanged

#### Scenario: Shell settings are out of reach
- **WHEN** the page uses the bridge
- **THEN** it has no way to read or change the server address or certificate checks

### Requirement: The bridge only adds
The page SHALL keep its own sounds, ringtone, browser notifications and app badge in a shell as in a plain browser, and
SHALL send bridge messages in addition to them. A shell SHALL ignore messages it does not know or support. Without a
bridge, the page SHALL behave as in a plain browser.

#### Scenario: Plain browser
- **WHEN** the page runs without a bridge
- **THEN** sounds, notifications and the app badge work as they did before

#### Scenario: Both sounds
- **WHEN** a message arrives in a shell
- **THEN** the page plays its chime and the shell plays the system notification sound

#### Scenario: Shell with only the flag
- **WHEN** a shell that supports only the unread flag is asked for a sound
- **THEN** it does nothing and the page carries on

### Requirement: Only the server's page may use the bridge
A shell SHALL accept bridge messages only from the top frame of the configured server origin, and SHALL check this for
every message.

#### Scenario: Another origin or a frame
- **WHEN** a message comes from a page of another origin, or from a frame inside the page
- **THEN** the shell does nothing with it

### Requirement: Message sound
When an incoming message arrives and the setting for the message sound is on, the page SHALL ask the shell for the message
sound, also for the chat that is on screen. The request SHALL NOT depend on the web view allowing the page to play audio
or to show notifications. Unread reminders, "account opened elsewhere" warnings and Sync-up requests SHALL NOT be sent.

#### Scenario: Message arrives
- **WHEN** a message arrives with the message sound on
- **THEN** the shell plays the system notification sound

#### Scenario: Message sound off
- **WHEN** the user has switched the message sound off
- **THEN** no sound is requested for a message

#### Scenario: Page not yet clicked
- **WHEN** a message arrives before the web view lets the page play audio
- **THEN** the sound is still requested

#### Scenario: Unread reminder
- **WHEN** the reminder interval passes with unread messages
- **THEN** the page makes no bridge call for the reminder

### Requirement: Meeting sound
When a meeting starts and ringing for meetings is on, the page SHALL ask the shell for the meeting sound once. An
invitation that arrives too late to ring SHALL be treated as a message.

#### Scenario: Incoming meeting
- **WHEN** a contact starts a meeting
- **THEN** the shell plays the system notification sound once

#### Scenario: Ringing off
- **WHEN** the user has switched ringing for meetings off
- **THEN** no meeting sound is requested

#### Scenario: Test ring
- **WHEN** the user tries the ringtone from the settings
- **THEN** no sound is requested from the shell

### Requirement: Sound without a text notification
For a sound request, a shell SHALL play the system's notification sound and SHALL NOT show a popup or any other text. It
SHALL leave notifications that the web view raises itself as they are.

#### Scenario: Window minimised
- **WHEN** a sound is requested while the window is minimised
- **THEN** the sound plays and the shell shows no popup

### Requirement: Unread flag
The page SHALL tell the shell to set the unread flag while any message is unread and to clear it when none is. The shell
SHALL show it on the application icon. No count is passed.

#### Scenario: First unread message
- **WHEN** a message arrives and stays unread
- **THEN** the application icon shows the flag

#### Scenario: Everything read
- **WHEN** the last unread message is read
- **THEN** the flag is cleared

### Requirement: Failures are harmless
If a bridge message cannot be sent, the page SHALL carry on as if there were no shell, without interrupting messaging.

#### Scenario: Sending fails
- **WHEN** sending a sound request fails
- **THEN** the message is still received and shown in the chat

### Requirement: Private data stays private
The page SHALL pass through the bridge only the kind of sound and the state of the flag. It SHALL never pass message text,
names, account ids, keys, passphrases or URLs.

#### Scenario: Meeting invitation
- **WHEN** the page requests the meeting sound
- **THEN** the request says only that the sound is for a meeting
