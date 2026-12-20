# Scealta — tiny image, zero npm dependencies.
FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
ENV SCEALTA_DATA=/data SCEALTA_PORT=8080 SCEALTA_NO_OPEN=1 NODE_ENV=production
VOLUME /data
EXPOSE 8080
USER node
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/api/state >/dev/null || exit 1
CMD ["node", "src/server.js"]
