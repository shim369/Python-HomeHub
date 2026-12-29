# demo・cloud モードのコンテナ(設計書 1.3・2.2)。APP_MODE の既定は demo。
# local モードは、PIN の発行を PC 自身からだけ受け付けるため、コンテナではなく直接動かす(README)。
FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.9.7 /uv /bin/uv

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    APP_MODE=demo \
    DATABASE_URL=sqlite:////data/homehub.db \
    PORT=8000

# 依存だけ先に入れる(コードを変えても、ここはキャッシュが効く)
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY alembic.ini ./
COPY app ./app
COPY web ./web
COPY docker/entrypoint.sh ./docker/entrypoint.sh

# 権限を持たない利用者で動かす
RUN useradd --create-home homehub && mkdir -p /data && chown homehub /data
USER homehub

EXPOSE 8000
CMD ["sh", "docker/entrypoint.sh"]
