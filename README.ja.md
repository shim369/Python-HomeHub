# Python-HomeHub

[English](README.md) | 日本語

家のテレビ(TV のブラウザ)とスマホから、家電を操作するホームハブです。
照明・エアコン・カーテン・ドアホンはシミュレーションです(実物の家電は動きません)。

**デモ:** <https://python-homehub-demo.onrender.com/tv/>(**今は停止しているため、開けないことがあります。** 画面は下のキャプチャで見られます。動かしているときは誰でも操作でき、1時間ごとに初期状態に戻ります。無料プランのため、最初の表示に30秒ほどかかることがあります)

- TV 画面:リモコン(上下左右・決定・戻る・カラーボタン)だけで操作する 10 フィート UI
- スマホ画面:家電の操作と、細かい設定のパネル。ホーム画面に追加して使える(PWA)
- サーバ:Python(FastAPI)。REST API と SSE(状態の変化をすぐ画面に届ける)
- 公開して使うときは、テレビに出た6桁のコードを持ち主のスマホで承認した端末だけが使える(cloud モード)

## 画面

| TV:ホーム | TV:家電の操作 |
| --- | --- |
| ![TV のホーム画面。時計・天気、部屋のタブ、家電のカード、シーンが並ぶ](docs/images/tv-home.png) | ![TV のエアコンの操作画面。電源、運転モード、設定温度](docs/images/tv-device.png) |

| スマホ:リモコン | スマホ:細かい操作 | スマホ:端末の承認 |
| --- | --- | --- |
| <img src="docs/images/phone-remote.png" width="240" alt="スマホのリモコン。家電のカードと、下に固定したシーンのボタン"> | <img src="docs/images/phone-sheet.png" width="240" alt="エアコンのパネル。設定温度と運転モード"> | <img src="docs/images/phone-approve.png" width="240" alt="テレビに出たコードを入れて承認する画面"> |

| TV:接続コード(cloud モード) |
| --- |
| ![まだつないでいないテレビに、6桁のコードとスマホで開く URL を出す画面](docs/images/tv-connect.png) |

## 動作モード

| モード | 使う場所 | 誰が操作できるか | DB |
| --- | --- | --- | --- |
| local | 家の中の PC | TV に出た PIN でつないだスマホ(同じ Wi-Fi) | SQLite |
| demo | 公開デモ | 誰でも(1時間ごとに初期状態に戻る) | SQLite(コンテナの中) |
| cloud | 公開して自分が使う | 持ち主が承認したテレビとスマホだけ | Oracle Cloud(Autonomous AI Database) |

仕様は [docs/design.md](docs/design.md)(詳細設計書)が正です。コードを読むときは [docs/code-reading-guide.md](docs/code-reading-guide.md) から始めてください。

## 構成

```mermaid
flowchart TB
  tv["TV のブラウザ<br>/tv/ · web/tv/js"]
  phone["スマホ<br>/remote/ · web/remote/js"]
  shared["web/shared/js<br>api.js(REST・SSE)· store.js(状態)"]
  tv --> shared
  phone --> shared
  subgraph server["FastAPI(app/main.py)"]
    security["security.py<br>接続元・トークン・回数制限"] --> routers["routers/<br>API-01〜25"]
    routers --> services["services/<br>状態の変更・保存・履歴"]
    services --> drivers["drivers/<br>家電のシミュレータ"]
    services --> db["db/<br>SQLAlchemy"]
    services --> clients["clients/<br>天気"]
  end
  shared -- "REST /api/v1" --> security
  services -. "SSE(変化をすぐ届ける)" .-> shared
  db --> sqlite[("SQLite<br>local・demo")]
  db --> oracle[("Oracle<br>cloud")]
  clients --> meteo["Open-Meteo"]
```

| 部分 | 役割 |
| --- | --- |
| security.py | 接続元・トークン・回数制限・CSP・Origin の確認 |
| routers/ | API-01〜25(/api/v1/...)と SSE |
| services/ | 状態の変更・保存・履歴・SSE への配信 |
| drivers/ | 家電ごとの状態の計算(シミュレータ) |
| db/ | SQLAlchemy のモデルとマイグレーション。型は Oracle に合わせる |
| clients/ | 天気(Open-Meteo) |

| 場所 | 中身 |
| --- | --- |
| app/ | サーバ(Python 3.12・FastAPI・SQLAlchemy 2・Alembic) |
| web/tv/ | TV 画面。ビルドなしの ES2017(ES modules)。フォーカス管理は js/focus.js |
| web/remote/ | スマホ画面(SC-09 リモコン・SC-10 ペアリング・SC-12 ログイン・SC-13 端末の管理)。manifest と icon でホーム画面に追加できる |
| web/shared/js/ | TV とスマホで共通の API の呼び出し・状態・DOM の部品 |
| tests/ | pytest(サーバ)、Vitest(画面。tests/web/)、Playwright(結合テスト tests/e2e/・システムテスト tests/system/) |
| Dockerfile・docker-compose.yml・render.yaml | コンテナ、demo + Oracle の動作確認、公開先(Render)の設定(demo と cloud の2つ) |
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

