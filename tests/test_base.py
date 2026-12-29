"""土台(1.3 APP_MODE、5.3 エラー形式、静的配信、API-13)のテスト。"""

import logging

from fastapi.testclient import TestClient

import app.main
from app.config import Settings
from app.main import create_app

# local モードでは LAN の外からの接続を拒否するので、テストの接続元を PC 自身にする(SEC-03)
LOCALHOST = ("127.0.0.1", 50000)


def make_client(mode: str = "local") -> TestClient:
    """指定した APP_MODE のアプリにつながるクライアントを返す。"""
    return TestClient(
        create_app(Settings(app_mode=mode)), raise_server_exceptions=False, client=LOCALHOST
    )


def test_shared_files_are_served(tmp_path, monkeypatch):
    """web/shared/ のファイルが /shared/ で JavaScript として配信される(#43)。"""
    # リポジトリに試験用のファイルを置かないよう、配信元を一時ディレクトリに差し替える
    for name in ("tv", "remote", "shared/js"):
        (tmp_path / name).mkdir(parents=True)
    (tmp_path / "shared/js/api.js").write_text("export const x = 1;\n", encoding="utf-8")
    monkeypatch.setattr(app.main, "WEB_DIR", tmp_path)
    client = TestClient(create_app(Settings()), raise_server_exceptions=False, client=LOCALHOST)

    res = client.get("/shared/js/api.js")
    assert res.status_code == 200
    assert "javascript" in res.headers["content-type"]
    assert res.text == "export const x = 1;\n"


def test_shared_directory_exists_in_repository():
    """web/shared/js がリポジトリにある(ないと起動時にエラーになる)。"""
    # 空のディレクトリは Git に残らないため、web/shared/js/.gitkeep を置いている
    assert (app.main.WEB_DIR / "shared" / "js").is_dir()


def test_missing_shared_file_returns_common_error_format():
    """/shared/ にないファイルは共通形式の 404 になる。"""
    res = make_client().get("/shared/js/no-such-file.js")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "NOT_FOUND"


def test_health():
    """API-13 {"status": "ok"} が返る。"""
    res = make_client().get("/api/v1/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_tv_page_is_served():
    """/tv/ でホーム画面(SC-01)と、その CSS・JavaScript が配信される。"""
    client = make_client()
    res = client.get("/tv/")
    assert res.status_code == 200
    assert 'id="device-cards"' in res.text
    for path in ("/tv/css/main.css", "/tv/js/keymap.js"):
        assert client.get(path).status_code == 200


def test_screen_files_are_always_revalidated():
    """画面のファイルは毎回確かめさせ、変わっていなければ 304 で返す(2.3)。"""
    client = make_client()
    for path in ("/tv/", "/tv/js/main.js", "/remote/", "/shared/js/dom.js"):
        res = client.get(path)
        assert res.status_code == 200
        assert res.headers["cache-control"] == "no-cache"
        again = client.get(path, headers={"If-None-Match": res.headers["etag"]})
        assert again.status_code == 304
        assert again.headers["cache-control"] == "no-cache"


def test_tv_fonts_are_served():
    """同梱した Web フォントが woff2 として配信される(2.2・SEC-07)。"""
    client = make_client()
    for name in (
        "shared/fonts/SairaExtraCondensed-300",
        "shared/fonts/SairaExtraCondensed-400",
        "shared/fonts/SairaExtraCondensed-500",
        "tv/fonts/ZenKakuGothicNew-Regular",
        "tv/fonts/ZenKakuGothicNew-Medium",
        "tv/fonts/ZenKakuGothicNew-Bold",
    ):
        res = client.get(f"/{name}.woff2")
        assert res.status_code == 200
        assert res.content[:4] == b"wOF2"


def test_tv_page_has_favicon():
    """TV 画面のタブのアイコンに、スマホ画面と同じアイコンを使う(2.3)。"""
    client = make_client()
    assert 'rel="icon" type="image/png" href="../remote/icon.png"' in client.get("/tv/").text
    assert client.get("/remote/icon.png").headers["content-type"] == "image/png"


def test_remote_page_is_served():
    """/remote/ でスマホ画面(SC-09・SC-10)と、その CSS・JS・manifest・アイコンが配信される。"""
    client = make_client()
    res = client.get("/remote/")
    assert res.status_code == 200
    assert 'id="pair"' in res.text
    for path in (
        "/remote/css/remote.css",
        "/remote/js/main.js",
        "/remote/manifest.webmanifest",
        "/remote/icon.png",
        "/shared/js/dom.js",
    ):
        assert client.get(path).status_code == 200


def test_docs_available_in_local_mode():
    """local モードでは /docs(OpenAPI)が開ける。"""
    assert make_client("local").get("/docs").status_code == 200


def test_docs_not_registered_in_demo_mode():
    """demo モードでは /docs と /openapi.json が 404(SEC-10)。"""
    client = make_client("demo")
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404


def test_unknown_path_returns_common_error_format():
    """存在しない URL は 5.3 の共通形式の 404 になる。"""
    res = make_client().get("/api/v1/no-such-path")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "NOT_FOUND"
    assert set(res.json()["error"]) == {"code", "message", "details"}


def test_method_not_allowed_uses_common_format():
    """メソッド違いは 405 で、code は VALIDATION_ERROR(#10)。"""
    res = make_client().post("/api/v1/health")
    assert res.status_code == 405
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_unexpected_exception_returns_500_without_stack():
    """想定外の例外は 500 INTERNAL_ERROR で、例外の中身をレスポンスに出さない(SEC-16)。"""
    app = create_app(Settings())

    @app.get("/api/v1/_boom")
    def boom():
        raise RuntimeError("secret detail")

    res = TestClient(app, raise_server_exceptions=False, client=LOCALHOST).get("/api/v1/_boom")
    assert res.status_code == 500
    body = res.json()
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert "secret detail" not in res.text


def test_settings_is_demo():
    """APP_MODE が demo のときだけ is_demo が True になる。"""
    assert Settings(app_mode="demo").is_demo is True
    assert Settings(app_mode="local").is_demo is False


def test_uvicorn_access_log_has_no_token(caplog):
    """uvicorn のアクセスログに、SSE の ?token= を出さない(SEC-02・10.2)。"""
    make_client()
    logger = logging.getLogger("uvicorn.access")
    logger.addHandler(caplog.handler)
    try:
        with caplog.at_level(logging.INFO, logger="uvicorn.access"):
            logger.info(
                '%s - "%s %s HTTP/%s" %d',
                "127.0.0.1:50000",
                "GET",
                "/api/v1/events?token=SECRET",
                "1.1",
                200,
            )
    finally:
        logger.removeHandler(caplog.handler)
    assert "SECRET" not in caplog.text
    assert '"GET /api/v1/events HTTP/1.1" 200' in caplog.text


def test_unexpected_error_log_has_path_without_query(caplog):
    """想定外のエラー(500)のログに、パスを出す。? から後ろは出さない(8.4・10.2)。"""
    client = make_client()

    @client.app.get("/api/v1/boom")
    def boom():
        raise RuntimeError("boom")

    logger = logging.getLogger("app.error")
    logger.addHandler(caplog.handler)
    try:
        res = client.get("/api/v1/boom?token=SECRET")
    finally:
        logger.removeHandler(caplog.handler)
    assert res.status_code == 500
    record = next(r for r in caplog.records if r.name == "app.error")
    assert (record.path, record.error_code) == ("/api/v1/boom", "INTERNAL_ERROR")
    assert record.exc_info
    assert "SECRET" not in caplog.text
