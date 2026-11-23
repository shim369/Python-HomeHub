"""API-11 表示設定(設計書 5.1・8.3)。SETTINGS は1行のみ。"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.clock import now_jst
from app.db.models import Setting
from app.deps import get_session
from app.schemas.settings import DisplaySettings

router = APIRouter(tags=["settings"])

SETTING_ROW_ID = 1


def _to_out(row: Setting) -> DisplaySettings:
    """SETTINGS の行を、API で返す形に変える。"""
    return DisplaySettings(
        font_size=row.font_size, high_contrast=row.high_contrast, reduce_motion=row.reduce_motion
    )


@router.get("/settings", response_model=DisplaySettings, summary="API-11 表示設定の取得")
def get_settings(session: Session = Depends(get_session)) -> DisplaySettings:
    """API-11 表示設定(文字サイズ・ハイコントラスト・動きを減らす)を返す。"""
    return _to_out(session.get_one(Setting, SETTING_ROW_ID))


@router.put("/settings", response_model=DisplaySettings, summary="API-11 表示設定の変更")
def put_settings(body: DisplaySettings, session: Session = Depends(get_session)) -> DisplaySettings:
    """API-11 表示設定をまるごと置き換え、更新後の設定を返す。"""
    row = session.get_one(Setting, SETTING_ROW_ID)
    row.font_size = body.font_size
    row.high_contrast = body.high_contrast
    row.reduce_motion = body.reduce_motion
    row.updated_at = now_jst()
    session.commit()
    return _to_out(row)
