#!/bin/sh
# 結合テスト用の cloud モードのサーバ(tests/e2e/09-cloud.spec.js)。毎回まっさらな SQLite を作る
set -e
DB="${TMPDIR:-/tmp}/homehub-e2e-cloud.db"
rm -f "$DB"
export APP_MODE=cloud DATABASE_URL="sqlite:///$DB"
OWNER_PASSPHRASE_HASH=$(uv run python -c "import os; from app.passphrase import hash_passphrase; print(hash_passphrase(os.environ['E2E_PASSPHRASE']))")
export OWNER_PASSPHRASE_HASH
uv run alembic upgrade head
exec uv run uvicorn app.main:app --host 127.0.0.1 --port "${E2E_PORT}"
