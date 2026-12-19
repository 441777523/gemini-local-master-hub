FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694

WORKDIR /app

COPY hub/package.json hub/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY hub/server.mjs hub/run-all.mjs hub/ask-gemini-mcp.mjs hub/local-tools.mjs hub/security-core.mjs hub/oauth2.mjs hub/admin-console.mjs hub/cua-bridge.mjs hub/devtools-bridge.mjs hub/mcp-hub.mjs hub/doctor.mjs hub/config.example.json hub/tunnel-config.example.yml ./
COPY hub/lib ./lib
COPY hub/tools ./tools

ENV GEMINI_HUB_DATA_DIR=/tmp/gemini-hub-data
ENV MCP_TRANSPORT=stdio

CMD ["node", "/app/server.mjs", "--stdio"]
