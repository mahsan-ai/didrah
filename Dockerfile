# دیدراه: one-command run.
#   docker compose up            -> http://localhost:8787 (recorded fallback mode, no key needed)
#   DIDRAH_MODE=live docker compose up   -> live model, keys read from .env
#   DIDRAH_MODE=hosted                   -> hosted copy: recorded seed (fast start), live model for new runs
ARG BASE=node:22-slim
FROM ${BASE}
WORKDIR /app
ENV NODE_ENV=production PORT=8787
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server ./server
COPY web ./web
COPY scripts ./scripts
COPY data ./data
COPY contributions ./contributions
EXPOSE 8787
CMD ["sh", "-c", "if [ \"$DIDRAH_MODE\" = live ]; then npm run demo:live; elif [ \"$DIDRAH_MODE\" = hosted ]; then npm run hosted; else npm run demo; fi"]
