import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

// Clean-room local-only Admin Console (loopback-isolated separate port, proxy-header rejection, CSRF token)

const PROXY_HEADERS = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "cf-connecting-ip", "x-real-ip", "forwarded", "via"];

function isLoopbackAddress(addr) {
  const s = String(addr || "");
  return s === "127.0.0.1" || s === "::1" || s === "::ffff:127.0.0.1";
}

function isLoopbackHost(hostHeader, port) {
  const h = String(hostHeader || "").trim().toLowerCase();
  return h === `127.0.0.1:${port}` || h === `localhost:${port}` || h === `[::1]:${port}`;
}

function safeEq(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (ba.length !== bb.length) {
    crypto.timingSafeEqual(ba, ba);
    return false;
  }
  return crypto.timingSafeEqual(ba, bb);
}

async function readJsonBody(req, maxBytes = 128 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > maxBytes) throw new Error("Body too large");
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

function writeJson(res, status, obj) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(obj));
}

function pickNativeFolder() {
  return new Promise((resolve) => {
    const plat = process.platform;
    if (plat === "win32") {
      const ps = [
        "Add-Type -AssemblyName System.Windows.Forms;",
        "$d = New-Object System.Windows.Forms.FolderBrowserDialog;",
        "$d.Description = 'Select workspace folder for Gemini Local Master Hub';",
        "$d.ShowNewFolderButton = $true;",
        "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Write-Output $d.SelectedPath }"
      ].join(" ");
      execFile("powershell.exe", ["-NoProfile", "-STA", "-Command", ps], { windowsHide: false, timeout: 120000 }, (err, stdout) => {
        if (err) {
          console.error("[admin-console] Native folder picker failed:", err?.message || err);
          return resolve({ cancelled: true, error: "Native folder picker failed" });
        }
        const picked = String(stdout || "").trim();
        resolve(picked ? { cancelled: false, path: picked } : { cancelled: true });
      });
      return;
    }
    if (plat === "darwin") {
      execFile("osascript", ["-e", 'POSIX path of (choose folder with prompt "Select workspace folder for Gemini Local Master Hub")'], { timeout: 120000 }, (err, stdout) => {
        if (err) return resolve({ cancelled: true });
        const picked = String(stdout || "").trim().replace(/\/$/, "");
        resolve(picked ? { cancelled: false, path: picked } : { cancelled: true });
      });
      return;
    }
    // Linux: try zenity then kdialog
    execFile("zenity", ["--file-selection", "--directory", "--title=Select workspace folder"], { timeout: 120000 }, (err, stdout) => {
      if (!err && String(stdout || "").trim()) {
        return resolve({ cancelled: false, path: String(stdout).trim() });
      }
      execFile("kdialog", ["--getexistingdirectory", os.homedir()], { timeout: 120000 }, (err2, stdout2) => {
        if (!err2 && String(stdout2 || "").trim()) {
          return resolve({ cancelled: false, path: String(stdout2).trim() });
        }
        resolve({ cancelled: true, error: "No native GUI folder picker (zenity/kdialog) available" });
      });
    });
  });
}

