"""Shared offline-testable HTTP refusal detection for legacy Python fetchers."""
import urllib.error
import urllib.request


class AntiBotError(RuntimeError):
    """An explicit anti-bot/rate-limit refusal; callers must abort the fetch batch."""


_PATTERNS = (
    '请求参数异常',
    '系统异常',
    '请联系站长',
    '风控',
    '访问过于频繁',
    '42000',
    'rate limit',
    'too many requests',
)


def is_antibot_text(text):
    lowered = text.lower()
    return any(pattern.lower() in lowered for pattern in _PATTERNS)


def is_antibot_error(error):
    if isinstance(error, urllib.error.HTTPError):
        if error.code in (403, 429, 42000):
            return True
        body = error.read()
        text = body.decode('utf-8', errors='replace') if isinstance(body, bytes) else str(body)
        return is_antibot_text(text)
    return is_antibot_text(str(error))


def read_url(url, timeout, headers=None, opener=None):
    """Read one response; raise AntiBotError on explicit refusal, preserve other failures."""
    request = urllib.request.Request(url, headers=headers or {})
    open_url = opener or urllib.request.urlopen
    try:
        response = open_url(request, timeout=timeout)
    except urllib.error.HTTPError as error:
        refused = is_antibot_error(error)
        code = error.code
        error.close()
        if refused:
            raise AntiBotError(f'HTTP {code} anti-bot refusal: {url}') from error
        raise
    except urllib.error.URLError as error:
        if is_antibot_error(error):
            raise AntiBotError(f'anti-bot refusal: {url}: {error}') from error
        raise

    try:
        body = response.read()
        status = response.getcode() if hasattr(response, 'getcode') else getattr(response, 'status', 200)
        text = body.decode('utf-8', errors='replace') if isinstance(body, bytes) else str(body)
        if status in (403, 429, 42000) or is_antibot_text(text):
            raise AntiBotError(f'HTTP {status} anti-bot refusal: {url}')
        return body
    finally:
        close = getattr(response, 'close', None)
        if close:
            close()
