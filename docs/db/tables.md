# テーブル定義(ROOMS・SCENES・SETTINGS)

設計書 6.2 で「docs/db/tables.md に同じ形式で記載する」としている3テーブルの列定義です。型と名前は 6.3 の Oracle 互換の方針に従います。

- 他の6テーブル(DEVICES・DEVICE_STATE_LOGS・SCENE_ACTIONS・NOTIFICATIONS・APP_SHORTCUTS・PAIRED_CLIENTS)は設計書 6.2 にあります
- 実装:app/db/models.py、app/db/migrations/versions/0001_create_tables.py
- 経緯:Issue #5(docs/questions.md Q-DB-01)

## ROOMS

| 列 | 型(Oracle) | NULL | 説明 |
| --- | --- | --- | --- |
| ROOM\_ID | VARCHAR2(32 CHAR) | 不可 | 主キー(例: living) |
| NAME | VARCHAR2(50 CHAR) | 不可 | 画面に出す名前(例: リビング) |
| SORT\_NO | NUMBER(4) | 不可 | 画面での並び順(部屋タブの順) |

## SCENES

| 列 | 型(Oracle) | NULL | 説明 |
| --- | --- | --- | --- |
| SCENE\_ID | VARCHAR2(32 CHAR) | 不可 | 主キー(例: good-night) |
| NAME | VARCHAR2(50 CHAR) | 不可 | 画面に出す名前(例: おやすみ) |
| SORT\_NO | NUMBER(4) | 不可 | 画面での並び順(シーン列の順) |

シーンに含まれる家電操作は SCENE\_ACTIONS(設計書 6.2)に持つ。

## SETTINGS

表示設定(設計書 8.3)。1行のみ。

| 列 | 型(Oracle) | NULL | 説明 |
| --- | --- | --- | --- |
| SETTING\_ID | NUMBER(1) | 不可 | 主キー。常に 1 |
| FONT\_SIZE\_CD | VARCHAR2(8 CHAR) | 不可 | 文字サイズ。standard / large |
| HIGH\_CONTRAST\_FLG | NUMBER(1) | 不可 | 1=ハイコントラスト |
| REDUCE\_MOTION\_FLG | NUMBER(1) | 不可 | 1=動きを減らす |
| UPDATED\_AT | TIMESTAMP WITH TIME ZONE | 不可 | 最終更新 |
