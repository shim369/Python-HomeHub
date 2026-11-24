#!/bin/sh
# コンテナの起動:DB を作って(作ってあれば何もしない)、サーバを動かす。
set -e
.venv/bin/alembic upgrade head
# 公開先では HTTPS を終端するプロキシを通るので、X-Forwarded-For の IP を使う
# (IP ごとの回数制限・SSE の接続数のため。docs/questions.md Q-DEMO-04)
exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "${PORT}" \
    --proxy-headers --forwarded-allow-ips='*'
