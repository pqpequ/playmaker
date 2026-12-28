FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_CACHE=1 \
    MIGRATIONS_DIR=/app/db/migrations

RUN groupadd --system playmaker \
    && useradd --system --gid playmaker --create-home playmaker

WORKDIR /app/pipeline

# Install dependencies first for Docker layer caching (supports with or without uv.lock)
COPY pipeline/pyproject.toml pipeline/uv.lock* ./
RUN if [ -f uv.lock ]; then \
      uv sync --frozen --no-dev --no-install-project; \
    else \
      uv sync --no-dev --no-install-project; \
    fi

# Copy SQL migrations and ETL package preserving repo-relative paths
COPY db/migrations /app/db/migrations
COPY pipeline/src ./src

# Install the local playmaker_etl package into .venv
RUN if [ -f uv.lock ]; then \
      uv sync --frozen --no-dev; \
    else \
      uv sync --no-dev; \
    fi \
    && chown -R playmaker:playmaker /app

ENV PATH="/app/pipeline/.venv/bin:$PATH" \
    UV_NO_SYNC=1

USER playmaker

CMD ["uv", "run", "--no-dev", "python", "-m", "playmaker_etl.cli"]
