"""共通の入出力定義。"""

from pydantic import BaseModel


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: dict


class ErrorOut(BaseModel):
    """5.3 エラーの共通形式。OpenAPI に載せるための定義。"""

    error: ErrorDetail


class HealthOut(BaseModel):
    status: str
