"""状態変更の入力検査(7.1・SEC-08)のテスト。"""

import pytest

from app.errors import AppError
from app.schemas.device_state import validate_state_change


@pytest.mark.parametrize(
    ("device_type", "payload"),
    [
        ("light", {"power": True}),
        ("light", {"brightness": 10}),
        ("light", {"brightness": 100}),
        ("aircon", {"target_temp": 16.0}),
        ("aircon", {"target_temp": 30}),
        ("aircon", {"target_temp": 25.5, "mode": "dry", "power": True}),
        ("curtain", {"position": 0}),
        ("curtain", {"position": 100}),
        ("pc", {"volume": 0}),
        ("pc", {"volume": 100, "muted": True}),
    ],
)
def test_valid(device_type, payload):
    """範囲内の正しい変更は、送った項目だけがそのまま返る。"""
    assert validate_state_change(device_type, payload) == payload


@pytest.mark.parametrize(
    ("device_type", "payload"),
    [
        ("light", {"brightness": 5}),  # 範囲外
        ("light", {"brightness": 110}),
        ("light", {"brightness": 55}),  # 10%刻みでない
        ("light", {"power": 1}),  # 真偽値でない
        ("light", {"power": "true"}),
        ("aircon", {"target_temp": 15.5}),
        ("aircon", {"target_temp": 30.5}),
        ("aircon", {"target_temp": 25.3}),  # 0.5℃刻みでない
        ("aircon", {"mode": "fan"}),
        ("aircon", {"current_temp": 20.0}),  # 読み取りのみ
        ("curtain", {"position": -1}),
        ("curtain", {"position": 101}),
        ("curtain", {"moving": True}),  # 読み取りのみ
        ("doorbell", {"last_ring_at": "2026-01-01"}),  # 操作不可
        ("pc", {"volume": 101}),
        ("pc", {"volume": -1}),
        ("pc", {"cpu_percent": 10.0}),  # 読み取りのみ
        ("light", {"power": None}),  # null
        ("light", {}),  # 変える項目がない
        ("light", ["power"]),  # オブジェクトでない
        ("light", {"name": "<script>alert(1)</script>"}),  # 未定義の項目
    ],
)
def test_invalid(device_type, payload):
    """範囲外・刻み違い・型違い・読み取りのみ・未定義・null・空の変更は 400(SEC-08)。"""
    with pytest.raises(AppError) as e:
        validate_state_change(device_type, payload)
    assert e.value.status == 400
    assert e.value.code == "VALIDATION_ERROR"
