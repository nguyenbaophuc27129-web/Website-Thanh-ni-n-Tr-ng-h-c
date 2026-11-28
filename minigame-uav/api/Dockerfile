# API minigame Workshop UAV 2026 — Node 22, duy nhất dependency `pg`.
# Chạy trong mạng nội bộ compose, KHÔNG mở cổng ra ngoài: chỉ Caddy gọi qua.
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js ./

USER node

CMD ["node", "server.js"]
