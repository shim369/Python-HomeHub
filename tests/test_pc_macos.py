"""PC 操作ドライバ(macOS)(7.5・9.1)のテスト。

osascript・pyautogui・psutil・open・pmset は差し替え、実際には動かさない。
正しい呼び出しになっているかだけを確かめる(9.1)。
"""

from concurrent.futures import Future

import pytest

from app.drivers.pc_macos import PcMacDriver, parse_volume_settings
from app.errors import AppError
from tests.conftest import FakeClock

STATE = {"volume": 40, "muted": False, "cpu_percent": 0.0, "memory_percent": 0.0}


class ImmediateExecutor:
    """submit した関数をその場で実行する(スレッドを使わない)。"""

    def __init__(self):
        """実行した関数の数を数える。"""
        self.submitted = 0

    def submit(self, fn):
        """関数を実行し、結果を Future に入れて返す。"""
        self.submitted += 1
        future = Future()
        try:
            future.set_result(fn())
        except Exception as e:
            future.set_exception(e)
        return future


def make_driver(
    trusted=True,
    volume_text="output volume:55, input volume:50, alert volume:100, output muted:true",
):
    """呼び出しを記録する差し替えを使ったドライバ。"""
    calls = []

    def runner(args):
        calls.append(("run", args))
        if args[:2] == ["osascript", "-e"] and args[2] == "get volume settings":
            return volume_text
        return ""

    driver = PcMacDriver(
        "pc-study",
        STATE,
        runner=runner,
        keypress=lambda key: calls.append(("key", key)),
        metrics=lambda: (12.34, 63.06),
        trusted=lambda: trusted,
        executor=ImmediateExecutor(),
        sleep=lambda sec: calls.append(("sleep", sec)),
    )
    return driver, calls


def test_parse_volume_settings():
    """osascript の get volume settings の出力から、音量とミュートを読む。"""
    assert parse_volume_settings(
        "output volume:40, input volume:75, alert volume:100, output muted:false"
    ) == (40, False)
    with pytest.raises(ValueError):
        parse_volume_settings("missing value")


def test_capabilities_without_accessibility_drops_slide():
    """アクセシビリティの許可がなければ slide を外す(7.5)。"""
    assert make_driver(trusted=True)[0].capabilities() == ["volume", "slide", "app_launch", "sleep"]
    assert make_driver(trusted=False)[0].capabilities() == ["volume", "app_launch", "sleep"]


def test_volume_and_mute_use_osascript():
    """音量・ミュートは osascript で設定する。"""
    driver, calls = make_driver()
    assert driver.apply({"volume": 70, "muted": True}) == {"volume": 70, "muted": True}
    assert calls == [
        ("run", ["osascript", "-e", "set volume output volume 70"]),
        ("run", ["osascript", "-e", "set volume output muted true"]),
    ]


def test_metrics_are_read_only():
    """CPU・メモリは変えられない。"""
    with pytest.raises(AppError) as e:
        make_driver()[0].apply({"cpu_percent": 1.0})
    assert e.value.code == "VALIDATION_ERROR"


def test_tick_reads_metrics_and_volume_every_2_seconds():
    """2秒ごとに CPU・メモリ(psutil)と音量(osascript)を読む。Mac 側の変更も反映する。"""
    driver, calls = make_driver()
    clock = FakeClock()
    assert driver.tick(clock()) == {
        "cpu_percent": 12.3,
        "memory_percent": 63.1,
        "volume": 55,
        "muted": True,
    }
    clock.advance(1)
    assert driver.tick(clock()) == {}
    clock.advance(1)
    driver.tick(clock())
    assert calls.count(("run", ["osascript", "-e", "get volume settings"])) == 2


def test_tick_survives_volume_read_failure():
    """音量が読めなくても CPU・メモリは返す。"""
    driver, _ = make_driver(volume_text="broken")
    assert driver.tick(FakeClock()()) == {"cpu_percent": 12.3, "memory_percent": 63.1}


@pytest.mark.parametrize(
    ("command", "key"), [("slide_next", "right"), ("slide_prev", "left"), ("slide_end", "esc")]
)
def test_slide_keys(command, key):
    """スライド送りは固定の3つのキーだけを送る(SEC-05)。"""
    driver, calls = make_driver()
    driver.run_command(command, {})
    assert calls == [("key", key)]


def test_slide_without_accessibility_is_unavailable():
    """許可がないのにスライド送りを頼まれたら 503 PC_CONTROL_UNAVAILABLE。"""
    driver, calls = make_driver(trusted=False)
    with pytest.raises(AppError) as e:
        driver.run_command("slide_next", {})
    assert e.value.code == "PC_CONTROL_UNAVAILABLE"
    assert calls == []


def test_app_launch_uses_open_without_shell():
    """アプリ起動は open -a にアプリ名だけを渡す(shell を使わない。SEC-04)。"""
    driver, calls = make_driver()
    driver.run_command("app_launch", {"app_id": "keynote", "app_name": "Keynote"})
    assert calls == [("run", ["open", "-a", "Keynote"])]


def test_sleep_runs_pmset_after_1_second():
    """スリープは 1 秒待ってから pmset sleepnow(7.5)。"""
    driver, calls = make_driver()
    driver.run_command("sleep", {})
    assert calls == [("sleep", 1.0), ("run", ["pmset", "sleepnow"])]


def test_unknown_command():
    """未定義のコマンドは 400。"""
    with pytest.raises(AppError) as e:
        make_driver()[0].run_command("rm", {})
    assert e.value.code == "VALIDATION_ERROR"


def test_os_failure_is_pc_control_unavailable():
    """OS 側の操作が失敗したら 503 PC_CONTROL_UNAVAILABLE(5.3)。"""

    def failing(args):
        raise RuntimeError("osascript failed")

    driver = PcMacDriver(
        "pc", STATE, runner=failing, trusted=lambda: True, executor=ImmediateExecutor()
    )
    with pytest.raises(AppError) as e:
        driver.apply({"volume": 10})
    assert e.value.code == "PC_CONTROL_UNAVAILABLE"
