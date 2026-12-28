# syntax=docker/dockerfile:1
# Contexto de build: raiz do repositório.

FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY . .
RUN npm ci
# Compila pacotes, API, worker e o frontend.
RUN npm run build
RUN npm prune --omit=dev && npm run prisma:generate

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    NEXORA_PORT=8585 \
    NEXORA_MEDIA_ROOTS=/media \
    NEXORA_UPLOADS_DIR=/uploads
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates gosu tini \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 10001 nexora \
  && useradd --system --uid 10001 --gid nexora --home-dir /config --shell /usr/sbin/nologin nexora \
  && mkdir -p /config /cache /transcode /uploads /backups /media
WORKDIR /app
COPY --from=build /app /app
COPY infrastructure/docker/entrypoint.sh /usr/local/bin/nexora-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/nexora-entrypoint && chmod 0755 /usr/local/bin/nexora-entrypoint
VOLUME ["/config", "/cache", "/transcode", "/uploads", "/backups", "/media"]
EXPOSE 8585
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/nexora-entrypoint"]
CMD ["api"]
