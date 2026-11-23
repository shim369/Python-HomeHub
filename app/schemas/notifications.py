"""API-07・08 通知の入出力(Issue #16 で確定)。"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, field_validator


class NotificationOut(BaseModel):
    id: int
    device_id: str | None
    level: Literal["info", "warn", "alert"]
    message: str
    read: bool
    created_at: datetime


class NotificationPatch(BaseModel):
    """API-08 既読にする。本文は {"read": true} だけ(Issue #16 で確定)。"""

    model_config = ConfigDict(strict=True, extra="forbid")

    # Literal[True] だと 1 も通ってしまう(1 == True)ため、厳密な bool で受けて True だけを許す
    read: bool

    @field_validator("read")
    @classmethod
    def _only_true(cls, value: bool) -> bool:
        """read に true 以外が来たら入力エラーにする(未読には戻せない)。"""
        if value is not True:
            raise ValueError("only true is allowed")
        return value
