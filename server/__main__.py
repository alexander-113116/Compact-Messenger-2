#!/usr/bin/env python3
"""Private Messenger: decentralised, zero-storage P2P messenger (rendezvous server + embedded web client).

The server is deliberately tiny. It only
  * serves the web client (a PWA) to browsers,
  * lets key-holders announce "I'm online" and relays WebRTC connection setup between them,
  * creates guest meeting rooms and relays connection setup inside them,
  * optionally tells browsers about a STUN/TURN server (TURN itself is run separately, e.g. coturn).
It stores no messages, contacts, files, history or logs. Online status and rooms live in RAM only.

One account can be online in several clients at once (--max-sessions). They all stay connected and are told about each other,
with whatever the server and each client can say about the others, so the owner can tell a second device from a stolen key.
One of them (the "main" session) carries contact traffic; any of them can take over, and any two can run Sync-up, which merges
contacts and message history directly between the two browsers (the server only relays the connection set-up).

Everything the user owns (keys, contacts, history, settings) lives in the browser, encrypted with a
passphrase-derived key. Calls are meeting rooms: two contacts who want to talk open a room.

    pip install fastapi 'uvicorn[standard]' cryptography
    python3 messenger.py -p 8443                      # self-signed TLS, fine for LAN/testing
    python3 messenger.py -p 8080 --no-tls             # behind a reverse proxy that terminates TLS
    python3 messenger.py --cert c.pem --key k.pem     # your own certificate (re-read when the file changes or on SIGHUP)

Push notifications and the installable app need a certificate browsers trust. A bare IP works: see deploy/letsencrypt-ip.sh
(Let's Encrypt issues 6-day certificates for IP addresses; the server picks up each renewal without a restart).

TURN relay for peers behind strict NATs (run coturn yourself):
    --turn-rest 'turn:host:3478,SHARED_SECRET'   per-user expiring credentials (coturn use-auth-secret)
    --turn      'turn:host:3478,user,password'   static credentials
"""
import argparse
import asyncio
import ipaddress
import os
import platform
import shutil
import signal
import sys
import tempfile
import time

import uvicorn

from .app import build_app
from .config import BUILD, MAX_SESSIONS
from .ops import SHUTDOWN, STARTED, check_previous_run, human, install_crash_hooks, lg, proc_stats, redact_args, setup_logging, write_state
from .push import Push
from .tls import CertReloader, detect_ip, make_cert, private_tempdir


