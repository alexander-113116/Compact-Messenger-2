# Design

## Context

See `proposal.md` for motivation. The behaviour is described today in three places: `server/` (authoritative),
`protocol/README.md` (a summary) and `protocol/messages.schema.json` (shapes, checked against every WebSocket message in
the tests). The specs were written by reading the code, not by running it, and many scenarios have no test.

## Goals / Non-Goals

**Goals:**

- One home for each fact: behaviour in the specs, message shapes in the schema.
- Back server scenarios with tests where that needs no change to `server/`.
- Keep the specs from drifting after this change.

**Non-Goals:**

- Fixing the quirks the specs record.
- Protocol versioning or compatibility rules. No native app is released, and shells load the server's own page.
- A JavaScript test setup for the scenarios that describe client behaviour.

## Decisions

### Specs describe behaviour, the schema describes shapes

Specs name message types and fields only where the behaviour needs them. Copying shapes into the specs was rejected,
because they would diverge from the schema, which is the copy the tests enforce. Replacing the schema was rejected too:
it is what `tests/conftest.py` validates against.

### `protocol/README.md` becomes an index

It keeps the list of documents and gains one link per capability. Its Identity, HTTP, WebSocket and signalling sections
are removed, as the specs cover them. The links point to `openspec/specs/`, which is empty until the change is archived,
so the README is edited right after archiving, as a follow-up listed in `tasks.md`. Syncing the specs early was rejected,
because later corrections would need syncing again. Linking into the change folder was rejected, because archiving moves it.

### Rules in `AGENTS.md` keep the specs current

Two lines under the `protocol/` rules: a change to client-server behaviour updates the matching spec, and a code/spec
mismatch is raised rather than resolved in the code's favour. Without the first, the existing rules only ask for the
schema to be updated. Without the second, "the code wins" would let a regression rewrite a spec.

The process depends on the risk: an OpenSpec change for new messages, permission or security changes and breaking
changes, a direct spec edit otherwise. Requiring an OpenSpec change every time was rejected as too heavy for small
changes. Always editing directly was rejected because risky changes would get no proposal to review.

### Tests record the specs' scenarios as current behaviour

Extend `tests/test_ws.py` and `tests/test_http.py` for server scenarios that have no test. Where a limit is too large to
reach in a test (rooms, queue total), shorten it through a fixture in `tests/conftest.py`, the only place that knows where
server code lives. These specs record existing behaviour, so a test that disagrees with one is reported to the user and
the spec is corrected, not the server.

Making timeouts configurable in `server/` was rejected: this change does not touch the server.

### Quirks are recorded, not fixed

The specs state what the code does, including presence without consent and the newcomer becoming main when the session
limit removes the main session under `oldest`. A later change can alter either with a modified requirement.

## Risks / Trade-offs

- [A spec turns an accident into a promise] → The known quirks are listed above for review before archiving.
- [Client behaviour scenarios stay untested] → They are checked by reading `web/app.js`; no test will catch a regression.
- [Timeout and expiry tests depend on real time] → A fixture in `tests/conftest.py` moves the server's clock and runs
  its own waits 100 times faster, so the tests check the real values without long sleeps.
- [The frame size limit is set by the command-line start-up, not the app] → The in-process test client cannot exercise it,
  so it stays untested.
- [The `offline` queue refusal needs a send that fails mid-way] → Left untested.
