"""PC 操作ドライバ(macOS)(設計書 7.5)。サーバを動かしている Mac 自身を操作する。

| 操作 | 実装 |
| --- | --- |
| 音量・ミュート | osascript(set volume / get volume settings) |
| スライド送り | pyautogui.press(right / left / esc)。前面のウィンドウに送る |
| アプリ起動 | open -a APP_NAME(APP_SHORTCUTS にあるものだけ。shell=False。SEC-04) |
| スリープ | pmset sleepnow(202 を返してから 1 秒後) |
| CPU・メモリ | psutil |
| ネットワークの接続 | psutil(en で始まるインターフェースが IPv4 を持つか。#51) |

- PC への操作は専用のスレッド 1 本で順番に行う(同時に操作しても結果が混ざらない)
- CPU・メモリ・音量・ネットワークの接続は 2 秒ごとに取得し、変化があれば
  DeviceService が SSE で知らせる
- アクセシビリティの許可がないとキー送信が効かないので、起動時に確かめ、なければ slide を
  capabilities から外してログに手順を出す
- 外部コマンド・キー送信・メトリクス取得は差し替えられる(テストでは実際に動かさない。9.1)
"""

import concurrent.futures
import ctypes
import logging
import re
import subprocess
import time
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from app.drivers.base import DeviceDriver
from app.errors import pc_control_unavailable, validation_error

# 読み取りのみの項目(7.1)
READ_ONLY = {"cpu_percent", "memory_percent", "network"}

logger = logging.getLogger("app.drivers.pc_macos")

METRICS_INTERVAL = timedelta(seconds=2)  # 7.5 2秒ごと
SLEEP_DELAY_SEC = 1.0  # 7.5 202 を返してから1秒後にスリープ
COMMAND_TIMEOUT_SEC = 5.0

# スライド送りで送るキー(SEC-05:固定の3種類だけ)
SLIDE_KEYS = {"slide_next": "right", "slide_prev": "left", "slide_end": "esc"}

Runner = Callable[[list[str]], str]


def run_command(args: list[str]) -> str:
    """外部コマンドを shell を使わずに実行し、標準出力を返す。失敗したら例外。"""
    result = subprocess.run(
        args, capture_output=True, text=True, timeout=COMMAND_TIMEOUT_SEC, check=True
    )
    return result.stdout


def press_key(key: str) -> None:
    """前面のウィンドウにキーを1回送る(pyautogui は画面が必要なため、使うときに読み込む)。"""
    import pyautogui

    pyautogui.press(key)


def read_metrics() -> tuple[float, float]:
    """CPU 使用率とメモリ使用率(%)。"""
    import psutil

    return float(psutil.cpu_percent(interval=None)), float(psutil.virtual_memory().percent)


def network_connected() -> bool:
    """Mac が Wi-Fi か有線でネットワークにつながっているか(7.5)。

    名前が en で始まるインターフェース(Wi-Fi・有線)のどれかが、つながっていて IPv4 アドレスを
    持っていれば True。自動で振られる 169.254.x.x は数えない。Docker・VPN などの仮想の
    インターフェース(bridge・utun など)は見ない。
    """
    import socket

    import psutil

    stats = psutil.net_if_stats()
    for name, addrs in psutil.net_if_addrs().items():
        if not name.startswith("en") or not (name in stats and stats[name].isup):
            continue
        for a in addrs:
            if a.family == socket.AF_INET and not a.address.startswith("169.254."):
                return True
    return False


def accessibility_trusted() -> bool:
    """このプロセス(を起動したアプリ)にアクセシビリティの許可があるか。"""
    try:
        lib = ctypes.cdll.LoadLibrary(
            "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices"
        )
        lib.AXIsProcessTrusted.restype = ctypes.c_bool
        return bool(lib.AXIsProcessTrusted())
    except OSError:
        return False


def parse_volume_settings(text: str) -> tuple[int, bool]:
    """「output volume:40, ..., output muted:false」を (40, False) にする(get volume settings)。"""
    volume = re.search(r"output volume:(\d+)", text)
    muted = re.search(r"output muted:(true|false)", text)
    if not volume or not muted:
        raise ValueError(f"unexpected volume settings: {text!r}")
    return int(volume.group(1)), muted.group(1) == "true"


