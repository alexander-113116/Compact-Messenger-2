# Spec Delta

## Purpose

What the web page and a native shell may ask of each other: notifications for messages and meeting invitations, and an
unread flag on the application icon. The exact API is in `protocol/bridge.md`.

## ADDED Requirements

### Requirement: One bridge for every shell
All shells SHALL offer the same bridge. Calls SHALL be asynchronous and carry only JSON-serialisable values. The bridge
SHALL offer only the feature query, notifications with their permission and tap report, and the unread flag.

#### Scenario: A second platform
- **WHEN** a shell for another platform implements the bridge
- **THEN** the page works with it unchanged

#### Scenario: Shell settings are out of reach
- **WHEN** the page uses the bridge
- **THEN** it has no way to read or change the server address or certificate checks

### Requirement: Feature detection
The page SHALL find out from the bridge which features the shell provides and use each one separately. It SHALL NOT
decide from the user agent. Without a bridge, or for a feature the shell lacks, the page SHALL behave as in a plain
browser.

#### Scenario: Plain browser
- **WHEN** the page runs without a bridge
- **THEN** notifications and the app badge work as they did before

#### Scenario: Shell with only one feature
- **WHEN** a shell offers the unread flag but no notifications
- **THEN** the page uses the flag and handles notifications as in a plain browser

#### Scenario: Unknown feature
- **WHEN** the shell lists a feature the page does not know
- **THEN** the page ignores it

### Requirement: Only the server's page may use the bridge
A shell SHALL accept bridge calls only from the top frame of the configured server origin, and SHALL check this for every
call.

#### Scenario: Another origin or a frame
- **WHEN** a call comes from a page of another origin, or from a frame inside the page
- **THEN** the shell does nothing with it

### Requirement: Message and meeting notifications
The page SHALL ask the shell to notify about an incoming message or meeting invitation in the same cases, with the same
title and text, and under the same settings as the browser notification. The request SHALL name the chat and say
whether it is a message or a meeting.

#### Scenario: Message in another chat
- **WHEN** a message arrives for a chat that is not open, with notifications on
- **THEN** the shell shows a notification titled with the contact's name

#### Scenario: Chat already on screen
- **WHEN** a message arrives in the open chat while the page is visible
- **THEN** no notification is requested

#### Scenario: Message text hidden
- **WHEN** message previews are off
- **THEN** the notification says only `New message`

#### Scenario: Incoming meeting
- **WHEN** a contact starts a meeting
- **THEN** the shell shows that the contact started a meeting

#### Scenario: Notifications off
- **WHEN** the user has switched notifications off
- **THEN** no notification is requested

#### Scenario: Several messages from one contact
- **WHEN** a second message notification is requested for the same chat
- **THEN** it replaces the first, and leaves a meeting notification for that chat in place

### Requirement: Other notifications are not bridged
The page SHALL NOT send unread reminders, "account opened elsewhere" warnings or Sync-up requests through the bridge.

#### Scenario: Unread reminder
- **WHEN** the reminder interval passes with unread messages
- **THEN** the page makes no bridge call for the reminder

### Requirement: Independent of browser notification support
A bridge notification SHALL NOT depend on Web Notifications or a service worker being available. Where the web view
already allows browser notifications, the page SHALL still raise them as well.

#### Scenario: Untrusted certificate
- **WHEN** the service worker cannot be registered
- **THEN** the shell still receives notification requests

### Requirement: Notification permission
When the user turns notifications on in a shell that provides them, the page SHALL ask the shell for permission, and
not the web view. The shell's answer SHALL decide whether the setting can be on.

#### Scenario: Permission not decided yet
- **WHEN** the shell reports that the user has not decided
- **THEN** the page offers to turn notifications on, as it does in a browser

#### Scenario: Permission granted
- **WHEN** the shell grants permission
- **THEN** the setting stays on

#### Scenario: Permission refused
- **WHEN** the shell refuses permission
- **THEN** the setting stays off and the page tells the user

### Requirement: Tapping a notification
When the user taps a bridge notification, the shell SHALL bring its window to the front and report the chat to the page,
which SHALL open it.

#### Scenario: Known contact
- **WHEN** the user taps a notification for a contact
- **THEN** the app comes to the front with that chat open

#### Scenario: Chat not available
- **WHEN** the reported chat is unknown, or no account is signed in
- **THEN** the window comes to the front and nothing else happens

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
If a bridge call fails or gets no answer, or the shell sends something the page does not understand, the page SHALL carry
on as if the feature were missing, without interrupting messaging.

#### Scenario: Notification call fails
- **WHEN** the shell reports an error for a notification request
- **THEN** the message is still received and shown in the chat

### Requirement: Private data stays private
The page SHALL pass through the bridge only what a feature needs: notification title, text, chat and kind, and the flag. It
SHALL never pass keys, passphrases or URLs. A shell SHALL NOT log notification titles or text.

#### Scenario: Meeting invitation
- **WHEN** the page requests a meeting notification
- **THEN** the request does not contain the room link
