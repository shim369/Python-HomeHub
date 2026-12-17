"""セキュリティのミドルウェア(設計書 5.4・10.1)。すべての要求の手前で動く。

| No | 内容 |
| --- | --- |
| SEC-07 | Content-Security-Policy: default-src 'self'(/docs は外部のスクリプトを使うので外す) |
| SEC-03 | local モードでは、接続元がプライベートアドレスと localhost 以外なら 403 |
| SEC-01 | local モードでは、localhost 以外からの API にペアリングのトークンを必須にする(5.4) |
| SEC-19 | cloud モードでは、承認した端末の Cookie を必須にし、他サイトからの更新を断る(5.6) |
| SEC-12 | IP ごとに、更新系 API(POST・PATCH・PUT・DELETE)を 1 分で 120 回まで |

PIN の入力(1 分に 5 回)の制限は、その API で行う。
設計書は slowapi を挙げているが、依存を増やさないよう同じ動きを RateLimiter で書いた(Q-UI-06)。
"""

import ipaddress
import threading
import time
from collections import deque
from collections.abc import Callable
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from app.config import Settings
from app.errors import AppError, error_body, forbidden, rate_limited, unauthorized

API_PREFIX = "/api/v1"
CSP = "default-src 'self'"
HSTS = "max-age=31536000"  # SEC-15 1年
CSP_EXEMPT = ("/docs", "/redoc", "/openapi.json")
UPDATE_METHODS = {"POST", "PATCH", "PUT", "DELETE"}
UPDATE_LIMIT_PER_MINUTE = 120  # SEC-12
PAIRING_PATH = API_PREFIX + "/pairing"  # API-16 はトークンなしで呼べる
AUTH_COOKIE = "__Host-homehub"  # cloud モードのトークン(5.6・SEC-19)
SESSION_PATH = API_PREFIX + "/auth/session"  # API-25 はどのモードでも、つなぐ前に呼べる
POLL_PATH = API_PREFIX + "/device-auth/token"
# cloud モードで、つないでいない端末でも呼べる API(5.6)
CLOUD_OPEN = {
    ("GET", API_PREFIX + "/health"),
    ("GET", SESSION_PATH),
    ("POST", API_PREFIX + "/auth/login"),
    ("POST", API_PREFIX + "/device-auth"),
    ("POST", POLL_PATH),
}
EVENTS_PATH = API_PREFIX + "/events"  # API-12 だけ ?token= で受け付ける(5.4)


def is_localhost(host: str | None) -> bool:
    """接続元が PC 自身か。"""
    try:
        return host is not None and ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


# SEC-03 で LAN とみなす範囲(ipaddress の is_private は説明用のアドレスなども含むので使わない)
LAN_NETWORKS = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
]


def is_lan(host: str | None) -> bool:
    """接続元が LAN の中(10/8・172.16/12・192.168/16)か PC 自身か(SEC-03)。"""
    try:
        ip = ipaddress.ip_address(host or "")
    except ValueError:
        return False
    if ip.is_loopback:
        return True
    return ip.version == 4 and any(ip in net for net in LAN_NETWORKS)


class RateLimiter:
    """キー(IP など)ごとに、決めた時間内の回数を数える。"""

    def __init__(
        self, limit: int, window_sec: float = 60.0, clock: Callable[[], float] = time.monotonic
    ):
        """window_sec 秒の間に limit 回まで許す。"""
        self._limit = limit
        self._window = window_sec
        self._clock = clock
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str) -> bool:
        """1 回数える。上限を超えていたら数えずに False。"""
        now = self._clock()
        with self._lock:
            hits = self._hits.setdefault(key, deque())
            while hits and now - hits[0] >= self._window:
                hits.popleft()
            if len(hits) >= self._limit:
                return False
            hits.append(now)
            return True

    def clear(self) -> None:
        """数えた回数をすべて忘れる(開発用 API の reset から使う)。"""
        with self._lock:
            self._hits.clear()

    def check(self, key: str, message: str) -> None:
        """1 回数え、上限を超えていたら 429 RATE_LIMITED を投げる。"""
        if not self.hit(key):
            raise rate_limited(message)


