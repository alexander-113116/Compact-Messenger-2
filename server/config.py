"""Limits, timeouts and version numbers."""
import re


VERSION = "1"
BUILD = "2027-01-02.1"   # shown in the page, the logs and the handshake: a mismatch means an old page is still open somewhere
MAX_PEERS = 6              # meeting rooms are a full mesh: every guest sends media to every other guest
MAX_ROOMS = 200            # rooms alive at once
MAX_ROOMS_PER_USER = 10
EMPTY_ROOM_TTL = 600       # seconds a never-joined room survives
USED_ROOM_GRACE = 60       # a room that had people closes this many seconds after the last one leaves
MAX_BLOB = 16384           # largest opaque offline-queue item the server accepts
MAX_QUEUED_TOTAL = 20000   # all queued items together, so a flood cannot exhaust RAM
QUEUE_TTL = 7 * 24 * 3600  # undelivered items are dropped after a week
MAX_PUSH_SUBS = 5000       # push endpoints held in RAM
WAKE_GAP = 20              # at most one wake-up push per sender->recipient pair in this many seconds
# Only the push services browsers really use may be contacted (stops the server being used to call arbitrary URLs)
PUSH_HOSTS = ("googleapis.com", "mozilla.com", "mozaws.net", "push.apple.com", "notify.windows.com")
MAX_WATCH = 500            # contacts one client may ask presence for
MAX_SESSIONS = 5           # default: how many clients may be online with the same account at once (1 = a new one replaces the old one)
MAIN_GAP = 3               # seconds between two changes of which session is the main one (stops two clients fighting over it)
TURN_CRED_TTL = 24 * 3600
ID_RE = re.compile(r"[0-9a-f]{32}")
ROOM_RE = re.compile(r"[A-Za-z0-9_-]{16,64}")
