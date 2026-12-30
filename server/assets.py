"""The web client from web/, assembled into the single page the server sends."""
import base64
import hashlib
import pathlib
import re
import struct
import zlib

from .config import BUILD


WEB = pathlib.Path(__file__).resolve().parent.parent / "web"


def _web(name):
    return (WEB / name).read_text(encoding="utf-8")


def _page():
    """index.html with its stylesheet and scripts inlined, so the CSP can allow exactly these blocks by hash."""
    html = _web("index.html")
    for tag, inline in (('<link rel="stylesheet" href="style.css">', "<style>" + _web("style.css") + "</style>"),
                        ('<script src="qr.js"></script>\n', ""),
                        ('<script src="app.js"></script>', "<script>" + _web("app.js") + "</script>")):
        if tag not in html:
            raise RuntimeError(f"web/index.html no longer contains {tag!r}")
        html = html.replace(tag, inline)
    return html.replace("__BUILD__", BUILD).replace("/*__QR__*/", _web("qr.js"))


def _csp_hash(text):
    return "'sha256-%s'" % base64.b64encode(hashlib.sha256(text.encode("utf-8")).digest()).decode()


# The page is served with a CSP that only allows these exact inline blocks, so injected script cannot run.
PAGE = _page()
STYLE_HASH = _csp_hash(re.search(r"<style>(.*?)</style>", PAGE, re.S).group(1))
SCRIPT_HASH = _csp_hash(re.search(r"<script>(.*?)</script>", PAGE, re.S).group(1))

SERVICE_WORKER = _web("sw.js")
MANIFEST = _web("manifest.webmanifest")
ICON_SVG = _web("icon.svg")


_png_cache = {}


def icon_png(size):
    """A plain PNG icon (needed by some browsers for installability), drawn without any imaging library."""
    if size not in _png_cache:
        c, r = size / 2, size * 0.34
        bg, fg = bytes((15, 17, 21, 255)), bytes((45, 212, 191, 255))
        rows = []
        for y in range(size):
            row = bytearray([0])
            for x in range(size):
                row += fg if (x + .5 - c) ** 2 + (y + .5 - c) ** 2 <= r * r else bg
            rows.append(bytes(row))

        def chunk(tag, data):
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        _png_cache[size] = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
                            + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))
    return _png_cache[size]
