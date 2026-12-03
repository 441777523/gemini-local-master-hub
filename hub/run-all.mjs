import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = import.meta.dirname;
const CONFIG_FILE = path.join(ROOT, "config.json");
const TUNNEL_CFG = path.join(ROOT, "tunnel-config.yml");
const URL_FILE = path.join(ROOT, "current-public-url.txt");
const BASE_RESTART_DELAY_MS = 5000;
const MAX_RESTART_DELAY_MS = 60000;
const STABLE_RESET_MS = 60000;

if (!fs.existsSync(CONFIG_FILE)) {
  console.error(`[hub-daemon] Missing ${CONFIG_FILE}. Run scripts/setup.ps1 first.`);
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8").replace(/^\uFEFF/, ""));
const port = cfg.port || 28790;
const cfBin = fs.existsSync(path.join(ROOT, "bin", "cloudflared.exe"))
  ? path.join(ROOT, "bin", "cloudflared.exe")
  : "cloudflared";

let shuttingDown = false;
let mcpChild = null;
let cfChild = null;
let mcpTimer = null;
let cfTimer = null;
let mcpBackoffMs = BASE_RESTART_DELAY_MS;
let cfBackoffMs = BASE_RESTART_DELAY_MS;
let mcpStableTimer = null;
let cfStableTimer = null;

function scheduleMcpRestart(reason) {
  if (shuttingDown || mcpTimer) return;
  if (mcpStableTimer) {
    clearTimeout(mcpStableTimer);
    mcpStableTimer = null;
  }
  const delay = mcpBackoffMs;
  mcpBackoffMs = Math.min(MAX_RESTART_DELAY_MS, mcpBackoffMs * 2);
  console.error(`[hub-daemon] MCP server stopped (${reason}). Restarting in ${delay / 1000}s...`);
  mcpTimer = setTimeout(() => {
    mcpTimer = null;
    startMcpServer();
  }, delay);
}

function scheduleTunnelRestart(reason) {
  if (shuttingDown || cfTimer) return;
  if (cfStableTimer) {
    clearTimeout(cfStableTimer);
    cfStableTimer = null;
  }
  const delay = cfBackoffMs;
  cfBackoffMs = Math.min(MAX_RESTART_DELAY_MS, cfBackoffMs * 2);
  console.error(`[hub-daemon] cloudflared stopped (${reason}). Reconnecting in ${delay / 1000}s...`);
  cfTimer = setTimeout(() => {
    cfTimer = null;
    startTunnel();
  }, delay);
}

function startMcpServer() {
  if (shuttingDown) return;
  console.log("[hub-daemon] Starting Local Master Hub MCP server...");
  const child = spawn(process.execPath, [path.join(ROOT, "server.mjs")], {
    cwd: ROOT,
    stdio: "inherit"
  });
  mcpChild = child;
  if (mcpStableTimer) clearTimeout(mcpStableTimer);
  mcpStableTimer = setTimeout(() => {
    mcpStableTimer = null;
    mcpBackoffMs = BASE_RESTART_DELAY_MS;
  }, STABLE_RESET_MS);
  child.on("error", (err) => {
    if (mcpChild === child) mcpChild = null;
    scheduleMcpRestart(`error=${err.message}`);
  });
  child.on("exit", (code, signal) => {
    if (mcpChild === child) mcpChild = null;
    scheduleMcpRestart(`code=${code}, signal=${signal}`);
  });
}

function startTunnel() {
  if (shuttingDown) return;
  let child;
  if (fs.existsSync(TUNNEL_CFG)) {
    const tunnelName = cfg.tunnelName || "gemini-hub";
    const domain = cfg.publicDomain || "YOUR_DOMAIN";
    const fullUrl = `https://${domain}${cfg.secretPath}`;
    fs.writeFileSync(URL_FILE, fullUrl, "utf8");
    console.log(`[hub-daemon] Starting permanent Cloudflare Named Tunnel (${domain})...`);
    console.log(`\n================================================`);
    console.log(`[READY] Permanent Gemini Custom MCP URL:\n${fullUrl}`);
    console.log(`================================================\n`);

    child = spawn(
      cfBin,
      ["tunnel", "--config", TUNNEL_CFG, "--protocol", "http2", "--no-autoupdate", "run", tunnelName],
      { cwd: ROOT, stdio: "inherit" }
    );
  } else {
    console.log("[hub-daemon] No tunnel-config.yml found; starting temporary Quick Tunnel (trycloudflare.com)...");
    child = spawn(
      cfBin,
      ["tunnel", "--url", `http://127.0.0.1:${port}`, "--protocol", "http2", "--no-autoupdate"],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }
    );
    const onData = (buf) => {
      const text = buf.toString("utf8");
      process.stdout.write(text);
      const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m) {
        const fullUrl = `${m[0]}${cfg.secretPath}`;
        fs.writeFileSync(URL_FILE, fullUrl, "utf8");
        console.log(`\n================================================`);
        console.log(`[READY] Temporary Gemini Custom MCP URL:\n${fullUrl}`);
        console.log(`================================================\n`);
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
  }

  cfChild = child;
  if (cfStableTimer) clearTimeout(cfStableTimer);
  cfStableTimer = setTimeout(() => {
    cfStableTimer = null;
    cfBackoffMs = BASE_RESTART_DELAY_MS;
  }, STABLE_RESET_MS);
  child.on("error", (err) => {
    if (cfChild === child) cfChild = null;
    scheduleTunnelRestart(`error=${err.message}`);
  });
  child.on("exit", (code, signal) => {
    if (cfChild === child) cfChild = null;
    scheduleTunnelRestart(`code=${code}, signal=${signal}`);
  });
}

function killTree(child) {
  if (!child?.pid) return;
  try {
    spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 5000 });
  } catch {
    try { child.kill("SIGKILL"); } catch {}
  }
}

function shutdown(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[hub-daemon] Received ${sig}, shutting down...`);
  if (mcpTimer) clearTimeout(mcpTimer);
  if (cfTimer) clearTimeout(cfTimer);
  if (mcpStableTimer) clearTimeout(mcpStableTimer);
  if (cfStableTimer) clearTimeout(cfStableTimer);
  killTree(cfChild);
  killTree(mcpChild);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

startMcpServer();
cfTimer = setTimeout(() => {
  cfTimer = null;
  startTunnel();
}, 1500);
