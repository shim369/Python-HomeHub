# CLAUDE.md

## 設計書が正

- 仕様は `docs/design.md`(詳細設計書)を正とする。コードと設計書が食い違ったら、勝手にどちらかに合わせず、問題として挙げる
- 設計書を変えるときは、Issue で起票して改版履歴(1.5)を更新する(1.3 ウォーターフォール)

## 実装の分担(設計書 1.6)

次の「自分」が担当する部分は、AI(Claude Code など)が実装しないこと。頼まれてもコードを書かず、レビューだけを行う。

- リモコンのキー割当とフォーカス管理:`web/tv/js/keymap.js`、`web/tv/js/focus.js`(4章)
- ホーム画面 SC-01(HTML/CSS/JavaScript、API と SSE への接続)
- 家電の状態変更 API(API-04)の中身とそのテスト
  - 実装済み(app/routers/devices.py の update_device_state と tests/test_api.py の API-04 のテスト)。直すときも AI はレビューだけを行う
  - 入力検査 `validate_state_change`(app/schemas/device_state.py)と `DeviceService.apply_changes`(app/services/devices.py)は AI が作成済みで、API-04 から使ってよい(Issue #32 の回答)。「自分」の範囲は API-04 のルートとそのテスト
- Oracle での動作確認
- 結合テスト仕様書、実施、バグの Issue 起票
- 仕様変更の練習(エアコンに「風量」を追加)

## 進め方のルール

- 設計書にないことを勝手に決めない。曖昧な点や設計書どうしの矛盾は、推測で埋めずに `docs/questions.md` に書き出し、最後にまとめて報告する
  - 作業を止めないために仮の値で実装した場合は、コードに `docs/questions.md` の番号を書き、仮であることが分かるようにする
- 機能のまとまりごとにコミットする。コミットメッセージは日本語で、何をしたかが分かるように書く

## よく使うコマンド

```sh
uv sync                                   # 依存関係のインストール
uv run alembic upgrade head               # DB の作成と初期データ
uv run uvicorn app.main:app --reload      # 起動(http://localhost:8000/tv/)
uv run pytest                             # テスト(分岐カバレッジ付き)
uv run ruff check . && uv run ruff format --check .
```
