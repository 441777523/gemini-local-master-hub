import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const HUB_DIR = path.join(REPO_ROOT, "hub");
const CONFIG_PATH = path.join(HUB_DIR, "config.json");

if (!fs.existsSync(CONFIG_PATH)) {
  console.error("Missing hub/config.json. Run scripts/setup.ps1 first.");
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8").replace(/^\uFEFF/, ""));
const baseArg = process.argv[2];
const BASE = baseArg
  ? baseArg.replace(/\/+$/, "")
  : (cfg.publicDomain ? `https://${cfg.publicDomain}` : `http://${cfg.host || "127.0.0.1"}:${cfg.port || 28790}`);
const MCP_URL = `${BASE}${cfg.secretPath}`;

async function mcpPost(body) {
  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream"
  };
  if (cfg.requireBearerHeader && cfg.bearerToken) {
    headers["Authorization"] = `Bearer ${cfg.bearerToken}`;
  }
  const res = await fetch(MCP_URL, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  if (text.trim().startsWith("{")) return JSON.parse(text);
  const dataLines = text.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean);
  return JSON.parse(dataLines[dataLines.length - 1]);
}

(async () => {
  console.log(`Target: ${BASE}`);
  const health = await (await fetch(`${BASE}/health`)).json();
  console.log("1. /health:", JSON.stringify(health));

  const listRes = await mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  const tools = (listRes.result?.tools || []).map((t) => t.name);
  console.log(`2. tools/list: ${tools.length} tools`);

  const winRes = await mcpPost({
    jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: "desktop_list_windows", arguments: { on_screen_only: true } }
  });
  const winText = winRes.result?.content?.[0]?.text || "";
  console.log("3. desktop_list_windows:", !winRes.result?.isError, winText.split("\n")[0]);

  const t0 = Date.now();
  const ocrRes = await mcpPost({
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: "desktop_ocr_find", arguments: { query: "" } }
  });
  const ocrJson = JSON.parse(ocrRes.result?.content?.[0]?.text || "{}");
  console.log(`4. desktop_ocr_find (${Date.now() - t0}ms): ok=${!ocrRes.result?.isError}, size=${ocrJson.width}x${ocrJson.height}, lines=${ocrJson.lineCount}`);
})().catch((e) => {
  console.error("VERIFY_FAIL:", e.message || e);
  process.exit(1);
});
