#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

if (process.argv.includes("--stdio") || process.env.MCP_TRANSPORT === "stdio") {
  await import("./server.mjs");
  await new Promise(() => {});
}

const ROOT = path.resolve(import.meta.dirname);
const USER_HOME = process.env.USERPROFILE || process.env.HOME || "";
const LOCAL_APPDATA = process.env.LOCALAPPDATA || path.join(USER_HOME, "AppData", "Local");
const IS_NPM_PKG = ROOT.split(path.sep).includes("node_modules");
const DATA_DIR = path.resolve(
  process.env.GEMINI_HUB_DATA_DIR ||
  (IS_NPM_PKG && USER_HOME ? path.join(USER_HOME, ".gemini-local-master-hub") : ROOT)
);
fs.mkdirSync(DATA_DIR, { recursive: true });

const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const TUNNEL_CFG = path.join(DATA_DIR, "tunnel-config.yml");
const URL_FILE = path.join(DATA_DIR, "current-public-url.txt");
const BASE_RESTART_DELAY_MS = 5000;
const MAX_RESTART_DELAY_MS = 60000;
const STABLE_RESET_MS = 60000;

if (!fs.existsSync(CONFIG_FILE)) {
  const defaultCfg = {
    host: "127.0.0.1",
    port: 28790,
    secretPath: `/mcp-${crypto.randomBytes(16).toString("hex")}`,
    bearerToken: crypto.randomBytes(24).toString("hex"),
    requireBearerHeader: false,
    allowAllPaths: false,
    allowedRoots: [USER_HOME || process.cwd()],
    defaultWorkspaceDir: USER_HOME || process.cwd(),
    defaultCwd: USER_HOME || process.cwd(),
    publicDomain: "",
    tunnelName: "gemini-hub",
    agyPath: path.join(LOCAL_APPDATA, "agy", "bin", "agy.exe"),
    agyStandardModel: "",
    agyHeavyModel: "",
    geminiCliPath: "gemini.cmd",
    geminiCliAuthMode: "auto",
    geminiCliDefaultModel: "",
    agents: {},
    cuaDriverPath: path.join(LOCAL_APPDATA, "Programs", "Cua", "cua-driver", "bin", "cua-driver.exe"),
    chromeDevtoolsBrowserUrl: "auto",
    cocosCreatorPath: "",
    safeCleanupScript: "",
    disableUpdateCheck: false,
    maxOutputChars: 32000
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(defaultCfg, null, 2), "utf8");
  console.log(`[hub-daemon] Created default config at ${CONFIG_FILE}`);
}

const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8").replace(/^\uFEFF/, ""));
const port = cfg.port || 28790;
const cfCandidates = [
  path.join(DATA_DIR, "bin", "cloudflared.exe"),
  path.join(ROOT, "bin", "cloudflared.exe")
];
const cfBin = cfCandidates.find((p) => fs.existsSync(p)) || "cloudflared";

let shuttingDown = false;
let mcpChild = null;
let cfChild = null;
let mcpTimer = null;
let cfTimer = null;
let mcpBackoffMs = BASE_RESTART_DELAY_MS;
let cfBackoffMs = BASE_RESTART_DELAY_MS;
let mcpStableTimer = null;
let cfStableTimer = null;

function maskSecretPath(p) {
  if (!p || p.length <= 10) return "/***";
  return `${p.slice(0, 9)}****`;
}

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
    stdio: "inherit",
    windowsHide: true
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
  const protocol = cfg.tunnelProtocol || "http2";
  if (fs.existsSync(TUNNEL_CFG)) {
    const tunnelName = cfg.tunnelName || "gemini-hub";
    const domain = cfg.publicDomain || "YOUR_DOMAIN";
    const maskedUrl = `https://${domain}${maskSecretPath(cfg.secretPath)}`;
    fs.rmSync(URL_FILE, { force: true });
    console.log(`[hub-daemon] Starting permanent Cloudflare Named Tunnel (${domain})...`);
    console.log(`[READY] Permanent Gemini Custom MCP Endpoint: ${maskedUrl} (secretPath stored in config.json only)`);

    child = spawn(
      cfBin,
      ["tunnel", "--config", TUNNEL_CFG, "--protocol", protocol, "--no-autoupdate", "run", tunnelName],
      { cwd: ROOT, stdio: "inherit", windowsHide: true }
    );
  } else {
    console.log("[hub-daemon] No tunnel-config.yml found; starting temporary Quick Tunnel (trycloudflare.com)...");
    child = spawn(
      cfBin,
      ["tunnel", "--url", `http://127.0.0.1:${port}`, "--protocol", protocol, "--no-autoupdate"],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
    );
    let quickBuf = "";
    let lastQuickUrl = "";
    const onData = (buf) => {
      const text = buf.toString("utf8");
      process.stdout.write(text);
      quickBuf = (quickBuf + text).slice(-4096);
      const m = quickBuf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && m[0] !== lastQuickUrl) {
        lastQuickUrl = m[0];
        const fullUrl = `${m[0]}${cfg.secretPath}`;
        try { fs.writeFileSync(URL_FILE, fullUrl, "utf8"); } catch {}
        console.log(`[READY] Temporary Gemini Custom MCP Endpoint: ${m[0]}${maskSecretPath(cfg.secretPath)} (full URL saved to ${URL_FILE})`);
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
process.on("uncaughtException", (err) => {
  console.error("[hub-daemon] Uncaught exception:", err?.stack || err);
  shutdown("uncaughtException");
});
process.on("unhandledRejection", (reason) => {
  console.error("[hub-daemon] Unhandled rejection:", reason instanceof Error ? (reason.stack || reason.message) : String(reason));
});

startMcpServer();
cfTimer = setTimeout(() => {
  cfTimer = null;
  startTunnel();
}, 1500);
