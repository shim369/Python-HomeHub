"""API-01 部屋の入出力(項目名は Issue #11 で確定)。"""

from pydantic import BaseModel


class RoomOut(BaseModel):
    id: str
    name: str
