"""テレビ・スマホに出したコードを、持ち主が承認する(設計書 5.6。cloud モードだけ)。

1. 端末:start でコード(6桁。画面に出す)と device_code(端末だけが持つ秘密の値)を受け取る
2. 持ち主:lookup で端末の種類を確かめ、decide で承認か拒否をする
3. 端末:poll で結果を受け取る。承認されていれば、このとき初めて端末を登録してトークンを渡す

待っている端末はサーバのメモリだけで持つ。サーバが再起動したら、端末が新しいコードを取り直す。
"""

import secrets
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from app.clock import now_jst
from app.db.models import PairedClient
from app.errors import not_found
from app.services.pairing import PairingService, hash_token

Kind = Literal["tv", "phone"]
Duration = Literal["4h", "24h", "forever"]

CODE_TTL = timedelta(minutes=10)
POLL_INTERVAL_SEC = 5
MAX_WAITING = 1000  # これを超えたら、古いものから捨てる
DURATIONS: dict[str, timedelta | None] = {
    "4h": timedelta(hours=4),
    "24h": timedelta(hours=24),
    "forever": None,
}
DEFAULT_NAMES = {"tv": "テレビ", "phone": "スマホ"}


@dataclass
class Waiting:
    """承認を待っている端末1台。"""

    user_code: str
    kind: Kind
    created_at: datetime
    status: Literal["pending", "approved", "denied"] = "pending"
    name: str = ""
    duration: Duration = "4h"


class DeviceAuthService:
    def __init__(self, pairing: PairingService, clock: Callable[[], datetime] = now_jst):
        """端末の登録先(PairingService)と時計を受け取る。"""
        self._pairing = pairing
        self._clock = clock
        self._lock = threading.Lock()
        self._waiting: dict[str, Waiting] = {}  # device_code のハッシュ → 端末(登録順)

    def _drop_expired(self) -> None:
        """期限の切れたコードを捨てる(ロックの中で呼ぶ)。"""
        border = self._clock() - CODE_TTL
        self._waiting = {k: w for k, w in self._waiting.items() if w.created_at > border}

    def start(self, kind: Kind) -> tuple[str, Waiting]:
        """コードを発行し、(device_code, 端末) を返す。"""
        device_code = secrets.token_urlsafe(32)
        with self._lock:
            self._drop_expired()
            while len(self._waiting) >= MAX_WAITING:
                del self._waiting[next(iter(self._waiting))]
            used = {w.user_code for w in self._waiting.values()}
            user_code = f"{secrets.randbelow(1_000_000):06d}"
            while user_code in used:
                user_code = f"{secrets.randbelow(1_000_000):06d}"
            waiting = Waiting(user_code=user_code, kind=kind, created_at=self._clock())
            self._waiting[hash_token(device_code)] = waiting
            return device_code, waiting

    def _find(self, user_code: str) -> Waiting:
        """まだ決めていない端末をコードで探す(ロックの中で呼ぶ)。なければ 404。"""
        self._drop_expired()
        for waiting in self._waiting.values():
            if waiting.user_code == user_code and waiting.status == "pending":
                return waiting
        raise not_found("code not found or expired")

    def lookup(self, user_code: str) -> Waiting:
        """コードを出している端末を返す(承認前の確認用)。"""
        with self._lock:
            return self._find(user_code)

    def decide(self, user_code: str, approve: bool, name: str | None, duration: Duration) -> None:
        """承認か拒否をする。"""
        with self._lock:
            waiting = self._find(user_code)
            waiting.status = "approved" if approve else "denied"
            waiting.name = name or DEFAULT_NAMES[waiting.kind]
            waiting.duration = duration

    def poll(self, device_code: str) -> tuple[str, PairedClient | None, str | None]:
        """(状態, 登録した端末, トークン) を返す。トークンは承認後の最初の1回だけ渡す。

        状態は pending / approved / denied / expired。
        """
        key = hash_token(device_code)
        with self._lock:
            self._drop_expired()
            waiting = self._waiting.get(key)
            if waiting is None:
                return "expired", None, None
            if waiting.status == "pending":
                return "pending", None, None
            del self._waiting[key]
        if waiting.status == "denied":
            return "denied", None, None
        ttl = DURATIONS[waiting.duration]
        client, token = self._pairing.register(
            waiting.name,
            kind=waiting.kind,
            expires_at=self._clock() + ttl if ttl else None,
        )
        return "approved", client, token
