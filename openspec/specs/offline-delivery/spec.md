# offline-delivery Specification

## Purpose

How encrypted items reach a contact that cannot be reached directly: relayed at once, or held in server memory until the
contact returns. The server cannot read them; their format is in `protocol/peer.md`.

## Requirements

### Requirement: Sending an item
For `queue` from a main session with `to`, `mid` (at most 64 characters) and `blob`, the server SHALL answer `queue-ok`
or `queue-full` with the same `mid`. It SHALL refuse with reason `invalid` when `to` is not another well-formed account id
or `blob` is not a string of at most 16384 characters.

#### Scenario: Sending to oneself
- **WHEN** `to` is the sender's own id
- **THEN** the answer is `queue-full` with reason `invalid`

#### Scenario: Unusable message id
- **WHEN** `mid` is missing or longer than 64 characters
- **THEN** the server ignores the message and sends no answer

### Requirement: Relay to an online recipient
When the recipient is online, the server SHALL pass the item to its main session as `queued` without storing it, even if
the offline queue is off, and answer `queue-ok`. If the hand-over fails it SHALL answer `queue-full` with reason
`offline`.

#### Scenario: Direct connection is not possible
- **WHEN** a client sends `queue` to an online contact
- **THEN** the contact receives `queued` with one item and the sender receives `queue-ok`

### Requirement: Holding items for an offline recipient
For an offline recipient the server SHALL hold the item in memory only. It SHALL refuse with `disabled` when the queue is
off, and with `full` when the sender-recipient pair or the server total of 20000 is at its limit, keeping the earliest
items.

#### Scenario: Queue switched off
- **WHEN** the server runs without an offline queue and the recipient is offline
- **THEN** the answer is `queue-full` with reason `disabled`

#### Scenario: Pair limit reached
- **WHEN** the pair already holds the configured number of items
- **THEN** the new one is refused with `full` and the held ones stay

#### Scenario: Retry of a held item
- **WHEN** the sender repeats a `mid` that is already held
- **THEN** the server answers `queue-ok` and stores nothing more

### Requirement: Delivery and expiry
The server SHALL send all items held for an account in one `queued` message, after `ready` and before `sessions`, when it
next comes online, and then forget them. It SHALL drop items undelivered after 7 days, and all of them when it restarts.

#### Scenario: Recipient returns
- **WHEN** an account with held items authenticates
- **THEN** it receives them once, each sender's in the order sent

### Requirement: Acknowledging items
A client SHALL send `qack` with the ids of the queued items it opened. The server SHALL relay it to the sender's main
session with `from`, keeping at most 1000 ids of at most 64 characters, and SHALL discard it when the sender is offline.

#### Scenario: Sender online
- **WHEN** the recipient acknowledges and the sender is connected
- **THEN** the sender receives `qack` and can mark those messages delivered

### Requirement: Client keeps refused items
A client SHALL keep an item that was not accepted with `queue-ok` and SHALL NOT queue later items for that contact ahead
of it.

#### Scenario: Queue full
- **WHEN** the server answers `full` while a client sends several waiting messages
- **THEN** that message and the later ones stay on the client, waiting
