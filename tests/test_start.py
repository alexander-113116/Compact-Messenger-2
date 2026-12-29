"""The documented launch command still starts a real server."""
import socket
import ssl
import subprocess
import sys
import time
import urllib.request

import pytest

from conftest import ROOT
from server.tls import make_cert


@pytest.mark.parametrize("command", [["messenger.py"], ["-m", "server"]])
def test_command_line_starts(tmp_path, command):
    serves(tmp_path, command, ["--no-tls"], "http")


def test_starts_with_own_certificate(tmp_path):
    cert, key = make_cert(str(tmp_path), ["127.0.0.1"], [])
    serves(tmp_path, ["messenger.py"], ["--cert", cert, "--key", key], "https", ssl.create_default_context(cafile=cert))


def serves(tmp_path, command, options, scheme, context=None):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    log = tmp_path / "server.log"
    with log.open("w") as out:
        proc = subprocess.Popen([sys.executable, "-B", *command, "-p", str(port), "--host", "127.0.0.1", *options,
                                 "--state-file", str(tmp_path / "state")], stdout=out, stderr=out, cwd=ROOT)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(f"{scheme}://127.0.0.1:{port}/", timeout=1, context=context) as r:
                    assert r.status == 200
                    return
            except OSError:
                assert proc.poll() is None, log.read_text()
                time.sleep(0.1)
        raise AssertionError(log.read_text())
    finally:
        proc.terminate()
        proc.wait(10)
