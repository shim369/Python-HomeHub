# Python-HomeHub

家のテレビ(TV のブラウザ)とスマホから、家電と Mac を操作するホームハブです。
照明・エアコン・カーテン・ドアホンはシミュレーションで、Mac(音量・スライド送り・アプリ起動・スリープ)は実際に操作できます。

- TV 画面:リモコン(上下左右・決定・戻る・カラーボタン)だけで操作する 10 フィート UI
- スマホ画面:同じ Wi-Fi のスマホで、TV に出た PIN を入れて接続するリモコン(PWA)
- サーバ:Python(FastAPI)。REST API と SSE(状態の変化をすぐ画面に届ける)

仕様は [docs/design.md](docs/design.md)(詳細設計書)が正です。コードを読むときは [docs/code-reading-guide.md](docs/code-reading-guide.md) から始めてください。

## 構成

```
 TV のブラウザ(/tv/)            スマホ(/remote/)
 web/tv/js/*                     web/remote/js/*
        │   web/shared/js/api.js(REST・SSE)・store.js(状態)
        ▼
 ┌──────────────── FastAPI(app/main.py)────────────────┐
 │ security.py   LAN 内だけ・スマホはトークン・回数制限・CSP │
 │ routers/      API-01〜18(/api/v1/...)と SSE           │
 │ services/     状態の変更・保存・履歴・SSE への配信       │
 │ drivers/      家電ごとの状態の計算(シミュレータ・Mac)   │
 │ db/           SQLAlchemy(SQLite。Oracle にも対応する型) │
 │ clients/      天気(Open-Meteo)                       │
 └──────────────────────────────────────────────────────┘
```

| 場所 | 中身 |
| --- | --- |
| app/ | サーバ(Python 3.12・FastAPI・SQLAlchemy 2・Alembic) |
| web/tv/ | TV 画面。ビルドなしの ES2017(ES modules)。フォーカス管理は js/focus.js |
| web/remote/ | スマホ画面(SC-09 リモコン・SC-10 ペアリング)。manifest と icon でホーム画面に追加できる |
| web/shared/js/ | TV とスマホで共通の API の呼び出し・状態・DOM の部品 |
| config/apps.yaml | スマホから起動を許可するアプリ |
| tests/ | pytest(サーバ)、Vitest(画面。tests/web/)、Playwright(結合テスト tests/e2e/・システムテスト tests/system/) |
| Dockerfile・docker-compose.yml・render.yaml | demo モードのコンテナ、demo + Oracle の動作確認、公開先(Render)の設定 |
| docs/ | 設計書、仮で決めたことの一覧(questions.md)、コードを読む順番、テスト仕様書と報告(test/) |

## 動かす

