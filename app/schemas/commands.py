"""API-10 コマンドの入出力(設計書 5.2・SEC-04・SEC-05・SEC-08)。

受け付けるコマンドは固定の値だけ。任意のキーやコマンドは送れない。
- slide_next / slide_prev / slide_end:params なし
- app_launch:params の app_id(API-14 の ID)だけ。パスや引数は受け取らない
- sleep:params なし
"""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.errors import validation_error

Command = Literal["slide_next", "slide_prev", "slide_end", "app_launch", "sleep"]

# コマンドを使うのに必要な capabilities(5.2)
REQUIRED_CAPABILITY = {
    "slide_next": "slide",
    "slide_prev": "slide",
    "slide_end": "slide",
    "app_launch": "app_launch",
    "sleep": "sleep",
}


class AppLaunchParams(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    # APP_SHORTCUTS.APP_ID は英小文字・数字・ハイフン(パスの記号を含む値は受け付けない。SEC-04)
    app_id: str = Field(pattern=r"^[a-z0-9-]{1,32}$")


class NoParams(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class CommandIn(BaseModel):
    """API-10 のリクエスト本文。"""

    model_config = ConfigDict(strict=True, extra="forbid")

    command: Command
    params: dict[str, Any] = Field(default_factory=dict)


class CommandOut(BaseModel):
    """API-10 のレスポンス(202)。"""

    accepted: bool


def validate_params(command: str, params: dict[str, Any]) -> dict[str, Any]:
    """コマンドごとに params を検査する。誤りは 400 VALIDATION_ERROR。"""
    model = AppLaunchParams if command == "app_launch" else NoParams
    try:
        return model.model_validate(params).model_dump()
    except ValidationError as e:
        errors = [{"loc": [str(p) for p in err["loc"]], "msg": err["msg"]} for err in e.errors()]
        raise validation_error(f"invalid params for {command}", {"errors": errors}) from None
