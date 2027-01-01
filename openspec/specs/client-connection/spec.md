# client-connection Specification

## Purpose

How a client reaches the server: the configuration endpoint and the rules every WebSocket connection obeys.
Message shapes are defined in `protocol/messages.schema.json`.

## Requirements

### Requirement: Configuration endpoint
The server SHALL answer `GET /api/config` with JSON matching the `config` definition of the message schema, with
`Cache-Control: no-store` and `Cross-Origin-Resource-Policy: same-origin`. `vapid` SHALL be an empty string when push is
off, and `queue` SHALL be 0 when the offline queue is off.

#### Scenario: Default server without queue or push
- **WHEN** a client requests the configuration of a server with the queue and push switched off
- **THEN** the response has `queue` 0 and `vapid` `""`, along with the limits and session settings in force

#### Scenario: Page older than the server
- **WHEN** the `build` in the configuration differs from the build of the running page
- **THEN** the client tells the user to reload, and the server keeps accepting the client

### Requirement: Configuration is same-origin only
The server SHALL refuse `GET /api/config` with status 403 when an `Origin` header is present and its host differs from
`Host`, or when `Sec-Fetch-Site` is present and is neither `same-origin` nor `none`.

#### Scenario: Another web site asks
- **WHEN** the request carries a foreign `Origin` or `Sec-Fetch-Site: cross-site`
- **THEN** the response is 403

#### Scenario: A client without browser headers
- **WHEN** the request carries neither header
- **THEN** the server returns the configuration, including any TURN credentials

### Requirement: ICE server list
`iceServers` SHALL hold the servers the operator configured. For a TURN server with a shared secret, each response SHALL
carry new credentials valid for 24 hours: a username `<expiry in Unix seconds>:<random>` and, as the credential, the
base64 HMAC-SHA1 of that username under the secret.

#### Scenario: Expiring TURN credentials
- **WHEN** a client requests the configuration of a server set up with a TURN shared secret
- **THEN** the TURN entry has a username that expires 24 hours later and the matching HMAC credential

### Requirement: WebSocket origin check
The server SHALL close a connection to `/ws` or `/ws/room/{id}` with code 1008 when an `Origin` header is present and its
host differs from `Host`. A connection without an `Origin` header SHALL be accepted.

#### Scenario: Foreign origin
- **WHEN** a WebSocket connects with `Origin` `https://elsewhere.example`, `null` or `file://`
- **THEN** the connection is closed with code 1008

### Requirement: Message framing
Every message in either direction SHALL be one JSON object in one text frame, told apart by its `type`. After the
connection is established the server SHALL ignore text that is not a JSON object and types it does not know.

#### Scenario: Unreadable message
- **WHEN** an authenticated client sends text that is not JSON
- **THEN** the server ignores it and the connection stays open

### Requirement: Connection limits
The server SHALL close a connection that sends more than 600 messages within a 10-second window, with code 1008, and SHALL
close a connection that sends a frame larger than 262144 bytes.

#### Scenario: Flooding
- **WHEN** a client sends a 601st message within one window
- **THEN** the server closes the connection with code 1008
