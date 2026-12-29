"""Logging, crash capture, resource statistics and the state file."""
import atexit
import datetime
import faulthandler
import json
import logging.handlers
import os
import signal
import sys
import tempfile
import threading
import time


lg = logging.getLogger("pm")


STARTED = time.time()


SHUTDOWN = {"reason": ""}   # why the process is going away, filled in by the signal handlers


_keep = []                  # file handles that must stay open (faulthandler)


def setup_logging(log_file, debug):
    """Timestamps with date and zone, to stdout and (optionally) a size-limited rotating file. Content is never logged."""
    fmt = logging.Formatter("%(asctime)s %(levelname)-8s %(message)s", "%Y-%m-%d %H:%M:%S%z")
    handlers = [logging.StreamHandler(sys.stdout)]
    if log_file:
        handlers.append(logging.handlers.RotatingFileHandler(log_file, maxBytes=5_000_000, backupCount=5, encoding="utf-8"))
    for h in handlers:
        h.setFormatter(fmt)
    lg.handlers[:] = handlers
    lg.setLevel(logging.INFO)
    lg.propagate = False
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        l = logging.getLogger(name)
        l.handlers[:] = handlers
        l.propagate = False
        l.setLevel(logging.INFO if debug else logging.WARNING)


def human(sec):
    sec = int(sec)
    d, r = divmod(sec, 86400)
    h, r = divmod(r, 3600)
    m, s_ = divmod(r, 60)
    return (f"{d}d" if d else "") + (f"{h}h" if d or h else "") + (f"{m}m" if d or h or m else "") + f"{s_}s"


CLOSE_CODES = {1000: "normal close", 1001: "going away: tab closed or page left", 1005: "closed without a status",
               1006: "connection lost without a goodbye: network drop, device asleep, browser killed or server stopping",
               1008: "policy: disconnected by the server", 1011: "server error", 1012: "server restarting", 1013: "try again later"}


def close_reason(code):
    return "server is shutting down" if SHUTDOWN["reason"] else f"client closed, code {code}: {CLOSE_CODES.get(code, 'unknown')}"


def read_kv(path, keys):
    out = {}
    try:
        with open(path) as f:
            for line in f:
                k, _, v = line.partition(":") if ":" in line else line.partition(" ")
                if k.strip() in keys:
                    out[k.strip()] = v.strip()
    except OSError:
        pass
    return out


def oom_kills():
    """How many times the kernel OOM killer fired in this cgroup (Linux cgroup v2/v1); None if unknown."""
    for path, key in (("/sys/fs/cgroup/memory.events", "oom_kill"), ("/sys/fs/cgroup/memory/memory.oom_control", "oom_kill")):
        v = read_kv(path, {key}).get(key)
        if v and v.split()[0].isdigit():
            return int(v.split()[0])
    return None


