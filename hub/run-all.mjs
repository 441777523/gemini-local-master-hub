import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = import.meta.dirname;
const CONFIG_FILE = path.join(ROOT, "config.json");
const TUNNEL_CFG = path.join(ROOT, "tunnel-config.yml");
const URL_FILE = path.join(ROOT, "current-public-url.txt");
const RESTART_DELAY_MS = 5000;

if (!fs.existsSync(CONFIG_FILE)) {
  console.error(`[hub-daemon] Missing ${CONFIG_FILE}. Run scripts/setup.ps1 first.`);
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
const port = cfg.port || 28790;
const cfBin = fs.existsSync(path.join(ROOT, "bin", "cloudflared.exe"))
  ? path.join(ROOT, "bin", "cloudflared.exe")
  : "cloudflared";

let shuttingDown = false;
let mcpChild = null;
let cfChild = null;
let mcpTimer = null;
let cfTimer = null;

function startMcpServer() {
  if (shuttingDown) return;
  console.log("[hub-daemon] Starting Local Master Hub MCP server...");
  mcpChild = spawn(process.execPath, [path.join(ROOT, "server.mjs")], {
    cwd: ROOT,
    stdio: "inherit"
  });
  mcpChild.on("exit", (code, signal) => {
    mcpChild = null;
    if (shuttingDown) return;
    console.error(`[hub-daemon] MCP server exited (code=${code}, signal=${signal}). Restarting in ${RESTART_DELAY_MS / 1000}s...`);
    mcpTimer = setTimeout(startMcpServer, RESTART_DELAY_MS);
  });
}

function startTunnel() {
  if (shuttingDown) return;
  if (fs.existsSync(TUNNEL_CFG)) {
    const tunnelName = cfg.tunnelName || "gemini-hub";
    const domain = cfg.publicDomain || "YOUR_DOMAIN";
    const fullUrl = `https://${domain}${cfg.secretPath}`;
    fs.writeFileSync(URL_FILE, fullUrl, "utf8");
    console.log(`[hub-daemon] Starting permanent Cloudflare Named Tunnel (${domain})...`);
    console.log(`\n================================================`);
    console.log(`[READY] Permanent Gemini Custom MCP URL:\n${fullUrl}`);
    console.log(`================================================\n`);

    cfChild = spawn(
      cfBin,
      ["tunnel", "--config", TUNNEL_CFG, "--protocol", "http2", "--no-autoupdate", "run", tunnelName],
      { cwd: ROOT, stdio: "inherit" }
    );
  } else {
    console.log("[hub-daemon] No tunnel-config.yml found; starting temporary Quick Tunnel (trycloudflare.com)...");
    cfChild = spawn(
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
    cfChild.stdout.on("data", onData);
    cfChild.stderr.on("data", onData);
  }

  cfChild.on("exit", (code, signal) => {
    cfChild = null;
    if (shuttingDown) return;
    console.error(`[hub-daemon] cloudflared exited (code=${code}, signal=${signal}). Reconnecting in ${RESTART_DELAY_MS / 1000}s...`);
    cfTimer = setTimeout(startTunnel, RESTART_DELAY_MS);
  });
}

function shutdown(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[hub-daemon] Received ${sig}, shutting down...`);
  if (mcpTimer) clearTimeout(mcpTimer);
  if (cfTimer) clearTimeout(cfTimer);
  try { cfChild?.kill(); } catch {}
  try { mcpChild?.kill(); } catch {}
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

startMcpServer();
cfTimer = setTimeout(startTunnel, 1500);
