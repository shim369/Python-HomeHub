"""API-13 死活監視(設計書 5.1)。SC-08 の「再試行」で使う。"""

from fastapi import APIRouter

from app.schemas.common import HealthOut

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthOut, summary="API-13 死活監視")
def health() -> HealthOut:
    """API-13 サーバが動いていることを返す(死活監視)。"""
    return HealthOut(status="ok")
