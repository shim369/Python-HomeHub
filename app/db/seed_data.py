"""初期データ(設計書 6章、ユーザー指示「部屋3・家電5・シーン3・許可アプリ」)。

マイグレーション 0002 から使う。ID・名前・初期状態・シーンの中身は設計書に
具体的な値がないものが多く、仮の値にしている(docs/questions.md Q-DB-02, Q-DB-03)。
設計書にある値: ac-living / pc-study / living / study(5.2)。
"""

from pathlib import Path

import yaml

from app.config import BASE_DIR

APPS_YAML = BASE_DIR / "config" / "apps.yaml"

ROOMS = [
    {"ROOM_ID": "living", "NAME": "リビング", "SORT_NO": 1},
    {"ROOM_ID": "bedroom", "NAME": "寝室", "SORT_NO": 2},
    {"ROOM_ID": "study", "NAME": "書斎", "SORT_NO": 3},
]

# (DEVICE_ID, ROOM_ID, NAME, DEVICE_TYPE, 初期状態)
DEVICES = [
    ("light-living", "living", "リビングの照明", "light", {"power": False, "brightness": 100}),
    (
        "ac-living",
        "living",
        "リビングのエアコン",
        "aircon",
        {"power": False, "mode": "cool", "target_temp": 26.0, "current_temp": 27.5},
    ),
    ("curtain-bedroom", "bedroom", "寝室のカーテン", "curtain", {"position": 100, "moving": False}),
    ("doorbell-living", "living", "ドアホン", "doorbell", {"last_ring_at": None}),
    (
        "pc-study",
        "study",
        "書斎のPC",
        "pc",
        {"volume": 40, "muted": False, "cpu_percent": 0.0, "memory_percent": 0.0},
    ),
]

SCENES = [
    {"SCENE_ID": "good-night", "NAME": "おやすみ", "SORT_NO": 1},
    {"SCENE_ID": "away", "NAME": "外出", "SORT_NO": 2},
    {"SCENE_ID": "movie", "NAME": "映画モード", "SORT_NO": 3},
]

# (SCENE_ID, SEQ_NO, DEVICE_ID, ACTION_JSON) ACTION_JSON は API-04 と同じ形
SCENE_ACTIONS = [
    ("good-night", 1, "light-living", {"power": False}),
    ("good-night", 2, "curtain-bedroom", {"position": 0}),
    ("away", 1, "light-living", {"power": False}),
    ("away", 2, "ac-living", {"power": False}),
    ("away", 3, "curtain-bedroom", {"position": 0}),
    ("movie", 1, "light-living", {"power": True, "brightness": 30}),
    ("movie", 2, "curtain-bedroom", {"position": 0}),
]

SETTINGS = {
    "SETTING_ID": 1,
    "FONT_SIZE_CD": "standard",
    "HIGH_CONTRAST_FLG": False,
    "REDUCE_MOTION_FLG": False,
}


def load_apps(path: Path = APPS_YAML) -> list[dict]:
    """config/apps.yaml を APP_SHORTCUTS の行に変換する。"""
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    device_id = data["device_id"]
    return [
        {
            "APP_ID": app["id"],
            "DEVICE_ID": device_id,
            "NAME": app["name"],
            "APP_NAME": app["app_name"],
            "SORT_NO": i,
        }
        for i, app in enumerate(data["apps"], start=1)
    ]