def proc_stats():
    d = {}
    st = read_kv("/proc/self/status", {"VmRSS", "VmPeak", "VmSwap", "Threads"})
    if st:
        d.update({k: v for k, v in st.items()})
        try:
            d["rss_kb"] = int(st.get("VmRSS", "0").split()[0])
        except (ValueError, IndexError):
            pass
    else:
        try:
            import resource
            d["rss_kb"] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // (1 if sys.platform != "darwin" else 1024)
        except Exception:
            pass
    try:
        d["fds"] = len(os.listdir("/proc/self/fd"))
    except OSError:
        pass
    try:
        d["load"] = "/".join(f"{x:.2f}" for x in os.getloadavg())
    except (OSError, AttributeError):
        pass
    mi = read_kv("/proc/meminfo", {"MemAvailable", "MemTotal"})
    if mi:
        d["mem_avail_mb"] = int(mi.get("MemAvailable", "0 kB").split()[0]) // 1024
    try:
        with open("/sys/fs/cgroup/memory.max") as f:
            d["cgroup_limit_mb"] = (lambda v: int(v) // 1048576 if v.isdigit() else v)(f.read().strip())
        with open("/sys/fs/cgroup/memory.current") as f:
            d["cgroup_used_mb"] = int(f.read().strip()) // 1048576
    except (OSError, ValueError):
        pass
    k = oom_kills()
    if k is not None:
        d["oom_kills"] = k
    return d


def fmt_proc(d):
    return " ".join(f"{k}={v}" for k, v in d.items())


def write_state(path, **kw):
    """Small JSON file used to find out, on the NEXT start, whether this run ended cleanly."""
    try:
        tmp = path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(kw, f)
        os.replace(tmp, path)
    except OSError as e:
        lg.warning(f"cannot write state file {path}: {e}")


def check_previous_run(path):
    try:
        with open(path) as f:
            old = json.load(f)
    except (OSError, ValueError):
        lg.info("no earlier run recorded (first start with this state file)")
        return
    when = lambda t: datetime.datetime.fromtimestamp(t).astimezone().strftime("%Y-%m-%d %H:%M:%S%z") if t else "?"
    if old.get("clean"):
        lg.info(f"previous run (pid {old.get('pid')}) ended CLEANLY at {when(old.get('stopped'))}: {old.get('reason', '?')}; it had run {human(old.get('stopped', 0) - old.get('started', 0))}")
        return
    last = old.get("heartbeat")
    pid = old.get("pid")
    alive = False
    if isinstance(pid, int) and pid != os.getpid():
        try:
            os.kill(pid, 0)
            alive = True
        except OSError:
            pass
    lg.error(f"PREVIOUS RUN DID NOT SHUT DOWN CLEANLY: pid {pid}, started {when(old.get('started'))}, last sign of life {when(last)} "
             f"({human(time.time() - last) if last else '?'} before this start), ran at least {human((last or 0) - old.get('started', 0))}")
    if alive:
        lg.error(f"pid {pid} is STILL RUNNING: another copy of the server is active")
    lg.error(f"its last known state: {old.get('proc')}")
    now_oom, was_oom = oom_kills(), (old.get("proc") or {}).get("oom_kills")
    if now_oom is not None and was_oom is not None and now_oom > was_oom:
        lg.error(f"=> THE LINUX OOM KILLER FIRED ({now_oom - was_oom} time(s)) since then: the server was most likely killed for using too much memory")
    else:
        lg.error("=> it left no shutdown record, so it was killed by SIGKILL (kill -9 / OOM killer / a service manager timeout), "
                 "crashed hard (segfault), or the machine lost power or rebooted. Check: dmesg -T | grep -i -E 'killed process|out of memory'; "
                 "journalctl -u <service> --since '-1 day'; uptime (was there a reboot?); and the .fatal file next to the log")


def install_crash_hooks(log_file):
    def hook(t, v, tb):
        lg.critical("UNHANDLED EXCEPTION in the main thread", exc_info=(t, v, tb))
    sys.excepthook = hook
    threading.excepthook = lambda a: lg.critical(f"UNHANDLED EXCEPTION in thread {a.thread.name if a.thread else '?'}", exc_info=(a.exc_type, a.exc_value, a.exc_traceback))
    try:  # segfaults, aborts and fatal Python errors leave a traceback here
        fh = open((log_file + ".fatal") if log_file else os.path.join(tempfile.gettempdir(), "pm-server.fatal"), "a")
        _keep.append(fh)
        faulthandler.enable(file=fh, all_threads=True)
        if hasattr(signal, "SIGUSR2"):
            faulthandler.register(signal.SIGUSR2, file=fh, all_threads=True)  # kill -USR2 <pid> dumps all stacks (hang diagnosis)
    except Exception as e:
        lg.warning(f"faulthandler not available: {e}")
    atexit.register(lambda: lg.info(f"process exiting (uptime {human(time.time() - STARTED)}, reason: {SHUTDOWN['reason'] or 'none recorded'})"))


def redact_args(argv):
    out, hide = [], False
    for a in argv:
        out.append("[hidden]" if hide else a)
        hide = a in ("--turn", "--turn-rest")
    return " ".join(out)
