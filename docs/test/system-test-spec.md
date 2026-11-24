# システムテスト仕様書・結果

設計書 9.1 のシステムテスト(Oracle 構成での一通りの操作と、8.2 の性能目標)。

- 構成:`docker compose up --build -d`(demo モード + Oracle AI Database 26ai Free)。Mac(Apple シリコン)の Docker
- 実行:`npx playwright test -c playwright.system.config.js`(`tests/system/`)
- サーバのテスト(pytest 全件)も、`TEST_DATABASE_URL` を Oracle に向けて流した(README のテストの節)

| No | 対応仕様 | 内容 | 目標 | 測った値 | 結果 | 実施日 |
| --- | --- | --- | --- | --- | --- | --- |
| ST-001 | 9.1・6章 | Oracle 構成で、家電の操作・シーン・通知・設定・スマホからの操作が一通りできる | — | — | OK | 2026-11-24 |
| ST-002 | 6章 | pytest(サーバの単体テスト)を Oracle に向けて全件流す | 全件合格 | 259 件合格 | OK | 2026-11-24 |
| ST-PERF-001 | 8.2 | キーを押してからフォーカスが動いて描かれるまで(20 回の最大) | 100ms 以内 | 18.2ms | OK | 2026-11-24 |
| ST-PERF-002 | 8.2 | サーバの応答(API-04 を 20 回の最大) | 500ms 以内 | 17ms | OK | 2026-11-24 |
| ST-PERF-003 | 8.2 | 初回表示 | TV 3 秒・スマホ 2 秒以内 | TV 152ms・スマホ 94ms | OK | 2026-11-24 |
| ST-PERF-004 | 8.2 | 画面ごとの JavaScript と CSS の合計 / フォント | 200KB 以下 / 3MB 程度 | TV 140KB・スマホ 50KB / 2.82MB | OK | 2026-11-24 |
| ST-PERF-005 | 8.2 | スマホでタップしてから PC が反応するまで(同じ Wi-Fi) | 300ms 以内 | 実機確認で測る | 未実施 | |
| ST-PERF-006 | 8.2 | PC 操作ドライバの待機中の CPU 使用率 | 1% 未満 | 実機確認で測る | 未実施 | |
| ST-SEC-017 | SEC-17 | 依存ライブラリの既知の脆弱性(`uvx pip-audit`・`npm audit`) | 0 件 | 0 件 | OK | 2026-11-24 |

ST-PERF-005・006 は実機(Mac とスマホ)が要るため、device-checklist.md の項目に入れている。

## Oracle 構成で見つかった不具合

SQLite では起きず、Oracle で動かして初めて見つかったもの。すべて修正済み(コミット 42e4e93)。
詳しくは report.md。
