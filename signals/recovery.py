"""Public failure reasons. Subprocess output never crosses the adapter boundary."""

import contextlib
import errno
import http.client
import re
import socket
import ssl
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError

PERMANENT = {"auth", "config", "schema", "executable"}
TRANSPORT = {"network", "timeout"}
REASONS = PERMANENT | TRANSPORT | {"offline", "rate_limit", "upstream", "unknown"}


class Failure(RuntimeError):
    def __init__(self, reason):
        if reason not in REASONS:
            raise ValueError("invalid failure reason")
        self.reason = reason
        super().__init__(reason)


def http_reason(status):
    if status == 429:
        return "rate_limit"
    if status in (401, 403, 407):
        return "auth"
    if status == 408:
        return "timeout"
    if 500 <= status < 600:
        return "upstream"
    return "config" if 400 <= status < 500 else "unknown"


def process_reason(command, code, stderr):
    # Only an exact, allowlisted frame is part of the adapter protocol.
    frame = (stderr or "").strip()
    if frame.startswith("bb-signal-error "):
        reason = frame.removeprefix("bb-signal-error ")
        if reason in REASONS:
            return reason
    if code in (126, 127):
        return "executable"
    program = Path(command[0]).name
    if program == "gog":
        return {2: "config", 4: "auth", 5: "config", 6: "auth", 7: "rate_limit",
                8: "network", 10: "config"}.get(code, "unknown")
    if program.startswith("python") and code == 2 and re.search(
        r"can't open file .*\[Errno (2|13)\]", stderr or ""
    ):
        return "executable"
    if program.startswith("python") and re.search(
        r"^(SyntaxError|IndentationError|ModuleNotFoundError|ImportError):", stderr or "", re.M
    ):
        return "executable"
    return "unknown"


def reason_for(exc):
    if isinstance(exc, Failure):
        return exc.reason
    if isinstance(exc, HTTPError):
        return http_reason(exc.code)
    if isinstance(exc, URLError):
        return reason_for(exc.reason) if isinstance(exc.reason, OSError) else "network"
    if isinstance(exc, (TimeoutError, subprocess.TimeoutExpired)):
        return "timeout"
    if isinstance(exc, ssl.SSLCertVerificationError):
        return "config"
    if isinstance(exc, (socket.gaierror, ConnectionError, http.client.IncompleteRead)):
        return "network"
    if isinstance(exc, OSError) and exc.errno in {errno.ENETDOWN, errno.ENETUNREACH, errno.EHOSTUNREACH}:
        return "network"
    if isinstance(exc, (FileNotFoundError, PermissionError)) or (
        isinstance(exc, OSError) and exc.errno == errno.ENOEXEC
    ):
        return "executable"
    if isinstance(exc, subprocess.CalledProcessError):
        return process_reason(exc.cmd, exc.returncode, exc.stderr)
    if isinstance(exc, (ValueError, KeyError, TypeError, IndexError, AttributeError)):
        return "schema"
    return "unknown"


@contextlib.contextmanager
def adapter_errors():
    try:
        yield
    except Exception as exc:
        sys.exit("bb-signal-error " + reason_for(exc))


def mac_offline():
    # SCNetworkReachability consults the Mac routing configuration. No packet is sent.
    if sys.platform != "darwin":
        return False
    try:
        p = subprocess.run(["/usr/sbin/scutil", "-r", "0.0.0.0"],
                           capture_output=True, text=True, timeout=2)
        if p.returncode or p.stdout.strip() != "Not Reachable":
            return False
        ipv6 = subprocess.run(["/usr/sbin/scutil", "-r", "::"],
                              capture_output=True, text=True, timeout=2)
        return ipv6.returncode == 0 and ipv6.stdout.strip() == "Not Reachable"
    except (OSError, subprocess.TimeoutExpired):
        return False
