# presence-signaling Specification

## Purpose

How a client learns which contacts are online and exchanges WebRTC set-up data with them through the server.
The server only relays; what the clients then say to each other is in `protocol/peer.md`.

## Requirements

### Requirement: Watching contacts
Any authenticated session SHALL be able to send `watch` with account ids. The list SHALL replace the session's previous
one, keep only well-formed ids and at most 500 of them, and be answered with `online` listing those now online.

#### Scenario: Watching an online and an offline contact
- **WHEN** a client watches two accounts and one of them is connected
- **THEN** `online` lists only the connected one

#### Scenario: No consent from the watched account
- **WHEN** a client watches any well-formed account id
- **THEN** the server reports its presence without asking that account

### Requirement: Presence changes
The server SHALL send `presence` to watching sessions when an account gets its first session (`online: true`) and when it
loses its last (`online: false`). Additional sessions that do not take the main role SHALL NOT be reported.

#### Scenario: Contact disconnects
- **WHEN** the last session of a watched account closes
- **THEN** watchers receive `presence` with `online: false`

### Requirement: Relinking after the main session changes
When the main session of a connected account changes, the server SHALL send its watchers `presence` offline and then
online. A client SHALL drop its peer connection to a contact reported offline and set up a new one when it is online.

#### Scenario: Contact moves to another device
- **WHEN** a watched account's main role moves to another session
- **THEN** watchers receive both notices in order and new signalling reaches the new main session

### Requirement: Relaying signalling
For `signal` from a main session with a string `to` and an object `data`, the server SHALL deliver `data` unchanged to the
main session of `to`, with `from` set to the sender's authenticated account id. It SHALL answer `undeliverable` when `to`
is not online.

#### Scenario: Recipient online
- **WHEN** a main session signals a connected account
- **THEN** that account's main session receives `signal` with the sender's id in `from`

#### Scenario: Recipient offline
- **WHEN** the recipient has no session
- **THEN** the sender receives `undeliverable` with `to`

### Requirement: Signalling content
`data` between clients SHALL be `{description: {type, sdp}}`, `{candidate}` as produced by WebRTC, or `{poke: true}`,
which asks the other side to connect. Of two contacts, the one with the lower account id SHALL make the offer.

#### Scenario: Higher id waits
- **WHEN** the client with the higher id sees the contact online and receives no offer
- **THEN** it sends `poke` rather than making an offer itself
