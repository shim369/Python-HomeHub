"""古いデータの削除(設計書 10.2、Issue #40)。

- DEVICE_STATE_LOGS は 30 日を過ぎたものを削除する
- 解除した端末と期限の切れた端末(PAIRED_CLIENTS)は、それから 30 日後に削除する
  (cloud モードで 90 日使わず解除になった端末も同じ。5.6)

サーバの起動中、1 日に 1 回動かす(起動直後にも 1 回)。

demo モードでは、家電・シーン・通知を 1 時間ごとに初期状態に戻す(SEC-11 公開デモの荒らし対策)。
"""

import asyncio
import contextlib
import logging
from collections.abc import Callable
from datetime import datetime, timedelta

from sqlalchemy import and_, delete, func, or_
from sqlalchemy.orm import Session, sessionmaker

from app.clock import now_jst
from app.db import seed_data
from app.db.models import DeviceStateLog, Notification, PairedClient, Scene, SceneAction

logger = logging.getLogger("app.maintenance")

RETENTION = timedelta(days=30)
CLEANUP_INTERVAL_SEC = 24 * 60 * 60
DEMO_RESET_INTERVAL_SEC = 60 * 60  # SEC-11 1時間ごと


def cleanup(
    session_factory: sessionmaker[Session], now: datetime, idle_limit: timedelta | None = None
) -> tuple[int, int]:
    """古い履歴と使えなくなった端末を消し、(消した履歴の数, 消した端末の数) を返す。

    idle_limit: これより長く使っていない端末は解除とみなす(cloud モード。PairingService と同じ値)
    """
    border = now - RETENTION
    ended = [
        and_(
            PairedClient.revoked == True,  # noqa: E712 Oracle は IS で比べられない
            PairedClient.revoked_at < border,
        ),
        PairedClient.expires_at < border,
    ]
    if idle_limit:
        last_used = func.coalesce(PairedClient.last_used_at, PairedClient.created_at)
        ended.append(last_used < border - idle_limit)
    with session_factory() as session:
        logs = session.execute(delete(DeviceStateLog).where(DeviceStateLog.created_at < border))
        clients = session.execute(delete(PairedClient).where(or_(*ended)))
        session.commit()
        return logs.rowcount or 0, clients.rowcount or 0


async def run_cleanup_forever(
    session_factory: sessionmaker[Session],
    interval: float = CLEANUP_INTERVAL_SEC,
    clock: Callable[[], datetime] = now_jst,
    idle_limit: timedelta | None = None,
) -> None:
    """起動直後と、その後 interval 秒ごとに cleanup する。失敗しても止めない。"""
    while True:
        try:
            logs, clients = await asyncio.to_thread(cleanup, session_factory, clock(), idle_limit)
            if logs or clients:
                logger.info("cleanup: %d logs, %d clients", logs, clients)
        except Exception:
            logger.exception("cleanup failed")
        await asyncio.sleep(interval)


@contextlib.asynccontextmanager
async def running_cleanup(
    session_factory: sessionmaker[Session],
    enabled: bool = True,
    idle_limit: timedelta | None = None,
):
    """削除の定期実行をバックグラウンドで動かし、終了時に止める。"""
    task = (
        asyncio.create_task(run_cleanup_forever(session_factory, idle_limit=idle_limit))
        if enabled
        else None
    )
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task


def initial_device_states() -> dict[str, dict]:
    """初期データ(app/db/seed_data.py)の家電の状態。"""
    return {device_id: dict(state) for device_id, _room, _name, _type, state in seed_data.DEVICES}


def reset_demo(session_factory: sessionmaker[Session], device_service) -> None:
    """家電・シーン・通知を初期状態に戻す(SEC-11)。

    - 家電:状態を初期データに戻し、オンラインにする(DeviceService.reset_states)
    - シーン:初期データで作り直す(API では変えられないが、設計書どおり戻す)
    - 通知:すべて消す
    表示設定・接続中の端末・状態の履歴は戻さない(SEC-11)。
    """
    device_service.reset_states(initial_device_states())
    with session_factory() as session:
        session.execute(delete(Notification))
        session.execute(delete(SceneAction))
        session.execute(delete(Scene))
        session.flush()
        for row in seed_data.SCENES:
            session.add(Scene(scene_id=row["SCENE_ID"], name=row["NAME"], sort_no=row["SORT_NO"]))
        session.flush()
        for scene_id, seq_no, device_id, action in seed_data.SCENE_ACTIONS:
            session.add(
                SceneAction(scene_id=scene_id, seq_no=seq_no, device_id=device_id, action=action)
            )
        session.commit()


async def run_demo_reset_forever(
    session_factory: sessionmaker[Session],
    device_service,
    interval: float = DEMO_RESET_INTERVAL_SEC,
) -> None:
    """interval 秒ごとに reset_demo する。失敗しても止めない。"""
    while True:
        await asyncio.sleep(interval)
        try:
            await asyncio.to_thread(reset_demo, session_factory, device_service)
            logger.info("demo reset done")
        except Exception:
            logger.exception("demo reset failed")


@contextlib.asynccontextmanager
async def running_demo_reset(
    session_factory: sessionmaker[Session], device_service, enabled: bool = True
):
    """demo のリセットをバックグラウンドで動かし、終了時に止める。"""
    task = (
        asyncio.create_task(run_demo_reset_forever(session_factory, device_service))
        if enabled
        else None
    )
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
