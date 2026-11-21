"""API-05・06 シーンの入出力(API-05 は Issue #11、API-06 は Issue #18 で確定)。"""

from typing import Any

from pydantic import BaseModel


class SceneActionOut(BaseModel):
    device_id: str
    #: API-04 と同じ形の変更内容(6.2 SCENE_ACTIONS.ACTION_JSON)
    changes: dict[str, Any]


class SceneOut(BaseModel):
    id: str
    name: str
    actions: list[SceneActionOut]


class SceneRunOut(BaseModel):
    scene_id: str
    executed_actions: int