必要なもの:[uv](https://docs.astral.sh/uv/)(Python 3.12 も入れてくれる)、Node.js(画面のテストだけに使う)

```sh
cp .env.example .env
uv sync                                   # 依存関係のインストール
uv run alembic upgrade head               # DB(homehub.db)の作成と初期データ
uv run uvicorn app.main:app --reload      # 起動
```

- TV 画面:<http://localhost:8000/tv/>(キーボードの矢印・Enter・Backspace(または Esc)がリモコンの代わり。R/G/Y/B がカラーボタン)
- API の一覧:<http://localhost:8000/docs>

### スマホをつなぐ

1. サーバを LAN から見えるように起動する:`uv run uvicorn app.main:app --host 0.0.0.0`
2. TV 画面で「設定」(黄色のボタン)→「スマホを接続」を選ぶ。6 桁の PIN と URL が出る(5 分で期限切れ)
3. スマホ(同じ Wi-Fi)で URL を開き、PIN を入れて「接続」
4. Safari の共有ボタン →「ホーム画面に追加」で、アプリのように開ける

接続したスマホは TV の設定画面で確認・解除できます。解除されたスマホは次の操作で PIN の入力画面に戻ります。

### Mac を実際に操作する

`APP_MODE=local` かつ macOS で動かすと、PC は実機を操作します(`PC_CONTROL=false` にするとシミュレーション)。

| 操作 | 使うもの | 必要な許可 |
| --- | --- | --- |
| 音量・ミュート | `osascript` | なし |
| スライド送り(前へ・次へ・終了) | `pyautogui` で ← → Esc を前面のウィンドウに送る | アクセシビリティ |
| アプリ起動 | `open -a`(config/apps.yaml にあるものだけ) | なし |
| スリープ | `pmset sleepnow` | なし |

スライド送りには、サーバを起動したアプリ(ターミナルや VS Code)にアクセシビリティの許可が必要です。
「システム設定」→「プライバシーとセキュリティ」→「アクセシビリティ」でそのアプリをオンにし、サーバを起動し直してください。
許可がないときは起動時に警告ログを出し、スライド送りを使えない状態にします。

### 開発用の API(demo モードでは使えない)

```sh
curl -X POST localhost:8000/api/v1/dev/doorbell/ring                       # ドアホンを鳴らす(TV に割り込み通知)
curl -X PUT localhost:8000/api/v1/dev/devices/ac-living/online \
     -H 'Content-Type: application/json' -d '{"online": false}'           # 家電をオフラインにする
curl -X POST localhost:8000/api/v1/dev/reset                               # すべてを初期状態に戻す
```

## demo モード・Docker・Oracle

`APP_MODE=demo` は公開デモ用です。PC もシミュレーションになり、ペアリングなしで誰でも操作できます。
開発用 API と /docs は出さず、家電・シーン・通知を 1 時間ごとに初期状態に戻し、HSTS を返します(SEC-10・11・15)。

```sh
docker compose up --build -d        # demo + Oracle AI Database 26ai Free(初回は Oracle の起動に1〜2分)
open http://localhost:8080/tv/
docker compose down -v              # 止めて、Oracle のデータも消す
```

local モードはコンテナでは動かしません(コンテナの中からは Mac を操作できないため)。

### 公開(Render)

render.yaml に設定があります。Render の画面で New → Blueprint → このリポジトリを選ぶと、
Dockerfile からデモが立ち上がります(HTTPS は Render が行う。DB はコンテナの中の SQLite)。

## セキュリティの前提

local モードは家の中だけで使う前提の作りです。インターネットに公開しないでください(公開してよいのは demo モードだけ)。

- LAN(10.0.0.0/8・172.16.0.0/12・192.168.0.0/16)と localhost 以外からの接続は 403
- localhost(サーバを動かしている Mac)以外からの API は、ペアリングで受け取ったトークンが必要
- 通信は HTTP なので、同じ Wi-Fi の人にはトークンが見えます。信頼できる家庭の Wi-Fi でだけ使ってください
- スリープ・アプリ起動は 1 分に 3 回まで、PIN の入力は 1 分に 5 回まで。スリープはスマホで確認してから送る
- 起動できるアプリは config/apps.yaml にあるものだけ(任意のコマンドは送れない)

## テスト

```sh
uv run pytest                                          # サーバ(分岐カバレッジ付き)
uv run ruff check . && uv run ruff format --check .    # 書き方の確認
npm install && npm test                                # 画面(Vitest・jsdom。ES2017 の書き方の確認を含む)
npx playwright install chromium                        # 結合テストのブラウザ(初回のみ)
npx playwright test                                    # 結合テスト(サーバを自動で起動する)
npx playwright test -c playwright.system.config.js     # システムテスト(先に docker compose up)
uvx pip-audit -r <(uv export --frozen --no-hashes)     # 依存ライブラリの脆弱性(SEC-17)
```

サーバのテストを Oracle に向けるときは、docker compose で Oracle を起動してから:

```sh
TEST_DATABASE_URL='oracle+oracledb://homehub:homehub-dev@localhost:1521/?service_name=FREEPDB1' uv run pytest --no-cov
```

テストは Mac を実際に操作しません(`PC_CONTROL=false` にしている)。
Mac とスマホでの確認は手で行います(docs/test/device-checklist.md)。結果は docs/test/report.md にまとめています。
