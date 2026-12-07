FROM node:22-alpine

WORKDIR /app

COPY hub/package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY hub/server.mjs hub/run-all.mjs hub/local-tools.mjs hub/security-core.mjs hub/oauth2.mjs hub/admin-console.mjs hub/cua-bridge.mjs hub/devtools-bridge.mjs hub/config.example.json hub/tunnel-config.example.yml ./

ENV GEMINI_HUB_DATA_DIR=/tmp/gemini-hub-data
ENV MCP_TRANSPORT=stdio

CMD ["node", "/app/server.mjs", "--stdio"]
