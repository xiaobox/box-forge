ARG PYTHON_VERSION=3.12-slim-bookworm

FROM python:${PYTHON_VERSION} AS builder
RUN pip install --no-cache-dir uv==0.10.12
WORKDIR /app
# UV_HTTP_TIMEOUT 默认 30s；matting 依赖含 llvmlite/scipy/onnxruntime 等大 wheel，
# 大陆镜像并行下载时易触发 30s 停顿超时，调高到 300s（uv cache 命中后后续秒级）。
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_HTTP_TIMEOUT=300
# 可用 UV_DEFAULT_INDEX 指定 PyPI 镜像。
ARG UV_DEFAULT_INDEX=https://pypi.org/simple
ARG INSTALL_MATTING=true
ENV UV_DEFAULT_INDEX=${UV_DEFAULT_INDEX}
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    if [ "$INSTALL_MATTING" = true ]; then uv sync --frozen --no-dev --extra matting; else uv sync --frozen --no-dev; fi
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini ./
COPY scripts ./scripts

FROM python:${PYTHON_VERSION} AS runtime
# 可用 APT_MIRROR 指定 Debian 镜像。
ARG APT_MIRROR=deb.debian.org
RUN for f in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
      [ -f "$f" ] && sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}|g" "$f" || true; \
    done; \
    apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app /app
ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
