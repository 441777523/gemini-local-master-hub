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
let recentStderr = "";

export function configureCuaBridge(cuaDriverPath) {
  if (cuaDriverPath && typeof cuaDriverPath === "string" && cuaDriverPath.trim()) {
    configuredPath = cuaDriverPath.trim();
  }
}

export function getCuaStatus() {
  return {
    binaryPath: configuredPath,
    binaryExists: Boolean(configuredPath) && fs.existsSync(configuredPath),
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
    if (!configuredPath || !fs.existsSync(configuredPath)) {
      throw new Error(`cua-driver binary not found at: ${configuredPath}`);
    }

    recentStderr = "";
    const nextTransport = new StdioClientTransport({
      command: configuredPath,
      args: ["mcp"],
      env: { ...process.env },
      stderr: "pipe"
    });
    if (nextTransport.stderr) {
      nextTransport.stderr.on("data", (chunk) => {
        recentStderr = (recentStderr + chunk.toString("utf8")).slice(-2048);
      });
    }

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
      const stderrNote = recentStderr.trim() ? ` | stderr: ${recentStderr.trim().slice(-600)}` : "";
      throw new Error(`${connectErr?.message || connectErr}${stderrNote}`);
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

const STRUCTURED_TEXT_TOOLS = new Set([
  "clipboard_read",
  "clipboard_write",
  "bring_to_front",
  "launch_app",
  "kill_app",
  "set_window_frame",
  "browser_prepare",
  "browser_dialog",
  "browser_download",
  "browser_set_input_files",
  "browser_pointer",
  "browser_motion_policy",
  "start_recording",
  "stop_recording",
  "get_recording_state",
  "replay_trajectory",
  "list_apps",
  "verify_state",
  "health_report",
  "check_permissions",
  "get_screen_size",
  "get_cursor_position",
  "debug_window_info"
]);

export async function callCuaTool(toolName, rawArgs = {}, timeoutMs = 60000) {
  const cleanArgs = stripUndefined(rawArgs);
  try {
    const c = await ensureConnected();
    const res = await c.callTool(
      { name: toolName, arguments: cleanArgs },
      undefined,
      { timeout: timeoutMs }
    );
    const baseContent = Array.isArray(res.content) && res.content.length > 0
      ? [...res.content]
      : [{ type: "text", text: JSON.stringify(res) }];
    if (res.structuredContent !== undefined && res.structuredContent !== null) {
      const existingText = baseContent.filter((item) => item?.type === "text").map((item) => item.text || "").join("\n");
      const shouldAppendStructured =
        STRUCTURED_TEXT_TOOLS.has(toolName) ||
        /\bstructuredContent\b/i.test(existingText);
      if (shouldAppendStructured) {
        const structuredJson = JSON.stringify(res.structuredContent, null, 2);
        if (structuredJson.length <= 16000 || toolName === "clipboard_read") {
          baseContent.push({ type: "text", text: structuredJson });
        }
      }
    }
    return {
      content: baseContent,
      ...(res.structuredContent !== undefined ? { structuredContent: res.structuredContent } : {}),
      isError: Boolean(res.isError)
    };
  } catch (err) {
    // If the persistent child died or timed out mid-call, reset so next call reconnects cleanly
    const msg = err?.message || String(err);
    const stderrNote = recentStderr.trim() ? ` | stderr: ${recentStderr.trim().slice(-400)}` : "";
    if (/closed|EPIPE|EOF|not connected|transport|timed?\s*out|timeout/i.test(msg)) {
      resetClient();
    }
    return {
      content: [{ type: "text", text: `[cua-bridge error calling ${toolName}] ${msg}${stderrNote}` }],
      isError: true
    };
  }
}

export function closeCuaBridge() {
  resetClient();
}
