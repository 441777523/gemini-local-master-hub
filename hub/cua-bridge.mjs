import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function defaultCuaPath() {
  if (process.env.CUA_DRIVER_PATH) return process.env.CUA_DRIVER_PATH;
  const localAppData = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || "", "AppData", "Local");
  return path.join(localAppData, "Programs", "Cua", "cua-driver", "bin", "cua-driver.exe");
}

let client = null;
let transport = null;
let connectingPromise = null;
let connectedVersion = null;
let configuredPath = defaultCuaPath();

export function configureCuaBridge(cuaDriverPath) {
  if (cuaDriverPath && typeof cuaDriverPath === "string" && cuaDriverPath.trim()) {
    configuredPath = cuaDriverPath.trim();
  }
}

export function getCuaStatus() {
  return {
    binaryPath: configuredPath,
    binaryExists: fs.existsSync(configuredPath),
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
    if (!fs.existsSync(configuredPath)) {
      throw new Error(`cua-driver binary not found at: ${configuredPath}`);
    }

    const nextTransport = new StdioClientTransport({
      command: configuredPath,
      args: ["mcp"],
      env: { ...process.env },
      stderr: "ignore"
    });

    const nextClient = new Client(
      { name: "gemini-local-master-hub-cua-bridge", version: "1.0.0" },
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
      console.error("[cua-bridge] transport error:", err?.message || err);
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
    console.error(`[cua-bridge] Connected to cua-driver ${connectedVersion}`);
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

export async function callCuaTool(toolName, rawArgs = {}, timeoutMs = 60000) {
  const cleanArgs = stripUndefined(rawArgs);
  try {
    const c = await ensureConnected();
    const res = await c.callTool(
      { name: toolName, arguments: cleanArgs },
      undefined,
      { timeout: timeoutMs }
    );
    return {
      content: Array.isArray(res.content) && res.content.length > 0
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
      content: [{ type: "text", text: `[cua-bridge error calling ${toolName}] ${msg}` }],
      isError: true
    };
  }
}

export function closeCuaBridge() {
  resetClient();
}
