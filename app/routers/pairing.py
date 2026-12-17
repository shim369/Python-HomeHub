"""API-15〜18 ペアリング(設計書 5.1・5.4)。"""

import socket
from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.errors import forbidden
from app.routers.auth import require_owner
from app.schemas.common import ErrorOut
from app.security import RateLimiter, client_host, is_localhost
from app.services.pairing import PairingService

pin_router = APIRouter(tags=["pairing"])  # API-15・16。cloud モードでは出さない(5.6)
router = APIRouter(tags=["pairing"])  # API-17・18

PIN_INPUT_LIMIT_PER_MINUTE = 5  # SEC-12 PIN の入力は 1 分に 5 回まで


class PinOut(BaseModel):
    pin: str
    expires_at: datetime
    #: スマホで開く接続用の URL(TV に文字で出す。QR コードは出さない。設計書 5.4)
    url: str


class PairIn(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    pin: str = Field(pattern=r"^\d{6}$")
    #: 端末名(任意。例:「自分のiPhone」)
    name: str | None = Field(default=None, max_length=50)


class PairOut(BaseModel):
    client_id: str
    name: str
    #: 以後 Authorization: Bearer に付けるトークン。この時だけ返す
    token: str


class ClientOut(BaseModel):
    id: str
    name: str
    created_at: datetime
    last_used_at: datetime | None
    kind: str
    role: str
    expires_at: datetime | None


def get_pairing(request: Request) -> PairingService:
    return request.app.state.pairing


def lan_address(fallback: str) -> str:
    """この PC の LAN の IP アドレス。分からなければ fallback。"""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 80))  # 実際には送信しない(経路から自分のアドレスを知るだけ)
            return s.getsockname()[0]
    except OSError:
        return fallback


@pin_router.post(
    "/pairing/pin",
    response_model=PinOut,
    responses={403: {"model": ErrorOut}},
    summary="API-15 ペアリング用 PIN の発行(PC 自身からのみ)",
)
def issue_pin(request: Request, pairing: PairingService = Depends(get_pairing)) -> PinOut:
    """6 桁の PIN を発行する。PC 自身(localhost)以外からは 403(SEC-01)。"""
    if not is_localhost(client_host(request)):
        raise forbidden("pin can be issued only from the pc itself")
    pin, expires_at = pairing.issue_pin()
    port = request.url.port or 80
    host = lan_address(request.url.hostname or "localhost")
    return PinOut(pin=pin, expires_at=expires_at, url=f"http://{host}:{port}/remote/")


@pin_router.post(
    "/pairing",
    response_model=PairOut,
    status_code=201,
    responses={422: {"model": ErrorOut}, 429: {"model": ErrorOut}},
    summary="API-16 PIN を確認してトークンを発行",
)
def pair(body: PairIn, request: Request, pairing: PairingService = Depends(get_pairing)) -> PairOut:
    """PIN が正しければトークンを返す。PIN の入力は IP ごとに 1 分で 5 回まで(SEC-12)。"""
    limiter: RateLimiter = request.app.state.pin_limiter
    limiter.check(client_host(request) or "unknown", "too many pin attempts")
    client, token = pairing.pair(body.pin, body.name.strip() if body.name else None)
    return PairOut(client_id=client.client_id, name=client.name, token=token)


@router.get(
    "/pairing/clients",
    response_model=list[ClientOut],
    dependencies=[Depends(require_owner)],
    summary="API-17 接続中の端末の一覧",
)
def list_clients(pairing: PairingService = Depends(get_pairing)) -> list[ClientOut]:
    """接続中(解除も期限切れもしていない)の端末を返す。"""
    return [
        ClientOut(
            id=c.client_id,
            name=c.name,
            created_at=c.created_at,
            last_used_at=c.last_used_at,
            kind=c.kind,
            role=c.role,
            expires_at=c.expires_at,
        )
        for c in pairing.list_clients()
    ]


@router.delete(
    "/pairing/clients/{client_id}",
    status_code=204,
    responses={404: {"model": ErrorOut}},
    dependencies=[Depends(require_owner)],
    summary="API-18 端末の接続を解除",
)
def revoke(client_id: str, pairing: PairingService = Depends(get_pairing)) -> Response:
    """端末のトークンを無効にする。そのスマホは次の操作で 401 になる。"""
    pairing.revoke(client_id)
    return Response(status_code=204)
