# コードを読む順番

AI が生成したコード(サーバ・TV 画面・スマホ画面)を、設計書(docs/design.md)と照らし合わせながら読むための案内です。
生成したコードを、読んで説明できる状態にしてから取り込むために使います。

- サーバは 外側(設定・起動)→ データ(DB)→ 家電(ドライバ)→ つなぎ(サービス)→ 入口(API・セキュリティ)の順、そのあと画面(共通 → TV → スマホ)を読みます。後で読むファイルは、前に読んだファイルを使う関係になっています
- 各ステップで、対応するテストも一緒に読むと動きが分かりやすくなります。テストは「そのファイルに何を期待しているか」の一覧です
- 仮の値で実装した箇所には `Q-xxx-00` の番号があり、内容は docs/questions.md にあります

## 全体の流れ

```
画面(TV・スマホ)
   │  REST(/api/v1/...)                  ▲ SSE(/api/v1/events)
   ▼                                      │
routers/ ──▶ services/ ──▶ drivers/       services/events.py(EventBroker)
   │             │  (状態の計算)           ▲
   │             ├──▶ db/(保存・履歴)      │
   │             └────────────────────────┘ publish
   └──▶ clients/weather.py ──▶ Open-Meteo
```

シミュレータは services/devices.py の DeviceService.tick が1秒ごとに全ドライバを進め、変化があれば同じ経路で DB と SSE に流します。

## 読む順番

### ステップ1:前提とルール

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| CLAUDE.md | 設計書が正であること、進め方のルール | 1.3 |
| docs/questions.md | 設計書の曖昧な点と、仮で決めた値の一覧 | 全体 |

### ステップ2:設定と起動

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| pyproject.toml | 依存ライブラリ、ruff・pytest・カバレッジの設定 | 2.2・9.1 |
| .env.example | 環境変数の一覧(APP_MODE・DATABASE_URL・天気の緯度経度) | 1.3・7.4・SEC-16 |
| app/config.py | 環境変数を読む Settings。APP_TZ(+09:00) | 1.3・6.3 |
| app/main.py | create_app:DB 接続、セキュリティのミドルウェア、ルータの登録、静的ファイル配信(/tv/・/remote/・/shared/)、起動時の家電の読み込みとシミュレータ・古いデータの削除の開始(lifespan)。demo では /docs と開発用 API を出さない | 2.3・SEC-10・SEC-14 |
| app/errors.py | エラーの共通形式。AppError と、例外を `{"error": {...}}` に変えるハンドラ | 5.3・SEC-16 |
| app/logging_config.py | API アクセスログを JSON で標準出力へ | 8.4・10.2 |
| テスト:tests/test_base.py | 仮ページの配信、demo で /docs が 404、エラー形式 | |

### ステップ3:DB

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| app/db/types.py | Oracle 互換の型(Flag=NUMBER(1)、TZDateTime、JsonText=CLOB、IDENTITY)。冒頭の表を最初に見る | 6.3 |
| app/db/models.py | 8テーブルの定義。属性名は小文字、列名は大文字 | 6.1・6.2 |
| app/db/session.py | エンジンとセッションの作成 | 6章 |
| app/db/migrations/env.py | Alembic の実行環境(接続先は DATABASE_URL) | 6.3 |
| app/db/migrations/versions/0001_create_tables.py | テーブル作成。Oracle のときだけ IS JSON 制約を付ける | 6.2・6.3 |
| app/db/seed_data.py | 初期データ(部屋・家電・シーン・設定) | 6章 |
| app/db/migrations/versions/0002_seed_initial_data.py | 初期データの登録 | 6.3 |
| app/db/migrations/versions/0003_paired_clients_revoked_at.py | 解除した時刻の列(Q-UI-05) | 10.2 |
| app/db/migrations/versions/0004_remove_pc_control.py | 版1.13で外した PC 操作のデータ(PC・書斎・APP_SHORTCUTS)を、既存の DB から消す | 6.1・6.4 |
| テスト:tests/test_db.py | マイグレーション、初期データ、型の変換、Oracle 用 DDL の文字列 | |

### ステップ4:家電のドライバ

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| app/drivers/base.py | DeviceDriver インターフェース(apply・tick)。ドライバは状態の計算だけで、保存と通知はしない | 2.1・7章冒頭 |
| app/drivers/simulator.py | 照明・エアコン・カーテン・ドアホン | 7.1・7.2 |
| app/schemas/device_state.py | 家電の種類ごとの状態変更の入力検査(範囲・刻み・未定義の項目) | 7.1・5.3・SEC-08 |
| テスト:tests/test_drivers.py、tests/test_device_state_schema.py | 30秒で0.5℃、1秒に10%、409 など。400 になる入力の一覧 | |

