# account-sessions Specification

## Purpose

How a client proves which account it is on `/ws`, how several sessions of one account coexist, and which of them
carries contact traffic.

## Requirements

### Requirement: Key-based authentication
On `/ws` the server SHALL first send `challenge` with a fresh `nonce`. The client SHALL answer within 15 seconds with
`auth`: `pub` is its ECDSA P-256 public key as the 65-byte uncompressed point, and `sig` is the SHA-256 signature over
`pm-auth-v1|<nonce>` as 64 bytes r||s, both base64url without padding.

#### Scenario: Valid signature
- **WHEN** the client signs the nonce with the key matching `pub`
- **THEN** the server sends `ready` with the account `id`, the new session id `sess` and whether it is `main`

#### Scenario: Failed authentication
- **WHEN** the first message is not a valid `auth`, or none arrives within 15 seconds
- **THEN** the server sends `error` with reason `auth failed` and closes with code 1008

### Requirement: Account identity
The account id SHALL be the first 16 bytes of SHA-256 of the public key point, as 32 hex characters. The server SHALL
require no registration, and SHALL NOT reject a client because of its `build`.

#### Scenario: Same key on another device
- **WHEN** two clients authenticate with the same key pair
- **THEN** both get the same account `id` and different `sess` ids

### Requirement: Session limit
An account SHALL be able to have several sessions at once, up to the configured `maxSessions` (default 5). When a new
session would exceed it, the server SHALL send `replaced` with `max` to the oldest session and close it with code 1000.

#### Scenario: One session too many
- **WHEN** a session authenticates while the account is at the limit
- **THEN** the oldest session receives `replaced` and is closed

#### Scenario: Replaced client stays away
- **WHEN** a client receives `replaced`
- **THEN** it does not reconnect until the user asks, for example by reloading

### Requirement: Choice of the main session
A connected account SHALL have exactly one main session. Under policy `newest` a joining session becomes main. Under
`oldest` the current main stays. When the main session closes, the newest or oldest remaining session, following the
policy, SHALL take over.

#### Scenario: Second device under the default policy
- **WHEN** a second session authenticates under policy `newest`
- **THEN** it gets `main: true` and the first session learns it is no longer main

#### Scenario: The limit removes the main session
- **WHEN** a joining session causes the main session to be replaced, under either policy
- **THEN** the joining session becomes main

### Requirement: Moving the main role
Any session SHALL be able to request the main role with `take-main`. The server SHALL refuse a move made within 3 seconds
of the previous change of main session.

#### Scenario: Secondary takes over
- **WHEN** a secondary session sends `take-main` and no change happened in the last 3 seconds
- **THEN** it becomes main and every session receives `sessions` with `why` `main`

#### Scenario: Already main
- **WHEN** the main session sends `take-main`
- **THEN** the server answers `main-ok`

#### Scenario: Too soon
- **WHEN** `take-main` arrives within 3 seconds of the last change
- **THEN** the server answers `error` with a reason and the main session does not change

### Requirement: Contact traffic belongs to the main session
The server SHALL accept `signal`, `queue`, `qack`, `wake`, `push-sub`, `push-unsub` and `push-test` only from the main
session. It SHALL answer any other session with `secondary`, naming the `refused` type and the `main` session, and do
nothing else.

#### Scenario: Secondary tries to signal a contact
- **WHEN** a secondary session sends `signal`
- **THEN** it receives `secondary` and the contact receives nothing

#### Scenario: Client trusts the server
- **WHEN** a client that believed it was main receives `secondary`
- **THEN** it behaves as a secondary session

### Requirement: Session list
The server SHALL send `sessions` to every session of an account when one joins (`joined`), leaves (`left`), changes its
information (`info`) or the main role moves (`main`). It SHALL never be sent to another account.

#### Scenario: A non-main session leaves
- **WHEN** a secondary session disconnects
- **THEN** the remaining sessions receive `sessions` with `why` `left`

#### Scenario: Addresses are not shared
- **WHEN** the operator has switched off sharing of session addresses
- **THEN** the list entries have no `ip` or `port`

### Requirement: Session information is restricted
A client SHALL be able to describe itself with `info` in `auth` and in `sess-info`. The server SHALL keep only the known
fields, with their types and lengths, and drop everything else.

#### Scenario: Unknown or oversized fields
- **WHEN** `info` holds an unknown field and a `name` longer than 40 characters
- **THEN** other sessions see the name cut to 40 characters and no unknown field

#### Scenario: Nothing changed
- **WHEN** `sess-info` repeats the information already held
- **THEN** no `sessions` message is sent

### Requirement: Signalling between an account's own sessions
Any session SHALL be able to send `ssignal` with a session id and a `data` object to another session of the same account,
which receives it with `from` set to the sender's session id. The server SHALL answer `ssignal-fail` when it cannot relay.

#### Scenario: Setting up a sync
- **WHEN** a session sends `ssignal` to another live session of its account
- **THEN** that session receives the `data` unchanged

#### Scenario: Target gone or sync switched off
- **WHEN** the target is not another live session of the account, or the server has sync switched off
- **THEN** the sender receives `ssignal-fail` with a reason

### Requirement: Client reconnects
A client that loses the `/ws` connection SHALL drop its peer connections and presence information and reconnect with
increasing delays of at most 15 seconds, authenticating again from the start.

#### Scenario: Server restarts
- **WHEN** the connection closes without a `replaced` message
- **THEN** the client retries with growing delays until it is authenticated again
