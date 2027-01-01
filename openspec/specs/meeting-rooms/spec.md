# meeting-rooms Specification

## Purpose

Meeting rooms that guests join by link without an account, and the signalling between the guests in a room.

## Requirements

### Requirement: Creating a room
Any authenticated session SHALL be able to send `create-room`; the server SHALL answer `room` with a random `id` and a
secret `host` key. It SHALL answer `error` with reason `too many rooms` when 200 rooms exist or the account owns 10.

#### Scenario: Room created
- **WHEN** an authenticated client sends `create-room`
- **THEN** it receives `room`, and the room is joinable at `/ws/room/{id}` even after the creator disconnects

#### Scenario: Account limit
- **WHEN** an account that owns 10 live rooms asks for another
- **THEN** it receives `error` and no room is created

### Requirement: Joining a room
`/ws/room/{id}` SHALL require no authentication. The server SHALL send `welcome` with the guest's `id` and the `peers`
already present, and `peer-joined` to the others. The newcomer SHALL make the offers.

#### Scenario: Second guest joins
- **WHEN** a guest joins a room holding one guest
- **THEN** `welcome` lists that guest, who receives `peer-joined`

#### Scenario: Missing or full room
- **WHEN** the room does not exist, or already holds 6 guests
- **THEN** the server sends `error` with reason `not-found` or `full` and closes with code 1008

### Requirement: Signalling within a room
The server SHALL deliver `signal` with an object `data` only to a guest of the same room, with `from` set to the sender's
guest id. Any other message except the host messages SHALL be ignored.

#### Scenario: Target outside the room
- **WHEN** `to` is not a guest of this room
- **THEN** nothing is delivered

### Requirement: Host control
A guest SHALL become host by sending `host` with the room's key, answered by `host-ok`. On `end` from a host the server
SHALL send `ended` to every guest, close their connections with code 1000 and remove the room.

#### Scenario: Host ends the meeting
- **WHEN** the host sends `end`
- **THEN** every guest receives `ended` and the room can no longer be joined

#### Scenario: Not the host
- **WHEN** a guest sends a wrong key, or `end` without having been accepted as host
- **THEN** the server ignores it

### Requirement: Leaving and reconnecting
The server SHALL send `peer-left` to the remaining guests when one disconnects. A client that loses the connection SHALL
reconnect with increasing delays of at most 15 seconds, unless it left or received `error` or `ended`.

#### Scenario: Guest drops out and returns
- **WHEN** a guest's connection is lost and re-established
- **THEN** the others receive `peer-left` and then `peer-joined` with a new guest id

### Requirement: Room expiry
The server SHALL remove a room nobody ever joined after 10 minutes, and a used room 60 seconds after its last guest
leaves, allowing up to 30 seconds more for either.

#### Scenario: Unused link
- **WHEN** nobody joins a room for longer than 10 minutes and 30 seconds
- **THEN** joining it answers `not-found`
