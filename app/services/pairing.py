"""スマホのペアリングとトークンの確認(設計書 5.4・SEC-01・SEC-02)。

1. TV 画面(SC-05)で「スマホを接続」→ issue_pin で 6 桁の PIN を発行(5分で期限切れ)
2. スマホ(SC-10)で PIN を入力 → pair でトークン(32 バイトの乱数)を発行
3. スマホは以後 Authorization: Bearer <トークン> を付ける。サーバは verify で確かめる
4. 端末一覧(SC-05)から revoke で解除すると、そのトークンは使えなくなる

- PIN はサーバのメモリ上だけで持つ(6.2)。新しく発行すると前の PIN は使えなくなる
- 5 回間違えたら、その PIN は使えなくなる
- DB にはトークンの SHA-256 だけを保存し、トークンそのものは保存もログ出力もしない
"""

import hashlib
import secrets
import threading
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, sessionmaker

from app.clock import now_jst
from app.db.models import PairedClient
from app.errors import not_found, pairing_failed

PIN_TTL = timedelta(minutes=5)
MAX_PIN_FAILURES = 5
TOKEN_BYTES = 32
DEFAULT_NAME_PREFIX = "スマホ"
LAST_USED_STEP = timedelta(minutes=1)  # 最後に使った日時は、1分に1回だけ書く
IDLE_LIMIT = timedelta(days=90)  # cloud モードで、使わなければ解除するまでの日数(5.6)


def hash_token(token: str) -> str:
    """トークンの SHA-256(16進数 64 文字)。"""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class PairingService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        clock: Callable[[], datetime] = now_jst,
        idle_limit: timedelta | None = None,
    ):
        """DB のセッションと時計を受け取る。PIN はこのオブジェクトのメモリ上だけに持つ。

        idle_limit: これより長く使っていない端末は無効とみなす(cloud モード)。
        """
        self._idle_limit = idle_limit
        self._session_factory = session_factory
        self._clock = clock
        self._lock = threading.Lock()
        self._pin: str | None = None
        self._pin_expires_at: datetime | None = None
        self._failures = 0

    def clear_pin(self) -> None:
        """発行中の PIN を取り消す(開発用 API の reset から使う)。"""
        with self._lock:
            self._pin = None
            self._pin_expires_at = None
            self._failures = 0

    def issue_pin(self) -> tuple[str, datetime]:
        """6 桁の PIN を発行し、(PIN, 期限) を返す。前の PIN は使えなくなる。"""
        with self._lock:
            self._pin = f"{secrets.randbelow(1_000_000):06d}"
            self._pin_expires_at = self._clock() + PIN_TTL
            self._failures = 0
            return self._pin, self._pin_expires_at

    def _check_pin(self, pin: str) -> None:
        """PIN を確かめる。違えば 422 PAIRING_FAILED(details.reason で理由を返す)。"""
        with self._lock:
            if self._pin is None or self._pin_expires_at is None:
                raise pairing_failed("no_pin")
            if self._clock() >= self._pin_expires_at:
                self._pin = None
                raise pairing_failed("expired")
            if self._failures >= MAX_PIN_FAILURES:
                raise pairing_failed("too_many_failures")
            if not secrets.compare_digest(pin, self._pin):
                self._failures += 1
                if self._failures >= MAX_PIN_FAILURES:
                    self._pin = None
                    raise pairing_failed("too_many_failures")
                raise pairing_failed("mismatch")
            # 1 回使った PIN はもう使えない
            self._pin = None

    def pair(self, pin: str, name: str | None) -> tuple[PairedClient, str]:
        """PIN が正しければ端末を登録し、(端末, トークン) を返す。トークンはこの時だけ返す。"""
        self._check_pin(pin)
        return self.register(name)

    def register(
        self,
        name: str | None,
        *,
        kind: str = "phone",
        role: str = "member",
        expires_at: datetime | None = None,
    ) -> tuple[PairedClient, str]:
        """端末を登録し、(端末, トークン) を返す。トークンはこの時だけ返す。"""
        token = secrets.token_urlsafe(TOKEN_BYTES)
        now = self._clock()
        with self._session_factory() as session:
            if not name:
                count = len(session.scalars(select(PairedClient.client_id)).all())
                name = f"{DEFAULT_NAME_PREFIX}{count + 1}"
            client = PairedClient(
                client_id=str(uuid.uuid4()),
                name=name,
                token_hash=hash_token(token),
                created_at=now,
                last_used_at=now,
                revoked=False,
                kind=kind,
                role=role,
                expires_at=expires_at,
            )
            session.add(client)
            session.commit()
            return client, token

    def verify(self, token: str | None) -> PairedClient | None:
        """トークンが有効(登録済み・未解除)なら端末を返し、最後に使った日時を更新する。"""
        if not token:
            return None
        with self._session_factory() as session:
            client = session.scalars(
                select(PairedClient).where(PairedClient.token_hash == hash_token(token))
            ).first()
            if client is None or client.revoked:
                return None
            now = self._clock()
            if client.expires_at is not None and client.expires_at <= now:
                return None
            last = client.last_used_at or client.created_at
            if self._idle_limit and last + self._idle_limit <= now:
                return None
            if client.last_used_at is None or now - client.last_used_at >= LAST_USED_STEP:
                client.last_used_at = now
                session.commit()
            return client

    def list_clients(self) -> list[PairedClient]:
        """接続中(解除も期限切れもしていない)の端末を、登録の新しい順に返す。

        使わないまま idle_limit を過ぎた端末は、verify と同じく解除とみなして出さない(5.6)。
        """
        now = self._clock()
        active = [or_(PairedClient.expires_at.is_(None), PairedClient.expires_at > now)]
        if self._idle_limit:
            last_used = func.coalesce(PairedClient.last_used_at, PairedClient.created_at)
            active.append(last_used > now - self._idle_limit)
        with self._session_factory() as session:
            return list(
                session.scalars(
                    select(PairedClient)
                    .where(PairedClient.revoked == False, *active)  # noqa: E712 Oracle は IS で比べられない
                    .order_by(PairedClient.created_at.desc())
                ).all()
            )

    def revoke(self, client_id: str) -> None:
        """端末の接続を解除する(トークンを無効にする)。なければ 404。"""
        with self._session_factory() as session:
            client = session.get(PairedClient, client_id)
            if client is None or client.revoked:
                raise not_found(f"client {client_id} not found")
            client.revoked = True
            client.revoked_at = self._clock()
            session.commit()
