"""古いデータの削除(設計書 10.2、Issue #40)。

- DEVICE_STATE_LOGS は 30 日を過ぎたものを削除する
- 解除した端末(PAIRED_CLIENTS)は、解除から 30 日後に削除する

サーバの起動中、1 日に 1 回動かす(起動直後にも 1 回)。
"""

import asyncio
import contextlib
import logging
from collections.abc import Callable
from datetime import datetime, timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session, sessionmaker

from app.clock import now_jst
from app.db.models import DeviceStateLog, PairedClient

logger = logging.getLogger("app.maintenance")

RETENTION = timedelta(days=30)
CLEANUP_INTERVAL_SEC = 24 * 60 * 60


def cleanup(session_factory: sessionmaker[Session], now: datetime) -> tuple[int, int]:
    """古い履歴と解除済みの端末を消し、(消した履歴の数, 消した端末の数) を返す。"""
    border = now - RETENTION
    with session_factory() as session:
        logs = session.execute(delete(DeviceStateLog).where(DeviceStateLog.created_at < border))
        clients = session.execute(
            delete(PairedClient).where(
                PairedClient.revoked.is_(True), PairedClient.revoked_at < border
            )
        )
        session.commit()
        return logs.rowcount or 0, clients.rowcount or 0


async def run_cleanup_forever(
    session_factory: sessionmaker[Session],
    interval: float = CLEANUP_INTERVAL_SEC,
    clock: Callable[[], datetime] = now_jst,
) -> None:
    """起動直後と、その後 interval 秒ごとに cleanup する。失敗しても止めない。"""
    while True:
        try:
            logs, clients = await asyncio.to_thread(cleanup, session_factory, clock())
            if logs or clients:
                logger.info("cleanup: %d logs, %d clients", logs, clients)
        except Exception:
            logger.exception("cleanup failed")
        await asyncio.sleep(interval)


@contextlib.asynccontextmanager
async def running_cleanup(session_factory: sessionmaker[Session], enabled: bool = True):
    """削除の定期実行をバックグラウンドで動かし、終了時に止める。"""
    task = asyncio.create_task(run_cleanup_forever(session_factory)) if enabled else None
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
