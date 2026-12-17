"""API-19〜25 cloud モードの認証(設計書 5.6。Issue #60)。

トークンは HttpOnly の Cookie で渡す。画面の JavaScript からは読めず、
SSE の URL にも付かない(SEC-19)。
"""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.db.models import PairedClient
from app.errors import forbidden, login_failed
from app.passphrase import verify_passphrase
from app.schemas.common import ErrorOut
from app.security import AUTH_COOKIE, RateLimiter, client_host
from app.services.device_auth import CODE_TTL, POLL_INTERVAL_SEC, DeviceAuthService

session_router = APIRouter(tags=["auth"])  # API-25。画面がモードを知るため、どのモードでも出す
router = APIRouter(tags=["auth"])  # API-19〜24。cloud モードだけ

LOGIN_LIMIT_PER_MINUTE = 5  # SEC-18 IP ごと
LOGIN_LIMIT_PER_HOUR = 30  # SEC-18 全体(公開先では接続元の IP を偽れるため)
START_LIMIT_PER_MINUTE = 20  # コードの発行。IP ごと
POLL_LIMIT_PER_MINUTE = 120  # 承認の確認。IP ごと(5秒ごとに呼ぶので、10台まで待てる)
COOKIE_MAX_AGE = 400 * 24 * 60 * 60  # ブラウザが覚えておく上限(400日)。期限はサーバ側で確かめる

CodeField = Field(pattern=r"^\d{6}$")


class _In(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class SessionClient(BaseModel):
    id: str
    name: str
    kind: str
    role: str
    expires_at: datetime | None


class SessionOut(BaseModel):
    mode: str
    #: つないでいない端末なら null
    client: SessionClient | None


class LoginIn(_In):
    passphrase: str = Field(min_length=1, max_length=200)
    name: str | None = Field(default=None, max_length=50)


class StartIn(_In):
    kind: Literal["tv", "phone"]


class StartOut(BaseModel):
    #: 画面に出す6桁のコード
    user_code: str
    #: 端末だけが持つ秘密の値。画面には出さない
    device_code: str
    expires_at: datetime
    interval: int


class PollIn(_In):
    device_code: str = Field(min_length=1, max_length=100)


class PollOut(BaseModel):
    status: Literal["pending", "approved", "denied", "expired"]


class LookupIn(_In):
    user_code: str = CodeField


class LookupOut(BaseModel):
    kind: str
    created_at: datetime


class DecideIn(_In):
    user_code: str = CodeField
    approve: bool
    name: str | None = Field(default=None, max_length=50)
    duration: Literal["4h", "24h", "forever"] = "4h"


def get_device_auth(request: Request) -> DeviceAuthService:
    return request.app.state.device_auth


def require_owner(request: Request) -> None:
    """cloud モードでは、持ち主の端末だけに使わせる。ほかのモードでは何もしない。"""
    client: PairedClient | None = request.state.client
    if request.app.state.settings.is_cloud and (client is None or client.role != "owner"):
        raise forbidden("only the owner can do this")


def set_cookie(response: Response, token: str) -> None:
    """トークンを Cookie に入れる。__Host- が付く名前は、HTTPS で同じホストにだけ送られる。"""
    response.set_cookie(
        AUTH_COOKIE, token, max_age=COOKIE_MAX_AGE, secure=True, httponly=True, samesite="strict"
    )


def check_limit(limiter: RateLimiter, request: Request) -> None:
    limiter.check(client_host(request) or "unknown", "too many requests")


@session_router.get("/auth/session", response_model=SessionOut, summary="API-25 この端末の接続状態")
def session(request: Request) -> SessionOut:
    """動作モードと、この端末の役割・期限を返す。つないでいなくても 200。"""
    c: PairedClient | None = request.state.client
    return SessionOut(
        mode=request.app.state.settings.app_mode,
        client=SessionClient(
            id=c.client_id, name=c.name, kind=c.kind, role=c.role, expires_at=c.expires_at
        )
        if c
        else None,
    )


@router.post(
    "/auth/login",
    status_code=204,
    responses={422: {"model": ErrorOut}, 429: {"model": ErrorOut}},
    summary="API-19 合言葉でログイン(持ち主になる)",
)
def login(body: LoginIn, request: Request) -> Response:
    """合言葉が正しければ、この端末を持ち主として登録する。"""
    state = request.app.state
    check_limit(state.login_limiter, request)
    state.login_total_limiter.check("all", "too many login attempts")
    if not verify_passphrase(body.passphrase, state.settings.owner_passphrase_hash):
        raise login_failed("passphrase does not match")
    _client, token = state.pairing.register(
        (body.name or "").strip() or "持ち主のスマホ", kind="phone", role="owner"
    )
    response = Response(status_code=204)
    set_cookie(response, token)
    return response


@router.post("/auth/logout", status_code=204, summary="API-20 この端末の接続を解除")
def logout(request: Request) -> Response:
    """自分の接続を解除し、Cookie を消す。"""
    request.app.state.pairing.revoke(request.state.client.client_id)
    response = Response(status_code=204)
    response.delete_cookie(AUTH_COOKIE, secure=True, httponly=True, samesite="strict")
    return response


@router.post(
    "/device-auth",
    response_model=StartOut,
    status_code=201,
    responses={429: {"model": ErrorOut}},
    summary="API-21 承認してもらうためのコードの発行",
)
def start(
    body: StartIn, request: Request, service: DeviceAuthService = Depends(get_device_auth)
) -> StartOut:
    """画面に出すコードと、端末だけが持つ秘密の値を返す。"""
    check_limit(request.app.state.code_limiter, request)
    device_code, waiting = service.start(body.kind)
    return StartOut(
        user_code=waiting.user_code,
        device_code=device_code,
        expires_at=waiting.created_at + CODE_TTL,
        interval=POLL_INTERVAL_SEC,
    )


@router.post(
    "/device-auth/token",
    response_model=PollOut,
    responses={429: {"model": ErrorOut}},
    summary="API-22 承認されたかの確認",
)
def poll(
    body: PollIn,
    request: Request,
    response: Response,
    service: DeviceAuthService = Depends(get_device_auth),
) -> PollOut:
    """承認されていれば、トークンを Cookie で渡す。"""
    check_limit(request.app.state.poll_limiter, request)
    status, _client, token = service.poll(body.device_code)
    if token:
        set_cookie(response, token)
    return PollOut(status=status)


@router.post(
    "/device-auth/lookup",
    response_model=LookupOut,
    responses={403: {"model": ErrorOut}, 404: {"model": ErrorOut}},
    dependencies=[Depends(require_owner)],
    summary="API-23 コードを出している端末の確認(持ち主だけ)",
)
def lookup(body: LookupIn, service: DeviceAuthService = Depends(get_device_auth)) -> LookupOut:
    """承認する前に、端末の種類と、コードを出した時刻を返す。"""
    waiting = service.lookup(body.user_code)
    return LookupOut(kind=waiting.kind, created_at=waiting.created_at)


@router.post(
    "/device-auth/approve",
    status_code=204,
    responses={403: {"model": ErrorOut}, 404: {"model": ErrorOut}},
    dependencies=[Depends(require_owner)],
    summary="API-24 端末の承認・拒否(持ち主だけ)",
)
def decide(body: DecideIn, service: DeviceAuthService = Depends(get_device_auth)) -> Response:
    """承認すると、端末が次に確認したときに接続できる。"""
    service.decide(body.user_code, body.approve, (body.name or "").strip() or None, body.duration)
    return Response(status_code=204)
