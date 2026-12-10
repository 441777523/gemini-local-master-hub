FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4

WORKDIR /app

COPY hub/package.json hub/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY hub/server.mjs hub/run-all.mjs hub/local-tools.mjs hub/security-core.mjs hub/oauth2.mjs hub/admin-console.mjs hub/cua-bridge.mjs hub/devtools-bridge.mjs hub/mcp-hub.mjs hub/doctor.mjs hub/config.example.json hub/tunnel-config.example.yml ./
COPY hub/lib ./lib
COPY hub/tools ./tools

ENV GEMINI_HUB_DATA_DIR=/tmp/gemini-hub-data
ENV MCP_TRANSPORT=stdio

CMD ["node", "/app/server.mjs", "--stdio"]
