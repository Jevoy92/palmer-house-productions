# Daily Pal Stories render worker. Build from the repository root:
#   docker build -f workers/pal-film/Dockerfile -t pal-film-worker .
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun
COPY workers/pal-film/package.json workers/pal-film/bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src/lib/pal-film ./src/lib/pal-film
COPY workers/pal-film ./workers/pal-film
USER node
RUN node workers/pal-film/preflight.ts
CMD ["node", "workers/pal-film/worker.ts"]