function renderConsoleHtml(csrfToken) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gemini Local Master Hub · Admin Console</title>
<style>
  :root {
    --bg: #0a0f1d;
    --panel: #11182c;
    --panel-2: #0d1324;
    --border: #223050;
    --text: #e2e8f0;
    --muted: #94a3b8;
    --accent: #3b82f6;
    --accent-2: #22d3ee;
    --ok: #10b981;
    --warn: #f59e0b;
    --danger: #ef4444;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, "PingFang SC", "Microsoft YaHei", sans-serif; background: var(--bg); color: var(--text); }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 20px 22px 48px; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 20px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo { width: 38px; height: 38px; border-radius: 10px; background: linear-gradient(135deg, #2563eb, #06b6d4); display: grid; place-items: center; font-weight: 800; color: #fff; font-size: 16px; }
  h1 { margin: 0; font-size: 18px; }
  .sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border); background: var(--panel); color: var(--text); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); }
  .header-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 18px; }
  .card.wide { grid-column: 1 / -1; }
  .card h2 { margin: 0 0 12px; font-size: 15px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
  .pin-box { background: var(--panel-2); border: 1px dashed #3b82f6; border-radius: 12px; padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
  .pin-val { font-size: 22px; font-weight: 700; letter-spacing: 3px; color: #93c5fd; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 0; border-bottom: 1px solid rgba(34,48,80,.6); }
  .row:last-child { border-bottom: none; }
  .row-label { font-size: 13px; font-weight: 500; }
  .row-desc { font-size: 12px; color: var(--muted); margin-top: 2px; }
  button { background: #1e293b; color: var(--text); border: 1px solid #334155; border-radius: 8px; padding: 7px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  button:hover { background: #293850; }
  button.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
  button.primary:hover { background: #1d4ed8; }
  button.danger { background: rgba(239,68,68,.15); border-color: rgba(239,68,68,.45); color: #fca5a5; }
  button.danger:hover { background: rgba(239,68,68,.28); }
  input[type=text], select { background: var(--panel-2); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; font-size: 13px; outline: none; }
  input[type=text]:focus, select:focus { border-color: var(--accent); }
  .switch { position: relative; width: 42px; height: 24px; flex: 0 0 auto; }
  .switch input { opacity: 0; width: 0; height: 0; }
  .slider { position: absolute; inset: 0; background: #334155; border-radius: 999px; transition: .18s; cursor: pointer; }
  .slider:before { content: ""; position: absolute; width: 18px; height: 18px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: .18s; }
  .switch input:checked + .slider { background: var(--accent); }
  .switch input:checked + .slider:before { transform: translateX(18px); }
  .switch.warn input:checked + .slider { background: var(--warn); }
  .url-line { background: var(--panel-2); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; word-break: break-all; }
  .tag { font-size: 11px; padding: 2px 7px; border-radius: 999px; font-weight: 600; }
  .tag.ok { background: rgba(16,185,129,.16); color: #6ee7b7; }
  .tag.off { background: rgba(148,163,184,.14); color: #94a3b8; }
  .tag.err { background: rgba(239,68,68,.18); color: #fca5a5; }
  .tag.warn { background: rgba(245,158,11,.18); color: #fcd34d; }
  .agents-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
  .agent-item { background: var(--panel-2); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
  .agent-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .audit-table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .audit-table th, .audit-table td { text-align: left; padding: 7px 8px; border-bottom: 1px solid rgba(34,48,80,.6); vertical-align: top; }
  .audit-table th { color: var(--muted); font-weight: 600; }
  .audit-scroll { max-height: 320px; overflow: auto; background: var(--panel-2); border: 1px solid var(--border); border-radius: 10px; }
  .toast { position: fixed; right: 20px; bottom: 20px; background: #1e293b; border: 1px solid #3b82f6; color: #f8fafc; padding: 10px 14px; border-radius: 10px; font-size: 13px; display: none; z-index: 99; box-shadow: 0 10px 30px rgba(0,0,0,.4); }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <div class="logo">GH</div>
      <div>
        <h1>Gemini Local Master Hub <span style="font-weight:400;color:var(--muted);font-size:14px;">· Admin Console</span></h1>
        <div class="sub" id="subtitle">Loading local hub state...</div>
      </div>
    </div>
    <div class="header-right">
      <span class="pill"><span class="dot"></span><span id="osBadge">-</span></span>
      <span class="pill mono" id="verBadge">v-</span>
      <button id="langBtn">EN / 中文</button>
      <button class="primary" id="refreshBtn">刷新 / Refresh</button>
    </div>
  </header>

  <div class="grid">
    <!-- Card 1: Endpoints & Tunnel -->
    <div class="card">
      <h2><span data-i18n="endpointsTitle">MCP 接入端点与穿透</span><span class="tag ok" id="tunnelTag">-</span></h2>
      <div id="secretPathSection">
        <div class="row-desc" style="margin-bottom:8px;" data-i18n="secretUrlHint">快速直连链接（SecretPath · 推荐 Gemini 网页/桌面端一步直连）：</div>
        <div class="url-line">
          <span class="mono" id="legacyUrl">-</span>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button onclick="copyLegacy()" data-i18n="copyFullUrl">复制完整链接</button>
            <button class="danger" id="rotateSecretBtn" data-i18n="rotateSecret">一键换锁</button>
          </div>
        </div>
      </div>
      <div id="oauthUrlSection" style="display:none;">
        <div class="row-desc" style="margin-bottom:8px;" data-i18n="oauthUrlHint">OAuth 2.1 标准端点（Client ID/Secret 留空，弹窗输下方一次性 PIN 批准）：</div>
        <div class="url-line"><span class="mono" id="oauthUrl">-</span><button onclick="copyText(document.getElementById('oauthUrl').textContent)">Copy</button></div>
      </div>
      <div class="row-desc" id="inactiveEndpointNote" style="margin-top:4px;font-size:11px;"></div>
      <div class="row" style="margin-top:8px;">
        <div>
          <div class="row-label" data-i18n="tunnelModeLabel">穿透模式 (重启守护进程生效)</div>
          <div class="row-desc" data-i18n="tunnelModeDesc">Tailscale Funnel 无需买域名即可获得永久固定 HTTPS</div>
        </div>
        <select id="tunnelModeSel">
          <option value="tailscale-funnel">Tailscale Funnel (固定免域名)</option>
          <option value="cloudflare-quick">Cloudflare Quick Tunnel</option>
          <option value="cloudflare-named">Cloudflare Named Tunnel</option>
          <option value="none">Local Only (仅本机)</option>
        </select>
      </div>
    </div>

    <!-- Card 2: OAuth 2.1 One-Time PIN & Tokens -->
    <div class="card" id="oauthCard">
      <h2><span data-i18n="oauthTitle">OAuth 2.1 一次性本地门禁</span><span class="tag ok" id="tokenCountTag">0 tokens</span></h2>
      <div id="oauthInactiveBanner" style="display:none;background:var(--panel-2);border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:10px;">
        <div class="row-desc" data-i18n="oauthOffHint" style="margin-bottom:8px;">当前为「快速直连链接 (SecretPath)」模式，OAuth 2.1 端点与 .well-known 探测已彻底关闭（零冲突、免弹窗）。如需接入 Claude / ChatGPT 远端 MCP 或启用一次性 PIN 门禁，可一键切换：</div>
        <button class="primary" id="switchToOauthBtn" data-i18n="switchToOauth">切换为 OAuth 2.1 模式</button>
      </div>
      <div id="oauthActiveBody">
        <div class="pin-box">
          <div>
            <div class="row-desc" data-i18n="pinLabel">当前一次性授权 PIN（批准后自动轮换）</div>
            <div class="pin-val mono" id="pinVal">----</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button onclick="copyText(document.getElementById('pinVal').textContent)">Copy</button>
            <button id="rotatePinBtn" data-i18n="rotatePin">换新 PIN</button>
          </div>
        </div>
        <div id="tokenList" style="max-height:130px;overflow:auto;margin-bottom:10px;"></div>
        <button class="danger" style="width:100%;" id="revokeAllBtn" data-i18n="revokeAll">紧急吊销全部 OAuth Token（立即断开所有远端会话）</button>
      </div>
    </div>

    <!-- Card 3: Security Switches -->
    <div class="card">
      <h2><span data-i18n="secTitle">实时安全策略（立即生效）</span></h2>
      <div class="row">
        <div><div class="row-label" data-i18n="readOnly">只读模式 (Read-Only)</div><div class="row-desc" data-i18n="readOnlyDesc">禁止写文件、改码、执行脚本、点击桌面或操作浏览器</div></div>
        <label class="switch warn"><input type="checkbox" id="swReadOnly"><span class="slider"></span></label>
      </div>
      <div class="row">
        <div><div class="row-label" data-i18n="disableShell">禁用 Shell / 派活执行</div><div class="row-desc" data-i18n="disableShellDesc">阻止 run_shell / run_script / run_checks / dispatch_agent</div></div>
        <label class="switch warn"><input type="checkbox" id="swDisableShell"><span class="slider"></span></label>
      </div>
      <div class="row">
        <div><div class="row-label" data-i18n="secretShield">Secret Shield 自动脱敏</div><div class="row-desc" data-i18n="secretShieldDesc">返回云端前自动遮蔽 API Key / Token / JWT / PEM 私钥</div></div>
        <label class="switch"><input type="checkbox" id="swSecretShield"><span class="slider"></span></label>
      </div>
      <div class="row">
        <div><div class="row-label" data-i18n="sensitiveGuard">敏感目录红线黑名单</div><div class="row-desc" data-i18n="sensitiveGuardDesc">拦截 .ssh / .aws / .npmrc / Keychain / 浏览器密码库与悬空软链</div></div>
        <label class="switch"><input type="checkbox" id="swSensitiveGuard"><span class="slider"></span></label>
      </div>
      <div class="row">
        <div><div class="row-label" data-i18n="authMode">HTTP 鉴权模式（二选一）</div><div class="row-desc" data-i18n="authModeDesc">非黑即白切换，彻底杜绝 .well-known 探测冲突</div></div>
        <select id="authModeSel">
          <option value="legacy" data-i18n="optSecretPath">快速直连链接 (SecretPath · 推荐 Gemini)</option>
          <option value="oauth2" data-i18n="optOAuth2">OAuth 2.1 标准门禁 (PIN · Claude/ChatGPT)</option>
        </select>
      </div>
    </div>

    <!-- Card 4: Allowed Roots -->
    <div class="card">
      <h2><span data-i18n="rootsTitle">授权工作区白名单</span></h2>
      <div class="row">
        <div><div class="row-label" data-i18n="allowAll">允许访问本机任意路径 (allowAllPaths)</div><div class="row-desc" data-i18n="allowAllDesc">开启时仍受上方敏感目录红线保护</div></div>
        <label class="switch warn"><input type="checkbox" id="swAllowAll"><span class="slider"></span></label>
      </div>
      <div id="rootsList" style="margin:10px 0;max-height:150px;overflow:auto;"></div>
      <div style="display:flex;gap:6px;">
        <input type="text" id="newRootInput" style="flex:1;" placeholder="C:\\projects or /Users/me/code">
        <button id="pickFolderBtn" data-i18n="pickFolder">选目录...</button>
        <button class="primary" id="addRootBtn" data-i18n="add">添加</button>
      </div>
    </div>

    <!-- Card 5: Pluggable Agents -->
    <div class="card wide">
      <h2><span data-i18n="agentsTitle">本机可插拔多智能体（dispatch_agent）</span><span class="sub" data-i18n="agentsHint">仅你明确开启的 CLI 会开放给云端派活</span></h2>
      <div class="agents-grid" id="agentsGrid"></div>
    </div>

    <!-- Card 6: Live Audit Log -->
    <div class="card wide">
      <h2>
        <span data-i18n="auditTitle">实时工具调用审计日志（JSONL · 已脱敏）</span>
        <div style="display:flex;gap:8px;align-items:center;">
          <input type="text" id="auditFilter" placeholder="Filter tool..." style="width:160px;">
          <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:4px;"><input type="checkbox" id="auditOnlyErr"> Errors only</label>
        </div>
      </h2>
      <div class="audit-scroll">
        <table class="audit-table">
          <thead><tr><th>Time</th><th>Tool</th><th>Status</th><th>Duration</th><th>Detail</th></tr></thead>
          <tbody id="auditBody"></tbody>
        </table>
      </div>
    </div>
  </div>
</div>
<div class="toast" id="toast"></div>
<script>
const CSRF = ${JSON.stringify(csrfToken)};
let STATE = null;
let LANG = "zh";
const I18N = {
  zh: {
    endpointsTitle: "MCP 接入端点与穿透",
    secretUrlHint: "快速直连链接（SecretPath · 推荐 Gemini 网页/桌面端一步直连）：",
    copyFullUrl: "复制完整链接",
    rotateSecret: "一键换锁",
    oauthUrlHint: "OAuth 2.1 标准端点（Client ID/Secret 留空，弹窗输下方一次性 PIN 批准）：",
    oauthOffHint: "当前为「快速直连链接 (SecretPath)」模式，OAuth 2.1 与 .well-known 探测已彻底关闭（零冲突、免弹窗）。如需接入 Claude / ChatGPT 远端 MCP 或启用一次性 PIN 门禁，可一键切换：",
    switchToOauth: "切换为 OAuth 2.1 模式",
    tunnelModeLabel: "穿透模式（重启守护进程生效）",
    tunnelModeDesc: "Tailscale Funnel 无需买域名即可获得永久固定 HTTPS",
    oauthTitle: "OAuth 2.1 一次性本地门禁",
    pinLabel: "当前一次性授权 PIN（批准后自动轮换）",
    rotatePin: "换新 PIN",
    revokeAll: "紧急吊销全部 OAuth Token（立即断开所有远端会话）",
    secTitle: "实时安全策略（立即生效）",
    readOnly: "只读模式 (Read-Only)",
    readOnlyDesc: "禁止写文件、改码、执行脚本、点击桌面或操作浏览器",
    disableShell: "禁用 Shell / 派活执行",
    disableShellDesc: "阻止 run_shell / run_script / run_checks / dispatch_agent",
    secretShield: "Secret Shield 自动脱敏",
    secretShieldDesc: "返回云端前自动遮蔽 API Key / Token / JWT / PEM 私钥",
    sensitiveGuard: "敏感目录红线黑名单",
    sensitiveGuardDesc: "拦截 .ssh / .aws / .npmrc / Keychain / 浏览器密码库与悬空软链",
    authMode: "HTTP 鉴权模式（二选一）",
    authModeDesc: "非黑即白切换，彻底杜绝 .well-known 探测冲突",
    optSecretPath: "快速直连链接 (SecretPath · 推荐 Gemini)",
    optOAuth2: "OAuth 2.1 标准门禁 (PIN · Claude/ChatGPT)",
    rootsTitle: "授权工作区白名单",
    allowAll: "允许访问本机任意路径 (allowAllPaths)",
    allowAllDesc: "开启时仍受上方敏感目录红线保护",
    pickFolder: "选目录...",
    add: "添加",
    agentsTitle: "本机可插拔多智能体（dispatch_agent）",
    agentsHint: "仅你明确开启的 CLI 会开放给云端派活",
    auditTitle: "实时工具调用审计日志（JSONL · 已脱敏）"
  },
  en: {
    endpointsTitle: "MCP Endpoints & Tunnel",
    secretUrlHint: "Quick Direct URL (SecretPath · Best for Gemini Web/Desktop 1-step setup):",
    copyFullUrl: "Copy Full URL",
    rotateSecret: "Rotate SecretPath",
    oauthUrlHint: "OAuth 2.1 Standard Endpoint (leave Client ID/Secret blank, approve with PIN below):",
    oauthOffHint: "Quick Direct URL (SecretPath) mode is active — OAuth 2.1 and .well-known discovery are completely off (zero discovery conflicts). Switch below for Claude / ChatGPT remote MCP or one-time PIN gating:",
    switchToOauth: "Switch to OAuth 2.1 Mode",
    tunnelModeLabel: "Tunnel Mode (restart daemon to apply)",
    tunnelModeDesc: "Tailscale Funnel gives a free permanent *.ts.net HTTPS URL without owning a domain",
    oauthTitle: "OAuth 2.1 One-Time Local Owner Gate",
    pinLabel: "Current One-Time Approval PIN (auto-rotates after use)",
    rotatePin: "Rotate PIN",
    revokeAll: "Emergency Revoke All OAuth Tokens",
    secTitle: "Live Security Policy (instant effect)",
    readOnly: "Read-Only Mode",
    readOnlyDesc: "Blocks file writes, edits, scripts, desktop clicks, and browser mutations",
    disableShell: "Disable Shell & Agent Execution",
    disableShellDesc: "Blocks run_shell / run_script / run_checks / dispatch_agent(run)",
    secretShield: "Secret Shield Auto-Redaction",
    secretShieldDesc: "Redacts API keys, tokens, JWTs & PEM private keys before sending to cloud",
    sensitiveGuard: "Sensitive Path Hard Blacklist",
    sensitiveGuardDesc: "Blocks .ssh / .aws / .npmrc / Keychain / browser credential DBs & dangling symlinks",
    authMode: "HTTP Auth Mode (2-Way)",
    authModeDesc: "Clean binary toggle — zero .well-known discovery conflicts",
    optSecretPath: "Quick Direct URL (SecretPath · Best for Gemini)",
    optOAuth2: "OAuth 2.1 Owner Gate (PIN · Claude/ChatGPT)",
    rootsTitle: "Allowed Workspace Roots",
    allowAll: "Allow All Paths (allowAllPaths)",
    allowAllDesc: "Sensitive Path Blacklist still protects credential stores",
    pickFolder: "Browse...",
    add: "Add",
    agentsTitle: "Pluggable Local Agents (dispatch_agent)",
    agentsHint: "Only explicitly enabled CLIs can be dispatched by cloud models",
    auditTitle: "Live Tool Audit Log (JSONL · Secret-Redacted)"
  }
};

function applyI18n() {
  const dict = I18N[LANG] || I18N.zh;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (dict[k]) el.textContent = dict[k];
  });
}

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout(window._t);
  window._t = setTimeout(() => { t.style.display = "none"; }, 2400);
}

async function apiGet(path) {
  const r = await fetch(path, { headers: { "X-CSRF-Token": CSRF } });
  return r.json();
}
async function apiPost(path, body = {}) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": CSRF },
    body: JSON.stringify(body)
  });
  return r.json();
}

function copyText(txt) {
  if (!txt || txt === "-") return;
  navigator.clipboard?.writeText(txt).then(() => toast("Copied!")).catch(() => toast(txt));
}
function copyLegacy() {
  if (STATE?.endpoints?.legacyFull) copyText(STATE.endpoints.legacyFull);
}

function esc(s) {
  return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

async function refreshAll() {
  const s = await apiGet("/api/state");
  STATE = s;
  document.getElementById("osBadge").textContent = s.platform + " (" + s.arch + ")";
  document.getElementById("verBadge").textContent = "v" + s.version;
  document.getElementById("subtitle").textContent = "Loopback-only Admin Port " + s.adminPort + " · MCP Port " + s.mcpPort + " · Data: " + s.dataDir;
  document.getElementById("tunnelTag").textContent = s.tunnelMode || "auto";
  const isOAuth = s.policy.authMode === "oauth2";
  document.getElementById("oauthUrl").textContent = s.endpoints.oauthUrl;
  document.getElementById("legacyUrl").textContent = s.endpoints.legacyMasked;
  document.getElementById("secretPathSection").style.display = isOAuth ? "none" : "block";
  document.getElementById("oauthUrlSection").style.display = isOAuth ? "block" : "none";
  document.getElementById("oauthInactiveBanner").style.display = isOAuth ? "none" : "block";
  document.getElementById("oauthActiveBody").style.display = isOAuth ? "block" : "none";
  document.getElementById("inactiveEndpointNote").textContent = isOAuth
    ? (LANG === "zh" ? "当前为严格 OAuth 2.1 模式，SecretPath 入口已彻底关闭。" : "Strict OAuth 2.1 active — SecretPath route is closed.")
    : (LANG === "zh" ? "当前为快速直连模式，/mcp OAuth 入口已关闭（如 URL 意外泄露可点右侧「一键换锁」立即作废旧链接）。" : "Quick Direct mode active — OAuth /mcp is off. Click Rotate SecretPath anytime if your URL leaked.");
  document.getElementById("tunnelModeSel").value = s.tunnelMode || "cloudflare-quick";

  document.getElementById("pinVal").textContent = s.oauth.pin;
  const tokTag = document.getElementById("tokenCountTag");
  tokTag.textContent = isOAuth ? (s.oauth.activeTokens.length + " active") : (LANG === "zh" ? "未启用" : "OFF");
  tokTag.className = "tag " + (isOAuth ? "ok" : "off");
  const tl = document.getElementById("tokenList");
  if (!s.oauth.activeTokens.length) {
    tl.innerHTML = '<div class="row-desc">No active OAuth 2.1 tokens yet.</div>';
  } else {
    tl.innerHTML = s.oauth.activeTokens.map((t) =>
      '<div class="row" style="padding:6px 0;"><div><div class="row-label">' + esc(t.client_name) + '</div><div class="row-desc mono">' + esc(t.id) + ' · last: ' + esc(t.lastUsedAt || "never") + '</div></div><button class="danger" data-action="revoke-token" data-val="' + encodeURIComponent(t.id) + '">Revoke</button></div>'
    ).join("");
  }

  document.getElementById("swReadOnly").checked = Boolean(s.policy.readOnlyMode);
  document.getElementById("swDisableShell").checked = Boolean(s.policy.disableShell);
  document.getElementById("swSecretShield").checked = Boolean(s.policy.secretShield);
  document.getElementById("swSensitiveGuard").checked = Boolean(s.policy.sensitivePathGuard);
  document.getElementById("authModeSel").value = isOAuth ? "oauth2" : "legacy";
  document.getElementById("swAllowAll").checked = Boolean(s.policy.allowAllPaths);

  const rl = document.getElementById("rootsList");
  rl.innerHTML = (s.policy.allowedRoots || []).map((r) =>
    '<div class="row" style="padding:6px 0;"><span class="mono" style="font-size:12px;word-break:break-all;">' + esc(r) + '</span><button class="danger" data-action="remove-root" data-val="' + encodeURIComponent(r) + '">×</button></div>'
  ).join("") || '<div class="row-desc">No roots configured.</div>';

  const ag = document.getElementById("agentsGrid");
  ag.innerHTML = (s.agents || []).map((a) =>
    '<div class="agent-item"><div class="agent-top"><strong style="font-size:13px;">' + esc(a.label) + '</strong><label class="switch"><input type="checkbox" ' + (a.enabled ? "checked" : "") + ' data-action="toggle-agent" data-val="' + encodeURIComponent(a.id) + '"><span class="slider"></span></label></div>' +
    '<div><span class="tag ' + (a.installed ? "ok" : "off") + '">' + (a.installed ? "Installed" : "Not found") + '</span> <span class="mono" style="font-size:11px;color:var(--muted);">' + esc(a.id) + '</span></div>' +
    '<div class="row-desc mono" style="font-size:11px;word-break:break-all;">' + esc(a.resolvedCommand || a.command || "-") + '</div></div>'
  ).join("");

  await refreshAudit();
}

async function refreshAudit() {
  const tool = document.getElementById("auditFilter").value.trim();
  const onlyErrors = document.getElementById("auditOnlyErr").checked ? "1" : "0";
  const res = await apiGet("/api/audit?limit=80&tool=" + encodeURIComponent(tool) + "&onlyErrors=" + onlyErrors);
  const body = document.getElementById("auditBody");
  body.innerHTML = (res.entries || []).map((e) => {
    const statusTag = e.blockedBy ? '<span class="tag warn">BLOCKED</span>' : (e.ok === false ? '<span class="tag err">ERR</span>' : '<span class="tag ok">OK</span>');
    const redTag = e.redactedCount > 0 ? ' <span class="tag warn">🔒 ' + e.redactedCount + '</span>' : "";
    const detail = typeof e.detail === "string" ? e.detail : JSON.stringify(e.detail || "");
    return '<tr><td class="mono" style="white-space:nowrap;color:var(--muted);">' + esc((e.ts || "").replace("T"," ").slice(0,19)) + '</td><td class="mono">' + esc(e.tool) + '</td><td>' + statusTag + redTag + '</td><td class="mono">' + (e.durationMs != null ? e.durationMs + "ms" : "-") + '</td><td class="mono" style="word-break:break-all;max-width:460px;">' + esc(detail.slice(0, 220)) + '</td></tr>';
  }).join("") || '<tr><td colspan="5" style="color:var(--muted);padding:14px;">No audit records yet.</td></tr>';
}

async function savePolicy(patch) {
  await apiPost("/api/policy", patch);
  toast("Saved");
  await refreshAll();
}
async function toggleAgent(id, enabled) {
  await apiPost("/api/agent-toggle", { id, enabled });
  toast(id + ": " + (enabled ? "enabled" : "disabled"));
  await refreshAll();
}
async function revokeOne(id) {
  await apiPost("/api/oauth/revoke", { id });
  toast("Token revoked");
  await refreshAll();
}
async function removeRoot(rootPath) {
  const next = (STATE?.policy?.allowedRoots || []).filter((r) => r !== rootPath);
  await savePolicy({ allowedRoots: next });
}

document.getElementById("swReadOnly").onchange = (e) => savePolicy({ readOnlyMode: e.target.checked });
document.getElementById("swDisableShell").onchange = (e) => savePolicy({ disableShell: e.target.checked });
document.getElementById("swSecretShield").onchange = (e) => savePolicy({ secretShield: e.target.checked });
document.getElementById("swSensitiveGuard").onchange = (e) => savePolicy({ sensitivePathGuard: e.target.checked });
document.getElementById("authModeSel").onchange = (e) => savePolicy({ authMode: e.target.value });
document.getElementById("tunnelModeSel").onchange = (e) => savePolicy({ tunnelMode: e.target.value });
document.getElementById("swAllowAll").onchange = (e) => savePolicy({ allowAllPaths: e.target.checked });

document.getElementById("addRootBtn").onclick = async () => {
  const val = document.getElementById("newRootInput").value.trim();
  if (!val) return;
  const cur = STATE?.policy?.allowedRoots || [];
  if (!cur.includes(val)) await savePolicy({ allowedRoots: [...cur, val] });
  document.getElementById("newRootInput").value = "";
};
document.getElementById("pickFolderBtn").onclick = async () => {
  const res = await apiPost("/api/pick-folder");
  if (!res.cancelled && res.path) {
    document.getElementById("newRootInput").value = res.path;
    const cur = STATE?.policy?.allowedRoots || [];
    if (!cur.includes(res.path)) await savePolicy({ allowedRoots: [...cur, res.path] });
  } else if (res.error) {
    toast(res.error);
  }
};
document.getElementById("rotateSecretBtn").onclick = async () => {
  if (!confirm(LANG === "zh" ? "立即生成新 SecretPath？旧链接会立刻失效，需在 Gemini 关联应用中更新为新链接。" : "Rotate SecretPath now? Your old URL will stop working immediately.")) return;
  const r = await apiPost("/api/secret-path/rotate");
  if (r.ok) {
    toast(LANG === "zh" ? "已换新锁！请点击「复制完整链接」更新客户端" : "SecretPath rotated! Copy the new URL.");
    await refreshAll();
  }
};
document.getElementById("switchToOauthBtn").onclick = () => savePolicy({ authMode: "oauth2" });
document.getElementById("rotatePinBtn").onclick = async () => {
  await apiPost("/api/oauth/rotate-pin");
  toast("PIN rotated");
  await refreshAll();
};
document.getElementById("revokeAllBtn").onclick = async () => {
  if (!confirm("Revoke ALL OAuth 2.1 tokens immediately?")) return;
  const r = await apiPost("/api/oauth/revoke-all");
  toast("Revoked " + r.revokedTokens + " token(s) & rotated PIN");
  await refreshAll();
};
document.getElementById("refreshBtn").onclick = () => refreshAll();
document.getElementById("langBtn").onclick = () => { LANG = LANG === "zh" ? "en" : "zh"; applyI18n(); };
document.getElementById("auditFilter").oninput = () => refreshAudit();
document.getElementById("auditOnlyErr").onchange = () => refreshAudit();

document.addEventListener("click", (e) => {
  const btn = e.target?.closest?.("[data-action]");
  if (!btn) return;
  const action = btn.getAttribute("data-action");
  const val = decodeURIComponent(btn.getAttribute("data-val") || "");
  if (action === "remove-root") removeRoot(val);
  else if (action === "revoke-token") revokeOne(val);
});
document.addEventListener("change", (e) => {
  const inp = e.target?.closest?.('input[data-action="toggle-agent"]');
  if (!inp) return;
  toggleAgent(decodeURIComponent(inp.getAttribute("data-val") || ""), Boolean(inp.checked));
});

applyI18n();
refreshAll();
setInterval(() => refreshAudit().catch(() => {}), 5000);
</script>
</body>
</html>`;
}

export function startAdminConsole({
  port,
  mcpPort,
  version,
  dataDir,
  getConfig,
  updateConfig,
  rotateSecretPath,
  getOAuthStatus,
  rotatePin,
  revokeAllTokens,
  revokeToken,
  getAgents,
  setAgentEnabled,
  readAuditRecent,
  getCheckpoints = () => [],
  restoreCheckpoint = () => ({ ok: false }),
  getMcpHubStatus = () => [],
  scanMcpHub = () => [],
  maskSecretPath
}) {
  const csrfToken = crypto.randomBytes(24).toString("hex");
  const urlFile = path.join(dataDir, "current-public-url.txt");

  function computeEndpoints(cfg) {
    let baseOrigin = `http://127.0.0.1:${mcpPort}`;
    if (cfg.publicDomain) {
      baseOrigin = `https://${cfg.publicDomain}`;
    } else if (fs.existsSync(urlFile)) {
      try {
        const raw = fs.readFileSync(urlFile, "utf8").trim();
        if (raw) baseOrigin = new URL(raw).origin;
      } catch {}
    }
    return {
      oauthUrl: `${baseOrigin}/mcp`,
      legacyMasked: `${baseOrigin}${maskSecretPath(cfg.secretPath)}`,
      legacyFull: `${baseOrigin}${cfg.secretPath || ""}`
    };
  }

  const server = http.createServer(async (req, res) => {
    // Hard loopback + anti-proxy boundary
    if (!isLoopbackAddress(req.socket?.remoteAddress)) {
      writeJson(res, 403, { error: "Admin console accepts loopback connections only." });
      return;
    }
    for (const h of PROXY_HEADERS) {
      if (req.headers[h]) {
        writeJson(res, 403, { error: `Proxy header "${h}" rejected on local Admin Console.` });
        return;
      }
    }
    if (!isLoopbackHost(req.headers.host, port)) {
      writeJson(res, 403, { error: "Invalid Host header for local Admin Console." });
      return;
    }

    const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);

    if (url.pathname === "/" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'"
      });
      res.end(renderConsoleHtml(csrfToken));
      return;
    }

    // All /api/* endpoints require CSRF header + same-origin check
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
      writeJson(res, 403, { error: "Cross-site request blocked." });
      return;
    }
    if (!safeEq(req.headers["x-csrf-token"], csrfToken)) {
      writeJson(res, 403, { error: "Invalid CSRF token." });
      return;
    }

    try {
      if (url.pathname === "/api/state" && req.method === "GET") {
        const cfg = getConfig();
        writeJson(res, 200, {
          version,
          platform: process.platform,
          arch: process.arch,
          mcpPort,
          adminPort: port,
          dataDir,
          tunnelMode: cfg.tunnelMode || (fs.existsSync(path.join(dataDir, "tunnel-config.yml")) ? "cloudflare-named" : "cloudflare-quick"),
          endpoints: computeEndpoints(cfg),
          oauth: getOAuthStatus(),
          policy: {
            readOnlyMode: Boolean(cfg.readOnlyMode),
            disableShell: Boolean(cfg.disableShell),
            secretShield: cfg.secretShield !== false,
            sensitivePathGuard: cfg.sensitivePathGuard !== false,
            authMode: String(cfg.authMode || "").trim().toLowerCase() === "oauth2" ? "oauth2" : "legacy",
            allowAllPaths: Boolean(cfg.allowAllPaths),
            allowedRoots: Array.isArray(cfg.allowedRoots) ? cfg.allowedRoots : []
          },
          agents: getAgents()
        });
        return;
      }

      if (url.pathname === "/api/audit" && req.method === "GET") {
        const limit = Number(url.searchParams.get("limit")) || 80;
        const tool = url.searchParams.get("tool") || "";
        const onlyErrors = url.searchParams.get("onlyErrors") === "1";
        writeJson(res, 200, { entries: readAuditRecent({ limit, tool, onlyErrors }) });
        return;
      }

      if (url.pathname === "/api/policy" && req.method === "POST") {
        const body = await readJsonBody(req);
        const allowedKeys = ["readOnlyMode", "disableShell", "secretShield", "sensitivePathGuard", "authMode", "allowAllPaths", "allowedRoots", "tunnelMode", "securityProfile", "pauseWrites", "externalMcpServers"];
        const patch = {};
        for (const k of allowedKeys) {
          if (Object.prototype.hasOwnProperty.call(body, k)) {
            if (k === "authMode") {
              patch[k] = String(body[k] || "").trim().toLowerCase() === "oauth2" ? "oauth2" : "legacy";
            } else {
              patch[k] = body[k];
            }
          }
        }
        const updated = updateConfig(patch);
        writeJson(res, 200, { ok: true, policy: patch, version, updatedKeys: Object.keys(patch), allowedRoots: updated.allowedRoots });
        return;
      }

      if (url.pathname === "/api/agent-toggle" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (!body?.id) {
          writeJson(res, 400, { error: "Missing agent id" });
          return;
        }
        setAgentEnabled(String(body.id), Boolean(body.enabled));
        writeJson(res, 200, { ok: true, id: body.id, enabled: Boolean(body.enabled) });
        return;
      }

      if (url.pathname === "/api/secret-path/rotate" && req.method === "POST") {
        if (typeof rotateSecretPath !== "function") {
          writeJson(res, 501, { error: "rotateSecretPath not configured" });
          return;
        }
        const rotated = rotateSecretPath();
        writeJson(res, 200, { ok: true, masked: rotated.masked });
        return;
      }

      if (url.pathname === "/api/oauth/rotate-pin" && req.method === "POST") {
        const pin = rotatePin();
        writeJson(res, 200, { ok: true, pin });
        return;
      }

      if (url.pathname === "/api/oauth/revoke-all" && req.method === "POST") {
        const resRevoke = revokeAllTokens();
        writeJson(res, 200, { ok: true, ...resRevoke });
        return;
      }

      if (url.pathname === "/api/oauth/revoke" && req.method === "POST") {
        const body = await readJsonBody(req);
        const ok = revokeToken(String(body?.id || ""));
        writeJson(res, 200, { ok });
        return;
      }

      if (url.pathname === "/api/pick-folder" && req.method === "POST") {
        const picked = await pickNativeFolder();
        writeJson(res, 200, picked);
        return;
      }

      if (url.pathname === "/api/checkpoints" && req.method === "GET") {
        const limit = Number(url.searchParams.get("limit") || 20);
        writeJson(res, 200, { checkpoints: getCheckpoints(limit) });
        return;
      }

      if (url.pathname === "/api/checkpoints/restore" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (!body?.id) {
          writeJson(res, 400, { error: "Missing checkpoint id" });
          return;
        }
        const restored = restoreCheckpoint(String(body.id));
        writeJson(res, 200, restored);
        return;
      }

      if (url.pathname === "/api/mcp-hub" && req.method === "GET") {
        writeJson(res, 200, { servers: getMcpHubStatus() });
        return;
      }

      if (url.pathname === "/api/mcp-hub/scan" && req.method === "POST") {
        writeJson(res, 200, { discovered: scanMcpHub() });
        return;
      }

      writeJson(res, 404, { error: "Not Found" });
    } catch (err) {
      if (err?.message === "Body too large") {
        writeJson(res, 413, { error: "Body too large" });
        return;
      }
      if (err instanceof SyntaxError) {
        writeJson(res, 400, { error: "Invalid JSON body" });
        return;
      }
      console.error("[admin-console] Request handler error:", err?.message || err);
      writeJson(res, 500, { error: "Internal server error" });
    }
  });

  server.on("error", (err) => {
    console.error(`[admin-console] Failed to listen on http://127.0.0.1:${port}: ${err?.message || err}`);
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`[admin-console] Local-only Studio UI ready at http://127.0.0.1:${port} (never exposed to tunnel)`);
  });

  return {
    server,
    port,
    csrfToken,
    close: () => {
      try { server.close(); } catch {}
    }
  };
}
