# Event Invitation Portal — 1 container: Node (web + API) + Python (U²-Net-P / YuNet, CPU).
# Build & run on the NAS:  docker compose up -d --build
ARG NODE_VERSION=22.23.4
ARG PYTHON_VERSION=3.12

FROM node:${NODE_VERSION}-bookworm-slim AS node

# ---- 1. Web (dist/) + bundled server (dist-server/main.mjs) ----
FROM node AS build
WORKDIR /app
COPY package.json package-lock.json .nvmrc ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- 2. Python venv + model downloaded at build time (no download on first guest) ----
FROM python:${PYTHON_VERSION}-slim-bookworm AS python
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
RUN python -m venv /opt/venv
COPY server/requirements-cutout.txt server/
RUN /opt/venv/bin/pip install -r server/requirements-cutout.txt
COPY server/background_worker.py server/
COPY server/models server/models
RUN /opt/venv/bin/python server/background_worker.py --prepare && find .cutout-models -name u2netp.onnx -size +1k | grep -q .

# ---- 3. Runtime ----
FROM python:${PYTHON_VERSION}-slim-bookworm AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends libstdc++6 libgomp1 libglib2.0-0 ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=python /opt/venv /opt/venv
COPY --from=python /app/.cutout-models .cutout-models
COPY --from=build /app/dist dist
COPY --from=build /app/dist-server dist-server
# Skia canvas (native module) that draws the invitation cards; everything else is bundled.
COPY --from=build /app/node_modules/@napi-rs node_modules/@napi-rs
COPY server/background_worker.py server/neutral_matte.py server/thumbnail.py server/
COPY server/models server/models
COPY docker docker
RUN sed -i 's/\r$//' docker/entrypoint.sh && chmod 755 docker/entrypoint.sh \
 && chmod -R a+rX /app /opt/venv && mkdir -p /app/data /app/images

ENV NODE_ENV=production \
    PORT=8080 \
    EVENT_PORTAL_DB_PATH=/app/data/event-portal.sqlite \
    EVENT_PORTAL_IMAGE_DIR=/app/images \
    CUTOUT_PYTHON=/opt/venv/bin/python \
    HOME=/tmp \
    NUMBA_CACHE_DIR=/tmp/numba \
    PYTHONDONTWRITEBYTECODE=1

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/app/docker/entrypoint.sh"]
CMD ["node", "--enable-source-maps", "--disable-warning=ExperimentalWarning", "dist-server/main.mjs"]
