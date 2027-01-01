# syntax=docker/dockerfile:1
# Imagem do Nexora (API e worker). O estágio final recebe somente o necessário para executar:
# JavaScript compilado, node_modules de produção, Prisma, migrações, entrypoint e FFmpeg.
# Contexto de build: raiz do repositório.

FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

FROM base AS build
WORKDIR /app
COPY . .
# Sem source maps nem comentários no JavaScript distribuído.
RUN sed -i 's/"sourceMap": true/"sourceMap": false, "removeComments": true/' tsconfig.base.json \
  && grep -q '"removeComments": true' tsconfig.base.json
RUN npm ci && npm run build
RUN node infrastructure/docker/assemble-runtime.mjs app /out \
  && sed 's/\r$//' infrastructure/docker/entrypoint.sh > /nexora-entrypoint

FROM base AS deps
ENV SCARF_ANALYTICS=false
WORKDIR /deps
# apps/web fica de fora: a SPA já vai compilada.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/shared/package.json packages/shared/
COPY packages/config/package.json packages/config/
COPY packages/database/package.json packages/database/
COPY packages/media/package.json packages/media/
COPY packages/catalog/package.json packages/catalog/
COPY packages/database/prisma/schema.prisma packages/database/prisma/
COPY infrastructure/docker/assemble-runtime.mjs infrastructure/docker/runtime-rules.mjs /tools/
RUN npm ci --omit=dev --no-audit --no-fund \
  && node node_modules/prisma/build/index.js generate --schema packages/database/prisma/schema.prisma \
  && node /tools/assemble-runtime.mjs prune

FROM base AS runtime
ARG NEXORA_VERSION=dev
LABEL org.opencontainers.image.title="Nexora" \
      org.opencontainers.image.version="${NEXORA_VERSION}"
ENV NODE_ENV=production \
    NEXORA_PORT=8585 \
    NEXORA_MEDIA_ROOTS=/media \
    NEXORA_UPLOADS_DIR=/uploads \
    NEXORA_CACHE_DIR=/cache \
    NEXORA_CONFIG_DIR=/config
# PostgreSQL e Redis do contêiner único. O postgres precisa do UID 999 e do locale en_US.utf8 da imagem
# oficial "postgres:17-bookworm", para abrir sem conversão o banco de quem já tem a instalação antiga.
RUN groupadd --system --gid 999 postgres \
  && useradd --system --uid 999 --gid postgres --home-dir /var/lib/postgresql --shell /bin/sh postgres \
  && apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg gosu tini locales postgresql-common redis-server \
  && sed -i 's/^# *en_US.UTF-8 UTF-8/en_US.UTF-8 UTF-8/' /etc/locale.gen && locale-gen \
  && sed -i 's/^#*create_main_cluster.*/create_main_cluster = false/' /etc/postgresql-common/createcluster.conf \
  && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
  && apt-get install -y --no-install-recommends postgresql-17 \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 10001 nexora \
  && useradd --system --uid 10001 --gid nexora --home-dir /config --shell /usr/sbin/nologin nexora \
  && mkdir -p /config /cache /transcode /uploads /backups /media /var/lib/postgresql/data \
  && chown postgres:postgres /var/lib/postgresql/data
ENV PGHOST=/var/run/postgresql
WORKDIR /app
COPY --from=deps /deps/node_modules /app/node_modules
COPY --from=build /out/ /app/
COPY --from=build /app/LICENSE /app/LICENSE
COPY --from=build --chmod=0755 /nexora-entrypoint /usr/local/bin/nexora-entrypoint
COPY infrastructure/docker/unico.mjs infrastructure/docker/pg_hba.conf /usr/local/lib/nexora/
RUN printf '#!/bin/sh\nexec node /usr/local/lib/nexora/unico.mjs "$@"\n' > /usr/local/bin/nexora-ctl \
  && chmod 0755 /usr/local/bin/nexora-ctl && chmod 0644 /usr/local/lib/nexora/*
VOLUME ["/config", "/cache", "/uploads", "/media", "/var/lib/postgresql/data"]
EXPOSE 8585
# Vale para o contêiner único; o compose antigo define os próprios testes.
HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=5 CMD ["nexora-ctl", "saude"]
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/nexora-entrypoint"]
CMD ["tudo"]