### ステップ5:サービス(ドライバと DB・SSE をつなぐ)

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| app/services/events.py | EventBroker(画面ごとのキューにイベントを配る)と、SSE の文字列を作る event_stream | 5.2 API-12・7.3 |
| app/services/notifications.py | 通知の保存と SSE の notification | 6.2 NOTIFICATIONS |
| app/services/devices.py | DeviceService:状態変更・tick・DB 保存・履歴・SSE。家電の種類によるドライバの選択(create_driver) | 7章・6.2 DEVICE_STATE_LOGS |
| app/services/scenes.py | シーンの操作を順に実行し、scene_done を送る | 5.1 API-06・6.2 SCENE_ACTIONS |
| app/services/pairing.py | PIN の発行(5分・5回まで)、トークンの発行と確認(DB には SHA-256 だけ保存)、解除 | 5.4・SEC-01・SEC-02 |
| app/services/maintenance.py | 古い履歴・通知・解除した端末の削除(1日1回) | 10.2 |
| app/clock.py | 現在時刻(テストで差し替える) | 6.3 |
| テスト:tests/test_device_service.py、tests/test_events.py | 履歴の SOURCE、別スレッドからの publish | |

### ステップ6:API の入口と外部連携

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| app/deps.py | FastAPI の依存性(app.state からセッション・サービスを取り出す) | — |
| app/schemas/*.py(device_state 以外) | レスポンスの形 | 5.2 |
| app/routers/rooms.py | API-01 | 5.1 |
| app/routers/devices.py | API-02・03・04 | 5.1・5.2 |
| app/routers/scenes.py | API-05・06 | 5.1 |
| app/routers/notifications.py | API-07・08 | 5.1・3.1 SC-04 |
| app/routers/weather.py、app/clients/weather.py | API-09。キャッシュ・タイムアウト・リトライ・WMO コードの変換 | 7.4 |
| app/routers/settings.py | API-11 | 5.1・8.3 |
| app/routers/events.py | API-12(SSE)。同時接続数の上限 | 5.2・7.3・SEC-13 |
| app/routers/pairing.py | API-15〜18(PIN の発行は PC 自身からだけ) | 5.4 |
| app/routers/dev.py | 開発用:ドアホンを鳴らす・家電をオフラインにする(demo では登録しない) | 7.2 |
| app/services/device_auth.py、app/routers/auth.py、app/passphrase.py | cloud モードの端末の承認と、合言葉 | 5.6・SEC-18・19 |
| app/security.py | LAN の外は 403、スマホはトークン必須、更新系の回数制限、CSP ヘッダー | SEC-01・03・07・12 |
| app/routers/health.py | API-13 | 5.1 |
| テスト:tests/test_api.py、tests/test_weather.py、tests/test_security.py | 各 API の正常系とエラー(404・409・503・502・400)、LAN・トークン・回数制限・ペアリング | |

### ステップ7:画面の共通部品

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| web/shared/js/api.js | REST の呼び出しと SSE。エラーを ApiError(5.3 の code)にする。トークンを付ける。SSE を使えなければ 5 秒ごとに取り直す | 5章・7.3・5.4 |
| web/shared/js/store.js | 部屋・家電・シーンなどの状態を1か所に持ち、変わったら subscribe した画面に知らせる | 2.3 |
| web/shared/js/dom.js | 要素を作る部品(textContent だけを使う)と 8.1 のエラーの文言 | 8.1・SEC-07 |
| web/shared/js/art.js・web/shared/css/art.css | 家電のイラストと色。TV のカード・家電操作画面・スマホで、大きさを変えて使う | 3.3・3.5 |
| web/shared/css/loading.css | 読み込み中の表示。JavaScript が動く前から出し、データが届いたら dom.js の hideLoading で隠す | 8.2 |
| web/shared/js/looks.js | 家電・シーンのアイコンと短い説明、稼働中かどうかの判定。TV とスマホで同じものを使う | 3.3・3.5・8.2 |
| web/shared/js/sender.js | 画面を先に変え、続けた操作を 0.5 秒まとめて送り、失敗したら戻す。TV とスマホで同じものを使う | 3.4・3.5・8.1 |
| テスト:tests/web/api.test.js、store.test.js | | |

### ステップ8:TV 画面

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| web/tv/index.html、css/main.css | 骨組みとスタイル(1920×1080 基準。scale.js で拡大縮小) | 3.3・4.4・4.5・8.2 |
| web/tv/js/keymap.js | キー(リモコン・キーボード)→ 操作名(up・enter・back・red など) | 4.1 |
| web/tv/js/focus.js | フォーカス管理の中心。グループ・移動表・最後に選んだ要素・押し続けの間引き | 4.2・4.3 |
| web/tv/js/router.js | 画面の積み重ね(戻る・緑でホーム)と、重ねて出す表示(ダイアログなど)。キーを一番上だけに渡す | 3.2・4.1・4.2 |
| web/tv/js/screens/home.js、home-render.js | SC-01 ホーム。データの読み込み、SSE、ホームのフォーカスの決まり | 3.3・4.3 |
| web/tv/js/screens/base.js | SC-02〜08 の共通の作り(data-focus・列の数でフォーカスを動かす) | 4.2(Q-UI-08) |
| web/tv/js/screens/device.js | SC-02 家電操作。楽観的更新と、0.5 秒まとめて送信 | 3.4・8.1 |
| web/tv/js/screens/scenes.js、notifications.js、settings.js | SC-03・04・05 | 3.1・8.3 |
| web/tv/js/screens/dialog.js、alert.js、offline.js | SC-06・07・08(重ねて出す表示) | 3.1・8.1 |
| web/tv/js/screens/connect.js、web/shared/js/device-auth.js | SC-11 接続コード。コードを出して承認を待つ処理は、スマホと共通(cloud モード) | 5.6 |
| web/tv/js/main.js | 全部を組み立てるところ。最後に読むと全体がつながる | 2.3 |
| テスト:tests/web/focus.test.js、home*.test.js、router.test.js、screens.test.js | | |

### ステップ9:スマホ画面

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| web/remote/index.html、css/remote.css、manifest.webmanifest | 縦長・ボタン 48px 以上。ホーム画面に追加できる | 3.5 |
| web/remote/js/pair.js | SC-10。PIN の入力とトークンの保存 | 3.5・5.4・8.1 |
| web/remote/js/devices.js | SC-09。部屋ごとの家電のカード(電源・カーテンの開け閉め)と、シーン | 3.5 |
| web/remote/js/sheet.js | SC-09 の操作パネル。明るさ・温度・モード・開き具合 | 3.5 |
| web/remote/js/login.js、clients.js | SC-12 ログイン・SC-13 端末の管理(cloud モード) | 5.6 |
| web/remote/js/ui.js、main.js | 画面下部のメッセージ・接続エラーの帯、全体の組み立て(401 で SC-10 へ) | 8.1 |
| テスト:tests/web/remote.test.js | | |

### ステップ10:結合テスト・システムテストと公開

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| playwright.config.js、tests/e2e/server.sh、tests/e2e/helpers.js | 結合テストの設定。まっさらな DB でサーバを起動し、テストごとに開発用 API で初期状態に戻す | 9.1 |
| tests/e2e/*.spec.js | TV をキーで、スマホをタップで操作して、画面・API・DB がつながって動くかを確かめる | 9.1・9.2 |
| tests/system/system.spec.js | Oracle 構成での一通りの操作と性能目標 | 8.2・9.1 |
| app/services/maintenance.py の reset_demo | demo の1時間ごとのリセット | SEC-11 |
| Dockerfile、docker/entrypoint.sh、docker-compose.yml、render.yaml | demo のコンテナ、Oracle での動作確認、公開先の設定 | 2.2・SEC-15 |
| docs/test/*.md | テスト仕様書と結果、実機確認チェックリスト、テスト報告 | 9.2〜9.4 |

### ステップ11:その他

| ファイル | 役割 | 設計書 |
| --- | --- | --- |
| .github/ISSUE_TEMPLATE/*.yml | 機能・バグ・仕様変更のテンプレート | 9.3 |
| tests/conftest.py | テストごとに一時 SQLite を作ってマイグレーションを流すフィクスチャ、FakeClock、RecordingBroker | 9.1 |
| tests/web/es2017.test.js | 画面の JavaScript に ES2018 以降の書き方がないかを確かめる | 1.3・2.2 |

## 読み終えたら答えられるべき質問

1. カーテンが動いている最中に、シーン「おやすみ」(API-06)を実行すると、HTTP のレスポンスは何になりますか。そのとき照明の状態は変わっていますか。どのファイルのどの処理でそうなるかを順にたどって説明してください。
2. SQLite には `UPDATED_AT` をどのような値で保存していて、API のレスポンスではなぜ `+09:00` になるのですか。Oracle の場合は何が違いますか(6.3)。
3. シミュレータの1秒ごとの更新は、どこから、どのスレッドで呼ばれていますか。そこで起きた状態の変化は、どうやって asyncio の画面ごとのキューに届き、SSE で送られますか。
4. カーテンが 100% から 0% まで閉まる間に、DEVICES と DEVICE_STATE_LOGS はそれぞれどうなりますか。履歴は何行増え、SOURCE は何になりますか。
5. 天気API(Open-Meteo)が落ちているとき、API-09 は (a) 一度も取得できていない場合 と (b) 20分前に取得できていた場合 で、それぞれ何を返しますか。1回のリクエストで Open-Meteo を最大何回呼び、最大何秒待ちますか。
6. TV で照明の明るさを 100% から ← を続けて3回押して下げたとき、API-04 は何回、どんな値で呼ばれますか。失敗したら画面の値はどうなりますか(web/tv/js/screens/device.js)。
7. TV のホームで家電カードを選んで家電操作画面を開き、確認ダイアログを出して「いいえ」で閉じ、戻るでホームに戻りました。それぞれのとき、フォーカスはどこにあり、router.js の screens・overlays はどうなっていますか。
8. 解除されたスマホが照明の電源を変えようとしたとき、サーバのどこで 401 になり、画面はどうやって SC-10 に戻りますか。
9. Oracle で動かして初めて見つかった不具合が3つあります(docs/test/report.md の BUG-01〜03)。それぞれ、なぜ SQLite では起きなかったのかを説明してください。
