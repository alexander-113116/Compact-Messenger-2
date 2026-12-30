"""Proving who a client is, and what is kept about each connection."""
import base64
import hashlib
import ipaddress
import time

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature


def b64u_decode(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def verify_auth(msg, nonce):
    """Return the account id if `msg` proves possession of the private key for its public key, else None."""
    try:
        raw, sig = b64u_decode(msg["pub"]), b64u_decode(msg["sig"])
        if len(raw) != 65 or raw[0] != 4 or len(sig) != 64:
            return None
        key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)
        der = encode_dss_signature(int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big"))
        key.verify(der, b"pm-auth-v1|" + nonce.encode(), ec.ECDSA(hashes.SHA256()))
        return hashlib.sha256(raw).hexdigest()[:32]
    except (KeyError, TypeError, ValueError, InvalidSignature):
        return None


SESSION_STR = {"name": 40, "vis": 8, "build": 24, "dev": 32}


SESSION_INT = ("contacts", "messages", "tzo", "clock", "idle", "pushsubs")


SESSION_BOOL = ("pwa", "push", "share")


DEVICE_KEYS = ("browser", "os", "screen", "window", "lang", "tz", "cpu", "net")


def clean_info(raw):
    """What a client may tell the other sessions of its own account about itself: a fixed set of short fields, nothing else."""
    out = {}
    if not isinstance(raw, dict):
        return out
    for k, n in SESSION_STR.items():
        if isinstance(raw.get(k), str):
            out[k] = raw[k][:n]
    for k in SESSION_INT:
        v = raw.get(k)
        if isinstance(v, int) and not isinstance(v, bool) and abs(v) < 10 ** 14:
            out[k] = v
    for k in SESSION_BOOL:
        if isinstance(raw.get(k), bool):
            out[k] = raw[k]
    dev = raw.get("device")
    if isinstance(dev, dict):
        out["device"] = {k: dev[k][:80] for k in DEVICE_KEYS if isinstance(dev.get(k), str)}
    return out


def peer_address(ws, trust_proxy):
    """(ip, port) of the client as this server sees it. Behind a reverse proxy only the proxy is visible unless --trust-proxy is set."""
    ip = ws.client.host if ws.client else ""
    port = ws.client.port if ws.client else 0
    if trust_proxy:
        fwd = (ws.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        try:
            ip, port = str(ipaddress.ip_address(fwd)), 0
        except ValueError:
            pass
    return ip, port


class Flood:
    """Cheap per-connection rate limit: more than `limit` messages in `window` seconds drops the connection."""
    def __init__(self, limit=600, window=10.0):
        self.limit, self.window, self.n, self.t0 = limit, window, 0, time.monotonic()

    def hit(self):
        now = time.monotonic()
        if now - self.t0 > self.window:
            self.n, self.t0 = 0, now
        self.n += 1
        return self.n <= self.limit
