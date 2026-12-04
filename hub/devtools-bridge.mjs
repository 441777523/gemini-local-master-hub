import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const HOME_DIR = process.env.USERPROFILE || process.env.HOME || "";
const DEFAULT_DEVTOOLS_SCRIPT = path.join(
  HOME_DIR,
  ".gemini",
  "config",
  "mcp-chrome-devtools",
  "node_modules",
  "chrome-devtools-mcp",
  "out",
  "Default",
  "gen",
  "src",
  "bin",
  "chrome-devtools-mcp.js"
);

let client = null;
let transport = null;
let connectingPromise = null;
let connectedVersion = null;
let configuredScript = DEFAULT_DEVTOOLS_SCRIPT;
let configuredNode = process.execPath || "node";

export function configureDevtoolsBridge(scriptPath, nodeExe) {
  if (scriptPath) configuredScript = scriptPath;
  if (nodeExe) configuredNode = nodeExe;
}

export function getDevtoolsStatus() {
  return {
    scriptPath: configuredScript,
    scriptExists: Boolean(configuredScript) && fs.existsSync(configuredScript),
    connected: Boolean(client),
    serverVersion: connectedVersion
  };
}

function resetClient() {
  const oldTransport = transport;
  client = null;
  transport = null;
  connectedVersion = null;
  if (oldTransport) {
    oldTransport.close().catch(() => {});
  }
}

async function ensureConnected() {
  if (client) return client;
  if (connectingPromise) return connectingPromise;

  connectingPromise = (async () => {
    if (!configuredScript || !fs.existsSync(configuredScript)) {
      throw new Error(`chrome-devtools-mcp script not found at: ${configuredScript}. Configure chromeDevtoolsScript in hub/config.json.`);
    }

    const nextTransport = new StdioClientTransport({
      command: configuredNode,
      args: [configuredScript],
      env: { ...process.env },
      stderr: "ignore"
    });

    const nextClient = new Client(
      { name: "gemini-local-master-hub-devtools-bridge", version: "1.0.0" },
      { capabilities: {} }
    );

    nextTransport.onclose = () => {
      if (transport === nextTransport) {
        client = null;
        transport = null;
        connectedVersion = null;
      }
    };
    nextTransport.onerror = (err) => {
      console.error("[devtools-bridge] transport error:", err?.message || err);
    };

    try {
      await nextClient.connect(nextTransport);
    } catch (connectErr) {
      nextTransport.close().catch(() => {});
      throw connectErr;
    }
    client = nextClient;
    transport = nextTransport;
    connectedVersion = nextClient.getServerVersion?.()?.version || "unknown";
    console.error(`[devtools-bridge] Connected to chrome-devtools-mcp ${connectedVersion}`);
    return client;
  })();

  try {
    return await connectingPromise;
  } catch (err) {
    resetClient();
    throw err;
  } finally {
    connectingPromise = null;
  }
}

function stripUndefined(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export async function callDevtoolsTool(toolName, rawArgs = {}, timeoutMs = 60000) {
  const cleanArgs = stripUndefined(rawArgs);
  try {
    const c = await ensureConnected();
    const res = await c.callTool(
      { name: toolName, arguments: cleanArgs },
      undefined,
      { timeout: timeoutMs }
    );
    return {
      content:
        Array.isArray(res.content) && res.content.length > 0
          ? res.content
          : [{ type: "text", text: JSON.stringify(res) }],
      isError: Boolean(res.isError)
    };
  } catch (err) {
    const msg = err?.message || String(err);
    if (/closed|EPIPE|EOF|not connected|transport/i.test(msg)) {
      resetClient();
    }
    return {
      content: [{ type: "text", text: `[devtools-bridge error calling ${toolName}] ${msg}` }],
      isError: true
    };
  }
}

export function closeDevtoolsBridge() {
  resetClient();
}