def bearer_token(request: Request) -> str | None:
    """Authorization: Bearer のトークン。SSE だけは ?token= も見る(ヘッダーを付けられないため)。"""
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip() or None
    if request.url.path == EVENTS_PATH:
        return request.query_params.get("token") or None
    return None


def is_same_origin(request: Request) -> bool:
    """Origin が付いていれば、この画面と同じホストか(SEC-19)。付いていない要求は通す。"""
    origin = request.headers.get("origin")
    return origin is None or urlsplit(origin).netloc == request.headers.get("host")


def client_host(request: Request) -> str | None:
    return request.client.host if request.client else None


def register_security(app: FastAPI, settings: Settings) -> None:
    """セキュリティのミドルウェアを登録する。ペアリングのサービスは app.state.pairing を使う。"""
    update_limiter = RateLimiter(UPDATE_LIMIT_PER_MINUTE)
    app.state.update_limiter = update_limiter

    def reject(exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status, content=error_body(exc.code, exc.message, exc.details)
        )

    @app.middleware("http")
    async def security(request: Request, call_next):
        """接続元・トークン・回数を確かめてから先へ渡す。応答には CSP を付ける。"""
        host = client_host(request)
        path = request.url.path
        request.state.client = None
        request.state.source = "user"  # DEVICE_STATE_LOGS.SOURCE(TV からの操作)

        if settings.is_cloud and path.startswith(API_PREFIX + "/"):
            # 5.6・SEC-19:承認した端末(Cookie)だけに使わせる
            if request.method in UPDATE_METHODS and not is_same_origin(request):
                return reject(forbidden("cross-origin request is not allowed"))
            token = request.cookies.get(AUTH_COOKIE)
            client = await run_in_threadpool(request.app.state.pairing.verify, token)
            if client is None and (request.method, path) not in CLOUD_OPEN:
                return reject(unauthorized("not connected, expired, or revoked"))
            request.state.client = client
            if client is not None and client.kind == "phone":
                request.state.source = "remote"

        if settings.app_mode == "local":
            # SEC-03:LAN の外からは 403
            if not is_lan(host):
                return reject(forbidden("access from outside the LAN is not allowed"))
            # 5.4・SEC-01:localhost 以外からの API はトークンが必要(PIN を入れる API-16 は除く)
            is_pairing = path == PAIRING_PATH and request.method == "POST"
            is_pairing = is_pairing or path == SESSION_PATH
            if path.startswith(API_PREFIX + "/") and not is_localhost(host) and not is_pairing:
                client = request.app.state.pairing.verify(bearer_token(request))
                if client is None:
                    return reject(unauthorized("token is missing, invalid, or revoked"))
                request.state.client = client
                request.state.source = "remote"  # スマホからの操作

        # SEC-12:更新系 API は IP ごとに 1 分で 120 回まで。開発用 API(local だけ)は数えない
        is_update = (
            path.startswith(API_PREFIX + "/")
            and not path.startswith(API_PREFIX + "/dev/")
            and path != POLL_PATH  # 待っている間ずっと呼ぶので、別に数える(routers/auth.py)
            and request.method in UPDATE_METHODS
        )
        if is_update and not update_limiter.hit(host or "unknown"):
            return reject(rate_limited("too many requests"))

        response = await call_next(request)
        if not path.startswith(CSP_EXEMPT):
            response.headers["Content-Security-Policy"] = CSP  # SEC-07
        if settings.is_public:
            # SEC-15:公開する環境は HTTPS だけで受け付ける(HTTPS 化は公開先が行う)
            response.headers["Strict-Transport-Security"] = HSTS
        return response
