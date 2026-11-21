"""API-11 表示設定の入出力(8.3。値は docs/db/tables.md の SETTINGS に対応)。"""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class DisplaySettings(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    font_size: Literal["standard", "large"]
    high_contrast: bool
    reduce_motion: bool
