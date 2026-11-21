"""API-02・03・14 家電の入出力(設計書 5.2)。"""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, model_serializer


class DeviceOut(BaseModel):
    id: str
    name: str
    type: str
    room_id: str
    online: bool
    state: dict[str, Any]
    #: PC のときだけ返す(5.2 のエアコンの例にはないため。Q-API-03)
    capabilities: list[str] | None = None
    updated_at: datetime

    @model_serializer(mode="wrap")
    def _drop_capabilities_if_none(self, handler):
        data = handler(self)
        if data.get("capabilities") is None:
            data.pop("capabilities", None)
        return data


class AppOut(BaseModel):
    """API-14 起動を許可したアプリ。APP_NAME(open -a に渡す名前)は返さない(Q-API-06)。"""

    id: str
    name: str
