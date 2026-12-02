import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = import.meta.dirname;
const CONFIG_FILE = path.join(ROOT, "config.json");
const TUNNEL_CFG = path.join(ROOT, "tunnel-config.yml");
const URL_FILE = path.join(ROOT, "current-public-url.txt");

if (!fs.existsSync(CONFIG_FILE)) {
  console.error(`[hub-daemon] Missing ${CONFIG_FILE}. Run scripts/setup.ps1 first.`);
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
const port = cfg.port || 28790;
const cfBin = fs.existsSync(path.join(ROOT, "bin", "cloudflared.exe"))
  ? path.join(ROOT, "bin", "cloudflared.exe")
  : "cloudflared";

console.log("[hub-daemon] Starting Local Master Hub MCP server...");
const mcp = spawn(process.execPath, [path.join(ROOT, "server.mjs")], {
  cwd: ROOT,
  stdio: "inherit"
});

mcp.on("exit", (code) => {
  console.error(`[hub-daemon] MCP server exited (${code})`);
  process.exit(code ?? 1);
});

setTimeout(() => {
  if (fs.existsSync(TUNNEL_CFG)) {
    const tunnelName = cfg.tunnelName || "gemini-hub";
    const domain = cfg.publicDomain || "YOUR_DOMAIN";
    const fullUrl = `https://${domain}${cfg.secretPath}`;
    fs.writeFileSync(URL_FILE, fullUrl, "utf8");
    console.log(`[hub-daemon] Starting permanent Cloudflare Named Tunnel (${domain})...`);
    console.log(`\n================================================`);
    console.log(`[READY] Permanent Gemini Custom MCP URL:\n${fullUrl}`);
    console.log(`================================================\n`);

    const cf = spawn(
      cfBin,
      ["tunnel", "--config", TUNNEL_CFG, "--protocol", "http2", "--no-autoupdate", "run", tunnelName],
      { cwd: ROOT, stdio: "inherit" }
    );
    cf.on("exit", (code) => {
      console.error(`[hub-daemon] cloudflared exited (${code})`);
      mcp.kill();
      process.exit(code ?? 1);
    });
  } else {
    console.log("[hub-daemon] No tunnel-config.yml found; starting temporary Quick Tunnel (trycloudflare.com)...");
    const cf = spawn(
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
    cf.stdout.on("data", onData);
    cf.stderr.on("data", onData);
    cf.on("exit", (code) => {
      console.error(`[hub-daemon] cloudflared exited (${code})`);
      mcp.kill();
      process.exit(code ?? 1);
    });
  }
}, 1500);
