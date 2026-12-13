"""Authenticated HTTP transport with fixed, credential-free errors."""

import http.client
import json
import urllib.error
import urllib.request


MAX_RESPONSE_BYTES = 256 * 1024


class AgentError(Exception):
    pass


class TransportError(AgentError):
    pass


class ProtocolError(AgentError):
    pass


class HttpError(AgentError):
    MESSAGES = {
        400: "The gateway rejected the request format.",
        401: "Agent authentication failed. Check the private API key.",
        403: "The gateway denied ownership or current authorization. Check agent status and permissions.",
        404: "The gateway could not find the request or operation.",
        409: "The request is in a conflicting state or already claimed.",
        410: "The gateway reports that approval expired.",
        500: "The gateway reported an internal error.",
    }

    def __init__(self, status):
        self.status = status
        super().__init__(f"HTTP {status}. " + self.MESSAGES.get(status, "Unexpected gateway response."))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class HttpTransport:
    def __init__(self, config, opener=None):
        self._config = config
        # Prevent forwarding keys through environment proxies or redirects.
        self._opener = opener or urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def send(self, method, path, expected, payload=None, timeout=None):
        headers = {"Accept": "application/json", "X-API-Key": self._config.api_key}
        data = None
        if payload is not None:
            data = json.dumps(payload, allow_nan=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(self._config.base_url + path, data, headers, method=method)
        limit = min(self._config.http_timeout, timeout) if timeout is not None else self._config.http_timeout
        try:
            with self._opener.open(request, timeout=limit) as response:
                if response.status != expected:
                    raise HttpError(response.status)
                if response.headers.get_content_type() != "application/json":
                    raise ProtocolError("The gateway returned an unexpected content type.")
                content = response.read(MAX_RESPONSE_BYTES + 1)
        except urllib.error.HTTPError as error:
            error.close()
            raise HttpError(error.code) from None
        except (OSError, http.client.HTTPException):
            raise TransportError("The gateway could not be reached or the connection timed out.") from None
        return decode_gateway_json(content)


def decode_gateway_json(content):
    if len(content) > MAX_RESPONSE_BYTES:
        raise ProtocolError("The gateway response exceeded the size limit.")
    try:
        return json.loads(content.decode("utf-8"), object_pairs_hook=_unique_object, parse_constant=_invalid_number)
    except (ValueError, RecursionError):
        raise ProtocolError("The gateway returned malformed JSON.") from None


def _unique_object(entries):
    result = {}
    for key, value in entries:
        if key in result:
            raise ValueError
        result[key] = value
    return result


def _invalid_number(_value):
    raise ValueError
