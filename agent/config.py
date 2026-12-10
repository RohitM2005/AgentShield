"""Load the local, agent-only configuration."""

from dataclasses import dataclass, field
from ipaddress import ip_address
import math
import os
from pathlib import Path
import re
from urllib.parse import urlsplit, urlunsplit


class ConfigError(ValueError):
    pass


DEFAULT_URLS = {
    "mock": "http://127.0.0.1:8081/api",
    "live": "http://127.0.0.1:8080/api",
}
KEYS = {
    "AGENTSHIELD_API_MODE", "AGENTSHIELD_API_BASE_URL", "AGENTSHIELD_API_KEY",
    "AGENT_POLL_INTERVAL_SECONDS", "AGENT_POLL_TIMEOUT_SECONDS", "AGENT_HTTP_TIMEOUT_SECONDS",
}


@dataclass(frozen=True)
class Config:
    mode: str
    base_url: str = field(repr=False)
    api_key: str = field(repr=False)
    poll_interval: float
    poll_timeout: float
    http_timeout: float

    @classmethod
    def load(cls, environ=None, env_file=None):
        env = os.environ if environ is None else environ
        path = Path(__file__).with_name(".env") if env_file is None else Path(env_file)
        values = _read_local_env(path)
        values.update({key: env[key] for key in KEYS if key in env})
        mode = values.get("AGENTSHIELD_API_MODE", "mock")
        if mode not in DEFAULT_URLS:
            raise ConfigError("Set AGENTSHIELD_API_MODE to mock or live.")
        base_url = _validate_url(values.get("AGENTSHIELD_API_BASE_URL", DEFAULT_URLS[mode]))
        endpoint = urlsplit(base_url)
        if mode == "live" and endpoint.port == 8081 and _loopback(endpoint.hostname):
            raise ConfigError("Live mode cannot use the local mock port. Set the live API URL explicitly.")
        key = values.get("AGENTSHIELD_API_KEY", "")
        if not re.fullmatch(r"[!-~]{1,512}", key):
            raise ConfigError("Set AGENTSHIELD_API_KEY privately to a valid agent key.")
        # Human JWTs are three compact base64url segments.
        if re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", key):
            raise ConfigError("AGENTSHIELD_API_KEY requires an agent key.")
        return cls(mode, base_url, key,
                   _seconds(values, "AGENT_POLL_INTERVAL_SECONDS", 2, 0.1, 30),
                   _seconds(values, "AGENT_POLL_TIMEOUT_SECONDS", 120, 0.1, 900),
                   _seconds(values, "AGENT_HTTP_TIMEOUT_SECONDS", 10, 0.1, 30))


def _read_local_env(path):
    try:
        text = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return {}
    except (OSError, UnicodeError):
        raise ConfigError("Could not read the private agent environment file.") from None
    values = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, separator, value = line.partition("=")
        if not separator or name.strip() not in KEYS or name.strip() in values:
            raise ConfigError("Invalid or duplicate setting in the private agent environment file.")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[name.strip()] = value
    return values


def _validate_url(value):
    try:
        if not value or any(not 33 <= ord(char) <= 126 for char in value) or "\\" in value:
            raise ValueError
        url = urlsplit(value)
        port = url.port
        if (url.scheme not in {"http", "https"} or not url.hostname or url.username is not None
                or url.query or url.fragment or "?" in value or "#" in value or port == 0
                or url.netloc.endswith(":") or url.path not in {"/api", "/api/"}):
            raise ValueError
        host = url.hostname
        local = _loopback(host)
        if not local and not re.fullmatch(r"[A-Za-z0-9.-]+", host):
            raise ValueError
        if url.scheme == "http" and not local:
            raise ValueError
    except (ValueError, TypeError):
        raise ConfigError("Use an HTTPS API URL or a loopback HTTP URL ending in /api, without credentials or query fields.") from None
    authority = url.netloc
    if url.scheme == "http" and url.hostname == "localhost":
        authority = "127.0.0.1" + (f":{port}" if port else "")
    return urlunsplit((url.scheme, authority, "/api", "", ""))


def _loopback(host):
    if host == "localhost":
        return True
    try:
        return ip_address(host).is_loopback
    except ValueError:
        return False


def _seconds(values, name, default, minimum, maximum):
    try:
        value = float(values.get(name, default))
        if math.isfinite(value) and minimum <= value <= maximum:
            return value
    except ValueError:
        pass
    raise ConfigError(f"{name} must be between {minimum} and {maximum} seconds.")
