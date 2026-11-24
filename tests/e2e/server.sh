#!/bin/sh
# 結合テスト用のサーバ:毎回まっさらな SQLite を作り、PC はシミュレーション(この Mac を操作しない)
set -e
DB="${TMPDIR:-/tmp}/homehub-e2e.db"
rm -f "$DB"
export APP_MODE=local PC_CONTROL=false DATABASE_URL="sqlite:///$DB"
uv run alembic upgrade head
# スマホのペアリングを試すため、LAN の IP からも受け付ける(0.0.0.0)
exec uv run uvicorn app.main:app --host 0.0.0.0 --port "${E2E_PORT:-8765}"
