# 設計書への質問・矛盾の一覧

フェーズ1(環境構築とサーバの土台)の実装中に見つかった、設計書(docs/design.md 版1.3)の曖昧な点と矛盾です。

- 作業を止めないため、**仮の値で実装したもの**はコードに番号(例:`Q-DB-01`)を書いています。`grep -rn "Q-" app config` で探せます
- 回答をもらったら、設計書を改版する(1.3)か、コードを直します
- 各項目は GitHub Issue として起票済みです(No の横の `#番号`)。回答は Issue に書き、対応したら Issue を閉じます
- 「仮の実装」欄が「なし」のものは、まだ何も作っていません

## A. 設計書どうしの矛盾

| No | 箇所 | 内容 | 仮の実装 |
| --- | --- | --- | --- |
| C-01(#1) | 4.3 と 1.5・3.3 | 4.3 の移動表で、天気パネルの ↓ が「電力パネル」になっている。電力量は版1.2で削除され、3.3 では右下は「PCの状態パネル」。また、移動表に PCの状態パネルの行がない | 対応済み:「電力パネル」を「PCの状態パネル」に直した(設計書 版1.4)。PCの状態パネルの行を追加した(版1.5) |
| C-02(#2) | 6.2 と 6.3 | 6.3 は「文字列は VARCHAR2(n CHAR)」、6.2 は DEVICE_ID などが VARCHAR2(32)(CHAR の指定なし)。どちらに合わせるか | 対応済み:6.2 を 6.3 に合わせて CHAR 指定にした(設計書 版1.6)。コードはすでにすべて `VARCHAR2(n CHAR)` のため変更なし |
| C-03(#3) | 6.1・6.2 と 5.4 | PAIRED_CLIENTS は「ペアリングしたスマホ・TV」とあるが、5.4 の手順でペアリングするのはスマホだけ。TV もペアリングするのか | 回答済み(2026-11-22):スマホのみ。設計書 6.1 と app/db/models.py のコメントの修正待ち。テーブルの列は変更なし |
| C-04(#4) | 7.2 と 1.6 | 2.3 では pc_simulated.py は「demo・テスト」用。今回 pc_macos.py は作らないので、local モードで PC をどう動かすか決まっていない | Q-SIM-04 を参照 |

## B. DB(6章)

| No | 内容 | 仮の実装 |
| --- | --- | --- |
| Q-DB-01(#5) | ROOMS・SCENES・SETTINGS の列定義は「docs/db/tables.md に記載」とあるが、その文書がない | ROOMS(ROOM_ID, NAME, SORT_NO)、SCENES(SCENE_ID, NAME, SORT_NO)、SETTINGS(SETTING_ID, FONT_SIZE_CD, HIGH_CONTRAST_FLG, REDUCE_MOTION_FLG, UPDATED_AT)。NAME は VARCHAR2(50 CHAR)、FONT_SIZE_CD は `standard` / `large`。docs/db/tables.md は作っていない |
| Q-DB-02(#6) | 初期データの家電の ID・名前・部屋・初期状態が決まっていない(設計書にあるのは `ac-living`・`pc-study`・`living`・`study` だけ)。各種類1台ずつでよいか | `light-living`(リビングの照明)、`ac-living`、`curtain-bedroom`(寝室のカーテン)、`doorbell-living`(ドアホン、リビング)、`pc-study`。部屋 ID の寝室は `bedroom`。初期状態は app/db/seed_data.py |
| Q-DB-03(#7) | シーン3つ(おやすみ・外出・映画モード)の ID と、含まれる操作が決まっていない | `good-night`:照明OFF・カーテン閉。`away`:照明OFF・エアコンOFF・カーテン閉。`movie`:照明ON 30%・カーテン閉 |
| Q-DB-04(#8) | config/apps.yaml の形式と、登録するアプリが決まっていない。また、初期データは Alembic で登録する(6.3)一方、許可リストは「設定ファイルでだけ変えられる」(SEC-04)。マイグレーション後に apps.yaml を変えたとき、どう DB に反映するか | 形式は `device_id` と `apps`(id・name・app_name)の一覧。Keynote・PowerPoint・プレビュー(3.5・9.4 に出てくるもの)。反映はマイグレーション 0002 の実行時だけ(後から変えても反映されない) |
| Q-DB-05(#9) | 日時を +09:00 で返す(6.3)が、タイムゾーンは固定でよいか(環境変数にするか) | `Asia/Tokyo` に固定(app/config.py の APP_TZ) |

## C. API(5章)

| No | 内容 | 仮の実装 |
| --- | --- | --- |
| Q-API-01(#10) | 5.3 の表にない HTTP ステータスの code。405(メソッドが違う)と、API-04 の仮実装の 501 | 405 は `VALIDATION_ERROR`、501 は `NOT_IMPLEMENTED`(API-04 を実装すれば不要)、それ以外は `INTERNAL_ERROR` |
| Q-API-02(#11) | API-01・05 のレスポンスの項目名が決まっていない | 部屋は `{id, name}`。シーンは `{id, name, actions: [{device_id, changes}]}`(SC-03 で「含まれる操作」を出すため actions を含めた) |
| Q-API-03(#12) | `capabilities` は PC だけに付けるのか、全家電に付けるのか(5.2 のエアコンの例にはない) | PC のときだけ返す |
| Q-API-04(#13) | API-02 で存在しない room_id を指定したとき(5.3 の 404 の対象に部屋が入っていない) | 空の一覧を返す |
| Q-API-05(#14) | 状態変更で、変える項目が1つもない `{}` を送ったとき | 400 VALIDATION_ERROR(シーンの ACTION_JSON の検査で使用) |
| Q-API-06(#15) | API-14 を PC 以外の家電に対して呼んだとき。また、APP_NAME(open -a に渡す名前)をレスポンスに含めるか | PC 以外は 404 NOT_FOUND。APP_NAME は返さず `{id, name}` だけ |
| Q-API-07(#16) | API-07・08 の形が決まっていない。(1) `unread` を省略したとき全件か (2) 並び順 (3) API-08 のリクエスト本文 (4) 既読を未読に戻せるか | (1) 全件 (2) 新しい順(SC-04)(3) `{"read": true}`、レスポンスは更新後の通知 (4) 戻せない(`read: false` は 400)。通知の項目は `{id, device_id, level, message, read, created_at}`。SSE の notification も同じ形 |
| Q-API-08(#17) | SSE の device_state の `state` は、変わった項目だけか全項目か(5.2 の例はエアコンなのに mode・current_temp がなく、変わった項目だけに見える) | 変わった項目だけを送る |
| Q-API-09(#18) | API-06 シーンの実行。(1) レスポンスのステータスと本文 (2) 途中で失敗したとき(カーテンが動作中・オフラインなど)に、残りを続けるか止めるか、実行済みを戻すか (3) scene_done の data の形 | (1) 200 `{scene_id, executed_actions}`(全部終わってから返す)(2) そこで止めてエラーを返し、実行済みは戻さない (3) `{"scene_id": "..."}` |
| Q-API-10(#19) | API-09 のレスポンスの項目名が決まっていない | `{condition, icon, weather_code, temperature, temperature_max, temperature_min, updated_at}` |
| Q-API-11(#20) | WMO 天気コードの4区分への割り当て(霧・雷雨などをどこに入れるか)と、アイコン名 | 0・1=晴れ(sunny)、雨・霧雨・にわか雨・雷雨=雨(rainy)、雪=雪(snowy)、それ以外(2・3・霧)=曇り(cloudy) |
| Q-API-12(#21) | 天気の取得に失敗し続けているとき、キャッシュの期限が切れた後は、リクエストのたびに Open-Meteo を呼び直す(最大で3秒×2回待つ)。失敗中は呼び直す間隔を空けるか | 毎回呼び直す |
| Q-API-13(#22) | 天気の緯度経度の環境変数名(7.4 は「環境変数で指定」とだけある) | `WEATHER_LATITUDE` / `WEATHER_LONGITUDE` |
| Q-API-14(#23) | 静的ファイルの URL。TV 画面・スマホ画面をどのパスで配信するか、`/` で何を返すか | `/tv/` と `/remote/`。`/` は何も返さない(404)。`web/shared/` はまだ配信していない |

## D. 家電シミュレータ(7章)

| No | 内容 | 仮の実装 |
| --- | --- | --- |
| Q-SIM-01(#24) | エアコン停止中に戻っていく「室温の初期値」の値 | 27.5℃(5.2 の例と初期データに合わせた) |
| Q-SIM-02(#25) | ドアホンが「一定間隔で鳴る」の間隔。また、開発用API `POST /api/v1/dev/doorbell/ring` は今回の範囲(API の番号がない)に入るか | 自動では鳴らさない(間隔を渡せる作りだけ用意)。開発用API は作っていない(DeviceService.ring_doorbell だけ用意) |
| Q-SIM-03(#26) | PC のシミュレーションで CPU・メモリをゆらがせる「一定の範囲」と間隔 | CPU 5〜30%、メモリ 50〜70%、2秒ごと(7.5 の実機に合わせた) |
| Q-SIM-04(#27) | local モードの PC。pc_macos.py ができるまで、local でもシミュレーションでよいか | local でも pc_simulated を使い、起動時に警告ログを出す |
| Q-SIM-05(#28) | ドアホンが鳴ったときの通知の文言 | 「ドアホンが鳴りました」(level=alert) |
| Q-SIM-06(#29) | シミュレータによる変化をどこまで DEVICE_STATE_LOGS に残すか。今の作りでは、カーテンが動く間は1秒ごと、エアコンの室温は30秒ごとに1行ずつ増える(除外が明記されているのは CPU・メモリだけ) | CPU・メモリ以外はすべて SOURCE=simulator で記録 |
| Q-SIM-07(#30) | 7.2「障害を発生させる」設定はどこに持つか(SETTINGS の列か、開発用API か)、どの API で切り替えるか | なし(今回は作っていない。オフラインの判定は DEVICES.ONLINE_FLG を見る) |

## E. 今回の範囲・分担

| No | 内容 | 今回の対応 |
| --- | --- | --- |
| Q-SCOPE-01(#31) | API-10(コマンドの実行)は、今回「作る」にも「作らない」にも入っていない | 作っていない。pc_simulated.py の run_command(受け付けるだけ)だけ用意 |
| Q-SCOPE-02(#32) | API-04 との境目。シーンの実行(API-06)で状態を変えるために、入力検査(app/schemas/device_state.py)と状態変更の処理(DeviceService.apply_changes)を作った。API-04 を書くときにこれを使ってよいか、それとも入力検査も自分で書く範囲か | 回答済み(2026-11-21):入力検査も含めて使ってよい。自分で書くのは API-04 のルートとそのテスト。コードの変更なし |
| Q-SCOPE-03(#33) | セキュリティ対策のうち、今回入れていないもの:SEC-03(LAN外からの拒否)、SEC-07 の CSP ヘッダー、SEC-11(demo の1時間ごとのリセット)、SEC-12(リクエスト数の制限、slowapi)、SEC-13(SSE の同時接続数・無通信の切断)。どのフェーズで入れるか | 入れていない(SEC-10 の demo で /docs を出さない、SEC-16 のスタックトレースを返さない、SEC-08・09 は対応済み) |
| Q-SCOPE-04 | Issue テンプレートが付けるラベル(`type:*`)と、9.3 のラベル一式・マイルストーンを GitHub に作るか | 対応済み(2026-11-21):9.3 のラベル9個(type・severity・phase)とマイルストーン4つ(詳細設計・実装・単体テスト・結合テスト)を GitHub に作成 |