class PcMacDriver(DeviceDriver):
    device_type = "pc"

    def __init__(
        self,
        device_id: str,
        state: dict[str, Any],
        *,
        runner: Runner = run_command,
        keypress: Callable[[str], None] = press_key,
        metrics: Callable[[], tuple[float, float]] = read_metrics,
        trusted: Callable[[], bool] = accessibility_trusted,
        network: Callable[[], bool] = network_connected,
        executor: concurrent.futures.Executor | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ):
        """操作に使う関数(テストで差し替える)と、操作を順番に行うスレッドを用意する。"""
        super().__init__(device_id, state)
        self._runner = runner
        self._keypress = keypress
        self._metrics = metrics
        self._network = network
        self._sleep = sleep
        self._executor = executor or concurrent.futures.ThreadPoolExecutor(
            max_workers=1, thread_name_prefix="pc-control"
        )
        self._last_metrics_at: datetime | None = None
        self._can_slide = trusted()
        if not self._can_slide:
            logger.warning(
                "accessibility permission is missing: slide control is disabled. "
                "System Settings > Privacy & Security > Accessibility で、"
                "サーバを起動したアプリ(ターミナルや VS Code)を許可してください"
            )

    def capabilities(self) -> list[str]:
        """使える操作の一覧。アクセシビリティの許可がなければ slide を外す(7.5)。"""
        caps = ["volume", "app_launch", "sleep"]
        if self._can_slide:
            caps.insert(1, "slide")
        return caps

    def _call(self, fn: Callable[[], Any]) -> Any:
        """PC 操作用のスレッドで実行し、終わるまで待つ。失敗したら 503 PC_CONTROL_UNAVAILABLE。"""
        future = self._executor.submit(fn)
        try:
            return future.result(timeout=COMMAND_TIMEOUT_SEC)
        except Exception as e:
            logger.warning("pc control failed: %s", type(e).__name__)
            raise pc_control_unavailable("failed to control the pc") from None

    def apply(self, changes: dict[str, Any]) -> dict[str, Any]:
        """音量・ミュートを Mac に反映し、変わった項目を返す。READ_ONLY の項目は変えられない。"""
        if READ_ONLY & changes.keys():
            raise validation_error("cpu_percent, memory_percent and network are read-only")
        if "volume" in changes:
            volume = int(changes["volume"])
            self._call(
                lambda: self._runner(["osascript", "-e", f"set volume output volume {volume}"])
            )
        if "muted" in changes:
            muted = "true" if changes["muted"] else "false"
            self._call(
                lambda: self._runner(["osascript", "-e", f"set volume output muted {muted}"])
            )
        return self._update(changes)

    def tick(self, now: datetime) -> dict[str, Any]:
        """2秒ごとに CPU・メモリ・音量・ネットワークの接続を取得する。

        Mac 側で直接変えた音量も、ここで画面に反映される。
        """
        if self._last_metrics_at is not None and now - self._last_metrics_at < METRICS_INTERVAL:
            return {}
        self._last_metrics_at = now
        values: dict[str, Any] = {}
        try:
            cpu, memory = self._metrics()
            values.update(cpu_percent=round(cpu, 1), memory_percent=round(memory, 1))
        except Exception as e:  # pragma: no cover - psutil が失敗することはまれ
            logger.warning("failed to read metrics: %s", type(e).__name__)
        try:
            volume, muted = parse_volume_settings(
                self._call(lambda: self._runner(["osascript", "-e", "get volume settings"]))
            )
            values.update(volume=volume, muted=muted)
        except Exception as e:
            logger.warning("failed to read volume: %s", type(e).__name__)
        try:
            values["network"] = bool(self._network())
        except Exception as e:  # pragma: no cover - psutil が失敗することはまれ
            logger.warning("failed to read network: %s", type(e).__name__)
        return self._update(values)

    def run_command(self, command: str, params: dict[str, Any]) -> None:
        """コマンド(API-10)を実行する。app_launch の params の app_name は open -a に渡す名前。"""
        if command in SLIDE_KEYS:
            if not self._can_slide:
                raise pc_control_unavailable("accessibility permission is missing")
            key = SLIDE_KEYS[command]
            self._call(lambda: self._keypress(key))
        elif command == "app_launch":
            app_name = params["app_name"]
            self._call(lambda: self._runner(["open", "-a", app_name]))
        elif command == "sleep":
            # スリープするとサーバも止まるので、202 を返してから1秒後に実行する(7.5)。待たない
            def go_to_sleep() -> None:
                self._sleep(SLEEP_DELAY_SEC)
                self._runner(["pmset", "sleepnow"])

            self._executor.submit(go_to_sleep)
        else:
            raise validation_error(f"unknown command: {command}")