def main():
    ap = argparse.ArgumentParser(description="Private Messenger: zero-storage rendezvous server and web client")
    ap.add_argument("-p", "--port", type=int, default=8443, help="port to bind (default 8443)")
    ap.add_argument("--host", default="0.0.0.0", help="bind address (default 0.0.0.0)")
    ap.add_argument("-v", "--verbose", action="count", default=0, help="-v: log connection, presence, signalling and message-delivery events; -vv: also every ICE candidate relay (never message content, never IP addresses)")
    ap.add_argument("--no-tls", action="store_true", help="serve plain HTTP (only behind a reverse proxy that terminates TLS)")
    ap.add_argument("--cert", default="", help="TLS certificate (PEM); with --key, replaces the self-signed one")
    ap.add_argument("--key", default="", help="TLS private key (PEM)")
    ap.add_argument("--queue", type=int, default=0, help="offline queue: newest N encrypted messages kept in RAM per offline account until delivered (default 0 = off)")
    ap.add_argument("--log-file", default="", help="also write the log to this file (rotating, 5 MB x 5). Content and IP addresses are never logged")
    ap.add_argument("--stats-interval", type=int, default=300, help="seconds between STATS lines with online users, queues, memory, open files and event-loop lag (0 = off, default 300)")
    ap.add_argument("--state-file", default="", help="where to remember whether this run ended cleanly, to diagnose unexpected stops (default: in the temp directory)")
    ap.add_argument("--no-push", action="store_true", help="disable Web Push wake-ups for closed apps")
    ap.add_argument("--vapid-key", default="", help="file holding the push signing key (created if missing); without it a new key is made at every start and clients re-subscribe")
    ap.add_argument("--push-contact", default="mailto:admin@example.com", help="contact URI sent to push services (mailto: or https:)")
    ap.add_argument("--turn", default="", help="static TURN server as 'url,username,credential'")
    ap.add_argument("--turn-rest", default="", help="coturn use-auth-secret server as 'url,shared_secret' (per-user expiring credentials)")
    ap.add_argument("--max-sessions", type=int, default=MAX_SESSIONS, help=f"how many clients may be online with the same account at once (default {MAX_SESSIONS}). 1 restores the old behaviour: a new connection replaces the older one, which shows 'signed in elsewhere'")
    ap.add_argument("--main-session", choices=("newest", "oldest"), default="newest", help="which session of a multi-session account carries contact traffic: the newest one to connect (default; like the old 'last one wins') or the oldest (a newcomer stays passive until its user takes over)")
    ap.add_argument("--no-sync", action="store_true", help="refuse to relay the set-up of Sync-up (contacts/history exchange between a user's own sessions). The sessions still see each other")
    ap.add_argument("--no-session-ip", action="store_true", help="do not tell a user's sessions the network address the server sees for each other")
    ap.add_argument("--trust-proxy", action="store_true", help="behind a reverse proxy: take the client address from X-Forwarded-For (only enable when the proxy sets it, or clients can claim any address)")
    args = ap.parse_args()

    if not 1 <= args.port <= 65535:
        ap.error("port must be 1-65535")
    if not 1 <= args.max_sessions <= 20:
        ap.error("--max-sessions must be 1-20")
    if not 0 <= args.queue <= 1000:
        ap.error("--queue must be 0-1000")
    if bool(args.cert) != bool(args.key):
        ap.error("--cert and --key must be given together")
    ice = [{"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]}]
    if args.turn:
        parts = args.turn.split(",", 2)
        if len(parts) != 3 or not all(parts):
            ap.error("--turn expects 'url,username,credential'")
        ice.append({"urls": parts[0], "username": parts[1], "credential": parts[2]})
    turn_rest = None
    if args.turn_rest:
        parts = args.turn_rest.split(",", 1)
        if len(parts) != 2 or not all(parts):
            ap.error("--turn-rest expects 'url,shared_secret'")
        turn_rest = (parts[0], parts[1])

    tls = not args.no_tls
    shown = detect_ip() if args.host in ("0.0.0.0", "::", "") else args.host
    url = f"{'https' if tls else 'http'}://{'[' + shown + ']' if ':' in shown else shown}:{args.port}/"
    push = None if args.no_push else Push(args.vapid_key, args.push_contact)

    setup_logging(args.log_file, args.verbose > 1)
    install_crash_hooks(args.log_file)
    state_path = args.state_file or os.path.join(tempfile.gettempdir(), f"pm-server-{args.port}.state")
    lg.info(f"=== STARTING Private Messenger server, build {BUILD}, pid {os.getpid()}, parent pid {os.getppid()} ===")
    lg.info(f"python {platform.python_version()} on {platform.platform()}; uvicorn {uvicorn.__version__}; args: {redact_args(sys.argv[1:])}")
    try:
        import resource
        lg.info(f"open-file limit {resource.getrlimit(resource.RLIMIT_NOFILE)}; user id {os.getuid()}; working dir {os.getcwd()}")
    except Exception:
        pass
    try:
        with open("/proc/uptime") as f:
            lg.info(f"machine uptime {human(float(f.read().split()[0]))}")
    except OSError:
        pass
    if os.environ.get("INVOCATION_ID") or os.environ.get("JOURNAL_STREAM"):
        lg.info("running under systemd (a service manager can stop or restart it: look for 'Stopping'/'Main process exited' in journalctl)")
    elif sys.stdin.isatty():
        lg.warning("started from an interactive terminal: closing that terminal or ssh session would normally kill the server (SIGHUP). "
                   "This server ignores SIGHUP and logs it, but a service (systemd) or tmux/screen is the dependable way to run it")
    lg.info(f"state file {state_path}; log file {args.log_file or '(none: stdout only)'}; stats every {args.stats_interval}s")
    check_previous_run(state_path)
    write_state(state_path, pid=os.getpid(), started=STARTED, heartbeat=time.time(), clean=False, proc=proc_stats())
    sess_cfg = {"max": args.max_sessions, "main": args.main_session, "sync": not args.no_sync, "share_ip": not args.no_session_ip, "trust_proxy": args.trust_proxy}
    lg.info(f"sessions: up to {args.max_sessions} per account, main session = {args.main_session}, sync-up {'on' if sess_cfg['sync'] else 'OFF'}, session addresses {'shared with the owner only' if sess_cfg['share_ip'] else 'hidden'}")
    app = build_app(ice, turn_rest, args.verbose, tls, args.queue, push, ops={"stats_interval": args.stats_interval, "state_path": state_path}, sessions=sess_cfg)
    kwargs = dict(host=args.host, port=args.port, log_level="info" if args.verbose > 1 else "warning", log_config=None, access_log=False,
                  ws_max_size=262144, server_header=False, date_header=False)
    tmp = None
    try:
        if tls and args.cert:
            kwargs.update(ssl_certfile=args.cert, ssl_keyfile=args.key)
        elif tls:
            ips, dns = {"127.0.0.1", "::1"}, {"localhost"}
            for h in (shown, args.host):
                try:
                    ips.add(str(ipaddress.ip_address(h)))
                except ValueError:
                    if h:
                        dns.add(h)
            ips.discard("0.0.0.0")
            tmp = private_tempdir()
            cert, key = make_cert(tmp, sorted(ips), sorted(dns))
            kwargs.update(ssl_certfile=cert, ssl_keyfile=key)
        config = uvicorn.Config(app, **kwargs)
        config.load()  # reads the certificate into memory
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)  # nothing TLS-related stays on disk

    class Server(uvicorn.Server):
        async def startup(self, sockets=None):
            await super().startup(sockets)
            if self.started:
                lg.info(f"Private Messenger online: {url}")
                if reloader:
                    lg.info(f"TLS: {reloader.describe()}; re-read automatically when the files change, or on SIGHUP")
                    self.cert_task = asyncio.get_running_loop().create_task(reloader.watch())

        def handle_exit(self, sig, frame):
            name = signal.Signals(sig).name
            who = {"SIGTERM": "asked to stop by the system or an operator (kill, systemctl stop/restart, a deploy script, container stop)",
                   "SIGINT": "Ctrl-C in the terminal"}.get(name, "see the signal name")
            SHUTDOWN["reason"] = f"signal {name}"
            lg.warning(f"received {name}: {who}. Shutting down. {app.pm_snapshot()}")
            super().handle_exit(sig, frame)

    reloader = CertReloader(config.ssl, args.cert, args.key) if tls and args.cert and getattr(config, "ssl", None) else None
    if hasattr(signal, "SIGHUP"):
        if reloader:  # SIGHUP = "renewed certificate, please re-read it" (certbot deploy hook); an ssh hang-up is harmless either way
            signal.signal(signal.SIGHUP, lambda *_: reloader.reload("SIGHUP"))
        else:
            signal.signal(signal.SIGHUP, lambda *_: lg.warning("received SIGHUP (ssh session or terminal closed?): ignored, the server keeps running"))
    if hasattr(signal, "SIGUSR1"):
        signal.signal(signal.SIGUSR1, lambda *_: lg.info("on-demand " + app.pm_snapshot()))  # kill -USR1 <pid>

    try:
        Server(config).run()
    except SystemExit as e:
        SHUTDOWN["reason"] = f"exit status {e.code}"
        lg.error(f"the server exited with status {e.code}: usually a start-up failure (port already in use, unreadable certificate); see the messages above")
        write_state(state_path, pid=os.getpid(), started=STARTED, stopped=time.time(), clean=False, reason=SHUTDOWN["reason"], proc=proc_stats())
        raise
    except BaseException as e:
        SHUTDOWN["reason"] = f"CRASH: {type(e).__name__}"
        lg.critical("THE SERVER CRASHED with an exception (traceback below). " + app.pm_snapshot(), exc_info=True)
        write_state(state_path, pid=os.getpid(), started=STARTED, heartbeat=time.time(), clean=False, crashed=repr(e), proc=proc_stats())
        raise
    SHUTDOWN["reason"] = SHUTDOWN["reason"] or "the server loop ended"
    write_state(state_path, pid=os.getpid(), started=STARTED, stopped=time.time(), clean=True, reason=SHUTDOWN["reason"], proc=proc_stats())
    lg.info(f"server stopped CLEANLY ({SHUTDOWN['reason']}) after {human(time.time() - STARTED)}")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
