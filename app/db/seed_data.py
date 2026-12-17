"""初期データ(設計書 6章、ユーザー指示「部屋・家電・シーン3」)。

マイグレーション 0002 から使う。設計書に具体的な値がない家電の ID・名前・初期状態と
シーンの中身は、この内容で確定した(Issue #6・#7)。
設計書にある値: ac-living / living(5.2)。
PC(pc-study)と書斎(study)は、PC 操作の機能を外したときに消した(マイグレーション 0004)。
"""

ROOMS = [
    {"ROOM_ID": "living", "NAME": "リビング", "SORT_NO": 1},
    {"ROOM_ID": "bedroom", "NAME": "寝室", "SORT_NO": 2},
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
