# CLAUDE.md

## 設計書が正

- 仕様は `docs/design.md`(詳細設計書)を正とする。コードと設計書が食い違ったら、勝手にどちらかに合わせず、問題として挙げる
- 設計書を変えるときは、Issue で起票して改版履歴(1.5)を更新する(1.3 ウォーターフォール)

## 進め方のルール

- AI(Claude Code・GitHub Copilot)と自分の担当は分けない。どの部分でも、頼まれれば AI がコードを書く(設計書 版1.8 で旧 1.6「実装の分担」を削除。Issue #44)

- 設計書にないことを勝手に決めない。曖昧な点や設計書どうしの矛盾は、推測で埋めずに `docs/questions.md` に書き出し、最後にまとめて報告する
  - 作業を止めないために仮の値で実装した場合は、コードに `docs/questions.md` の番号を書き、仮であることが分かるようにする
- 機能のまとまりごとにコミットする。コミットメッセージは日本語で、何をしたかが分かるように書く

## よく使うコマンド

```sh
uv sync                                   # 依存関係のインストール
uv run alembic upgrade head               # DB の作成と初期データ
uv run uvicorn app.main:app --reload      # 起動(http://localhost:8000/tv/)
uv run pytest                             # サーバのテスト(分岐カバレッジ付き)
uv run ruff check . && uv run ruff format --check .
npm install                               # 画面のテストの道具(Vitest・jsdom・acorn)のインストール
npm test                                  # 画面のテスト(tests/web/。ES2017 の書き方の確認を含む)
```
