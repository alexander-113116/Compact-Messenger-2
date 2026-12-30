"""Self-signed certificates and live certificate reload."""
import asyncio
import datetime
import ipaddress
import os
import socket
import tempfile

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from .ops import human, lg


def detect_ip():
    """Outbound interface address; connecting a UDP socket sends no packets."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def private_tempdir():
    shm = "/dev/shm"
    return tempfile.mkdtemp(prefix="pm-", dir=shm if os.path.isdir(shm) and os.access(shm, os.W_OK) else None)


def make_cert(directory, ips, dns):
    """Self-signed EC P-256 certificate, written into `directory`."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "private-messenger")])
    now = datetime.datetime.now(datetime.timezone.utc)
    names = [x509.DNSName(d) for d in dns] + [x509.IPAddress(ipaddress.ip_address(i)) for i in ips]
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=90))
            .add_extension(x509.SubjectAlternativeName(names), critical=False)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .sign(key, hashes.SHA256()))
    cert_path, key_path = os.path.join(directory, "cert.pem"), os.path.join(directory, "key.pem")
    with open(cert_path, "wb") as f:
        f.write(cert.public_bytes(serialization.Encoding.PEM))
    fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    return cert_path, key_path


def cert_expiry(path):
    """notAfter of the first certificate in a PEM file, as an aware datetime (None if unreadable)."""
    try:
        with open(path, "rb") as f:
            c = x509.load_pem_x509_certificate(f.read())
        return c.not_valid_after_utc if hasattr(c, "not_valid_after_utc") else c.not_valid_after.replace(tzinfo=datetime.timezone.utc)
    except Exception:
        return None


class CertReloader:
    """Re-reads --cert/--key into the live SSL context so a renewed certificate (Let's Encrypt IP certificates last
    about 6 days) applies to new connections without restarting the server or dropping open WebSockets."""
    def __init__(self, ssl_context, cert, key):
        self.ctx, self.cert, self.key = ssl_context, cert, key
        self.stamp = self._stamp()  # reads self.cert and self.key, so they must be set first

    def _stamp(self):
        try:
            return (os.stat(self.cert).st_mtime_ns, os.stat(self.key).st_mtime_ns)
        except OSError:
            return None

    def describe(self):
        end = cert_expiry(self.cert)
        if not end:
            return "certificate expiry unknown"
        left = end - datetime.datetime.now(datetime.timezone.utc)
        return f"certificate valid until {end:%Y-%m-%d %H:%M UTC} ({human(max(0, left.total_seconds()))} left)"

    def reload(self, why):
        try:
            self.ctx.load_cert_chain(self.cert, self.key)
            self.stamp = self._stamp()
            lg.info(f"TLS certificate reloaded ({why}); {self.describe()}")
            return True
        except Exception as e:
            lg.error(f"TLS certificate reload FAILED ({why}), still serving the previous one: {type(e).__name__}: {e}")
            return False

    async def watch(self, every=300):
        warned = False
        while True:
            await asyncio.sleep(every)
            if self._stamp() != self.stamp:
                self.reload("files changed")
            end = cert_expiry(self.cert)
            soon = end is not None and (end - datetime.datetime.now(datetime.timezone.utc)).total_seconds() < 86400
            if soon and not warned:
                lg.warning(f"TLS certificate expires in under a day: is the renewal job running? {self.describe()}")
            warned = soon
