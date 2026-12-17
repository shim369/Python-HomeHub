"""API-02・03 家電の入出力(設計書 5.2)。"""

from datetime import datetime
from typing import Any

from pydantic import BaseModel


class DeviceOut(BaseModel):
    id: str
    name: str
    type: str
    room_id: str
    online: bool
    state: dict[str, Any]
    updated_at: datetime
