FROM ghcr.io/astral-sh/uv:0.13.0 AS uv

FROM python:3.13.18-slim AS build
COPY --from=uv /uv /bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-build --no-dev

FROM python:3.13.18-slim
WORKDIR /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
COPY --from=build /app/.venv ./.venv
COPY app/ app/
RUN useradd --system --uid 10001 ledger
USER 10001
EXPOSE 8080
CMD ["python", "-m", "app.main"]
