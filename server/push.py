"""Web Push wake-ups."""
import base64
import json
import os
import time
import urllib.request
from urllib.parse import urlparse

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from .config import PUSH_HOSTS


class Push:
    """Web Push without a payload: the push service only learns 'something happened' and the service worker shows a
    generic notification. No message text, sender or any content passes through the push service."""
    def __init__(self, key_file="", contact="mailto:admin@example.com"):
        self.key = None
        if key_file and os.path.exists(key_file):
            with open(key_file, "rb") as f:
                self.key = serialization.load_pem_private_key(f.read(), None)
        if self.key is None:
            self.key = ec.generate_private_key(ec.SECP256R1())
            if key_file:
                fd = os.open(key_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "wb") as f:
                    f.write(self.key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        raw = self.key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        self.pub = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
        self.contact = contact

    def jwt(self, endpoint):
        u = urlparse(endpoint)
        enc = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
        head = enc(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
        body = enc(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600, "sub": self.contact}, separators=(",", ":")).encode())
        r, s = decode_dss_signature(self.key.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
        return f"{head}.{body}.{enc(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"

    def post(self, endpoint):
        """Blocking; run in a thread. Returns the HTTP status (0 on network failure)."""
        req = urllib.request.Request(endpoint, data=b"", method="POST", headers={
            "Authorization": f"vapid t={self.jwt(endpoint)}, k={self.pub}", "TTL": "3600", "Urgency": "high", "Topic": "pm-wake"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code
        except Exception:
            return 0


def push_endpoint_ok(url):
    try:
        u = urlparse(url)
    except ValueError:
        return False
    h = (u.hostname or "").lower()
    if u.scheme != "https" or len(url) > 700 or u.username or u.password:
        return False
    if (h == "google.com" or h.endswith(".google.com")) and u.path.startswith("/fcm/"):
        return True  # Chrome's newer push endpoints (e.g. https://jmt17.google.com/fcm/send/...)
    return any(h == d or h.endswith("." + d) for d in PUSH_HOSTS)