### 開発用の API(demo モードでは使えない)

```sh
curl -X POST localhost:8000/api/v1/dev/doorbell/ring                       # ドアホンを鳴らす(TV に割り込み通知)
curl -X PUT localhost:8000/api/v1/dev/devices/ac-living/online \
     -H 'Content-Type: application/json' -d '{"online": false}'           # 家電をオフラインにする
curl -X POST localhost:8000/api/v1/dev/reset                               # すべてを初期状態に戻す
```

## demo モード・Docker・Oracle

`APP_MODE=demo` は公開デモ用です。ペアリングなしで誰でも操作できます。
開発用 API と /docs は出さず、家電・シーン・通知を 1 時間ごとに初期状態に戻し、HSTS を返します(SEC-10・11・15)。

```sh
docker compose up --build -d        # demo + Oracle AI Database 26ai Free(初回は Oracle の起動に1〜2分)
open http://localhost:8080/tv/
docker compose down -v              # 止めて、Oracle のデータも消す
```

local モードはコンテナでは動かしません(PIN の発行を、サーバを動かしている PC 自身からだけ受け付けるため)。

### cloud モード(承認した端末だけが使える)

`APP_MODE=cloud` は、公開環境で自分が使うためのモードです。テレビに出た6桁のコードを、持ち主のスマホで承認してつなぎます(設計書 5.6)。

```sh
uv run python -m app.passphrase     # 持ち主の合言葉(16文字以上)からハッシュを作る
APP_MODE=cloud OWNER_PASSPHRASE_HASH='scrypt:…' uv run uvicorn app.main:app
```

手元で試すときは http://localhost:8000/tv/ を開いてください(HTTPS ではない IP アドレスでは、接続を保存できません)。

### Oracle Cloud につなぐ(cloud モード)

cloud モードは、データを Oracle Cloud の Autonomous AI Database(Always Free)に保存します(設計書 6.5)。
ウォレットとパスワードは、プロジェクトの外に置いてください(例:`~/homehub-wallet/`)。

```sh
# ~/homehub-wallet/homehub.env(リポジトリに入れない)
DATABASE_URL=oracle+oracledb://HOMEHUB_APP@<名前>_tp     # <名前> はウォレットの tnsnames.ora にある
ORACLE_WALLET_DIR=/Users/<自分>/homehub-wallet
DATABASE_PASSWORD='…'
ORACLE_WALLET_PASSWORD='…'
```

```sh
set -a; . ~/homehub-wallet/homehub.env; set +a
uv run alembic upgrade head          # 表と初期データを作る
```

### 公開(Render)

render.yaml に設定があります。Render の画面で New → Blueprint → このリポジトリを選ぶと、
Dockerfile から2つのサービスが立ち上がります(HTTPS は Render が行う)。

- python-homehub-demo:demo モード。DB はコンテナの中の SQLite
- python-homehub:cloud モード。合言葉のハッシュ・DB の接続先とパスワード・ウォレットのパスワードは Render の画面で入れ、
  ウォレットの tnsnames.ora と ewallet.pem は Secret Files に置く(リポジトリには入れない)

## セキュリティの前提

local モードは家の中だけで使う前提の作りです。インターネットに公開せず、ルーターのポートも開けないでください(公開してよいのは demo と cloud モードだけ)。

- local:LAN(10.0.0.0/8・172.16.0.0/12・192.168.0.0/16)と localhost 以外からの接続は 403
- local:localhost(サーバを動かしている PC)以外からの API は、ペアリングで受け取ったトークンが必要
- local:通信は HTTP なので、同じ Wi-Fi の人にはトークンが見えます。信頼できる家庭の Wi-Fi でだけ使ってください
- cloud:承認した端末のトークンを、画面の JavaScript から読めない Cookie に入れる。合言葉は 16 文字以上で、サーバにはハッシュだけを置く
- PIN の入力は 1 分に 5 回まで、合言葉は 1 分に 5 回(全体で 1 時間 30 回)まで、状態を変える操作は 1 分に 120 回まで

詳しくは設計書の 10 章(SEC-01〜20)を見てください。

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

スマホの実機での確認は手で行います(docs/test/device-checklist.md)。結果は docs/test/report.md にまとめています。

## ライセンス

ソースコードは [MIT License](LICENSE) で公開しています。
同梱のフォント(Saira Extra Condensed・Zen Kaku Gothic New)は SIL Open Font License 1.1 です。ライセンスの文書は、フォントと同じ場所(web/shared/fonts/・web/tv/fonts/)にあります。
