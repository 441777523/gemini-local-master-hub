import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const HUB_DIR = path.join(REPO_ROOT, "hub");
const HOME = process.env.USERPROFILE || process.env.HOME || "";
const CONFIG_CANDIDATES = [
  process.env.GEMINI_HUB_CONFIG,
  process.env.GEMINI_HUB_DATA_DIR ? path.join(process.env.GEMINI_HUB_DATA_DIR, "config.json") : null,
  path.join(HUB_DIR, "config.json"),
  HOME ? path.join(HOME, ".gemini-local-master-hub", "config.json") : null
].filter(Boolean);
const CONFIG_PATH = CONFIG_CANDIDATES.find((p) => fs.existsSync(p));

if (!CONFIG_PATH) {
  console.error(`Missing config.json (checked: ${CONFIG_CANDIDATES.join(", ")}). Run scripts/setup.ps1 first or set GEMINI_HUB_CONFIG.`);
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

  const agRes = await mcpPost({
    jsonrpc: "2.0", id: 4, method: "tools/call",
    params: { name: "dispatch_agent", arguments: { action: "list" } }
  });
  const agJson = JSON.parse(agRes.result?.content?.[0]?.text || "{}");
  const enabledNames = (agJson.enabledAgents || []).map((a) => `${a.id}(${a.installed ? "ok" : "missing"})`).join(", ") || "none";
  const detectedNames = (agJson.detectedNotEnabled || []).map((a) => a.id).join(", ") || "none";
  console.log(`5. dispatch_agent(list): enabled=[${enabledNames}], detectedNotEnabled=[${detectedNames}]`);
})().catch((e) => {
  console.error("VERIFY_FAIL:", e.message || e);
  process.exit(1);
});
