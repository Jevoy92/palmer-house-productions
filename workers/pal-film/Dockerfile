# Daily Pal Stories render worker. Build from the repository root:
#   docker build -f workers/pal-film/Dockerfile -t pal-film-worker .
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund zod@4 @resvg/resvg-js opentype.js
COPY src/lib/pal-film ./src/lib/pal-film
COPY workers/pal-film ./workers/pal-film
USER node
CMD ["node", "workers/pal-film/worker.ts"]
