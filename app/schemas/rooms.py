"""API-01 部屋の入出力(項目名は仮 Q-API-02)。"""

from pydantic import BaseModel


class RoomOut(BaseModel):
    id: str
    name: str
