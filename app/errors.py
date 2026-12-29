"""エラーの共通形式(設計書 5.3)。

すべてのエラーを次の形で返す。
    {"error": {"code": "...", "message": "...", "details": {}}}
スタックトレースはレスポンスに含めない(SEC-16)。
"""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("app.error")


class AppError(Exception):
    """アプリ内で発生させるエラー。code と HTTP ステータスは 5.3 の表に従う。"""

    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        """HTTP ステータス、code(5.3)、メッセージ、詳細を受け取る。"""
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}


# 5.3 の表に対応する生成関数
def validation_error(message: str, details: dict | None = None) -> AppError:
    """400 VALIDATION_ERROR(値が範囲外、その家電にない項目など)を作る。"""
    return AppError(400, "VALIDATION_ERROR", message, details)


def not_found(message: str) -> AppError:
    """404 NOT_FOUND(存在しない家電・シーン・通知など)を作る。"""
    return AppError(404, "NOT_FOUND", message)


def device_busy(message: str) -> AppError:
    """409 DEVICE_BUSY(家電が前の命令を処理中)を作る。"""
    return AppError(409, "DEVICE_BUSY", message)


def device_offline(message: str) -> AppError:
    """503 DEVICE_OFFLINE(家電がオフライン)を作る。"""
    return AppError(503, "DEVICE_OFFLINE", message)


def external_api_error(message: str) -> AppError:
    """502 EXTERNAL_API_ERROR(天気API が失敗し、キャッシュもない)を作る。"""
    return AppError(502, "EXTERNAL_API_ERROR", message)


def unauthorized(message: str) -> AppError:
    """401 UNAUTHORIZED(トークンがない、無効、解除済み)を作る。"""
    return AppError(401, "UNAUTHORIZED", message)


def forbidden(message: str) -> AppError:
    """403 FORBIDDEN(PC 以外からの PIN 発行、LAN の外から)を作る。"""
    return AppError(403, "FORBIDDEN", message)


def pairing_failed(reason: str) -> AppError:
    """422 PAIRING_FAILED(PIN が違う・期限切れ・失敗回数の上限)。reason は details に入れる。"""
    return AppError(422, "PAIRING_FAILED", f"pairing failed: {reason}", {"reason": reason})


def login_failed(message: str) -> AppError:
    """422 LOGIN_FAILED(合言葉が違う。5.6)を作る。"""
    return AppError(422, "LOGIN_FAILED", message)


def rate_limited(message: str) -> AppError:
    """429 RATE_LIMITED(リクエスト数の上限を超えた。SEC-12)を作る。"""
    return AppError(429, "RATE_LIMITED", message)


def error_body(code: str, message: str, details: dict | None = None) -> dict:
    """エラーのレスポンスの本文を、5.3 の共通形式で作る。"""
    return {"error": {"code": code, "message": message, "details": details or {}}}


# 5.3 にない HTTP ステータスを Starlette が返したときの code(Issue #10 で確定)
_HTTP_STATUS_TO_CODE = {
    400: "VALIDATION_ERROR",
    404: "NOT_FOUND",
    405: "VALIDATION_ERROR",
}


def register_error_handlers(app: FastAPI) -> None:
    """例外をすべて 5.3 の共通形式のレスポンスに変えるハンドラを登録する。"""

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        """AppError を、その status と code のレスポンスにする。"""
        logger.info("app error", extra={"error_code": exc.code, "path": request.url.path})
        return JSONResponse(
            status_code=exc.status, content=error_body(exc.code, exc.message, exc.details)
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError):
        """FastAPI の入力チェックのエラーを、422 ではなく 400 VALIDATION_ERROR にする。"""
        # FastAPI の既定は 422 だが、5.3 では入力の誤りは 400 VALIDATION_ERROR
        errors = [
            {"loc": [str(p) for p in e.get("loc", [])], "msg": e.get("msg", "")}
            for e in exc.errors()
        ]
        return JSONResponse(
            status_code=400,
            content=error_body("VALIDATION_ERROR", "invalid request", {"errors": errors}),
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException):
        """存在しない URL(404)やメソッド違い(405)などを、共通形式のレスポンスにする。"""
        code = _HTTP_STATUS_TO_CODE.get(exc.status_code, "INTERNAL_ERROR")
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(code, str(exc.detail)),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        """想定外の例外を 500 INTERNAL_ERROR にする。スタックトレースはログだけに出す。"""
        # 8.4: エラーは error.code とスタックトレースを標準出力へ。画面には返さない
        # アクセスログには出ないので、どの API で起きたかが分かるようにパスも出す
        logger.exception(
            "unexpected error", extra={"error_code": "INTERNAL_ERROR", "path": request.url.path}
        )
        return JSONResponse(
            status_code=500, content=error_body("INTERNAL_ERROR", "internal server error")
        )
