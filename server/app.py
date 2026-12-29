"""HTTP routes and the two WebSocket endpoints."""
import asyncio
import base64
import collections
import contextlib
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from urllib.parse import urlparse

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, Response

from .assets import ICON_SVG, MANIFEST, PAGE, SCRIPT_HASH, SERVICE_WORKER, STYLE_HASH, icon_png
from .config import BUILD, EMPTY_ROOM_TTL, ID_RE, MAIN_GAP, MAX_BLOB, MAX_PEERS, MAX_PUSH_SUBS, MAX_QUEUED_TOTAL, MAX_ROOMS, MAX_ROOMS_PER_USER, MAX_SESSIONS, MAX_WATCH, QUEUE_TTL, ROOM_RE, TURN_CRED_TTL, USED_ROOM_GRACE, VERSION, WAKE_GAP
from .ops import SHUTDOWN, STARTED, close_reason, fmt_proc, human, lg, proc_stats, write_state
from .push import push_endpoint_ok
from .sessions import Flood, clean_info, peer_address, verify_auth


def build_app(ice_servers, turn_rest, verbose, tls, queue_max=0, push=None, ops=None, sessions=None):
    cfg = {"max": MAX_SESSIONS, "main": "newest", "sync": True, "share_ip": True, "trust_proxy": False, **(sessions or {})}
    users = {}     # account id -> {session id: WebSocket}: every live session of the account, oldest first     (online presence; RAM only)
    mains = {}     # account id -> id of its MAIN session: the one that carries contact traffic (signalling, relay, queue, push)
    main_at = {}   # account id -> monotonic time of the last change of the main session
    meta = {}      # WebSocket -> what the server knows about that session (id, start time, declared info, address, user agent)
    watchers = {}  # account id -> set of WebSockets that asked to be told when it goes on/offline
    watching = {}  # WebSocket -> set of account ids it watches
    rooms = {}     # room id -> {"peers": {pid: WebSocket}, "empty_since": monotonic or None, "owner": account id, "host": key, "used": bool}
    queues = {}    # recipient id -> {sender id -> [(message id, opaque encrypted blob, queued-at)]}: one queue per pair, RAM only,
                   # only if queue_max > 0; removed once delivered. When a pair's queue is full, NEW items are refused (earliest are kept).
    qtotal = [0]
    subs = {}      # account id -> web push endpoint (RAM only; lets a closed app be woken up)
    wake_last = {}  # (sender, recipient) -> monotonic time of the last wake-up

    S = collections.Counter()   # event counters since start (shown in the periodic STATS line)
    mon = {"lag": 0.0, "queue_hi": 0, "online_hi": 0}

    def log(msg, lvl=1):  # -v: connection, presence, signalling, queue and delivery events; -vv: also every ICE candidate
        if verbose >= lvl:
            lg.info(msg)

    def queue_pairs():
        return [(f, t, len(l)) for t, d in queues.items() for f, l in d.items()]

    def snapshot():
        pairs = sorted(queue_pairs(), key=lambda x: -x[2])
        qs = ", ".join(f"{f[:6]}->{t[:6]}:{n}" for f, t, n in pairs[:10]) + (" ..." if len(pairs) > 10 else "")
        keys = ("connects", "disconnects", "auth_fail", "queue_accepted", "queue_relayed_online", "queue_delivered_on_login", "queue_expired", "qack_relayed",
                "wakes_pushed", "push_failed", "signals", "undeliverable", "rooms_created", "errors", "flood_disconnects",
                "sessions_extra", "sessions_evicted", "main_changes", "sync_signals", "secondary_refused")
        tot = " ".join(f"{k}={S[k]}" for k in keys if S[k])
        pr = proc_stats()
        try:
            tasks = len(asyncio.all_tasks())
        except RuntimeError:
            tasks = "?"
        return (f"STATS up={human(time.time() - STARTED)} online={len(users)} accounts / {sum(len(g) for g in users.values())} sessions (peak {mon['online_hi']}) rooms={len(rooms)} "
                f"queued={qtotal[0]} in {len(pairs)} pair(s) [{qs}] (peak {mon['queue_hi']}) push_subs={len(subs)} | totals: {tot or 'none yet'} | "
                f"{fmt_proc(pr)} tasks={tasks} loop_lag_max={mon['lag']:.2f}s")

    def same_origin(headers):
        origin = headers.get("origin")
        return not origin or urlparse(origin).netloc == headers.get("host")

    def security_headers(host):
        connect = "'self'"
        if host and re.fullmatch(r"[A-Za-z0-9.\-]+(:\d+)?|\[[0-9a-fA-F:]+\](:\d+)?", host):
            connect += f" {'wss' if tls else 'ws'}://{host}"
        csp = "; ".join([
            "default-src 'none'", f"script-src {SCRIPT_HASH}", f"style-src {STYLE_HASH}", f"connect-src {connect}",
            "img-src 'self' data: blob:", "media-src 'self' blob:", "manifest-src 'self'", "worker-src 'self'",
            "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"])
        return {
            "Content-Security-Policy": csp,
            "Cross-Origin-Opener-Policy": "same-origin",
            "Cross-Origin-Resource-Policy": "same-origin",
            "X-Frame-Options": "DENY",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "Permissions-Policy": "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()",
        }

    def ice_config():
        ice = list(ice_servers)
        if turn_rest:
            url, secret = turn_rest
            user = f"{int(time.time()) + TURN_CRED_TTL}:{secrets.token_hex(4)}"
            cred = base64.b64encode(hmac.new(secret.encode(), user.encode(), hashlib.sha1).digest()).decode()
            ice.append({"urls": url, "username": user, "credential": cred})
        return {"iceServers": ice, "maxPeers": MAX_PEERS, "queue": queue_max, "vapid": push.pub if push else "", "version": VERSION, "build": BUILD,
                "maxSessions": cfg["max"], "mainSession": cfg["main"], "sync": cfg["sync"], "sessionIp": cfg["share_ip"]}

    async def send(ws, payload):
        try:
            await ws.send_text(json.dumps(payload))
            return True
        except Exception:
            return False

    async def announce(uid, online):
        for w in list(watchers.get(uid, ())):
            await send(w, {"type": "presence", "id": uid, "online": online})

    def route(uid):
        """The socket that handles contact traffic for an account: its main session."""
        group = users.get(uid)
        if not group:
            return None
        return group.get(mains.get(uid)) or next(iter(group.values()))

    def describe(ws):
        m = meta[ws]
        d = {"id": m["id"], "since": m["t0"], "seen": m["seen"], "info": m["info"], "ua": m["ua"], "lang": m["lang"], "tls": m["tls"]}
        if cfg["share_ip"]:
            d["ip"], d["port"] = m["ip"], m["port"]
        return d

    async def push_sessions(uid, why):
        """Tell every session of the account who else is online: the list, which one is main, and what the server can see of each."""
        group = users.get(uid)
        if not group:
            return
        lst = [describe(w) for w in group.values()]
        for w in list(group.values()):
            await send(w, {"type": "sessions", "me": meta[w]["id"], "main": mains.get(uid), "list": lst, "why": why, "max": cfg["max"], "policy": cfg["main"]})

    async def relink_contacts(uid):
        """The main session changed: contacts are linked to the old one. A short offline/online blip makes every contact's client drop
        its stale connection and start a fresh one, which reaches the new main session. Works with clients that know nothing about sessions."""
        subs.pop(uid, None)  # the push address belonged to the old main device; the new one registers its own
        main_at[uid] = time.monotonic()
        S["main_changes"] += 1
        await announce(uid, False)
        await announce(uid, True)

    def set_watch(ws, ids):
        for i in watching.pop(ws, set()):
            s = watchers.get(i)
            if s:
                s.discard(ws)
                if not s:
                    watchers.pop(i, None)
        new = {i for i in ids if isinstance(i, str) and ID_RE.fullmatch(i)} if isinstance(ids, list) else set()
        new = set(list(new)[:MAX_WATCH])
        for i in new:
            watchers.setdefault(i, set()).add(ws)
        watching[ws] = new
        return [i for i in new if i in users]

    async def do_push(to):
        ep = subs.get(to)
        if not ep or not push:
            return None
        try:
            code = await asyncio.get_running_loop().run_in_executor(None, push.post, ep)
        except Exception as e:
            lg.warning(f"push to {to[:6]} failed: {type(e).__name__}: {e}")
            S["push_failed"] += 1
            return 0
        if code in (404, 410):  # subscription is gone
            subs.pop(to, None)
        S["wakes_pushed" if 200 <= code < 300 else "push_failed"] += 1
        log(f"wake-up push to {to[:6]} -> HTTP {code}" + (" (subscription expired, forgotten)" if code in (404, 410) else ""))
        return code

    async def reaper():
        while True:
            try:
                await asyncio.sleep(30)
                now = time.monotonic()
                for k in [k for k, t in wake_last.items() if now - t > 120]:
                    del wake_last[k]
                if queues:
                    for to in list(queues):
                        for frm in list(queues[to]):
                            keep = [it for it in queues[to][frm] if time.time() - it[2] < QUEUE_TTL]
                            gone = len(queues[to][frm]) - len(keep)
                            if gone:
                                qtotal[0] -= gone
                                S["queue_expired"] += gone
                                log(f"queue {frm[:6]} -> {to[:6]}: {gone} item(s) EXPIRED after {human(QUEUE_TTL)} undelivered")
                            if keep:
                                queues[to][frm] = keep
                            else:
                                del queues[to][frm]
                        if not queues[to]:
                            del queues[to]
                for rid, room in list(rooms.items()):
                    ttl = USED_ROOM_GRACE if room["used"] else EMPTY_ROOM_TTL
                    if not room["peers"] and room["empty_since"] is not None and now - room["empty_since"] > ttl:
                        del rooms[rid]
                        S["rooms_expired"] += 1
                        log(f"room expired ({'was used' if room['used'] else 'nobody ever joined'}); {len(rooms)} rooms left")
            except asyncio.CancelledError:
                raise
            except Exception:
                S["errors"] += 1
                lg.exception("reaper task error (continuing)")

    async def monitor():
        """Every second: detect a starved/suspended event loop. Every 30s: heartbeat into the state file. Every N seconds: a STATS line."""
        interval = ops["stats_interval"] if ops else 0
        prev, wall_prev, tick, last_stats = time.monotonic(), time.time(), 0, time.monotonic()
        while True:
            try:
                await asyncio.sleep(1)
                now, wall = time.monotonic(), time.time()
                lag = now - prev - 1
                if abs((wall - wall_prev) - (now - prev)) > 5:
                    lg.warning(f"wall clock jumped by {wall - wall_prev - (now - prev):+.0f}s (system suspended, VM paused, or time adjusted)")
                prev, wall_prev, tick = now, wall, tick + 1
                mon["lag"] = max(mon["lag"], lag)
                mon["queue_hi"] = max(mon["queue_hi"], qtotal[0])
                mon["online_hi"] = max(mon["online_hi"], len(users))
                if lag > 2:
                    lg.warning(f"event loop was blocked or starved for {lag:.1f}s (overloaded host, swapping, or the VM was paused)")
                if ops and tick % 30 == 0:
                    write_state(ops["state_path"], pid=os.getpid(), started=STARTED, heartbeat=time.time(), clean=False, online=len(users), queued=qtotal[0], proc=proc_stats())
                if interval and now - last_stats >= interval:
                    last_stats = now
                    lg.info(snapshot())
                    mon["lag"] = 0.0
            except asyncio.CancelledError:
                raise
            except Exception:
                S["errors"] += 1
                lg.exception("monitor task error (continuing)")

    def loop_exception(loop, ctx):
        S["errors"] += 1
        lg.error(f"asyncio error: {ctx.get('message')}", exc_info=ctx.get("exception"))

    @contextlib.asynccontextmanager
    async def lifespan(_app):
        asyncio.get_running_loop().set_exception_handler(loop_exception)
        tasks = [asyncio.create_task(reaper()), asyncio.create_task(monitor())]
        lg.info(f"server ready: queue={queue_max}/pair, push={'on' if push else 'off'}, TURN={'yes' if turn_rest or any('username' in i for i in ice_servers) else 'no'}, build {BUILD}")
        try:
            yield
        finally:
            for t in tasks:
                t.cancel()
            lg.info(snapshot())
            # uvicorn re-raises the stop signal after this point, so the process dies before main() could record a clean exit: do it here
            graceful = SHUTDOWN["reason"].startswith("signal")
            if ops:
                write_state(ops["state_path"], pid=os.getpid(), started=STARTED, stopped=time.time(), clean=graceful,
                            reason=SHUTDOWN["reason"] or "shut down without a signal", proc=proc_stats())
            lg.info(f"graceful shutdown complete ({SHUTDOWN['reason'] or 'no signal recorded'}); this run lasted {human(time.time() - STARTED)}")

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.pm_snapshot = snapshot

    def page_response(request):
        return HTMLResponse(PAGE, headers={**security_headers(request.headers.get("host")), "Cache-Control": "no-cache"})

    @app.get("/")
    async def index(request: Request):
        return page_response(request)

    @app.get("/r/{rid}")
    async def room_page(rid: str, request: Request):
        if not ROOM_RE.fullmatch(rid):
            return PlainTextResponse("Not found", status_code=404)
        return page_response(request)

    @app.get("/sw.js")
    async def sw():
        return Response(SERVICE_WORKER, media_type="text/javascript", headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})

    @app.get("/manifest.webmanifest")
    async def manifest():
        return Response(MANIFEST, media_type="application/manifest+json", headers={"Cache-Control": "no-cache"})

    @app.get("/icon.svg")
    async def icon_svg():
        return Response(ICON_SVG, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})

    @app.get("/icon-{size}.png")
    async def icon(size: int):
        if size not in (192, 512):
            return PlainTextResponse("Not found", status_code=404)
        return Response(icon_png(size), media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})

    @app.get("/api/config")
    async def config(request: Request):
        if not same_origin(request.headers) or request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
            return JSONResponse({"error": "forbidden"}, status_code=403)
        return JSONResponse(ice_config(), headers={"Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin"})

    @app.websocket("/ws")
    async def account_ws(ws: WebSocket):
        """Presence + signaling for key-holders. Identity is proven by signing a server nonce with the account key."""
        if not same_origin(ws.headers):
            await ws.close(code=1008)
            return
        await ws.accept()
        nonce, uid, flood = secrets.token_urlsafe(24), None, Flood()
        t_conn, why = time.time(), "connection ended"
        try:
            await send(ws, {"type": "challenge", "nonce": nonce})
            try:
                first = json.loads(await asyncio.wait_for(ws.receive_text(), 15))
            except (asyncio.TimeoutError, ValueError):
                first = None
            uid = verify_auth(first, nonce) if isinstance(first, dict) and first.get("type") == "auth" else None
            if uid is None:
                S["auth_fail"] += 1
                why = "auth failed"
                log("auth FAILED (no valid signature within 15s, or bad first message)")
                await send(ws, {"type": "error", "reason": "auth failed"})
                await ws.close(code=1008)
                return
            # Every client of the account stays online (up to --max-sessions; with 1 the newcomer replaces the old one, as before).
            # Exactly one of them is the MAIN session: it carries all contact traffic. The others are connected, visible to each
            # other, and can synchronise, but contacts never get routed to them.
            sess = secrets.token_hex(6)
            group = users.setdefault(uid, {})
            prev_main = mains.get(uid) if group else None
            evicted = []
            while len(group) >= cfg["max"]:
                old_id, old_ws = next(iter(group.items()))
                del group[old_id]
                evicted.append(old_ws)
                S["sessions_evicted"] += 1
            ip, port = peer_address(ws, cfg["trust_proxy"])
            meta[ws] = {"id": sess, "t0": int(time.time()), "seen": int(time.time()), "info": clean_info(first.get("info")), "ip": ip, "port": port,
                        "ua": (ws.headers.get("user-agent") or "")[:200], "lang": (ws.headers.get("accept-language") or "")[:60], "tls": tls}
            group[sess] = ws
            if prev_main is None or prev_main not in group or cfg["main"] == "newest":
                mains[uid] = sess
            first_ever = prev_main is None
            S["connects"] += 1
            if not first_ever:
                S["sessions_extra"] += 1
            mon["online_hi"] = max(mon["online_hi"], len(users))
            log(f"{uid[:6]} CONNECTED as session {sess[:4]} ({len(users)} online, {len(group)} session(s) of this account, {'MAIN' if mains[uid] == sess else 'secondary'}), client build {str(first.get('build', 'OLD (no build number)'))[:24]}")
            for old_ws in evicted:
                log(f"{uid[:6]} session limit ({cfg['max']}) reached: the oldest session is replaced")
                await send(old_ws, {"type": "replaced", "max": cfg["max"]})
                with contextlib.suppress(Exception):
                    await old_ws.close(code=1000)
            await send(ws, {"type": "ready", "id": uid, "sess": sess, "main": mains[uid] == sess})
            pending = queues.pop(uid, None)
            if pending:  # delivered once, then gone from the server
                items = [{"from": f, "mid": mid, "blob": b} for f, lst in pending.items() for mid, b, _t in lst]
                qtotal[0] -= len(items)
                S["queue_delivered_on_login"] += len(items)
                log(f"{uid[:6]} reconnected: delivering {len(items)} queued item(s) from {[f[:6] + ':' + str(len(l)) for f, l in pending.items()]}; {qtotal[0]} still queued for others")
                await send(route(uid), {"type": "queued", "items": items})
            if first_ever:
                await announce(uid, True)
            elif mains[uid] == sess:  # the newcomer took over contact traffic: contacts must reconnect to it
                await relink_contacts(uid)
            await push_sessions(uid, "joined")
            while True:
                raw = await ws.receive_text()
                if not flood.hit():
                    S["flood_disconnects"] += 1
                    why = "disconnected by the server: too many messages (flood limit)"
                    lg.warning(f"{uid[:6]} {why}")
                    await ws.close(code=1008)
                    return
                try:
                    msg = json.loads(raw)
                except ValueError:
                    continue
                kind = msg.get("type") if isinstance(msg, dict) else None
                meta[ws]["seen"] = int(time.time())
                is_main = mains.get(uid) == sess
                if kind in ("signal", "queue", "qack", "wake", "push-sub", "push-unsub", "push-test") and not is_main:
                    # contact traffic belongs to the main session; a client that is not main should not be sending this
                    S["secondary_refused"] += 1
                    log(f"{uid[:6]} session {sess[:4]} is not the main session: '{kind}' refused")
                    await send(ws, {"type": "secondary", "refused": kind, "main": mains.get(uid)})
                    continue
                if kind == "watch":
                    now_on = set_watch(ws, msg.get("ids"))
                    log(f"{uid[:6]} watches {len(watching.get(ws, ()))} contacts, {len(now_on)} online: {[i[:6] for i in now_on]}")
                    await send(ws, {"type": "online", "ids": now_on})
                elif kind == "sess-info":  # the client refreshes what it tells its other sessions (visible/hidden, counts, ...)
                    info = clean_info(msg.get("info"))
                    if info != meta[ws]["info"]:
                        meta[ws]["info"] = info
                        await push_sessions(uid, "info")
                elif kind == "take-main":  # "contacts should reach THIS session from now on"
                    if is_main:
                        await send(ws, {"type": "main-ok"})
                    elif time.monotonic() - main_at.get(uid, -1e9) < MAIN_GAP:
                        await send(ws, {"type": "error", "reason": "the main session was changed a moment ago, try again in a few seconds"})
                    else:
                        mains[uid] = sess
                        log(f"{uid[:6]} session {sess[:4]} took over as the main session")
                        await relink_contacts(uid)
                        await push_sessions(uid, "main")
                elif kind == "ssignal":  # WebRTC set-up between two sessions of the SAME account (for Sync-up); never reaches anyone else
                    to, data = msg.get("to"), msg.get("data")
                    if not cfg["sync"]:
                        await send(ws, {"type": "ssignal-fail", "to": to, "reason": "synchronisation is switched off on this server"})
                    elif isinstance(to, str) and isinstance(data, dict) and to != sess and to in users.get(uid, {}):
                        S["sync_signals"] += 1
                        await send(users[uid][to], {"type": "ssignal", "from": sess, "data": data})
                    else:
                        await send(ws, {"type": "ssignal-fail", "to": to, "reason": "that session is no longer online"})
                elif kind == "signal":
                    to, data = msg.get("to"), msg.get("data")
                    if not isinstance(to, str) or not isinstance(data, dict):
                        continue
                    target = route(to)
                    sk = "offer/answer" if isinstance(data.get("description"), dict) else "candidate" if "candidate" in data else "poke" if data.get("poke") else "other"
                    if sk == "offer/answer":
                        sk = str(data["description"].get("type"))
                    S["signals"] += 1
                    if target is None:
                        S["undeliverable"] += 1
                        log(f"signal {sk} {uid[:6]} -> {str(to)[:6]}: UNDELIVERABLE (recipient not online)")
                        await send(ws, {"type": "undeliverable", "to": to})
                    else:
                        ok = await send(target, {"type": "signal", "from": uid, "data": data})
                        log(f"signal {sk} {uid[:6]} -> {to[:6]}: {'relayed' if ok else 'SEND FAILED'}", 2 if sk == "candidate" else 1)
                elif kind == "queue":
                    to, blob, mid = msg.get("to"), msg.get("blob"), msg.get("mid")
                    if not isinstance(mid, str) or len(mid) > 64:
                        continue

                    async def verdict(ok, reason=""):
                        S["queue_accepted" if ok else "queue_refused_" + (reason or "x")] += 1
                        log(f"queue {uid[:6]} -> {str(to)[:6]} msg {mid[:6]}: {'accepted' if ok else 'REFUSED (' + reason + ')'}; pair holds {len(queues.get(to, {}).get(uid, [])) if isinstance(to, str) else '?'}/{queue_max}, server total {qtotal[0]} in {len(queue_pairs())} pair(s)")
                        await send(ws, {"type": "queue-ok" if ok else "queue-full", "mid": mid, "reason": reason})
                    if not isinstance(to, str) or not ID_RE.fullmatch(to) or to == uid or not isinstance(blob, str) or len(blob) > MAX_BLOB:
                        await verdict(False, "invalid")
                    elif to in users:
                        # Recipient is online but the sender could not reach them directly (e.g. NAT/firewall blocks
                        # peer-to-peer): pass the encrypted item straight through. Nothing is stored.
                        if await send(route(to), {"type": "queued", "items": [{"from": uid, "mid": mid, "blob": blob}]}):
                            S["queue_relayed_online"] += 1
                            log(f"relay {uid[:6]} -> {to[:6]} msg {mid[:6]}: handed to the ONLINE recipient (not stored)")
                            await verdict(True)
                        else:
                            await verdict(False, "offline")
                    elif queue_max <= 0:
                        await verdict(False, "disabled")
                    else:
                        lst = queues.get(to, {}).get(uid, [])
                        if any(it[0] == mid for it in lst):
                            await verdict(True)  # a retry of something already held
                        elif len(lst) >= queue_max or qtotal[0] >= MAX_QUEUED_TOTAL:
                            await verdict(False, "full")  # keep the EARLIEST messages; the sender holds the rest
                        else:
                            queues.setdefault(to, {}).setdefault(uid, []).append((mid, blob, time.time()))
                            qtotal[0] += 1
                            await verdict(True)
                elif kind == "push-sub":
                    ep = msg.get("endpoint")
                    if push and isinstance(ep, str) and push_endpoint_ok(ep) and (uid in subs or len(subs) < MAX_PUSH_SUBS):
                        subs[uid] = ep
                elif kind == "push-unsub":
                    subs.pop(uid, None)
                elif kind == "push-test":  # "does a wake-up reach this device?": push to ourselves and report what the push service said
                    if not push:
                        res = "push is switched off on this server"
                    elif uid not in subs:
                        res = "the server has no push address for this device (notification permission? service worker? a trusted HTTPS certificate is required)"
                    else:
                        code = await do_push(uid)
                        res = f"push service answered HTTP {code}" + (": accepted, the device should receive it now" if code and 200 <= code < 300 else ": NOT accepted")
                    log(f"push-test {uid[:6]}: {res}")
                    await send(ws, {"type": "push-result", "result": res})
                elif kind == "wake":  # "I just wrote to you / started a meeting": nudge a closed app to open
                    to = msg.get("to")
                    if not isinstance(to, str):
                        continue
                    log(f"wake {uid[:6]} -> {to[:6]}: {'has push' if to in subs else 'no push subscription'}, {'ONLINE' if to in users else 'offline'}", 2)
                    if push and to in subs and to not in users:
                        now_t = time.monotonic()
                        if now_t - wake_last.get((uid, to), -1e9) >= WAKE_GAP and now_t - wake_last.get(to, -1e9) >= 5:
                            wake_last[(uid, to)] = wake_last[to] = now_t
                            asyncio.create_task(do_push(to))
                elif kind == "qack":  # recipient confirms it decrypted queued messages; relayed to the sender if online, never stored
                    to, mids = msg.get("to"), msg.get("mids")
                    target = route(to) if isinstance(to, str) else None
                    log(f"qack {uid[:6]} -> {str(to)[:6]}: {len(mids) if isinstance(mids, list) else 0} confirmed, sender {'online' if target is not None else 'OFFLINE (not stored)'}")
                    S["qack_relayed" if target is not None else "qack_sender_offline"] += 1
                    if target is not None and isinstance(mids, list):
                        await send(target, {"type": "qack", "from": uid, "mids": [x for x in mids[:1000] if isinstance(x, str) and len(x) <= 64]})
                elif kind == "create-room":
                    mine = sum(1 for r in rooms.values() if r["owner"] == uid)
                    if len(rooms) >= MAX_ROOMS or mine >= MAX_ROOMS_PER_USER:
                        await send(ws, {"type": "error", "reason": "too many rooms"})
                        continue
                    rid = secrets.token_urlsafe(16)
                    host = secrets.token_urlsafe(16)
                    rooms[rid] = {"peers": {}, "empty_since": time.monotonic(), "owner": uid, "host": host, "used": False}
                    S["rooms_created"] += 1
                    log(f"room created by {uid[:6]} ({len(rooms)} rooms)")
                    await send(ws, {"type": "room", "id": rid, "host": host})
        except WebSocketDisconnect as e:
            why = close_reason(e.code)
        except Exception as e:
            S["errors"] += 1
            why = f"SERVER-SIDE ERROR {type(e).__name__}"
            lg.exception(f"error in the connection of {str(uid)[:6]}")
        finally:
            set_watch(ws, [])
            watching.pop(ws, None)
            me = meta.pop(ws, None)
            group = users.get(uid) if uid is not None else None
            if me is not None and group is not None and group.get(me["id"]) is ws:
                del group[me["id"]]
                S["disconnects"] += 1
                if not group:  # the last session of the account is gone: the account is offline
                    del users[uid]
                    mains.pop(uid, None)
                    main_at.pop(uid, None)
                    log(f"{uid[:6]} DISCONNECTED after {human(time.time() - t_conn)} ({why}); {len(users)} online")
                    await announce(uid, False)
                else:
                    log(f"{uid[:6]} session {me['id'][:4]} closed after {human(time.time() - t_conn)} ({why}); {len(group)} session(s) of this account remain")
                    if mains.get(uid) == me["id"]:  # the main session left: another one takes over contact traffic
                        mains[uid] = list(group)[0 if cfg["main"] == "oldest" else -1]
                        log(f"{uid[:6]} session {mains[uid][:4]} is now the main session")
                        await relink_contacts(uid)
                        await push_sessions(uid, "main")
                    else:
                        await push_sessions(uid, "left")
            elif uid is not None:
                log(f"{uid[:6]} old connection closed after {human(time.time() - t_conn)} (replaced by a newer one)")

    @app.websocket("/ws/room/{rid}")
    async def room_ws(ws: WebSocket, rid: str):
        """Guest meeting room signaling. No identity, no history; the link itself is the secret."""
        if not same_origin(ws.headers):
            await ws.close(code=1008)
            return
        await ws.accept()
        room = rooms.get(rid)
        if room is None:
            await send(ws, {"type": "error", "reason": "not-found"})
            await ws.close(code=1008)
            return
        peers = room["peers"]
        if len(peers) >= MAX_PEERS:
            await send(ws, {"type": "error", "reason": "full"})
            await ws.close(code=1008)
            return
        pid = secrets.token_hex(4)
        while pid in peers:
            pid = secrets.token_hex(4)
        existing = list(peers)
        peers[pid] = ws
        room["empty_since"] = None
        room["used"] = True
        is_host = False
        flood = Flood()
        t_room, why = time.time(), "connection ended"
        log(f"guest {pid} joined a room ({len(peers)} in room)")
        await send(ws, {"type": "welcome", "id": pid, "peers": existing})
        for other, w in list(peers.items()):
            if other != pid:
                await send(w, {"type": "peer-joined", "id": pid})
        try:
            while True:
                raw = await ws.receive_text()
                if not flood.hit():
                    await ws.close(code=1008)
                    return
                try:
                    msg = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(msg, dict) and msg.get("type") == "host":
                    key = msg.get("key")
                    if isinstance(key, str) and hmac.compare_digest(key.encode(), room["host"].encode()):
                        is_host = True
                        await send(ws, {"type": "host-ok"})
                    continue
                if isinstance(msg, dict) and msg.get("type") == "end" and is_host:
                    rooms.pop(rid, None)  # host closes the meeting for everybody
                    for other, w in list(peers.items()):
                        await send(w, {"type": "ended"})
                        with contextlib.suppress(Exception):
                            await w.close(code=1000)
                    S["rooms_ended"] += 1
                    log("room ended by the host")
                    return
                if not isinstance(msg, dict) or msg.get("type") != "signal":
                    continue
                to, data = msg.get("to"), msg.get("data")
                target = peers.get(to) if isinstance(to, str) else None  # only peers of the SAME room are reachable
                if target is not None and isinstance(data, dict):
                    await send(target, {"type": "signal", "from": pid, "data": data})
        except WebSocketDisconnect as e:
            why = close_reason(e.code)
        except Exception as e:
            S["errors"] += 1
            why = f"SERVER-SIDE ERROR {type(e).__name__}"
            lg.exception(f"error in room connection {pid}")
        finally:
            peers.pop(pid, None)
            if not peers:
                room["empty_since"] = time.monotonic()
            log(f"guest {pid} left a room after {human(time.time() - t_room)} ({why}); {len(peers)} in room")
            for w in list(peers.values()):
                await send(w, {"type": "peer-left", "id": pid})

    @app.get("/{path:path}")
    async def not_found(path: str):
        return PlainTextResponse("Not found", status_code=404)

    return app
