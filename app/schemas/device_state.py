"""家電の状態変更の入力検査(設計書 7.1、5.3 VALIDATION_ERROR、SEC-08)。

変える項目だけを受け取る(5.2 API-04 と同じ形)。家電の種類ごとに受け付ける項目と
値の範囲を決め、それ以外(未定義の項目・読み取りのみの項目・範囲外)は 400 にする。
シーンの実行(SCENE_ACTIONS.ACTION_JSON は API-04 と同じ形)で使う。

型は厳密に検査する(true の代わりに 1、数値の代わりに文字列、などは受け付けない)。
"""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.errors import validation_error


class _StateChange(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class LightChange(_StateChange):
    power: bool | None = None
    brightness: int | None = Field(None, ge=10, le=100, multiple_of=10)


class AirconChange(_StateChange):
    power: bool | None = None
    mode: Literal["cool", "heat", "dry", "auto"] | None = None
    target_temp: float | None = Field(None, ge=16.0, le=30.0, multiple_of=0.5)


class CurtainChange(_StateChange):
    position: int | None = Field(None, ge=0, le=100)


class DoorbellChange(_StateChange):
    """ドアホンは操作不可(7.1)。どの項目も受け付けない。"""


class PcChange(_StateChange):
    volume: int | None = Field(None, ge=0, le=100)
    muted: bool | None = None


STATE_CHANGE_MODELS: dict[str, type[_StateChange]] = {
    "light": LightChange,
    "aircon": AirconChange,
    "curtain": CurtainChange,
    "doorbell": DoorbellChange,
    "pc": PcChange,
}


def validate_state_change(device_type: str, payload: Any) -> dict[str, Any]:
    """検査して、送られた項目だけの dict を返す。誤りは AppError(400) を投げる。"""
    model = STATE_CHANGE_MODELS[device_type]
    if not isinstance(payload, dict):
        raise validation_error("state change must be an object")
    try:
        changes = model.model_validate(payload).model_dump(exclude_unset=True)
    except ValidationError as e:
        errors = [{"loc": [str(p) for p in err["loc"]], "msg": err["msg"]} for err in e.errors()]
        raise validation_error(
            f"invalid state change for {device_type}", {"errors": errors}
        ) from None
    nulls = [k for k, v in changes.items() if v is None]
    if nulls:
        raise validation_error("null is not allowed", {"fields": nulls})
    if not changes:
        # 変える項目が1つもない(Issue #14 で 400 に確定)
        raise validation_error("no fields to change")
    return changes
