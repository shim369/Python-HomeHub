"""ログの設定(設計書 8.4)。

APIアクセスとアプリエラーを標準出力にJSON形式で出す。
10.2 に従い、アクセスログにはパスとステータスだけを出し、状態やトークンは出さない。
"""

import json
import logging
import sys
import time
from datetime import UTC, datetime

from fastapi import FastAPI, Request

_EXTRA_KEYS = ("method", "path", "status", "duration_ms", "error_code")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        """ログ1件を、時刻・レベル・メッセージなどを含む1行の JSON にする。"""
        data = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key in _EXTRA_KEYS:
            if hasattr(record, key):
                data[key] = getattr(record, key)
        if record.exc_info:
            data["stack"] = self.formatException(record.exc_info)
        return json.dumps(data, ensure_ascii=False)


def setup_logging() -> None:
    """app のログを標準出力に JSON で出すようにする。2回呼んでも重複しない。"""
    root = logging.getLogger("app")
    if any(isinstance(h.formatter, JsonFormatter) for h in root.handlers):
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root.addHandler(handler)
    root.setLevel(logging.INFO)
    root.propagate = False


access_logger = logging.getLogger("app.access")


def register_access_log(app: FastAPI) -> None:
    """API へのアクセスを1件ずつログに出すミドルウェアを登録する。"""

    @app.middleware("http")
    async def access_log(request: Request, call_next):
        """メソッド・パス・ステータス・処理時間(ms)をログに出す。"""
        start = time.perf_counter()
        response = await call_next(request)
        access_logger.info(
            "access",
            extra={
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "duration_ms": round((time.perf_counter() - start) * 1000, 1),
            },
        )
        return response
