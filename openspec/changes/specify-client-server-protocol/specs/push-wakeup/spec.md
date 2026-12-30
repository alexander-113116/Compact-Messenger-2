# Spec Delta

## Purpose

How a closed app is woken by Web Push when a contact wants to reach it, without the push carrying any content.
FCM and APNs are not covered.

## ADDED Requirements

### Requirement: Registering a push endpoint
On `push-sub` from a main session the server SHALL keep the endpoint in memory, one per account, only if push is on, it is
an `https` URL of at most 700 characters without user info on an allowed push service, and fewer than 5000 accounts are
registered (or this one already is). It SHALL send no answer.

#### Scenario: Endpoint on an unknown host
- **WHEN** a client registers an endpoint outside the allowed push services
- **THEN** the server does not keep it

### Requirement: Allowed push services
The allowed hosts SHALL be `googleapis.com`, `mozilla.com`, `mozaws.net`, `push.apple.com`, `notify.windows.com` and
their subdomains, and `google.com` and its subdomains for paths starting `/fcm/`.

#### Scenario: Chrome endpoint on google.com
- **WHEN** the endpoint is `https://jmt17.google.com/fcm/send/x`
- **THEN** the server accepts it

### Requirement: Lifetime of a registration
The server SHALL forget a registration on `push-unsub`, when the account's main session changes while it is connected, and
when the push service answers 404 or 410. It SHALL keep it while the account is offline.

#### Scenario: New main device
- **WHEN** another session becomes main
- **THEN** the old endpoint is dropped until the new main session registers its own

### Requirement: Waking a contact
On `wake` from a main session the server SHALL push to `to` only if it has a registration and no connected session, at
most once per 20 seconds for each sender-recipient pair and once per 5 seconds for each recipient. It SHALL send no answer.

#### Scenario: Offline contact
- **WHEN** a client sends `wake` for a registered, offline account
- **THEN** the server posts one push to its endpoint

#### Scenario: Online contact
- **WHEN** the account has a connected session
- **THEN** nothing is pushed

### Requirement: Pushes carry no content
A wake-up push SHALL have an empty body and SHALL NOT identify the sender. The client SHALL show a generic notification,
or none while the app is visible.

#### Scenario: Wake-up of a closed app
- **WHEN** the push arrives and no window of the app is visible
- **THEN** the device shows a notification without a sender name or message text

### Requirement: Testing delivery
On `push-test` from a main session the server SHALL push to that account's own endpoint, even though it is online, and
answer `push-result` with a human-readable `result` saying what happened. Clients SHALL treat the text as display only.

#### Scenario: Nothing registered
- **WHEN** an account without a registration sends `push-test`
- **THEN** `result` says the server has no push address for the device
