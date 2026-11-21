"""現在時刻。テストで差し替えやすいよう1か所にまとめる。"""

from datetime import datetime

from app.config import APP_TZ


def now_jst() -> datetime:
    return datetime.now(APP_TZ)
