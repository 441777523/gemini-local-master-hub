#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { configureCuaBridge, callCuaTool, getCuaStatus, closeCuaBridge } from "./cua-bridge.mjs";
import { configureDevtoolsBridge, callDevtoolsTool, getDevtoolsStatus, closeDevtoolsBridge, reconnectDevtoolsBridge } from "./devtools-bridge.mjs";
import {
  editFileSafe,
  findFilesSafe,
  grepSearchSafe,
  visionInspectGemini,
  detectProxyUrl,
  codeOutlineSafe,
  batchReadSafe,
  batchEditSafe,
  compactLogSafe,
  localMemorySafe,
  batchOutlineSafe,
  fsManageSafe,
  runProjectDiagnostics,
  batchSearchSafe,
  runChecksSafe,
  projectBootstrapSafe,
  pruneHubStorage,
  buildPowershellInvocation,
  prepareTempScriptFile
} from "./local-tools.mjs";

const ROOT_DIR = path.resolve(import.meta.dirname);
let HUB_VERSION = "1.5.0";
try {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8").replace(/^\uFEFF/, ""));
  if (pkgJson?.version) HUB_VERSION = String(pkgJson.version);
} catch {}

const IS_STDIO_MODE = process.argv.includes("--stdio") || process.env.MCP_TRANSPORT === "stdio";
const GITHUB_REPO = "441777523/gemini-local-master-hub";
const USER_HOME = process.env.USERPROFILE || process.env.HOME || "";
const LOCAL_APPDATA = process.env.LOCALAPPDATA || path.join(USER_HOME, "AppData", "Local");
const IS_NPM_PKG = ROOT_DIR.split(path.sep).includes("node_modules");
const DATA_DIR = path.resolve(
  process.env.GEMINI_HUB_DATA_DIR ||
  (IS_NPM_PKG && USER_HOME ? path.join(USER_HOME, ".gemini-local-master-hub") : ROOT_DIR)
);
const CONFIG_PATH = path.join(DATA_DIR, "config.json");
const TASKS_DIR = path.join(DATA_DIR, "tasks");
const TMP_CAPTURES_DIR = path.join(DATA_DIR, "tmp_captures");
const TRASH_DIR = path.join(DATA_DIR, "trash");
const AUDIT_LOG = path.join(DATA_DIR, "audit.log");
const BRAIN_DIR = path.join(USER_HOME, ".gemini", "antigravity", "brain");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(TASKS_DIR, { recursive: true });
fs.mkdirSync(TMP_CAPTURES_DIR, { recursive: true });

function execFileAsync(exe, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { maxBuffer: 8 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

async function captureToTempPng({ pid, window_id }) {
  const file = path.join(TMP_CAPTURES_DIR, `cap_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.png`);
  let res;
  if (pid && window_id) {
    res = await callCuaTool("get_window_state", {
      pid,
      window_id,
      include_accessibility_tree: false,
      include_screenshot: true,
      max_image_dimension: 0,
      screenshot_out_file: file
    });
  } else {
    res = await callCuaTool("get_desktop_state", {
      max_image_dimension: 0,
      screenshot_out_file: file
    });
  }
  if (res.isError || !fs.existsSync(file)) {
    const errText = res.content?.map((c) => c.text).filter(Boolean).join(" ") || "Screenshot capture failed";
    throw new Error(errText);
  }
  return file;
}

async function clickWithFallback({ pid, window_id, x, y, delivery_mode }) {
  const isWindow = Boolean(pid && window_id);
  const baseArgs = isWindow
    ? { pid, window_id, x, y, scope: "window", delivery_mode: delivery_mode || "background" }
    : { x, y, scope: "desktop", delivery_mode: delivery_mode || "foreground" };

  let clickRes = await callCuaTool("click", baseArgs);
  const msg = clickRes.content?.map((c) => c.text).filter(Boolean).join(" ") || "";
  if (clickRes.isError && !delivery_mode && /background_unavailable/i.test(msg)) {
    clickRes = await callCuaTool("click", { ...baseArgs, delivery_mode: "foreground" });
  }
  return clickRes;
}

function loadOrCreateConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8").replace(/^\uFEFF/, ""));
  }
  const cfg = {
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
    cuaDriverPath: path.join(LOCAL_APPDATA, "Programs", "Cua", "cua-driver", "bin", "cua-driver.exe"),
    chromeDevtoolsBrowserUrl: "auto",
    cocosCreatorPath: "",
    safeCleanupScript: "",
    disableUpdateCheck: false,
    maxOutputChars: 32000
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf8");
  return cfg;
}

const config = loadOrCreateConfig();
configureCuaBridge(config.cuaDriverPath);
configureDevtoolsBridge({
  scriptPath: config.chromeDevtoolsScript || "",
  browserUrl: config.chromeDevtoolsBrowserUrl ?? "auto",
  wsEndpoint: config.chromeDevtoolsWsEndpoint || "",
  autoConnect: Boolean(config.chromeDevtoolsAutoConnect),
  channel: config.chromeDevtoolsChannel || "",
  fallbackToLaunch: config.chromeDevtoolsFallbackToLaunch !== false,
  userDataDir: config.chromeDevtoolsUserDataDir || "",
  isolated: Boolean(config.chromeDevtoolsIsolated)
});
const DEFAULT_WORKSPACE = config.defaultWorkspaceDir || (config.allowedRoots?.[0]) || USER_HOME || process.cwd();
const DEFAULT_CWD = config.defaultCwd || DEFAULT_WORKSPACE;
const AGY_BIN = config.agyPath || path.join(LOCAL_APPDATA, "agy", "bin", "agy.exe");
const GEMINI_CLI_BIN = config.geminiCliPath || "gemini.cmd";
const ALLOWED_ROOTS = [...new Set((config.allowedRoots || []).flatMap((p) => {
  const abs = path.resolve(p).toLowerCase();
  try {
    const real = fs.realpathSync(abs).toLowerCase();
    return real === abs ? [abs] : [abs, real];
  } catch {
    return [abs];
  }
}))];

// ---- Automatic GitHub Release Update Checker (non-blocking, every 24h) ----
let updateState = {
  current: HUB_VERSION,
  latest: null,
  updateAvailable: false,
  releaseUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
  checkedAt: null
};

function compareSemver(a, b) {
  const pa = String(a || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

async function checkForUpdates() {
  if (config.disableUpdateCheck) return updateState;
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": `gemini-local-master-hub/${HUB_VERSION}` },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return updateState;
    const j = await res.json();
    const latest = String(j.tag_name || "").replace(/^v/i, "").trim();
    if (latest) {
      const avail = compareSemver(latest, HUB_VERSION) > 0;
      updateState = {
        current: HUB_VERSION,
        latest,
        updateAvailable: avail,
        releaseUrl: j.html_url || updateState.releaseUrl,
        checkedAt: new Date().toISOString()
      };
      if (avail) {
        console.error(`\n[update] New version v${latest} available (current v${HUB_VERSION})! Run 'git pull' or download: ${updateState.releaseUrl}\n`);
      }
    }
  } catch {
    // Silent on offline or rate-limited environments
  }
  return updateState;
}

function audit(tool, detail) {
  const line = `[${new Date().toISOString()}] ${tool}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}\n`;
  fs.appendFileSync(AUDIT_LOG, line, "utf8");
}

function isInsideAllowedRoots(candidatePath) {
  const lower = path.resolve(candidatePath).toLowerCase();
  return ALLOWED_ROOTS.some((root) => lower === root || lower.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
}

function resolvePathSafe(targetPath) {
  if (!targetPath || typeof targetPath !== "string") {
    throw new Error("Path is required.");
  }
  const resolved = path.resolve(targetPath);
  if (!config.allowAllPaths) {
    if (!isInsideAllowedRoots(resolved)) {
      throw new Error(`Access denied: "${resolved}" outside allowedRoots`);
    }
    // Resolve symlink / junction on the path (or nearest existing ancestor for new files) to prevent symlink escape
    let probe = resolved;
    while (probe) {
      if (fs.existsSync(probe)) {
        let real;
        try {
          real = fs.realpathSync(probe);
        } catch {
          throw new Error(`Access denied: unable to resolve real path for "${resolved}"`);
        }
        if (!isInsideAllowedRoots(real)) {
          throw new Error(`Access denied: "${resolved}" resolves via symlink outside allowedRoots (${real})`);
        }
        break;
      }
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
  }
  return resolved;
}

function readTailLinesSafe(filePath, tailLines, maxWindowBytes = 512 * 1024) {
  const st = fs.statSync(filePath);
  if (st.size === 0) return [];
  const readBytes = Math.min(st.size, maxWindowBytes);
  const startPos = st.size - readBytes;
  const buf = Buffer.allocUnsafe(readBytes);
  const fd = fs.openSync(filePath, "r");
  try {
    fs.readSync(fd, buf, 0, readBytes, startPos);
  } finally {
    fs.closeSync(fd);
  }
  let text = buf.toString("utf8");
  if (startPos > 0) {
    const firstNl = text.indexOf("\n");
    if (firstNl >= 0) text = text.slice(firstNl + 1);
  }
  return text.trim().split(/\r?\n/).filter(Boolean).slice(-tailLines);
}

function readFileLineRangeSafe(filePath, startLine, endLine, maxFullReadBytes = 10 * 1024 * 1024) {
  const st = fs.statSync(filePath);
  if (!st.isFile()) {
    throw new Error(`Path is not a regular file: ${filePath}`);
  }
  if (st.size <= maxFullReadBytes) {
    const allLines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    const s = Math.max(1, startLine);
    const e = Math.min(allLines.length, Math.max(s, endLine));
    return {
      startLine: s,
      endLine: e,
      totalLines: allLines.length,
      totalLinesExact: true,
      lines: allLines.slice(s - 1, e)
    };
  }
  // Streaming chunk scan for oversized (>10MB) files so we never OOM on giant logs
  const s = Math.max(1, startLine);
  const e = Math.max(s, endLine);
  const collected = [];
  const CHUNK = 256 * 1024;
  const MAX_SCAN_BYTES = 16 * 1024 * 1024;
  const buf = Buffer.allocUnsafe(CHUNK);
  let pos = 0;
  let lineNo = 1;
  let leftover = "";
  let hitScanLimit = false;
  const fd = fs.openSync(filePath, "r");
  try {
    while (pos < st.size && lineNo <= e) {
      if (pos >= MAX_SCAN_BYTES) {
        hitScanLimit = true;
        break;
      }
      const n = fs.readSync(fd, buf, 0, Math.min(CHUNK, st.size - pos), pos);
      if (n <= 0) break;
      pos += n;
      const chunkStr = leftover + buf.subarray(0, n).toString("utf8");
      const parts = chunkStr.split(/\r?\n/);
      leftover = parts.pop() || "";
      for (const ln of parts) {
        if (lineNo >= s && lineNo <= e) collected.push(ln);
        lineNo++;
        if (lineNo > e) break;
      }
    }
    if (!hitScanLimit && pos >= st.size && leftover.length > 0 && lineNo >= s && lineNo <= e) {
      collected.push(leftover);
      lineNo++;
    }
  } finally {
    fs.closeSync(fd);
  }
  return {
    startLine: s,
    endLine: Math.min(e, s + Math.max(0, collected.length - 1)),
    totalLines: hitScanLimit ? `>${lineNo - 1} (file ${(st.size / (1024 * 1024)).toFixed(1)}MB; scan capped at 16MB)` : lineNo - 1,
    totalLinesExact: false,
    lines: collected
  };
}

const tasks = new Map();
const taskProcesses = new Map();
const activeTaskCancels = new Map();
const cocosProjectLocks = new Map();
const MAX_CACHED_TASKS = 200;

function pruneTaskCache() {
  if (tasks.size <= MAX_CACHED_TASKS) return;
  for (const [id, t] of tasks) {
    if (tasks.size <= MAX_CACHED_TASKS) break;
    if (!taskProcesses.has(id) && !activeTaskCancels.has(id) && t?.status !== "running") {
      tasks.delete(id);
    }
  }
}

function isValidTaskId(taskId) {
  return typeof taskId === "string" && /^[a-zA-Z0-9_-]{3,80}$/.test(taskId);
}

function saveTask(task) {
  tasks.set(task.id, task);
  pruneTaskCache();
  fs.writeFileSync(path.join(TASKS_DIR, `${task.id}.json`), JSON.stringify(task, null, 2), "utf8");
}

function reconcileTaskIfDead(task) {
  if (!task || task.status !== "running") return task;
  if (taskProcesses.has(task.id) || activeTaskCancels.has(task.id)) return task;
  if (task.pid && isPidAlive(task.pid)) return task;
  task.status = "orphaned";
  task.finishedAt = task.finishedAt || new Date().toISOString();
  try {
    saveTask(task);
  } catch {}
  return task;
}

function loadTask(taskId) {
  if (!isValidTaskId(taskId)) return null;
  if (tasks.has(taskId)) return reconcileTaskIfDead(tasks.get(taskId));
  const file = path.join(TASKS_DIR, `${taskId}.json`);
  if (fs.existsSync(file)) {
    try {
      const t = JSON.parse(fs.readFileSync(file, "utf8"));
      tasks.set(taskId, t);
      pruneTaskCache();
      return reconcileTaskIfDead(t);
    } catch {
      return null;
    }
  }
  return null;
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== "number" || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

async function killProcessTree(pid, child = null) {
  let killed = false;
  if (pid && process.platform === "win32") {
    try {
      await execFileAsync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { timeout: 10000 });
      killed = true;
    } catch {
      // Fallback below if process already exited or taskkill failed
    }
  }
  if (!killed && child) {
    try {
      child.kill("SIGKILL");
      killed = true;
    } catch {}
  } else if (!killed && pid && process.platform !== "win32") {
    try {
      process.kill(pid, "SIGKILL");
      killed = true;
    } catch {}
  }
  return killed;
}

function resolveWindowsSpawn(exe, args = []) {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(String(exe || ""))) {
    return {
      exe: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/c", exe, ...args]
    };
  }
  return { exe, args };
}

function supportsWindowsSandbox() {
  if (process.platform !== "win32") return true;
  const parts = os.release().split(".").map((n) => parseInt(n, 10) || 0);
  // Antigravity --mode auto sandboxing requires Windows 11 24H2 (build 26100+)
  return (parts[0] || 0) > 10 || (parts[2] || 0) >= 26100;
}

function resolveAgyEffort(model, requestedEffort) {
  const m = String(model || "").trim().match(/-(low|medium|high|xhigh|max)$/i);
  if (m) {
    const baked = m[1].toLowerCase();
    const req = requestedEffort ? String(requestedEffort).toLowerCase() : null;
    return {
      passEffort: false,
      effectiveEffort: baked,
      note: req && req !== baked
        ? `Omitted --effort=${req} because model "${model}" already embeds effort "${baked}".`
        : null
    };
  }
  return {
    passEffort: true,
    effectiveEffort: requestedEffort || "medium",
    note: null
  };
}

function buildCleanCocosEnv() {
  const env = { ...process.env };
  for (const k of [
    "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
    "http_proxy", "https_proxy", "all_proxy", "no_proxy",
    "ELECTRON_RUN_AS_NODE"
  ]) {
    delete env[k];
  }
  return env;
}

function appendTaskOutput(task, stream, chunkStr) {
  const maxChars = config.maxOutputChars || 32000;
  if (stream === "stdout") {
    task.stdoutTotalChars = (task.stdoutTotalChars || 0) + chunkStr.length;
    const next = (task.stdoutTail || "") + chunkStr;
    task.stdoutTail = next.length > maxChars ? next.slice(-maxChars) : next;
  } else {
    task.stderrTotalChars = (task.stderrTotalChars || 0) + chunkStr.length;
    const next = (task.stderrTail || "") + chunkStr;
    task.stderrTail = next.length > maxChars ? next.slice(-maxChars) : next;
  }
}

function reconcileOrphanedTasks() {
  let fixed = 0;
  try {
    for (const f of fs.readdirSync(TASKS_DIR)) {
      if (!f.endsWith(".json")) continue;
      const full = path.join(TASKS_DIR, f);
      try {
        const t = JSON.parse(fs.readFileSync(full, "utf8"));
        if (t && t.status === "running" && !taskProcesses.has(t.id) && !activeTaskCancels.has(t.id) && !isPidAlive(t.pid)) {
          t.status = "orphaned";
          t.finishedAt = t.finishedAt || new Date().toISOString();
          fs.writeFileSync(full, JSON.stringify(t, null, 2), "utf8");
          fixed++;
        }
      } catch {}
    }
  } catch {}
  return fixed;
}

function sliceIncremental(tail, totalChars, offset) {
  const str = tail || "";
  const total = typeof totalChars === "number" ? totalChars : str.length;
  const tailStart = Math.max(0, total - str.length);
  const reqOffset = Math.max(0, Number(offset) || 0);
  if (reqOffset <= 0) {
    return { text: str, nextOffset: total, droppedBeforeTail: false };
  }
  if (reqOffset >= total) {
    return { text: "", nextOffset: total, droppedBeforeTail: false };
  }
  if (reqOffset < tailStart) {
    return { text: str, nextOffset: total, droppedBeforeTail: true };
  }
  return { text: str.slice(reqOffset - tailStart), nextOffset: total, droppedBeforeTail: false };
}

function spawnAsyncJob({
  prefix,
  exe,
  args,
  cwd,
  label,
  shell = false,
  env,
  replaceEnv = false,
  timeoutMs = 0,
  allowStdin,
  onFinish
}) {
  const taskId = `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const task = {
    id: taskId,
    status: "running",
    pid: null,
    cwd,
    label,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    exitCode: null,
    stdoutTail: "",
    stderrTail: "",
    stdoutTotalChars: 0,
    stderrTotalChars: 0
  };
  saveTask(task);

  const effectiveAllowStdin = typeof allowStdin === "boolean" ? allowStdin : prefix === "sh";
  const resolvedSpawn = shell ? { exe, args } : resolveWindowsSpawn(exe, args);
  const spawnEnv = replaceEnv ? (env || { ...process.env }) : (env ? { ...process.env, ...env } : process.env);

  const child = spawn(resolvedSpawn.exe, resolvedSpawn.args, {
    cwd,
    shell,
    env: spawnEnv,
    windowsHide: true,
    stdio: [effectiveAllowStdin ? "pipe" : "ignore", "pipe", "pipe"]
  });
  if (child.stdin) {
    child.stdin.on("error", () => {});
  }

  task.pid = child.pid || null;
  taskProcesses.set(taskId, child);
  saveTask(task);

  let timeoutTimer = null;
  let finishNotified = false;
  const notifyFinish = () => {
    if (finishNotified) return;
    finishNotified = true;
    if (timeoutTimer) {
      clearTimeout(timeoutTimer);
      timeoutTimer = null;
    }
    taskProcesses.delete(taskId);
    activeTaskCancels.delete(taskId);
    if (typeof onFinish === "function") {
      try { onFinish(task); } catch {}
    }
  };

  activeTaskCancels.set(taskId, async () => {
    if (timeoutTimer) {
      clearTimeout(timeoutTimer);
      timeoutTimer = null;
    }
    const killed = await killProcessTree(child.pid, child);
    notifyFinish();
    return { pid: child.pid || null, killed };
  });

  if (timeoutMs > 0) {
    timeoutTimer = setTimeout(() => {
      timeoutTimer = null;
      if (task.status !== "running") return;
      task.status = "timeout";
      task.timedOut = true;
      task.finishedAt = new Date().toISOString();
      appendTaskOutput(task, "stderr", `\n[Timed out after ${Math.round(timeoutMs / 1000)}s; terminating process tree]`);
      saveTask(task);
      killProcessTree(child.pid, child).finally(() => {
        notifyFinish();
      });
    }, timeoutMs);
    if (typeof timeoutTimer.unref === "function") timeoutTimer.unref();
  }

  child.stdout.on("data", (c) => {
    appendTaskOutput(task, "stdout", c.toString("utf8"));
  });
  child.stderr.on("data", (c) => {
    appendTaskOutput(task, "stderr", c.toString("utf8"));
  });
  child.on("error", (err) => {
    if (task.status === "running") {
      task.status = "failed";
      task.finishedAt = new Date().toISOString();
    }
    appendTaskOutput(task, "stderr", `\nSpawn error: ${err.message}`);
    saveTask(task);
    notifyFinish();
  });
  child.on("close", (code) => {
    if (task.exitCode === null) task.exitCode = code;
    if (task.status === "running") {
      task.status = code === 0 ? "done" : "failed";
      task.finishedAt = new Date().toISOString();
    }
    saveTask(task);
    notifyFinish();
  });

  return task;
}

function resolveCocosBuildOutputDir(projectDir, cfgFile, platform) {
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8").replace(/^\uFEFF/, ""));
    const rawBuildPath = typeof cfg.buildPath === "string" && cfg.buildPath.trim()
      ? cfg.buildPath.trim()
      : path.join(projectDir, "build");
    let baseBuildDir;
    if (/^project:\/\//i.test(rawBuildPath)) {
      baseBuildDir = path.resolve(projectDir, rawBuildPath.replace(/^project:\/\//i, ""));
    } else if (path.isAbsolute(rawBuildPath)) {
      baseBuildDir = path.resolve(rawBuildPath);
    } else {
      baseBuildDir = path.resolve(projectDir, rawBuildPath);
    }
    const outputName = typeof cfg.outputName === "string" && cfg.outputName.trim()
      ? cfg.outputName.trim()
      : platform;
    return path.join(baseBuildDir, outputName);
  } catch {
    return path.join(projectDir, "build", platform);
  }
}

function snapshotDirMetrics(dirPath) {
  let fileCount = 0;
  let totalBytes = 0;
  let maxMtimeMs = 0;
  if (!dirPath || !fs.existsSync(dirPath)) {
    return { exists: false, fileCount: 0, totalBytes: 0, maxMtimeMs: 0 };
  }
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile()) {
        try {
          const st = fs.statSync(full);
          fileCount += 1;
          totalBytes += st.size;
          if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
        } catch {}
      }
    }
  }
  return { exists: true, fileCount, totalBytes, maxMtimeMs };
}

async function runManagedSyncProcess({ exe, args, cwd, env, timeoutMs, maxOutputChars, maxStderrChars = 8000 }) {
  const resolved = resolveWindowsSpawn(exe, args);
  return await new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let stdout = "";
    let stderr = "";
    let timer = null;

    const finish = (exitCode, spawnErr = null) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      if (spawnErr) {
        stderr = (stderr + `\nSpawn error: ${spawnErr.message}`).slice(-maxStderrChars);
      }
      if (timedOut) {
        stderr = (stderr + `\n[Timed out after ${Math.round(timeoutMs / 1000)}s; process tree terminated]`).slice(-maxStderrChars);
      }
      resolve({
        exitCode: timedOut ? 124 : (exitCode ?? (spawnErr ? 1 : 0)),
        timedOut,
        isError: timedOut || Boolean(spawnErr) || (exitCode !== 0),
        stdout,
        stderr
      });
    };

    const child = spawn(resolved.exe, resolved.args, {
      cwd,
      env: env || process.env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });

    if (timeoutMs > 0) {
      timer = setTimeout(async () => {
        if (settled) return;
        timedOut = true;
        await killProcessTree(child.pid, child);
        try { child.stdout?.destroy(); child.stderr?.destroy(); } catch {}
        finish(124);
      }, timeoutMs);
      if (typeof timer.unref === "function") timer.unref();
    }

    child.stdout.on("data", (c) => {
      stdout += c.toString("utf8");
      if (stdout.length > maxOutputChars) stdout = stdout.slice(-maxOutputChars);
    });
    child.stderr.on("data", (c) => {
      stderr += c.toString("utf8");
      if (stderr.length > maxStderrChars) stderr = stderr.slice(-maxStderrChars);
    });
    child.on("error", (err) => finish(1, err));
    child.on("close", (code) => finish(code ?? 0));
  });
}

async function waitForDirSettle(dirPath, { maxWaitMs = 15000, intervalMs = 1500, isAborted = () => false } = {}) {
  const started = Date.now();
  let prev = snapshotDirMetrics(dirPath);
  let stableRounds = 0;
  while (Date.now() - started < maxWaitMs) {
    if (isAborted()) {
      return { aborted: true, settled: false, exists: prev.exists, fileCount: prev.fileCount, totalBytes: prev.totalBytes, maxMtimeMs: prev.maxMtimeMs, elapsedMs: Date.now() - started };
    }
    await new Promise((r) => setTimeout(r, Math.min(intervalMs, Math.max(100, maxWaitMs - (Date.now() - started)))));
    if (isAborted()) {
      return { aborted: true, settled: false, exists: prev.exists, fileCount: prev.fileCount, totalBytes: prev.totalBytes, maxMtimeMs: prev.maxMtimeMs, elapsedMs: Date.now() - started };
    }
    const cur = snapshotDirMetrics(dirPath);
    if (
      cur.exists &&
      cur.fileCount > 0 &&
      prev.exists &&
      cur.fileCount === prev.fileCount &&
      cur.totalBytes === prev.totalBytes &&
      cur.maxMtimeMs === prev.maxMtimeMs
    ) {
      stableRounds += 1;
      if (stableRounds >= 1) {
        return { settled: true, exists: true, fileCount: cur.fileCount, totalBytes: cur.totalBytes, maxMtimeMs: cur.maxMtimeMs, elapsedMs: Date.now() - started };
      }
    } else {
      stableRounds = 0;
    }
    prev = cur;
  }
  return { settled: false, exists: prev.exists, fileCount: prev.fileCount, totalBytes: prev.totalBytes, maxMtimeMs: prev.maxMtimeMs, elapsedMs: Date.now() - started };
}

function startCocosBuildJob({
  cocosExe,
  projectDir,
  cfgFile,
  platform,
  runPostbuild,
  pyExe,
  postScript,
  timeoutSec,
  finishGraceSec
}) {
  const taskId = `cocos_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const lockKey = projectDir.toLowerCase();
  const outputDir = resolveCocosBuildOutputDir(projectDir, cfgFile, platform);
  const task = {
    id: taskId,
    status: "running",
    pid: null,
    cwd: projectDir,
    label: `cocos_build ${platform} (${path.basename(projectDir)})`,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    exitCode: null,
    stdoutTail: "",
    stderrTail: "",
    stdoutTotalChars: 0,
    stderrTotalChars: 0
  };
  saveTask(task);
  cocosProjectLocks.set(lockKey, { taskId, platform, startedAt: task.startedAt });

  let cancelled = false;
  let timedOut = false;
  let currentChild = null;
  let cancelWakeup = null;

  const releaseLockAndCleanup = () => {
    taskProcesses.delete(taskId);
    activeTaskCancels.delete(taskId);
    if (cocosProjectLocks.get(lockKey)?.taskId === taskId) {
      cocosProjectLocks.delete(lockKey);
    }
  };

  activeTaskCancels.set(taskId, async () => {
    cancelled = true;
    const target = currentChild;
    const pid = target?.pid || task.pid || null;
    const killed = pid ? await killProcessTree(pid, target) : false;
    if (typeof cancelWakeup === "function") {
      try { cancelWakeup(); } catch {}
    }
    releaseLockAndCleanup();
    return { pid, killed };
  });

  const cleanEnv = buildCleanCocosEnv();
  const buildArg = `configPath=${cfgFile.replace(/\\/g, "/")}`;
  const preBuildSnapshot = snapshotDirMetrics(outputDir);

  // Background managed lifecycle: Cocos -> grace reap if hung -> output settle -> serial postbuild
  (async () => {
    let totalTimer = null;
    try {
      const cocosRes = await new Promise((resolve) => {
        let resolved = false;
        let sawFinished = false;
        let sawBuildFailed = false;
        let reapedAfterFinish = false;
        let rawExitCode = null;
        let recentText = "";
        let lastOutputAt = Date.now();
        let graceTimer = null;
        let exitDrainTimer = null;

        const done = (result) => {
          if (resolved) return;
          resolved = true;
          if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
          if (exitDrainTimer) { clearTimeout(exitDrainTimer); exitDrainTimer = null; }
          cancelWakeup = null;
          resolve(result);
        };

        const resolvedCocos = resolveWindowsSpawn(cocosExe, ["--project", projectDir, "--build", buildArg]);
        const child = spawn(resolvedCocos.exe, resolvedCocos.args, {
          cwd: projectDir,
          env: cleanEnv,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"]
        });
        currentChild = child;
        task.pid = child.pid || null;
        taskProcesses.set(taskId, child);
        saveTask(task);

        cancelWakeup = () => done({ cancelled: true, rawExitCode, sawFinished, sawBuildFailed, reapedAfterFinish });

        totalTimer = setTimeout(async () => {
          if (resolved || cancelled) return;
          timedOut = true;
          appendTaskOutput(task, "stderr", `\n[cocos_build] Timed out after ${timeoutSec}s; terminating process tree (pid=${child.pid})...\n`);
          await killProcessTree(child.pid, child);
          try { child.stdout?.destroy(); child.stderr?.destroy(); } catch {}
          done({ timedOut: true, rawExitCode, sawFinished, sawBuildFailed, reapedAfterFinish });
        }, timeoutSec * 1000);
        if (typeof totalTimer.unref === "function") totalTimer.unref();

        const inspectChunk = (str) => {
          lastOutputAt = Date.now();
          recentText = (recentText + str).slice(-4000);
          if (/\bbuild failed\b|build task\s*\([^)]*\)\s*failed/i.test(recentText)) {
            sawBuildFailed = true;
          }
          if (!sawFinished && /build Task\s*\([^)]*\)\s*Finished in\b/i.test(recentText)) {
            sawFinished = true;
            if (!sawBuildFailed && !graceTimer && !resolved && !cancelled && !timedOut) {
              graceTimer = setTimeout(async () => {
                graceTimer = null;
                if (resolved || cancelled || timedOut) return;
                reapedAfterFinish = true;
                appendTaskOutput(
                  task,
                  "stdout",
                  `\n[cocos_build] Detected "Finished in" but Cocos process remained alive for ${finishGraceSec}s; reaping process tree (pid=${child.pid})...\n`
                );
                await killProcessTree(child.pid, child);
                setTimeout(() => {
                  if (!resolved) {
                    try { child.stdout?.destroy(); child.stderr?.destroy(); } catch {}
                    done({ rawExitCode: rawExitCode ?? 0, sawFinished, sawBuildFailed, reapedAfterFinish });
                  }
                }, 3000).unref?.();
              }, finishGraceSec * 1000);
              if (typeof graceTimer.unref === "function") graceTimer.unref();
            }
          }
        };

        // Guard against GUI launcher exiting early while builder child still writes output:
        // only drain/reap pipes once Finished in was observed (3s quiet) OR output goes completely quiet for 20s.
        const scheduleExitDrain = () => {
          if (resolved || exitDrainTimer) return;
          const quietLimitMs = sawFinished ? 3000 : 20000;
          const elapsedQuiet = Date.now() - lastOutputAt;
          const waitMs = Math.max(500, quietLimitMs - elapsedQuiet);
          exitDrainTimer = setTimeout(async () => {
            exitDrainTimer = null;
            if (resolved) return;
            const curLimit = sawFinished ? 3000 : 20000;
            if (Date.now() - lastOutputAt < curLimit) {
              scheduleExitDrain();
              return;
            }
            appendTaskOutput(
              task,
              "stdout",
              `\n[cocos_build] Main process exited (code=${rawExitCode}) and child pipes stayed idle for ${Math.round(curLimit / 1000)}s; closing pipes...\n`
            );
            await killProcessTree(child.pid, child);
            try { child.stdout?.destroy(); child.stderr?.destroy(); } catch {}
            done({ rawExitCode, sawFinished, sawBuildFailed, reapedAfterFinish });
          }, waitMs);
          if (typeof exitDrainTimer.unref === "function") exitDrainTimer.unref();
        };

        child.stdout.on("data", (c) => {
          const s = c.toString("utf8");
          appendTaskOutput(task, "stdout", s);
          inspectChunk(s);
        });
        child.stderr.on("data", (c) => {
          const s = c.toString("utf8");
          appendTaskOutput(task, "stderr", s);
          inspectChunk(s);
        });
        child.on("error", (err) => {
          appendTaskOutput(task, "stderr", `\n[cocos_build] Spawn error: ${err.message}\n`);
          done({ spawnError: err.message, rawExitCode: 1, sawFinished, sawBuildFailed, reapedAfterFinish });
        });
        child.on("exit", (code) => {
          rawExitCode = code;
          scheduleExitDrain();
        });
        child.on("close", (code) => {
          if (rawExitCode === null) rawExitCode = code;
          done({ rawExitCode, sawFinished, sawBuildFailed, reapedAfterFinish });
        });
      });

      if (totalTimer) { clearTimeout(totalTimer); totalTimer = null; }
      if (cancelled || task.status === "cancelled") {
        return;
      }
      if (timedOut || cocosRes.timedOut) {
        task.status = "timeout";
        task.timedOut = true;
        task.exitCode = cocosRes.rawExitCode ?? 1;
        task.finishedAt = new Date().toISOString();
        saveTask(task);
        return;
      }

      const buildOk = !cocosRes.spawnError && !cocosRes.sawBuildFailed && (
        (cocosRes.reapedAfterFinish && cocosRes.sawFinished) ||
        cocosRes.rawExitCode === 0 ||
        cocosRes.rawExitCode === 36
      );

      appendTaskOutput(
        task,
        "stdout",
        `\n[cocos_build] CocosCreator finished: exitCode=${cocosRes.rawExitCode}, sawFinished=${cocosRes.sawFinished}, reapedAfterFinish=${cocosRes.reapedAfterFinish}, buildOk=${buildOk}\n`
      );

      if (!buildOk) {
        task.status = "failed";
        task.exitCode = cocosRes.rawExitCode ?? 1;
        task.finishedAt = new Date().toISOString();
        saveTask(task);
        return;
      }

      // Wait for build output files to finish flushing to disk before postbuild
      const settle = await waitForDirSettle(outputDir, {
        maxWaitMs: 15000,
        intervalMs: 1500,
        isAborted: () => cancelled || task.status === "cancelled"
      });
      if (cancelled || task.status === "cancelled" || settle.aborted) {
        return;
      }
      if (settle.exists) {
        const mb = (settle.totalBytes / (1024 * 1024)).toFixed(2);
        appendTaskOutput(
          task,
          "stdout",
          `[cocos_build] Output ${settle.settled ? "settled" : "check timed out"} (${settle.fileCount} files, ${mb} MB, ${settle.elapsedMs}ms) at ${outputDir}\n`
        );
      }

      const outputChanged = settle.exists && settle.fileCount > 0 && (
        !preBuildSnapshot.exists ||
        settle.fileCount !== preBuildSnapshot.fileCount ||
        settle.totalBytes !== preBuildSnapshot.totalBytes ||
        settle.maxMtimeMs > preBuildSnapshot.maxMtimeMs
      );
      if (!cocosRes.sawFinished && !outputChanged) {
        appendTaskOutput(
          task,
          "stderr",
          `\n[cocos_build] False-success guard: Cocos exited (code=${cocosRes.rawExitCode}) without logging "Finished in" and no output files were created or updated at ${outputDir}.\n`
        );
        task.status = "failed";
        task.exitCode = 1;
        task.finishedAt = new Date().toISOString();
        saveTask(task);
        return;
      }

      // Serial postbuild_wechat.py strictly AFTER Cocos exits and output settles
      if (platform === "wechatgame" && runPostbuild && !fs.existsSync(postScript)) {
        appendTaskOutput(task, "stdout", `[cocos_build] Note: postbuild script not found at ${postScript}; skipping postbuild.\n`);
      }
      if (platform === "wechatgame" && runPostbuild && fs.existsSync(postScript)) {
        appendTaskOutput(task, "stdout", `[cocos_build] Running postbuild: ${pyExe} ${postScript}\n`);
        saveTask(task);

        const postRes = await new Promise((resolve) => {
          let postDone = false;
          let postTimer = null;
          const finishPost = (r) => {
            if (postDone) return;
            postDone = true;
            if (postTimer) { clearTimeout(postTimer); postTimer = null; }
            cancelWakeup = null;
            resolve(r);
          };

          const resolvedPy = resolveWindowsSpawn(pyExe, [postScript]);
          const postEnv = { ...cleanEnv, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" };
          const postChild = spawn(resolvedPy.exe, resolvedPy.args, {
            cwd: projectDir,
            env: postEnv,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"]
          });
          currentChild = postChild;
          task.pid = postChild.pid || task.pid;
          taskProcesses.set(taskId, postChild);
          saveTask(task);

          cancelWakeup = () => finishPost({ cancelled: true, code: 1 });

          postTimer = setTimeout(async () => {
            if (postDone || cancelled) return;
            appendTaskOutput(task, "stderr", `\n[cocos_build] postbuild timed out after 120s; terminating...\n`);
            await killProcessTree(postChild.pid, postChild);
            finishPost({ timedOut: true, code: 1 });
          }, 120000);
          if (typeof postTimer.unref === "function") postTimer.unref();

          postChild.stdout.on("data", (c) => appendTaskOutput(task, "stdout", c.toString("utf8")));
          postChild.stderr.on("data", (c) => appendTaskOutput(task, "stderr", c.toString("utf8")));
          postChild.on("error", (err) => {
            appendTaskOutput(task, "stderr", `\n[cocos_build] postbuild spawn error: ${err.message}\n`);
            finishPost({ code: 1 });
          });
          postChild.on("close", (code) => {
            finishPost({ code: code ?? 1 });
          });
        });

        if (cancelled || task.status === "cancelled" || postRes.cancelled) {
          return;
        }
        if (postRes.timedOut) {
          task.status = "timeout";
          task.timedOut = true;
          task.exitCode = 1;
          task.finishedAt = new Date().toISOString();
          saveTask(task);
          return;
        }
        appendTaskOutput(task, "stdout", `[cocos_build] postbuild exit code: ${postRes.code}\n`);
        task.exitCode = postRes.code;
        task.status = postRes.code === 0 ? "done" : "failed";
        task.finishedAt = new Date().toISOString();
        saveTask(task);
        return;
      }

      task.exitCode = 0;
      task.status = "done";
      task.finishedAt = new Date().toISOString();
      saveTask(task);
    } catch (err) {
      if (totalTimer) { clearTimeout(totalTimer); totalTimer = null; }
      if (task.status === "running") {
        task.status = "failed";
        task.exitCode = 1;
        task.finishedAt = new Date().toISOString();
        appendTaskOutput(task, "stderr", `\n[cocos_build] Internal error: ${err?.message || err}\n`);
        saveTask(task);
      }
    } finally {
      releaseLockAndCleanup();
    }
  })();

  return { task, outputDir };
}

reconcileOrphanedTasks();
pruneHubStorage({ auditLog: AUDIT_LOG, tasksDir: TASKS_DIR, trashDir: TRASH_DIR });
if (!IS_STDIO_MODE) {
  setInterval(() => {
    try { pruneHubStorage({ auditLog: AUDIT_LOG, tasksDir: TASKS_DIR, trashDir: TRASH_DIR }); } catch {}
  }, 6 * 60 * 60 * 1000).unref();
  checkForUpdates().catch(() => {});
  setInterval(() => checkForUpdates().catch(() => {}), 24 * 60 * 60 * 1000).unref();
}

function createMcpServer() {
  const server = new McpServer({
    name: "gemini-local-master-hub",
    version: HUB_VERSION
  });

  // 1. Full filesystem: list
  server.tool(
    "list_dir",
    "List files and subdirectories in any local directory.",
    {
      dirPath: z.string().describe("Absolute directory path"),
      maxEntries: z.number().int().min(1).max(300).optional().default(100)
    },
    async ({ dirPath, maxEntries }) => {
      const resolved = resolvePathSafe(dirPath);
      audit("list_dir", resolved);
      if (!fs.existsSync(resolved)) {
        return { content: [{ type: "text", text: `Directory not found: ${resolved}` }], isError: true };
      }
      if (!fs.statSync(resolved).isDirectory()) {
        return { content: [{ type: "text", text: `Path is not a directory: ${resolved}` }], isError: true };
      }
      const entries = fs.readdirSync(resolved, { withFileTypes: true }).slice(0, maxEntries);
      const lines = entries.map((e) => `${e.isDirectory() ? "[DIR] " : "[FILE]"} ${e.name}`);
      return { content: [{ type: "text", text: `Directory: ${resolved} (${lines.length} shown)\n\n${lines.join("\n")}` }] };
    }
  );

  // 2. Full filesystem: read
  server.tool(
    "read_file",
    "Read any local text file with optional line range (safely streams oversized >10MB files without OOM).",
    {
      filePath: z.string().describe("Absolute file path"),
      startLine: z.number().int().min(1).optional().default(1),
      endLine: z.number().int().min(1).optional().default(250)
    },
    async ({ filePath, startLine, endLine }) => {
      const resolved = resolvePathSafe(filePath);
      audit("read_file", { resolved, startLine, endLine });
      if (!fs.existsSync(resolved)) {
        return { content: [{ type: "text", text: `File not found: ${resolved}` }], isError: true };
      }
      try {
        const res = readFileLineRangeSafe(resolved, startLine, endLine);
        const slice = res.lines.map((l, i) => `${res.startLine + i}: ${l}`).join("\n");
        const out = slice.length > config.maxOutputChars ? slice.slice(0, config.maxOutputChars) + "\n...[truncated]" : slice;
        return { content: [{ type: "text", text: `File: ${resolved} (lines ${res.startLine}-${res.endLine}/${res.totalLines})\n\n${out}` }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[read_file error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 3. Full filesystem: write
  server.tool(
    "write_file",
    "Create or overwrite any local text file (creates parent directories automatically).",
    {
      filePath: z.string().describe("Absolute file path"),
      content: z.string().describe("Full UTF-8 content to write"),
      append: z.boolean().optional().default(false)
    },
    async ({ filePath, content, append }) => {
      const resolved = resolvePathSafe(filePath);
      audit("write_file", { resolved, len: content.length, append });
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      if (append) {
        fs.appendFileSync(resolved, content, "utf8");
      } else {
        fs.writeFileSync(resolved, content, "utf8");
      }
      return { content: [{ type: "text", text: `${append ? "Appended" : "Wrote"} ${content.length} chars to ${resolved}` }] };
    }
  );

  // 4. Full local PowerShell execution (sync or async, via UTF-16LE -EncodedCommand with temp-file fallback)
  server.tool(
    "run_shell",
    "Execute any PowerShell command on this Windows machine (transmitted via UTF-16LE -EncodedCommand with automatic BOM .ps1 fallback for oversized scripts). For Node.js or Python code, prefer run_script to completely avoid PowerShell 5.1 native-command quote stripping. Set asyncMode=true for long-running builds/scripts.",
    {
      command: z.string().describe("PowerShell command to execute"),
      cwd: z.string().optional().default(DEFAULT_CWD).describe("Working directory"),
      asyncMode: z.boolean().optional().default(false),
      timeoutSec: z.number().int().min(5).max(120).optional().default(45).describe("Sync timeout in seconds (5-120, default 45)"),
      asyncTimeoutSec: z.number().int().min(0).max(3600).optional().default(0).describe("Optional max runtime for asyncMode=true (0 = no auto-timeout)")
    },
    async ({ command, cwd, asyncMode, timeoutSec, asyncTimeoutSec }) => {
      const resolvedCwd = resolvePathSafe(cwd);
      audit("run_shell", { cwd: resolvedCwd, asyncMode, command: command.slice(0, 300) });
      const inv = buildPowershellInvocation(command, { tmpDir: TMP_CAPTURES_DIR, prefix: "hub_sh" });

      if (asyncMode) {
        const task = spawnAsyncJob({
          prefix: "sh",
          exe: "powershell.exe",
          args: inv.args,
          cwd: resolvedCwd,
          label: command.slice(0, 100),
          timeoutMs: asyncTimeoutSec > 0 ? asyncTimeoutSec * 1000 : 0,
          onFinish: () => inv.cleanup()
        });
        return { content: [{ type: "text", text: JSON.stringify({ taskId: task.id, status: "running", psMode: inv.mode }, null, 2) }] };
      }

      try {
        const res = await runManagedSyncProcess({
          exe: "powershell.exe",
          args: inv.args,
          cwd: resolvedCwd,
          timeoutMs: timeoutSec * 1000,
          maxOutputChars: config.maxOutputChars || 32000
        });
        return {
          content: [{
            type: "text",
            text: `ExitCode: ${res.exitCode}\n--- STDOUT ---\n${res.stdout}\n--- STDERR ---\n${res.stderr}`
          }],
          isError: res.isError
        };
      } finally {
        inv.cleanup();
      }
    }
  );

  // 4b. Native Node.js / Python script execution without any shell quoting layer
  server.tool(
    "run_script",
    "Execute Node.js or Python source code directly via a temporary UTF-8 script file with zero PowerShell/cmd quote stripping. Supports args, CJS (.cjs) or ESM (.mjs) for Node, UTF-8 I/O for Python, and sync or async execution.",
    {
      runtime: z.enum(["node", "python"]).describe("Target script runtime: 'node' or 'python'"),
      code: z.string().min(1).describe("Full UTF-8 script source code"),
      args: z.array(z.string()).optional().default([]).describe("Optional CLI arguments passed to the script"),
      cwd: z.string().optional().default(DEFAULT_CWD).describe("Working directory"),
      esm: z.boolean().optional().default(false).describe("For runtime='node': run as ES module (.mjs) instead of CommonJS (.cjs)"),
      asyncMode: z.boolean().optional().default(false).describe("Run asynchronously and return taskId"),
      timeoutSec: z.number().int().min(5).max(600).optional().default(60).describe("Timeout in seconds (default 60)")
    },
    async ({ runtime, code, args, cwd, esm, asyncMode, timeoutSec }) => {
      const resolvedCwd = resolvePathSafe(cwd);
      audit("run_script", { runtime, cwd: resolvedCwd, esm, asyncMode, argCount: args.length, codeLen: code.length });
      const tmp = prepareTempScriptFile({ runtime, code, esm, tmpDir: TMP_CAPTURES_DIR });

      const rawExe = runtime === "node" ? process.execPath : (config.pythonPath || "python");
      const rawArgs = [tmp.filePath, ...args];
      const extraEnv = runtime === "node"
        ? {
            NODE_PATH: [
              path.join(resolvedCwd, "node_modules"),
              process.env.NODE_PATH || ""
            ].filter(Boolean).join(path.delimiter)
          }
        : {
            PYTHONIOENCODING: "utf-8",
            PYTHONUTF8: "1",
            PYTHONPATH: [
              resolvedCwd,
              process.env.PYTHONPATH || ""
            ].filter(Boolean).join(path.delimiter)
          };

      if (asyncMode) {
        const firstLine = code.trim().split(/\r?\n/)[0]?.slice(0, 80) || "";
        const task = spawnAsyncJob({
          prefix: "script",
          exe: rawExe,
          args: rawArgs,
          cwd: resolvedCwd,
          label: `[${runtime}${runtime === "node" && esm ? ":esm" : ""}] ${firstLine}`,
          env: extraEnv,
          timeoutMs: timeoutSec * 1000,
          onFinish: () => tmp.cleanup()
        });
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ taskId: task.id, status: "running", runtime, cwd: resolvedCwd, timeoutSec }, null, 2)
          }]
        };
      }

      try {
        const res = await runManagedSyncProcess({
          exe: rawExe,
          args: rawArgs,
          cwd: resolvedCwd,
          env: { ...process.env, ...extraEnv },
          timeoutMs: timeoutSec * 1000,
          maxOutputChars: config.maxOutputChars || 32000
        });
        return {
          content: [{
            type: "text",
            text: `Runtime: ${runtime}\nExitCode: ${res.exitCode}\n--- STDOUT ---\n${res.stdout}\n--- STDERR ---\n${res.stderr}`
          }],
          isError: res.isError
        };
      } finally {
        tmp.cleanup();
      }
    }
  );

  // 5. List all Antigravity conversations on this machine
  server.tool(
    "list_antigravity_conversations",
    "List recent Antigravity conversations stored on this machine (IDs and last modified times).",
    {
      limit: z.number().int().min(1).max(50).optional().default(20)
    },
    async ({ limit }) => {
      audit("list_antigravity_conversations", { limit });
      if (!fs.existsSync(BRAIN_DIR)) {
        return { content: [{ type: "text", text: `Brain dir not found: ${BRAIN_DIR}` }], isError: true };
      }
      const dirs = fs.readdirSync(BRAIN_DIR, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^[0-9a-f-]{36}$/i.test(d.name))
        .map((d) => {
          const full = path.join(BRAIN_DIR, d.name);
          const stat = fs.statSync(full);
          const hasTranscript = fs.existsSync(path.join(full, ".system_generated", "logs", "transcript.jsonl"));
          return { id: d.name, updatedAt: stat.mtime.toISOString(), hasTranscript };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limit);
      return { content: [{ type: "text", text: JSON.stringify(dirs, null, 2) }] };
    }
  );

  // 6. Read any Antigravity conversation transcript
  server.tool(
    "read_conversation_transcript",
    "Read the latest messages/steps from a specific Antigravity conversation transcript.",
    {
      conversationId: z.string().describe("UUID of the Antigravity conversation"),
      tailLines: z.number().int().min(1).max(60).optional().default(15)
    },
    async ({ conversationId, tailLines }) => {
      audit("read_conversation_transcript", { conversationId, tailLines });
      if (!isValidTaskId(conversationId)) {
        return { content: [{ type: "text", text: `Invalid conversationId: ${conversationId}` }], isError: true };
      }
      const p = path.join(BRAIN_DIR, conversationId, ".system_generated", "logs", "transcript.jsonl");
      if (!fs.existsSync(p)) {
        return { content: [{ type: "text", text: `Transcript not found: ${p}` }], isError: true };
      }
      const lines = readTailLinesSafe(p, tailLines);
      const joined = lines.join("\n");
      const out = joined.length > config.maxOutputChars ? joined.slice(-config.maxOutputChars) : joined;
      return { content: [{ type: "text", text: out }] };
    }
  );

  // 7. Dispatch task asynchronously to Antigravity (agy.exe) with full permissions (Plan B for heavy GUI & coding)
  server.tool(
    "dispatch_antigravity",
    "Dispatch a task asynchronously to local Antigravity (agy.exe). Automatically omits conflicting --effort when the selected model already embeds an effort suffix (e.g. -medium), and falls back from --mode auto to accept-edits on Windows builds without sandbox support. Note: mode='plan' exits after generating a plan (use accept-edits for autonomous execution).",
    {
      prompt: z.string().describe("Clear task instruction for Antigravity"),
      workspaceDir: z.string().optional().default(DEFAULT_WORKSPACE).describe("Target project directory"),
      tier: z.enum(["standard", "heavy"]).optional().default("standard").describe("standard = config.agyStandardModel; heavy = config.agyHeavyModel"),
      model: z.string().optional().describe("Optional explicit Antigravity model ID override"),
      mode: z.enum(["plan", "accept-edits", "auto"]).optional().default(supportsWindowsSandbox() ? "auto" : "accept-edits").describe("Execution mode ('accept-edits' recommended on Win10; 'plan' stops after outputting a plan)"),
      effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional().describe("Optional reasoning effort (auto-omitted if model name already ends with an effort suffix)"),
      fullPermissions: z.boolean().optional().default(true).describe("Pass --dangerously-skip-permissions for autonomous execution"),
      conversationId: z.string().optional().describe("Optional conversation ID to resume"),
      timeoutSec: z.number().int().min(30).max(1800).optional().default(600).describe("Max runtime before automatic process-tree termination (default 600s)")
    },
    async ({ prompt, workspaceDir, tier, model, mode, effort, fullPermissions, conversationId, timeoutSec }) => {
      const resolvedDir = resolvePathSafe(workspaceDir);
      const tierModel = tier === "heavy" ? (config.agyHeavyModel || "") : (config.agyStandardModel || "");
      const resolvedModel = (model && model.trim()) || (tierModel && tierModel.trim()) || "";
      const sandboxOk = supportsWindowsSandbox();
      const effectiveMode = mode === "auto" && !sandboxOk ? "accept-edits" : mode;
      const modeNote = mode === "auto" && !sandboxOk
        ? "Auto-switched --mode auto to accept-edits because current Windows build (<26100) does not support Antigravity sandboxing."
        : null;
      const effortDecision = resolveAgyEffort(resolvedModel, effort);

      audit("dispatch_antigravity", {
        workspaceDir: resolvedDir,
        tier,
        model: resolvedModel || "(agy-default)",
        requestedMode: mode,
        mode: effectiveMode,
        requestedEffort: effort || null,
        effortPassed: effortDecision.passEffort ? effortDecision.effectiveEffort : "(model-baked)",
        conversationId,
        timeoutSec,
        prompt: prompt.slice(0, 200)
      });
      if (!fs.existsSync(AGY_BIN)) {
        return { content: [{ type: "text", text: `agy.exe not found at ${AGY_BIN}` }], isError: true };
      }

      const args = ["-p", prompt];
      if (resolvedModel) args.push("--model", resolvedModel);
      args.push("--mode", effectiveMode);
      if (effortDecision.passEffort && effortDecision.effectiveEffort) {
        args.push("--effort", effortDecision.effectiveEffort);
      }
      args.push("--output-format", "text", "--add-dir", resolvedDir);
      if (fullPermissions) args.push("--dangerously-skip-permissions");
      if (conversationId) args.push("--resume", conversationId);

      const proxy = await detectProxyUrl();
      const extraEnv = {
        ...(proxy && !process.env.HTTPS_PROXY ? { HTTPS_PROXY: proxy } : {}),
        ...(proxy && !process.env.HTTP_PROXY ? { HTTP_PROXY: proxy } : {})
      };

      const task = spawnAsyncJob({
        prefix: "agy",
        exe: AGY_BIN,
        args,
        cwd: resolvedDir,
        label: `[${resolvedModel || "default"}] ${prompt.slice(0, 90)}`,
        env: extraEnv,
        timeoutMs: timeoutSec * 1000
      });
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            taskId: task.id,
            status: "running",
            tier,
            model: resolvedModel || "(agy default)",
            mode: effectiveMode,
            effort: effortDecision.effectiveEffort,
            effortPassedAsFlag: effortDecision.passEffort,
            ...(modeNote ? { modeNote } : {}),
            ...(effortDecision.note ? { effortNote: effortDecision.note } : {}),
            timeoutSec,
            workspaceDir: resolvedDir,
            tip: "Call wait_task(taskId) or get_task_status(taskId) to inspect progress/output."
          }, null, 2)
        }]
      };
    }
  );

  // 8. Dispatch task asynchronously to official Gemini CLI
  server.tool(
    "dispatch_gemini_cli",
    "Dispatch a task asynchronously to local official Gemini CLI with automatic timeout circuit-breaker.",
    {
      prompt: z.string().describe("Prompt for Gemini CLI"),
      workspaceDir: z.string().optional().default(DEFAULT_WORKSPACE),
      model: z.string().optional().describe("Optional Gemini model override (e.g. gemini-3.5-flash-lite)"),
      timeoutSec: z.number().int().min(15).max(900).optional().default(180).describe("Max runtime before automatic process-tree termination (default 180s to prevent 503 retry hangs)")
    },
    async ({ prompt, workspaceDir, model, timeoutSec }) => {
      const resolvedDir = resolvePathSafe(workspaceDir);
      const resolvedModel = (model && model.trim()) || (config.geminiCliDefaultModel && String(config.geminiCliDefaultModel).trim()) || "";
      audit("dispatch_gemini_cli", { workspaceDir: resolvedDir, model: resolvedModel || "(cli-default)", timeoutSec, prompt: prompt.slice(0, 200) });

      const apiKey = config.geminiCliApiKey || process.env.GEMINI_CLI_API_KEY || config.geminiApiKey || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return {
          content: [{ type: "text", text: "GEMINI_CLI_API_KEY / GEMINI_API_KEY is not configured in config.json or environment variables." }],
          isError: true
        };
      }

      const candidateBundle = path.resolve(path.dirname(GEMINI_CLI_BIN), "..", "@google", "gemini-cli", "bundle", "gemini.js");
      const useBundle = fs.existsSync(candidateBundle);
      const cliArgs = ["--skip-trust", "-y"];
      if (resolvedModel) cliArgs.push("-m", resolvedModel);
      cliArgs.push("-p", prompt);

      const proxy = await detectProxyUrl();
      const extraEnv = {
        GEMINI_API_KEY: apiKey,
        ...(proxy && !process.env.HTTPS_PROXY ? { HTTPS_PROXY: proxy } : {}),
        ...(proxy && !process.env.HTTP_PROXY ? { HTTP_PROXY: proxy } : {})
      };

      const task = spawnAsyncJob({
        prefix: "gcli",
        exe: useBundle ? process.execPath : GEMINI_CLI_BIN,
        args: useBundle ? [candidateBundle, ...cliArgs] : cliArgs,
        cwd: resolvedDir,
        label: prompt.slice(0, 100),
        shell: false,
        env: extraEnv,
        timeoutMs: timeoutSec * 1000
      });
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            taskId: task.id,
            status: "running",
            model: resolvedModel || "(cli default)",
            timeoutSec,
            useBundle
          }, null, 2)
        }]
      };
    }
  );

  // 9. Check async task status & output (supports incremental stdoutOffset/stderrOffset)
  server.tool(
    "get_task_status",
    "Get live status and output of any async task. Supports incremental stdoutOffset/stderrOffset to avoid repeating prior logs.",
    {
      taskId: z.string().describe("Task ID returned by dispatch_* / run_shell(asyncMode=true) / run_script(asyncMode=true) / cocos_build"),
      raw: z.boolean().optional().default(false).describe("If true, return uncompacted stdout/stderr"),
      stdoutOffset: z.number().int().min(0).optional().default(0).describe("Pass previous nextStdoutOffset to read only new output"),
      stderrOffset: z.number().int().min(0).optional().default(0).describe("Pass previous nextStderrOffset to read only new errors")
    },
    async ({ taskId, raw, stdoutOffset, stderrOffset }) => {
      audit("get_task_status", { taskId, raw, stdoutOffset, stderrOffset });
      const task = loadTask(taskId);
      if (!task) return { content: [{ type: "text", text: `Task not found: ${taskId}` }], isError: true };
      const outSlice = sliceIncremental(task.stdoutTail, task.stdoutTotalChars, stdoutOffset);
      const errSlice = sliceIncremental(task.stderrTail, task.stderrTotalChars, stderrOffset);
      const outRaw = outSlice.text || (stdoutOffset > 0 ? "" : "(no stdout yet)");
      const errRaw = errSlice.text || "";
      const outCompact = raw || stdoutOffset > 0 ? { compacted: false, text: outRaw } : compactLogSafe(outRaw, { maxChars: 6000 });
      const errCompact = raw || stderrOffset > 0 ? { compacted: false, text: errRaw } : compactLogSafe(errRaw, { maxChars: 3000 });

      let gitChanges = null;
      if (task.status !== "running" && task.cwd && fs.existsSync(path.join(task.cwd, ".git"))) {
        try {
          const { stdout } = await execFileAsync("git", ["-C", task.cwd, "status", "--short"], { timeout: 5000 });
          const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
          gitChanges = lines.length ? lines.slice(0, 20) : [];
        } catch {}
      }

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            id: task.id,
            status: task.status,
            cwd: task.cwd,
            startedAt: task.startedAt,
            finishedAt: task.finishedAt,
            exitCode: task.exitCode,
            nextStdoutOffset: outSlice.nextOffset,
            nextStderrOffset: errSlice.nextOffset,
            compacted: Boolean(outCompact.compacted || errCompact.compacted),
            ...(outCompact.compacted || errCompact.compacted ? { fullLogHint: `Full uncompacted record saved in tasks/${task.id}.json (or call get_task_status with raw=true).` } : {}),
            ...(gitChanges !== null ? { gitChanges } : {}),
            output: outCompact.text,
            errors: errCompact.text
          }, null, 2)
        }]
      };
    }
  );

  // 10. List recent tasks (sorted by startedAt / mtimeMs descending, with optional filters)
  server.tool(
    "list_tasks",
    "List recent background tasks dispatched through this hub, sorted newest-first by start time (never truncated alphabetically). Supports optional status, prefix, and limit filters.",
    {
      limit: z.number().int().min(1).max(100).optional().default(20).describe("Max number of recent tasks to return (default 20)"),
      status: z.enum(["all", "running", "done", "failed", "cancelled", "timeout", "orphaned"]).optional().default("all").describe("Optional task status filter"),
      prefix: z.string().optional().describe("Optional task ID prefix filter (e.g. 'cocos', 'agy', 'gcli', 'sh', 'script')")
    },
    async ({ limit, status, prefix }) => {
      audit("list_tasks", { limit, status, prefix: prefix || null });
      const normPrefix = prefix ? prefix.trim().toLowerCase() : "";
      const records = [];
      for (const f of fs.readdirSync(TASKS_DIR)) {
        if (!f.endsWith(".json")) continue;
        const full = path.join(TASKS_DIR, f);
        try {
          const stat = fs.statSync(full);
          const diskTask = JSON.parse(fs.readFileSync(full, "utf8"));
          const liveTask = reconcileTaskIfDead(tasks.get(diskTask.id) || diskTask);
          if (status !== "all" && liveTask.status !== status) continue;
          if (normPrefix) {
            const idLower = String(liveTask.id || "").toLowerCase();
            if (!idLower.startsWith(`${normPrefix}_`) && !idLower.startsWith(normPrefix)) continue;
          }
          const sortTs = Date.parse(liveTask.startedAt || "") || stat.mtimeMs || 0;
          records.push({ sortTs, task: liveTask });
        } catch {}
      }
      records.sort((a, b) => b.sortTs - a.sortTs);
      const summary = records.slice(0, limit).map(({ task: t }) => ({
        id: t.id,
        status: t.status,
        exitCode: t.exitCode ?? null,
        startedAt: t.startedAt,
        finishedAt: t.finishedAt ?? null,
        cwd: t.cwd,
        label: t.label
      }));
      return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
    }
  );

  // 11. Cancel a running async task
  server.tool(
    "cancel_task",
    "Cancel/terminate a running background task (and its child process tree) by taskId.",
    {
      taskId: z.string().describe("Task ID returned by dispatch_* / run_shell(asyncMode=true) / run_script(asyncMode=true) / cocos_build")
    },
    async ({ taskId }) => {
      audit("cancel_task", { taskId });
      const task = loadTask(taskId);
      if (!task) {
        return { content: [{ type: "text", text: `Task not found: ${taskId}` }], isError: true };
      }
      if (task.status !== "running") {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ ok: true, id: task.id, status: task.status, note: "Task is not running." }, null, 2)
          }]
        };
      }

      const child = taskProcesses.get(taskId);
      const customCancel = activeTaskCancels.get(taskId);
      let pid = child?.pid || task.pid || null;
      task.status = "cancelled";
      task.finishedAt = new Date().toISOString();
      appendTaskOutput(task, "stderr", "\n[Cancelled by cancel_task]");
      saveTask(task);
      taskProcesses.delete(taskId);
      activeTaskCancels.delete(taskId);

      let killed = false;
      if (typeof customCancel === "function") {
        try {
          const res = await customCancel();
          if (res?.pid) pid = res.pid;
          killed = Boolean(res?.killed);
        } catch {}
      } else if (child?.pid) {
        killed = await killProcessTree(child.pid, child);
      }
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            ok: true,
            id: task.id,
            pid,
            status: "cancelled",
            killed,
            ...(killed || child?.pid || customCancel ? {} : { note: "Process handle not owned by current hub instance (skipped PID kill to avoid killing a reused PID)." })
          }, null, 2)
        }]
      };
    }
  );

  // =========================================================================
  // Plan A: Curated cua-driver 0.71.1 Desktop GUI Control Bridge (10 tools)
  // For quick/direct GUI control from Gemini Desktop; for heavy multi-step
  // visual workflows, prefer dispatch_antigravity (Plan B).
  // =========================================================================

  // 11. List visible/top-level desktop windows
  server.tool(
    "desktop_list_windows",
    "List top-level Windows desktop windows with pid, window_id (HWND), app_name, title, and bounds. Call this first to find target pid/window_id.",
    {
      app: z.string().optional().describe("Optional case-insensitive app name filter"),
      pid: z.number().int().optional().describe("Optional process ID filter"),
      on_screen_only: z.boolean().optional().default(true).describe("Only return currently on-screen windows (default true)")
    },
    async ({ app, pid, on_screen_only }) => {
      audit("desktop_list_windows", { app, pid, on_screen_only });
      return await callCuaTool("list_windows", { app, pid, on_screen_only });
    }
  );

  // 12. Inspect a window's UIA accessibility tree + optional screenshot
  server.tool(
    "desktop_get_window_state",
    "Read a window's Windows UIA accessibility tree (returns element_tokens like s00000001:5 for reliable clicking/typing) and optional screenshot. Set include_screenshot=false for ultra-fast text-only UIA tree reads.",
    {
      pid: z.number().int().describe("Process ID from desktop_list_windows"),
      window_id: z.number().int().describe("HWND window_id from desktop_list_windows"),
      include_screenshot: z.boolean().optional().default(false).describe("Include window screenshot PNG (default false for fast UIA-only reads; set true only if your MCP client renders image blocks)"),
      include_accessibility_tree: z.boolean().optional().default(true).describe("Include UIA element tree (default true)"),
      query: z.string().optional().describe("Optional case-insensitive substring filter (a|b for either)"),
      max_elements: z.number().int().min(1).max(1000).optional().default(150).describe("Max UIA nodes to walk (default 150)"),
      max_image_dimension: z.number().int().min(0).max(2560).optional().default(1280).describe("Max screenshot long edge in px (default 1280 for fast transfer)"),
      since: z.string().optional().describe("Pass 'latest' or prior snapshot_id to get only UIA tree diffs")
    },
    async (args) => {
      audit("desktop_get_window_state", { pid: args.pid, window_id: args.window_id, include_screenshot: args.include_screenshot, query: args.query });
      return await callCuaTool("get_window_state", args);
    }
  );

  // 13. Full-desktop screenshot (vision-only)
  server.tool(
    "desktop_get_desktop_state",
    "Capture the full primary desktop screenshot (vision-only, no UIA tree). Use coordinates from this image with scope='desktop'.",
    {
      max_image_dimension: z.number().int().min(0).max(2560).optional().default(1280).describe("Max screenshot long edge in px (default 1280)")
    },
    async ({ max_image_dimension }) => {
      audit("desktop_get_desktop_state", { max_image_dimension });
      return await callCuaTool("get_desktop_state", { max_image_dimension });
    }
  );

  // 14. Bring a window to foreground
  server.tool(
    "desktop_bring_to_front",
    "Activate and bring a window to the OS foreground.",
    {
      pid: z.number().int().describe("Target process ID"),
      window_id: z.number().int().optional().describe("Optional HWND window_id")
    },
    async ({ pid, window_id }) => {
      audit("desktop_bring_to_front", { pid, window_id });
      return await callCuaTool("bring_to_front", { pid, window_id });
    }
  );

  // 15. Click UI element (preferred: element_token) or pixel coordinates
  server.tool(
    "desktop_click",
    "Click a UI element by element_token (from desktop_get_window_state, works in background without stealing focus) OR by x/y screenshot pixels. If background click returns background_unavailable, retry with delivery_mode='foreground'.",
    {
      element_token: z.string().optional().describe("Element handle '<snapshot_id>:<row>' from desktop_get_window_state (preferred)"),
      pid: z.number().int().optional().describe("Target process ID (required for window-scope x/y clicks)"),
      window_id: z.number().int().optional().describe("Target HWND (optional with element_token)"),
      x: z.number().optional().describe("X pixel coordinate in screenshot space (pair with y)"),
      y: z.number().optional().describe("Y pixel coordinate in screenshot space (pair with x)"),
      scope: z.enum(["window", "desktop"]).optional().describe("Coordinate scope: 'window' (default) or 'desktop'"),
      button: z.enum(["left", "right", "middle"]).optional().default("left"),
      count: z.number().int().min(1).max(3).optional().default(1).describe("1=single, 2=double, 3=triple click"),
      delivery_mode: z.enum(["background", "foreground"]).optional().describe("Default 'background'; use 'foreground' only after background_unavailable")
    },
    async (args) => {
      audit("desktop_click", args);
      return await callCuaTool("click", args);
    }
  );

  // 16. Type text into a UI element or focused window
  server.tool(
    "desktop_type_text",
    "Type text into a UIA element (by element_token), a window pixel location (pid + x/y), or the current foreground app (scope='desktop').",
    {
      text: z.string().describe("Text to type"),
      element_token: z.string().optional().describe("Element handle from desktop_get_window_state"),
      pid: z.number().int().optional().describe("Target process ID"),
      window_id: z.number().int().optional().describe("Target HWND"),
      x: z.number().optional().describe("Optional window screenshot X to click before typing"),
      y: z.number().optional().describe("Optional window screenshot Y to click before typing"),
      scope: z.enum(["window", "desktop"]).optional().describe("Use 'desktop' with no pid/window_id to type into current foreground app"),
      delivery_mode: z.enum(["background", "foreground"]).optional(),
      literal: z.boolean().optional().describe("Type text verbatim without stripping trailing agent-protocol tags (cua-driver 0.72+)")
    },
    async (args) => {
      audit("desktop_type_text", { ...args, text: args.text.slice(0, 100) });
      return await callCuaTool("type_text", args);
    }
  );

  // 17. Press single key or hotkey combination
  server.tool(
    "desktop_hotkey",
    "Press a single key (e.g. ['return'], ['escape'], ['tab']) or key combination (e.g. ['ctrl','c'], ['ctrl','v'], ['alt','f4']).",
    {
      keys: z.array(z.string()).min(1).describe("1 key for press_key (e.g. ['return']), or 2+ keys for hotkey (e.g. ['ctrl','c'])"),
      pid: z.number().int().optional().describe("Target process ID"),
      window_id: z.number().int().optional().describe("Target HWND"),
      element_token: z.string().optional().describe("Optional element_token"),
      scope: z.enum(["window", "desktop"]).optional().describe("Use 'desktop' to send to current foreground app"),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async ({ keys, ...rest }) => {
      audit("desktop_hotkey", { keys, ...rest });
      if (keys.length === 1) {
        return await callCuaTool("press_key", { key: keys[0], ...rest });
      }
      return await callCuaTool("hotkey", { keys, ...rest });
    }
  );

  // 18. Scroll window or desktop
  server.tool(
    "desktop_scroll",
    "Scroll up/down/left/right in a window or at desktop coordinates.",
    {
      direction: z.enum(["up", "down", "left", "right"]),
      amount: z.number().int().min(1).max(50).optional().default(3),
      by: z.enum(["line", "page"]).optional().default("line"),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      scope: z.enum(["window", "desktop"]).optional(),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async (args) => {
      audit("desktop_scroll", args);
      return await callCuaTool("scroll", args);
    }
  );

  // 19. Read or write Windows clipboard
  server.tool(
    "desktop_clipboard",
    "Read or write the Windows system clipboard (plain text, or image_path / file_path when writing).",
    {
      action: z.enum(["read", "write"]).describe("'read' or 'write'"),
      include_text: z.boolean().optional().default(true).describe("Include plain-text content when action='read' (default true)"),
      text: z.string().optional().describe("Plain text to write (for action='write')"),
      image_path: z.string().optional().describe("Absolute local image path to place on the clipboard (for action='write')"),
      file_path: z.string().optional().describe("Absolute local file path to place on the clipboard as a file URL (for action='write')")
    },
    async ({ action, include_text, text, image_path, file_path }) => {
      audit("desktop_clipboard", { action, include_text, len: text?.length || 0, hasImage: Boolean(image_path), hasFile: Boolean(file_path) });
      if (action === "read") {
        return await callCuaTool("clipboard_read", { include_text: include_text !== false });
      }
      const provided = [
        typeof text === "string" ? "text" : null,
        image_path ? "image_path" : null,
        file_path ? "file_path" : null
      ].filter(Boolean);
      if (provided.length === 0) {
        return { content: [{ type: "text", text: "Provide one of text, image_path, or file_path when action='write'" }], isError: true };
      }
      if (provided.length > 1) {
        return { content: [{ type: "text", text: `Provide exactly one of text, image_path, or file_path (received: ${provided.join(", ")})` }], isError: true };
      }
      if (typeof text === "string") {
        return await callCuaTool("clipboard_write", { text });
      }
      try {
        if (image_path) {
          const resolved = resolvePathSafe(image_path);
          if (!fs.existsSync(resolved)) {
            return { content: [{ type: "text", text: `image_path not found: ${resolved}` }], isError: true };
          }
          return await callCuaTool("clipboard_write", { image_path: resolved });
        }
        const resolved = resolvePathSafe(file_path);
        if (!fs.existsSync(resolved)) {
          return { content: [{ type: "text", text: `file_path not found: ${resolved}` }], isError: true };
        }
        return await callCuaTool("clipboard_write", { file_path: resolved });
      } catch (err) {
        return { content: [{ type: "text", text: `[desktop_clipboard error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 20. Batch multiple desktop actions in ONE round-trip (cua-driver 0.71.1 run_steps)
  server.tool(
    "desktop_run_steps",
    "Execute multiple GUI actions (click, type_text, press_key, hotkey, scroll, set_value, etc.) in ONE round-trip with optional end-of-batch UIA observation. Strongly recommended for multi-step sequences to avoid public-network round-trip latency.",
    {
      steps: z.array(z.record(z.any())).min(1).max(32).describe("Ordered action steps, e.g. [{tool:'click', args:{role:'button', name:'Send'}}, {tool:'press_key', args:{key:'return'}}]"),
      app: z.string().optional().describe("Default app name for steps"),
      window: z.string().optional().describe("Default window title substring"),
      pid: z.number().int().optional().describe("Default pid"),
      window_id: z.number().int().optional().describe("Default window_id"),
      delay_ms: z.number().int().min(0).max(2000).optional().default(0),
      delivery_mode: z.enum(["background", "foreground"]).optional(),
      foreground_fallback: z.boolean().optional().default(true).describe("Auto-retry in foreground if a step is refused in background (default true)"),
      observe: z.record(z.any()).optional().describe("Optional get_window_state args to observe result after batch, e.g. {include_screenshot:false}")
    },
    async (args) => {
      audit("desktop_run_steps", { stepCount: args.steps.length, app: args.app, pid: args.pid });
      return await callCuaTool("run_steps", args, 90000);
    }
  );

  // 21. Drag-and-drop gesture (cua-driver 0.71.1 drag)
  server.tool(
    "desktop_drag",
    "Press-drag-release mouse gesture from (from_x, from_y) to (to_x, to_y). Ideal for Canvas/game aiming, dragging heroes in formation, or dragging UI nodes in Cocos Creator.",
    {
      from_x: z.number().describe("Start X in window-local (or desktop) screenshot pixels"),
      from_y: z.number().describe("Start Y in window-local (or desktop) screenshot pixels"),
      to_x: z.number().describe("End X in window-local (or desktop) screenshot pixels"),
      to_y: z.number().describe("End Y in window-local (or desktop) screenshot pixels"),
      pid: z.number().int().optional().describe("Target process ID (omit for scope='desktop')"),
      window_id: z.number().int().optional().describe("Target HWND"),
      scope: z.enum(["window", "desktop"]).optional().describe("'window' (default) or 'desktop'"),
      button: z.enum(["left", "right", "middle"]).optional().default("left"),
      duration_ms: z.number().int().min(0).max(10000).optional().default(500).describe("Drag duration in ms (default 500)"),
      steps: z.number().int().min(1).max(200).optional().default(20).describe("Intermediate move steps (default 20)"),
      delivery_mode: z.enum(["background", "foreground"]).optional().describe("Default 'background'; use 'foreground' for Canvas/Electron games if background is refused")
    },
    async (args) => {
      audit("desktop_drag", args);
      return await callCuaTool("drag", args);
    }
  );

  // 22. Local WinRT OCR text-to-coordinate locator (zero public PNG upload, ideal for Canvas/WeChat games)
  server.tool(
    "desktop_ocr_find",
    "Run fast local Windows OCR (Chinese + English) on a window or full desktop without uploading any screenshot over the network. Returns exact (cx, cy) pixel coordinates of matched text (supports 'a|b' OR queries), and can immediately click the match when click=true.",
    {
      query: z.string().optional().default("").describe("Substring to find (case-insensitive, supports 'a|b' for multiple keywords; omit to dump all detected text lines)"),
      pid: z.number().int().optional().describe("Target window PID (pair with window_id; omit both to OCR full desktop)"),
      window_id: z.number().int().optional().describe("Target window HWND"),
      click: z.boolean().optional().default(false).describe("If true and a match is found, immediately click match[matchIndex]"),
      matchIndex: z.number().int().min(0).optional().default(0).describe("Which match index to click when multiple matches exist (default 0)"),
      delivery_mode: z.enum(["background", "foreground"]).optional().describe("Click delivery mode when click=true (auto-falls back to foreground if background_unavailable)")
    },
    async ({ query, pid, window_id, click, matchIndex, delivery_mode }) => {
      audit("desktop_ocr_find", { query, pid, window_id, click, matchIndex });
      let tmpPng = null;
      try {
        tmpPng = await captureToTempPng({ pid, window_id });
        const scriptPath = path.join(ROOT_DIR, "winrt-ocr.ps1");
        const { stdout } = await execFileAsync(
          "powershell.exe",
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath, "-ImagePath", tmpPng, "-Query", query || ""],
          { timeout: 20000 }
        );
        const parsed = JSON.parse(stdout.trim());
        let clicked = null;
        if (click && Array.isArray(parsed.matches) && parsed.matches[matchIndex]) {
          const m = parsed.matches[matchIndex];
          const clickRes = await clickWithFallback({ pid, window_id, x: m.cx, y: m.cy, delivery_mode });
          clicked = {
            target: m,
            isError: Boolean(clickRes.isError),
            result: clickRes.content?.map((c) => c.text).filter(Boolean).join(" ") || "ok"
          };
        }
        return {
          content: [{ type: "text", text: JSON.stringify({ ...parsed, clicked }, null, 2) }]
        };
      } catch (err) {
        return {
          content: [{ type: "text", text: `[desktop_ocr_find error] ${err?.message || err}` }],
          isError: true
        };
      } finally {
        if (tmpPng) fs.rmSync(tmpPng, { force: true });
      }
    }
  );

  // 23. Local pixel template matching (C# coarse-to-fine NCC via template-match.ps1, zero public PNG upload)
  server.tool(
    "desktop_find_image",
    "Locate a local template PNG (e.g. red dot, icon, game button) inside a window or full desktop using fast local C# coarse-to-fine normalized cross-correlation (template-match.ps1). Optionally clicks the center (cx, cy) immediately when click=true.",
    {
      templatePath: z.string().describe("Absolute path to the template PNG/JPG image on this machine"),
      pid: z.number().int().optional().describe("Target window PID (pair with window_id; omit both to search full desktop)"),
      window_id: z.number().int().optional().describe("Target window HWND"),
      threshold: z.number().min(0.1).max(1.0).optional().default(0.8).describe("Match score threshold 0..1 (default 0.80)"),
      scales: z.string().optional().default("1.0").describe("Comma-separated scale factors to test, e.g. '1.0' or '0.8,0.9,1.0,1.1,1.2'"),
      click: z.boolean().optional().default(false).describe("If true and found=true, immediately click (cx, cy)"),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async ({ templatePath, pid, window_id, threshold, scales, click, delivery_mode }) => {
      const resolvedTemplate = resolvePathSafe(templatePath);
      audit("desktop_find_image", { templatePath: resolvedTemplate, pid, window_id, threshold, scales, click });
      if (!fs.existsSync(resolvedTemplate)) {
        return { content: [{ type: "text", text: `Template image not found: ${resolvedTemplate}` }], isError: true };
      }
      let tmpPng = null;
      try {
        tmpPng = await captureToTempPng({ pid, window_id });
        const scriptPath = path.join(ROOT_DIR, "template-match.ps1");
        const { stdout } = await execFileAsync(
          "powershell.exe",
          [
            "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath,
            "-ScreenPath", tmpPng, "-TemplatePath", resolvedTemplate,
            "-Threshold", String(threshold), "-Scales", scales
          ],
          { timeout: 25000 }
        );
        const parsed = JSON.parse(stdout.trim());
        let clicked = null;
        if (click && parsed.found) {
          const clickRes = await clickWithFallback({ pid, window_id, x: parsed.cx, y: parsed.cy, delivery_mode });
          clicked = {
            x: parsed.cx,
            y: parsed.cy,
            isError: Boolean(clickRes.isError),
            result: clickRes.content?.map((c) => c.text).filter(Boolean).join(" ") || "ok"
          };
        }
        return {
          content: [{ type: "text", text: JSON.stringify({ ...parsed, clicked }, null, 2) }]
        };
      } catch (err) {
        return {
          content: [{ type: "text", text: `[desktop_find_image error] ${err?.message || err}` }],
          isError: true
        };
      } finally {
        if (tmpPng) fs.rmSync(tmpPng, { force: true });
      }
    }
  );

  // 24. One-click async Cocos Creator 3.8.8 CLI build (managed lifecycle: lock + clean env + hang reaper + settle + serial postbuild)
  server.tool(
    "cocos_build",
    "Run a headless Cocos Creator CLI build asynchronously for wechatgame or web-mobile with per-project mutex lock, cleaned env (strips proxy & ELECTRON_RUN_AS_NODE), post-'Finished in' hung-process reaping, output disk-settle wait, and strictly serial tools/postbuild_wechat.py execution (postbuild exit code determines final task status).",
    {
      platform: z.enum(["wechatgame", "web-mobile"]).optional().default("wechatgame"),
      projectDir: z.string().optional().default(DEFAULT_WORKSPACE).describe("Cocos project root directory"),
      configPath: z.string().optional().describe("Optional explicit build config JSON path (defaults to tools/build-wechat.json or tools/build-web.json)"),
      runPostbuild: z.boolean().optional().default(true).describe("Run tools/postbuild_wechat.py after wechatgame build finishes and settles on disk (default true)"),
      timeoutSec: z.number().int().min(30).max(1800).optional().default(600).describe("Max Cocos build duration before terminating process tree (default 600s)"),
      finishGraceSec: z.number().int().min(2).max(60).optional().default(12).describe("Seconds to wait for Cocos to exit cleanly after logging 'Finished in' before reaping process tree (default 12s)")
    },
    async ({ platform, projectDir, configPath, runPostbuild, timeoutSec, finishGraceSec }) => {
      const resolvedProject = resolvePathSafe(projectDir);
      const cocosExe = config.cocosCreatorPath || "";
      const cfgFile = configPath
        ? resolvePathSafe(configPath)
        : path.join(resolvedProject, "tools", platform === "wechatgame" ? "build-wechat.json" : "build-web.json");

      audit("cocos_build", { platform, resolvedProject, cfgFile, runPostbuild, timeoutSec, finishGraceSec });
      if (!cocosExe) {
        return { content: [{ type: "text", text: "cocosCreatorPath is not configured in config.json." }], isError: true };
      }
      if (!fs.existsSync(cocosExe)) {
        return { content: [{ type: "text", text: `CocosCreator.exe not found at ${cocosExe}` }], isError: true };
      }
      if (!fs.existsSync(cfgFile)) {
        return { content: [{ type: "text", text: `Build config not found at ${cfgFile}` }], isError: true };
      }

      const lockKey = resolvedProject.toLowerCase();
      const existingLock = cocosProjectLocks.get(lockKey);
      if (existingLock) {
        const activeTask = loadTask(existingLock.taskId);
        if (activeTask && activeTask.status === "running") {
          return {
            content: [{
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: "A Cocos build is already running for this project (per-project mutex lock active).",
                activeTaskId: existingLock.taskId,
                platform: existingLock.platform,
                startedAt: existingLock.startedAt,
                projectDir: resolvedProject,
                tip: "Wait with wait_task(activeTaskId) or stop it with cancel_task(activeTaskId)."
              }, null, 2)
            }],
            isError: true
          };
        }
        cocosProjectLocks.delete(lockKey);
      }

      const pyExe = config.pythonPath || "python";
      const postScript = path.join(resolvedProject, "tools", "postbuild_wechat.py");
      const { task, outputDir } = startCocosBuildJob({
        cocosExe,
        projectDir: resolvedProject,
        cfgFile,
        platform,
        runPostbuild,
        pyExe,
        postScript,
        timeoutSec,
        finishGraceSec
      });

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            taskId: task.id,
            status: "running",
            platform,
            projectDir: resolvedProject,
            configPath: cfgFile,
            outputDir,
            willRunPostbuild: Boolean(platform === "wechatgame" && runPostbuild && fs.existsSync(postScript)),
            timeoutSec,
            finishGraceSec,
            tip: "Call wait_task(taskId) or get_task_status(taskId) to monitor build and postbuild progress."
          }, null, 2)
        }]
      };
    }
  );

  // 25. Surgical edit_file (preserves CRLF/LF and UTF-8 BOM, supports dryRun)
  server.tool(
    "edit_file",
    "Perform an exact substring replacement in a local text file while automatically preserving CRLF/LF line endings and UTF-8 BOM. Supports dryRun preview and replaceAll.",
    {
      filePath: z.string().describe("Absolute file path"),
      target: z.string().describe("Exact text block to replace (whitespace-sensitive)"),
      replacement: z.string().describe("Replacement text"),
      replaceAll: z.boolean().optional().default(false).describe("Replace all occurrences (default false; errors if target matches >1 time)"),
      dryRun: z.boolean().optional().default(false).describe("If true, validate match count and byte diff without modifying the file")
    },
    async ({ filePath, target, replacement, replaceAll, dryRun }) => {
      const resolved = resolvePathSafe(filePath);
      audit("edit_file", { resolved, replaceAll, dryRun, targetLen: target.length, repLen: replacement.length });
      try {
        const res = editFileSafe({ filePath: resolved, target, replacement, replaceAll, dryRun });
        return {
          content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
          isError: !res.ok
        };
      } catch (err) {
        return { content: [{ type: "text", text: `[edit_file error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 26. Fast recursive find_files (auto-excludes library/, temp/, node_modules/, build/, _backup/, .git/)
  server.tool(
    "find_files",
    "Recursively search for files by wildcard pattern (e.g. '*.ts', '*Main*') using pure Node.js. Automatically excludes library/, temp/, node_modules/, build/, dist/, _backup/, and .git/.",
    {
      rootDir: z.string().describe("Absolute root directory to search"),
      pattern: z.string().optional().default("*").describe("Wildcard pattern (* and ?), matched against filename or relative path"),
      maxResults: z.number().int().min(1).max(300).optional().default(100),
      excludeDirs: z.array(z.string()).optional().default([]).describe("Extra directory names to exclude")
    },
    async ({ rootDir, pattern, maxResults, excludeDirs }) => {
      const resolved = resolvePathSafe(rootDir);
      audit("find_files", { resolved, pattern, maxResults });
      try {
        const res = findFilesSafe({ rootDir: resolved, pattern, maxResults, excludeDirs });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[find_files error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 27. Pure Node zero-dependency grep_search (supports contextLines & filesOnly)
  server.tool(
    "grep_search",
    "Search text or regex across project files using pure Node.js (skips binaries/cache dirs). Supports contextLines (0-5) and filesOnly mode.",
    {
      rootDir: z.string().describe("Absolute root directory to search"),
      query: z.string().describe("Text or regex pattern to find"),
      isRegex: z.boolean().optional().default(false),
      caseSensitive: z.boolean().optional().default(false),
      fileGlob: z.string().optional().default("*").describe("Optional filename wildcard filter, e.g. '*.ts' or '*.mjs'"),
      maxResults: z.number().int().min(1).max(200).optional().default(80),
      excludeDirs: z.array(z.string()).optional().default([]),
      contextLines: z.number().int().min(0).max(5).optional().default(0).describe("Optional surrounding context lines (0-5)"),
      filesOnly: z.boolean().optional().default(false).describe("If true, return matching relative file paths only")
    },
    async ({ rootDir, query, isRegex, caseSensitive, fileGlob, maxResults, excludeDirs, contextLines, filesOnly }) => {
      const resolved = resolvePathSafe(rootDir);
      audit("grep_search", { resolved, query, isRegex, fileGlob, maxResults, contextLines, filesOnly });
      try {
        const res = grepSearchSafe({ rootDir: resolved, query, isRegex, caseSensitive, fileGlob, maxResults, excludeDirs, contextLines, filesOnly });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[grep_search error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 28. Read-only git_inspect (status / diff / log, never commits or mutates)
  server.tool(
    "git_inspect",
    "Read-only git inspection (status, diff_stat, diff, log). Never modifies git state or commits.",
    {
      repoDir: z.string().describe("Absolute path to git repository"),
      mode: z.enum(["status", "diff_stat", "diff", "log"]).optional().default("status"),
      filePath: z.string().optional().describe("Optional relative file path for mode='diff'"),
      limit: z.number().int().min(1).max(50).optional().default(10).describe("Commit count for mode='log'")
    },
    async ({ repoDir, mode, filePath, limit }) => {
      const resolved = resolvePathSafe(repoDir);
      audit("git_inspect", { resolved, mode, filePath, limit });
      let args;
      if (mode === "status") args = ["-C", resolved, "status", "--short", "-b"];
      else if (mode === "diff_stat") args = ["-C", resolved, "diff", "--stat"];
      else if (mode === "diff") args = filePath ? ["-C", resolved, "diff", "--", filePath] : ["-C", resolved, "diff"];
      else args = ["-C", resolved, "log", `--oneline`, `-n`, String(limit)];

      try {
        const { stdout, stderr } = await execFileAsync("git", args, { timeout: 15000 });
        const cap = config.maxOutputChars || 32000;
        const text = (stdout || stderr || "(clean / empty)").slice(0, cap);
        return { content: [{ type: "text", text }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[git_inspect error] ${err?.stderr || err?.message || err}` }], isError: true };
      }
    }
  );

  // 29. Persistent process & port manager (list_ports / start_detached via WMI / stop_pid / safe_cleanup)
  server.tool(
    "manage_process",
    "Inspect listening ports/processes, launch detached persistent background services via WMI Win32_Process Create (survives shell exit), stop a specific PID, or run safe browser cleanup.",
    {
      action: z.enum(["list_ports", "start_detached", "stop_pid", "safe_cleanup"]),
      ports: z.array(z.number().int()).optional().describe("Optional port filter for action='list_ports'"),
      commandLine: z.string().optional().describe("Exact command line to launch detached via WMI (for action='start_detached')"),
      cwd: z.string().optional().describe("Working directory for action='start_detached'"),
      pid: z.number().int().optional().describe("Exact PID to terminate (for action='stop_pid')")
    },
    async ({ action, ports, commandLine, cwd, pid }) => {
      audit("manage_process", { action, ports, pid, commandLine: commandLine?.slice(0, 150) });
      try {
        if (action === "list_ports") {
          const filter = Array.isArray(ports) && ports.length > 0
            ? `Where-Object { $_.LocalPort -in @(${ports.join(",")}) }`
            : "Select-Object -First 40";
          const ps = `$arr = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ${filter} | Sort-Object LocalPort | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; [ordered]@{ port=$_.LocalPort; pid=$_.OwningProcess; name=$p.ProcessName } }); ConvertTo-Json -InputObject $arr -Compress`;
          const inv = buildPowershellInvocation(ps, { tmpDir: TMP_CAPTURES_DIR, prefix: "mp_ports" });
          try {
            const { stdout } = await execFileAsync("powershell.exe", inv.args, { timeout: 15000 });
            return { content: [{ type: "text", text: stdout.trim() || "[]" }] };
          } finally {
            inv.cleanup();
          }
        }
        if (action === "start_detached") {
          if (!commandLine) return { content: [{ type: "text", text: "commandLine is required for start_detached" }], isError: true };
          const workDir = cwd ? resolvePathSafe(cwd) : DEFAULT_CWD;
          const ps = `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${commandLine.replace(/'/g, "''")}'; CurrentDirectory = '${workDir.replace(/'/g, "''")}' }; [ordered]@{ returnValue=$r.ReturnValue; processId=$r.ProcessId; cwd='${workDir.replace(/'/g, "''")}' } | ConvertTo-Json -Compress`;
          const inv = buildPowershellInvocation(ps, { tmpDir: TMP_CAPTURES_DIR, prefix: "mp_start" });
          try {
            const { stdout } = await execFileAsync("powershell.exe", inv.args, { timeout: 15000 });
            const rawText = stdout.trim();
            let parsed = null;
            try { parsed = JSON.parse(rawText); } catch {}
            if (parsed && parsed.returnValue !== 0) {
              const codeHints = { 2: "Access Denied", 3: "Insufficient Privilege", 8: "Unknown Failure", 9: "Path Not Found", 21: "Invalid Parameter" };
              return {
                content: [{ type: "text", text: JSON.stringify({ ...parsed, ok: false, error: codeHints[parsed.returnValue] || `Win32_Process.Create failed (returnValue=${parsed.returnValue})` }) }],
                isError: true
              };
            }
            return { content: [{ type: "text", text: rawText }] };
          } finally {
            inv.cleanup();
          }
        }
        if (action === "stop_pid") {
          if (!pid || pid <= 0) return { content: [{ type: "text", text: "Valid positive pid is required for stop_pid" }], isError: true };
          if (pid === process.pid || pid === process.ppid) {
            return { content: [{ type: "text", text: `Refusing to terminate hub server/daemon PID (${pid}).` }], isError: true };
          }
          const killed = await killProcessTree(pid);
          if (!killed) {
            return { content: [{ type: "text", text: JSON.stringify({ stoppedPid: pid, ok: false, error: `Failed to terminate process tree for PID ${pid} (not found or access denied).` }) }], isError: true };
          }
          return { content: [{ type: "text", text: JSON.stringify({ stoppedPid: pid, ok: true, treeKilled: true }) }] };
        }
        if (action === "safe_cleanup") {
          const cleanupScript = config.safeCleanupScript;
          if (!cleanupScript) {
            return { content: [{ type: "text", text: "safeCleanupScript is not configured in config.json." }], isError: true };
          }
          if (!fs.existsSync(cleanupScript)) {
            return { content: [{ type: "text", text: `Safe cleanup script not found: ${cleanupScript}` }], isError: true };
          }
          const { stdout, stderr } = await execFileAsync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", cleanupScript], { timeout: 20000 });
          return { content: [{ type: "text", text: (stdout || stderr || "safe_cleanup completed").trim() }] };
        }
        return { content: [{ type: "text", text: `Unsupported action: ${action}` }], isError: true };
      } catch (err) {
        return { content: [{ type: "text", text: `[manage_process error] ${err?.stderr || err?.message || err}` }], isError: true };
      }
    }
  );

  // 30. Local Vision Inspect via free-tier Gemini Flash API (bypasses MCP image stripping & handles stylized game UI)
  server.tool(
    "vision_inspect",
    "Inspect a local image file (imagePath) OR a live window/desktop screenshot locally using free-tier Gemini Flash Vision API, returning pure-text analysis and real window pixel coordinates (pixelCoords, converted from 0~1000 normalized model coordinates). Bypasses MCP clients that strip image blocks and recognizes stylized game fonts/icons that WinRT OCR misses. Set click=true to auto-click the converted pixelCoords.",
    {
      prompt: z.string().describe("What to inspect or which button/icon to locate, e.g. 'Find the center coordinates of the 日常 button'"),
      imagePath: z.string().optional().describe("Optional absolute path to a local PNG/JPG to inspect (omit to capture live window or desktop)"),
      pid: z.number().int().optional().describe("Target window PID for live capture (pair with window_id; omit both to capture full desktop)"),
      window_id: z.number().int().optional().describe("Target window HWND for live capture"),
      model: z.string().optional().default("gemini-3.5-flash-lite"),
      maxDimension: z.number().int().min(256).max(2048).optional().default(1280),
      crop: z.object({
        x: z.number().min(0),
        y: z.number().min(0),
        width: z.number().min(1),
        height: z.number().min(1)
      }).optional().describe("Optional pixel crop region {x, y, width, height} before inspecting; returned pixelCoords are auto-offset back to full-image space"),
      click: z.boolean().optional().default(false).describe("If true (live capture only) and the answer contains {\"x\":0..1000,\"y\":0..1000}, convert to real pixelCoords and click immediately"),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async ({ prompt, imagePath, pid, window_id, model, maxDimension, crop, click, delivery_mode }) => {
      audit("vision_inspect", { imagePath, pid, window_id, model, crop, click, prompt: prompt.slice(0, 120) });
      let tmpPng = null;
      try {
        const targetImg = imagePath ? resolvePathSafe(imagePath) : (tmpPng = await captureToTempPng({ pid, window_id }));
        const res = await visionInspectGemini({
          imagePath: targetImg,
          prompt,
          tmpDir: TMP_CAPTURES_DIR,
          model,
          maxDimension,
          crop: crop || null,
          apiKey: config.visionGeminiApiKey || process.env.VISION_GEMINI_API_KEY || config.geminiApiKey || process.env.GEMINI_API_KEY,
          fallbackUrl: config.visionFallbackUrl || "",
          fallbackModels: config.visionFallbackModels
        });
        const coordRegex = /\{\s*"x"\s*:\s*(-?\d+(?:\.\d+)?)\s*,\s*"y"\s*:\s*(-?\d+(?:\.\d+)?)\s*\}/g;
        const allMatches = [...res.answer.matchAll(coordRegex)];
        let pixelCoords = null;
        let allPixelCoords;
        if (allMatches.length > 0 && res.originalSize?.width && res.originalSize?.height) {
          const w = Math.max(1, Number(res.originalSize.width));
          const h = Math.max(1, Number(res.originalSize.height));
          const ox = res.cropApplied ? Number(res.cropApplied.x) : 0;
          const oy = res.cropApplied ? Number(res.cropApplied.y) : 0;
          const toPixel = (nx, ny) => ({
            x: ox + Math.max(0, Math.min(w - 1, Math.round((Number(nx) * w) / 1000))),
            y: oy + Math.max(0, Math.min(h - 1, Math.round((Number(ny) * h) / 1000)))
          });
          const converted = allMatches.map((m) => ({
            normalized: { x: Number(m[1]), y: Number(m[2]) },
            ...toPixel(m[1], m[2])
          }));
          pixelCoords = { x: converted[0].x, y: converted[0].y };
          if (converted.length > 1) {
            allPixelCoords = converted;
          }
        }
        let clicked = null;
        if (click && !imagePath && pixelCoords) {
          const clickRes = await clickWithFallback({ pid, window_id, x: pixelCoords.x, y: pixelCoords.y, delivery_mode });
          clicked = {
            x: pixelCoords.x,
            y: pixelCoords.y,
            isError: Boolean(clickRes.isError),
            result: clickRes.content?.map((c) => c.text).filter(Boolean).join(" ") || "ok"
          };
        }
        const out = { ...res, pixelCoords, ...(allPixelCoords ? { allPixelCoords } : {}), clicked };
        return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[vision_inspect error] ${err?.message || err}` }], isError: true };
      } finally {
        if (tmpPng) fs.rmSync(tmpPng, { force: true });
      }
    }
  );

  // =========================================================================
  // v2.5.0 Context-Saving & Shared-Memory Tools (4 tools)
  // =========================================================================

  server.tool(
    "code_outline",
    "Extract structural outline (classes, functions, methods, headings, JSON keys with line numbers) from a file without reading the whole file. Saves 80-90% context.",
    {
      filePath: z.string().describe("Absolute file path"),
      maxItems: z.number().int().min(10).max(500).optional().default(200)
    },
    async ({ filePath, maxItems }) => {
      const resolved = resolvePathSafe(filePath);
      audit("code_outline", { resolved, maxItems });
      try {
        const res = codeOutlineSafe(resolved, { maxItems, maxChars: 12000 });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[code_outline error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "batch_read",
    "Read multiple files or specific line ranges in a single MCP round-trip (up to 10 items, default 16000 chars total with max-min fair per-item quota so early large files never starve later entries).",
    {
      items: z.array(z.object({
        filePath: z.string().describe("Absolute file path"),
        startLine: z.number().int().min(1).optional().default(1),
        endLine: z.number().int().min(1).optional()
      })).min(1).max(10).describe("List of files/ranges to read"),
      maxTotalChars: z.number().int().min(1000).max(32000).optional().default(16000)
    },
    async ({ items, maxTotalChars }) => {
      audit("batch_read", { count: items.length, maxTotalChars });
      try {
        const res = batchReadSafe(items, resolvePathSafe, { maxTotalChars });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[batch_read error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "batch_edit",
    "Apply multiple exact substring replacements across one or more files atomically (validates all edits in memory first; preserves CRLF/LF & UTF-8 BOM). Optional verify command runs immediately after edits succeed.",
    {
      edits: z.array(z.object({
        filePath: z.string().describe("Absolute file path"),
        target: z.string().describe("Exact text block to replace"),
        replacement: z.string().describe("Replacement text"),
        replaceAll: z.boolean().optional().default(false)
      })).min(1).max(20).describe("Ordered list of edits to apply atomically"),
      dryRun: z.boolean().optional().default(false).describe("Preview validation without writing files"),
      verify: z.object({
        command: z.string().describe("PowerShell verification command to run after edits (e.g. 'npm test' or 'node --check server.mjs')"),
        cwd: z.string().optional().describe("Working directory for verify command"),
        timeoutSec: z.number().int().min(5).max(55).optional().default(30)
      }).optional().describe("Optional post-edit verification command (runs only when dryRun=false)")
    },
    async ({ edits, dryRun, verify }) => {
      audit("batch_edit", { count: edits.length, dryRun, hasVerify: Boolean(verify) });
      try {
        const res = batchEditSafe(edits, resolvePathSafe, { dryRun });
        if (!dryRun && verify?.command) {
          const vCwd = verify.cwd ? resolvePathSafe(verify.cwd) : path.dirname(resolvePathSafe(edits[0].filePath));
          const checkRes = await runChecksSafe(
            [{ name: "verify", command: verify.command, cwd: vCwd, timeoutSec: verify.timeoutSec || 30 }],
            resolvePathSafe,
            { timeoutSec: verify.timeoutSec || 30 }
          );
          res.verify = checkRes.results[0];
        }
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[batch_edit error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "local_memory",
    "Share project memory with local Antigravity MEMORY.md (read, search, or guarded append <=10 lines; never overwrites; overflows safely to MEMORY.gemini.md when main file reaches 100 lines).",
    {
      action: z.enum(["read", "search", "append"]).default("read"),
      query: z.string().optional().describe("Keyword for action='search'"),
      entry: z.string().optional().describe("Concise note (<=10 lines) for action='append'")
    },
    async ({ action, query, entry }) => {
      audit("local_memory", { action, query: query?.slice(0, 80), entryLen: entry?.length || 0 });
      try {
        const homeDir = process.env.USERPROFILE || process.env.HOME || "";
        const defaultMemDir = path.join(homeDir, ".gemini", "config", "plugins", "agy-memory", "memory");
        const memoryPath = config.memoryFilePath || path.join(defaultMemDir, "MEMORY.md");
        const sidecarPath = path.join(path.dirname(memoryPath), "MEMORY.gemini.md");
        const res = localMemorySafe({ action, query, entry, memoryPath, sidecarPath, maxMainLines: 100 });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[local_memory error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // =========================================================================
  // v2.6.0 Parity Pack: Browser Dual-Stack, wait_task, fs_manage, git_action,
  // project_diagnostics, desktop_window_control, batch_outline (8 tools)
  // =========================================================================

  // 36. CUA-Driver Browser Automation (human-like browser control via cua-driver 0.73.1+ / 0.71.1+)
  server.tool(
    "browser_cua",
    "Control local browsers via cua-driver (prepare, get_state, navigate, click, type, select, dialog, download). Call desktop_list_windows first to get pid and window_id, then call action='prepare' with {pid, window_id, strategy:{kind:'existing_profile'}} before action='get_state'. For get_state, pass either {pid, window_id, include_screenshot:false} (attached mode) or {target_id, tab_id, include_screenshot:false} (snapshot mode); cua-driver 0.73+ also supports screenshot compression, screenshot-only mode, and screenshot_clip crop.",
    {
      action: z.enum([
        "prepare",
        "get_state",
        "navigate",
        "click",
        "type",
        "select",
        "dialog",
        "download"
      ]).describe("cua-driver browser action"),
      args: z.record(z.any()).optional().default({}).describe("Action arguments passed directly to cua-driver. Required: {pid, window_id, strategy:{kind:'existing_profile'}} for prepare; either {pid, window_id, include_screenshot:false} or {target_id, tab_id, include_screenshot:false} for get_state; {target_id, tab_id, url} for navigate.")
    },
    async ({ action, args }) => {
      const toolMap = {
        prepare: "browser_prepare",
        get_state: "get_browser_state",
        navigate: "browser_navigate",
        click: "browser_click",
        type: "browser_type",
        select: "browser_select",
        dialog: "browser_dialog",
        download: "browser_download"
      };
      const cuaTool = toolMap[action];
      audit("browser_cua", { action, cuaTool });
      return await callCuaTool(cuaTool, args || {}, 60000);
    }
  );

  // 37. Chrome DevTools MCP Bridge (DOM snapshot, JS eval, Console logs, Network requests; auto-attaches to 9222 / browserUrl / autoConnect)
  server.tool(
    "browser_devtools",
    "Deep Chrome DevTools inspection & automation via chrome-devtools-mcp (auto-attaches to a running Chrome debug port like http://127.0.0.1:9222 when available, or falls back to launching Chrome). Set reconnect=true (optionally with browserUrl) to re-attach after starting a debuggable Chrome instance.",
    {
      action: z.enum([
        "list_pages",
        "new_page",
        "select_page",
        "close_page",
        "navigate_page",
        "take_snapshot",
        "take_screenshot",
        "click",
        "fill",
        "fill_form",
        "type_text",
        "press_key",
        "evaluate_script",
        "list_console_messages",
        "get_console_message",
        "list_network_requests",
        "get_network_request",
        "wait_for",
        "handle_dialog",
        "emulate",
        "resize_page",
        "get_css_styles"
      ]).describe("chrome-devtools-mcp tool name"),
      args: z.record(z.any()).optional().default({}).describe("Tool arguments (e.g. {pageId} for take_snapshot/list_console_messages/list_network_requests, {pageId, function:'() => document.title'} for evaluate_script)"),
      reconnect: z.boolean().optional().default(false).describe("If true, reset and re-probe/re-attach the DevTools bridge before running action"),
      browserUrl: z.string().optional().describe("Optional Chrome remote debugging URL override when reconnect=true (e.g. 'http://127.0.0.1:9222' or 'auto')")
    },
    async ({ action, args, reconnect, browserUrl }) => {
      audit("browser_devtools", { action, reconnect, ...(browserUrl ? { browserUrl } : {}) });
      if (reconnect || browserUrl) {
        try {
          await reconnectDevtoolsBridge(browserUrl ? { browserUrl } : {});
        } catch (err) {
          return {
            content: [{ type: "text", text: `[browser_devtools reconnect error] ${err?.message || err}` }],
            isError: true
          };
        }
      }
      return await callDevtoolsTool(action, args || {}, 60000);
    }
  );

  // 38. Blocking wait for single or multiple async tasks (supports incremental offsets, sendInput, and taskIds[] any/all)
  server.tool(
    "wait_task",
    "Wait up to maxWaitSec (default 45s) for one async task (taskId) OR multiple async tasks (taskIds[], waitMode='any'|'all') to finish. Supports optional sendInput (single-task stdin) and incremental stdoutOffset/stderrOffset.",
    {
      taskId: z.string().optional().describe("Single Task ID returned by dispatch_* / run_shell(asyncMode=true) / run_script(asyncMode=true) / cocos_build"),
      taskIds: z.array(z.string()).min(1).max(10).optional().describe("Multiple Task IDs to wait on in a single call"),
      waitMode: z.enum(["any", "all"]).optional().default("any").describe("For taskIds[]: 'any' returns as soon as any task completes; 'all' waits until all tasks finish or maxWaitSec elapses"),
      maxWaitSec: z.number().int().min(1).max(55).optional().default(45).describe("Max seconds to wait before returning progress"),
      pollMs: z.number().int().min(200).max(5000).optional().default(1000),
      raw: z.boolean().optional().default(false),
      stdoutOffset: z.number().int().min(0).optional().default(0),
      stderrOffset: z.number().int().min(0).optional().default(0),
      sendInput: z.string().optional().describe("Optional text to write to a single running task's stdin before waiting (include \\n if needed)")
    },
    async ({ taskId, taskIds, waitMode, maxWaitSec, pollMs, raw, stdoutOffset, stderrOffset, sendInput }) => {
      const hasMulti = Array.isArray(taskIds) && taskIds.length > 0;
      if (!taskId && !hasMulti) {
        return { content: [{ type: "text", text: "Either taskId or taskIds[] is required." }], isError: true };
      }

      const started = Date.now();
      const deadline = started + maxWaitSec * 1000;

      // Multi-task batch wait path
      if (hasMulti) {
        const mergedIds = [...new Set([...(taskId ? [taskId] : []), ...taskIds])];
        audit("wait_task", { taskIds: mergedIds, waitMode, maxWaitSec });

        const readAll = () => mergedIds.map((id) => ({ id, task: loadTask(id) }));
        let snapshots = readAll();
        const isDone = (list) => {
          const existing = list.filter((x) => x.task);
          if (existing.length === 0) return true;
          if (waitMode === "all") return existing.every((x) => x.task.status !== "running");
          return existing.some((x) => x.task.status !== "running");
        };

        while (!isDone(snapshots) && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, Math.min(pollMs, Math.max(50, deadline - Date.now()))));
          snapshots = readAll();
        }

        const perOutChars = Math.max(1200, Math.floor(8000 / mergedIds.length));
        const perErrChars = Math.max(600, Math.floor(3500 / mergedIds.length));
        const completedIds = [];
        const runningIds = [];
        const missingIds = [];
        const taskSummaries = [];

        for (const { id, task } of snapshots) {
          if (!task) {
            missingIds.push(id);
            taskSummaries.push({ id, found: false, status: "not_found" });
            continue;
          }
          if (task.status === "running") runningIds.push(id);
          else completedIds.push(id);

          const outRaw = task.stdoutTail || "(no stdout yet)";
          const errRaw = task.stderrTail || "";
          const outCompact = raw ? { compacted: false, text: outRaw } : compactLogSafe(outRaw, { maxChars: perOutChars });
          const errCompact = raw ? { compacted: false, text: errRaw } : compactLogSafe(errRaw, { maxChars: perErrChars });
          taskSummaries.push({
            id: task.id,
            status: task.status,
            exitCode: task.exitCode,
            cwd: task.cwd,
            startedAt: task.startedAt,
            finishedAt: task.finishedAt,
            nextStdoutOffset: task.stdoutTotalChars ?? (task.stdoutTail || "").length,
            nextStderrOffset: task.stderrTotalChars ?? (task.stderrTail || "").length,
            compacted: Boolean(outCompact.compacted || errCompact.compacted),
            output: outCompact.text,
            errors: errCompact.text
          });
        }

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              waitMode,
              waitedSec: Math.round((Date.now() - started) / 1000),
              allFinished: runningIds.length === 0,
              completedIds,
              runningIds,
              ...(missingIds.length ? { missingIds } : {}),
              tasks: taskSummaries
            }, null, 2)
          }]
        };
      }

      // Single-task backward-compatible wait path
      audit("wait_task", { taskId, maxWaitSec, hasInput: Boolean(sendInput) });
      let task = loadTask(taskId);
      if (!task) {
        return { content: [{ type: "text", text: `Task not found: ${taskId}` }], isError: true };
      }
      let inputSent = false;
      if (typeof sendInput === "string" && sendInput.length > 0) {
        const child = taskProcesses.get(taskId);
        if (child && child.stdin && !child.stdin.destroyed && child.stdin.writable) {
          try {
            child.stdin.write(sendInput);
            inputSent = true;
          } catch {}
        }
      }
      while (task && task.status === "running" && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, Math.min(pollMs, Math.max(50, deadline - Date.now()))));
        task = loadTask(taskId);
      }
      const outSlice = sliceIncremental(task.stdoutTail, task.stdoutTotalChars, stdoutOffset);
      const errSlice = sliceIncremental(task.stderrTail, task.stderrTotalChars, stderrOffset);
      const outRaw = outSlice.text || (stdoutOffset > 0 ? "" : "(no stdout yet)");
      const errRaw = errSlice.text || "";
      const outCompact = raw || stdoutOffset > 0 ? { compacted: false, text: outRaw } : compactLogSafe(outRaw, { maxChars: 6000 });
      const errCompact = raw || stderrOffset > 0 ? { compacted: false, text: errRaw } : compactLogSafe(errRaw, { maxChars: 3000 });

      let gitChanges = null;
      if (task.status !== "running" && task.cwd && fs.existsSync(path.join(task.cwd, ".git"))) {
        try {
          const { stdout } = await execFileAsync("git", ["-C", task.cwd, "status", "--short"], { timeout: 5000 });
          const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
          gitChanges = lines.length ? lines.slice(0, 20) : [];
        } catch {}
      }

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            id: task.id,
            status: task.status,
            waitedSec: Math.round((Date.now() - started) / 1000),
            ...(typeof sendInput === "string" ? { inputSent } : {}),
            cwd: task.cwd,
            startedAt: task.startedAt,
            finishedAt: task.finishedAt,
            exitCode: task.exitCode,
            nextStdoutOffset: outSlice.nextOffset,
            nextStderrOffset: errSlice.nextOffset,
            compacted: Boolean(outCompact.compacted || errCompact.compacted),
            output: outCompact.text,
            errors: errCompact.text,
            ...(gitChanges !== null ? { gitChanges } : {})
          }, null, 2)
        }]
      };
    }
  );

  // 39. Safe filesystem management (move / copy / delete with trash backup / mkdir)
  server.tool(
    "fs_manage",
    "Safely move, copy, delete (backed up to hub trash directory by default), or mkdir files and directories without shell escaping issues.",
    {
      action: z.enum(["move", "copy", "delete", "mkdir"]),
      sourcePath: z.string().describe("Absolute source path (or directory path for mkdir)"),
      destPath: z.string().optional().describe("Absolute destination path (required for move/copy)"),
      overwrite: z.boolean().optional().default(false),
      backupOnDelete: z.boolean().optional().default(true).describe("When action='delete', move to hub trash directory instead of permanent unlink")
    },
    async ({ action, sourcePath, destPath, overwrite, backupOnDelete }) => {
      audit("fs_manage", { action, sourcePath, destPath, overwrite, backupOnDelete });
      try {
        const res = fsManageSafe({
          action,
          sourcePath,
          destPath,
          overwrite,
          backupOnDelete,
          trashDir: TRASH_DIR,
          resolvePathSafe
        });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[fs_manage error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 40. Structured Git write operations (add / commit / push / pull / stash / checkout / branch)
  server.tool(
    "git_action",
    "Run structured Git write operations (add, commit, push, pull, stash, checkout, branch) safely via execFile without PowerShell quoting or encoding issues.",
    {
      repoDir: z.string().describe("Absolute path to git repository"),
      action: z.enum(["add", "commit", "push", "pull", "stash", "checkout", "branch"]),
      paths: z.array(z.string()).optional().describe("File paths for action='add' (defaults to ['-A'])"),
      message: z.string().optional().describe("Commit or stash message"),
      remote: z.string().optional().default("origin"),
      branchName: z.string().optional().describe("Target branch name for push/pull/checkout/branch"),
      extraArgs: z.array(z.string()).optional().default([])
    },
    async ({ repoDir, action, paths, message, remote, branchName, extraArgs }) => {
      const resolved = resolvePathSafe(repoDir);
      audit("git_action", { resolved, action, branchName });
      const ACTION_SAFE_FLAGS = {
        add: new Set(["-u", "-A"]),
        commit: new Set(["--no-verify", "--amend", "--allow-empty", "-a"]),
        push: new Set(["-u", "--set-upstream", "--force-with-lease", "--tags", "--no-verify"]),
        pull: new Set(["--rebase", "--autostash", "--tags"]),
        stash: new Set(["-u", "pop", "list", "apply", "drop"]),
        checkout: new Set(["-b"]),
        branch: new Set(["-a", "-d", "-D"])
      };
      const allowedForAction = ACTION_SAFE_FLAGS[action] || new Set();
      for (const flag of extraArgs || []) {
        if (!allowedForAction.has(flag)) {
          return { content: [{ type: "text", text: `Disallowed git extraArg for action='${action}': ${flag}` }], isError: true };
        }
      }
      if (remote && remote.startsWith("-")) {
        return { content: [{ type: "text", text: `Invalid remote name: ${remote}` }], isError: true };
      }
      if (branchName && branchName.startsWith("-")) {
        return { content: [{ type: "text", text: `Invalid branchName: ${branchName}` }], isError: true };
      }
      const validateRepoPaths = (list) => {
        const normRepo = resolved.toLowerCase();
        const normRepoPrefix = normRepo.endsWith(path.sep) ? normRepo : normRepo + path.sep;
        for (const p of list) {
          if (p.startsWith("-")) return `Invalid path: ${p}`;
          const absP = path.resolve(resolved, p).toLowerCase();
          if (absP !== normRepo && !absP.startsWith(normRepoPrefix)) return `Path escapes repoDir: ${p}`;
        }
        return null;
      };
      const gitArgs = ["-C", resolved];
      if (action === "add") {
        if (paths && paths.length) {
          const pathErr = validateRepoPaths(paths);
          if (pathErr) return { content: [{ type: "text", text: `git add error: ${pathErr}` }], isError: true };
          gitArgs.push("add", "--", ...paths);
        } else {
          gitArgs.push("add", "-A");
        }
      } else if (action === "commit") {
        if (!message) return { content: [{ type: "text", text: "message is required for git_action commit" }], isError: true };
        gitArgs.push("commit", "-m", message, ...extraArgs);
      } else if (action === "push") {
        gitArgs.push("push", ...extraArgs, "--", remote, ...(branchName ? [branchName] : []));
      } else if (action === "pull") {
        gitArgs.push("pull", ...extraArgs, "--", remote, ...(branchName ? [branchName] : []));
      } else if (action === "stash") {
        const subCmds = (extraArgs || []).filter((f) => ["pop", "list", "apply", "drop"].includes(f));
        if (subCmds.length > 1) {
          return { content: [{ type: "text", text: `Conflicting stash subcommands: ${subCmds.join(", ")}` }], isError: true };
        }
        if (subCmds.length === 1) {
          if (message) {
            return { content: [{ type: "text", text: `Cannot combine message with git stash '${subCmds[0]}'. Omit message or use stash push.` }], isError: true };
          }
          gitArgs.push("stash", subCmds[0]);
        } else {
          gitArgs.push("stash", "push", ...(extraArgs || []), ...(message ? ["-m", message] : []));
          if (paths && paths.length) {
            const pathErr = validateRepoPaths(paths);
            if (pathErr) return { content: [{ type: "text", text: `git stash error: ${pathErr}` }], isError: true };
            gitArgs.push("--", ...paths);
          }
        }
      } else if (action === "checkout") {
        if (!branchName) return { content: [{ type: "text", text: "branchName is required for git_action checkout" }], isError: true };
        gitArgs.push("checkout", ...extraArgs, branchName);
      } else if (action === "branch") {
        gitArgs.push("branch", ...extraArgs, ...(branchName ? [branchName] : []));
      }
      try {
        const { stdout, stderr } = await execFileAsync("git", gitArgs, {
          cwd: resolved,
          timeout: 45000,
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }
        });
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ ok: true, action, stdout: (stdout || "").trim(), stderr: (stderr || "").trim() }, null, 2)
          }]
        };
      } catch (err) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ ok: false, action, error: err?.message, stdout: (err.stdout || "").trim(), stderr: (err.stderr || "").trim() }, null, 2)
          }],
          isError: true
        };
      }
    }
  );

  // 41. Project diagnostics (tsc --noEmit / eslint / node --check)
  server.tool(
    "project_diagnostics",
    "Run static diagnostics on a project directory (auto-detects tsconfig.json -> tsc --noEmit, eslint, or node --check on JS/MJS files) and return structured error lines.",
    {
      projectDir: z.string().describe("Absolute path to project root"),
      kind: z.enum(["auto", "tsc", "eslint", "node_syntax"]).optional().default("auto"),
      timeoutSec: z.number().int().min(5).max(55).optional().default(45)
    },
    async ({ projectDir, kind, timeoutSec }) => {
      const resolved = resolvePathSafe(projectDir);
      audit("project_diagnostics", { resolved, kind });
      try {
        const res = await runProjectDiagnostics({ projectDir: resolved, kind, timeoutMs: timeoutSec * 1000 });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[project_diagnostics error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 42. Extended CUA-Driver Desktop & Visual Control
  server.tool(
    "desktop_window_control",
    "Extended cua-driver desktop/visual control: set_window_frame (resize/move window), launch_app, kill_app, invoke_menu (native menu bar), set_value (UIA value), parse_visual_regions (visual region detector), start_recording, stop_recording, replay_trajectory.",
    {
      action: z.enum([
        "set_window_frame",
        "launch_app",
        "kill_app",
        "invoke_menu",
        "set_value",
        "parse_visual_regions",
        "start_recording",
        "stop_recording",
        "replay_trajectory"
      ]),
      args: z.record(z.any()).optional().default({}).describe("Arguments passed directly to cua-driver (e.g. launch_app: {path} or {name}; set_window_frame: {pid, window_id, x, y, width, height}; kill_app: {pid})")
    },
    async ({ action, args }) => {
      audit("desktop_window_control", { action });
      return await callCuaTool(action, args || {}, 60000);
    }
  );

  // 43. Batch structural outline across up to 40 files (Antigravity quick_outline parity)
  server.tool(
    "batch_outline",
    "Extract structural code outlines across up to 40 files in one MCP round-trip (capped at maxTotalChars to keep context lean).",
    {
      filePaths: z.array(z.string()).min(1).max(40).describe("List of absolute file paths"),
      maxItemsPerFile: z.number().int().min(5).max(200).optional().default(60),
      maxTotalChars: z.number().int().min(1000).max(24000).optional().default(16000)
    },
    async ({ filePaths, maxItemsPerFile, maxTotalChars }) => {
      audit("batch_outline", { count: filePaths.length, maxTotalChars });
      try {
        const res = batchOutlineSafe(filePaths, resolvePathSafe, { maxItemsPerFile, maxTotalChars });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[batch_outline error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // =========================================================================
  // v2.7.0 Efficiency Pack: batch_search, run_checks, project_bootstrap
  // =========================================================================

  // 44. Batch read-only search (pack up to 10 grep / find / git queries in one round-trip)
  server.tool(
    "batch_search",
    "Run up to 10 read-only queries (grep, find, git status/diff_stat/log) in a single MCP round-trip, capped at maxTotalChars.",
    {
      queries: z.array(z.object({
        kind: z.enum(["grep", "find", "git"]),
        rootDir: z.string().describe("Absolute root directory"),
        query: z.string().optional().describe("Pattern for kind='grep'"),
        pattern: z.string().optional().describe("Wildcard for kind='find'"),
        fileGlob: z.string().optional(),
        isRegex: z.boolean().optional(),
        caseSensitive: z.boolean().optional(),
        contextLines: z.number().int().min(0).max(5).optional(),
        filesOnly: z.boolean().optional(),
        mode: z.enum(["status", "diff_stat", "log"]).optional().describe("Mode for kind='git'"),
        maxResults: z.number().int().min(1).max(100).optional()
      })).min(1).max(10),
      maxTotalChars: z.number().int().min(1000).max(24000).optional().default(16000)
    },
    async ({ queries, maxTotalChars }) => {
      audit("batch_search", { count: queries.length, maxTotalChars });
      try {
        const res = await batchSearchSafe(queries, resolvePathSafe, { maxTotalChars });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[batch_search error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 45. Parallel verification checks (run up to 6 commands concurrently with compact summaries)
  server.tool(
    "run_checks",
    "Run up to 6 verification commands concurrently (UTF-8 PowerShell) and return a compact pass/fail summary.",
    {
      checks: z.array(z.object({
        name: z.string().optional(),
        command: z.string().describe("PowerShell command to execute"),
        cwd: z.string().optional().default(DEFAULT_CWD),
        timeoutSec: z.number().int().min(5).max(55).optional()
      })).min(1).max(6),
      timeoutSec: z.number().int().min(5).max(55).optional().default(45)
    },
    async ({ checks, timeoutSec }) => {
      audit("run_checks", { count: checks.length });
      try {
        const res = await runChecksSafe(checks, resolvePathSafe, { timeoutSec, defaultCwd: DEFAULT_CWD });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[run_checks error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  // 46. One-shot project context bootstrap (dir + git + package.json + docs + MEMORY hits)
  server.tool(
    "project_bootstrap",
    "One-shot project context snapshot: top-level files, git status/recent commits, package.json scripts, AGENTS.md/README.md excerpts, and matching MEMORY.md notes.",
    {
      projectDir: z.string().describe("Absolute path to project directory"),
      maxChars: z.number().int().min(2000).max(24000).optional().default(14000)
    },
    async ({ projectDir, maxChars }) => {
      const resolved = resolvePathSafe(projectDir);
      audit("project_bootstrap", { resolved });
      try {
        const homeDir = process.env.USERPROFILE || process.env.HOME || "";
        const defaultMemDir = path.join(homeDir, ".gemini", "config", "plugins", "agy-memory", "memory");
        const memoryPath = config.memoryFilePath || path.join(defaultMemDir, "MEMORY.md");
        const sidecarPath = path.join(path.dirname(memoryPath), "MEMORY.gemini.md");
        const res = await projectBootstrapSafe(resolved, { memoryPath, sidecarPath, maxChars });
        if (updateState.updateAvailable) {
          res.updateNotice = `New Gemini Local Master Hub v${updateState.latest} is available (current v${HUB_VERSION}). Update via 'git pull' or ${updateState.releaseUrl}`;
        }
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[project_bootstrap error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  return server;
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

const AUTH_FAIL_WINDOW_MS = 60_000;
const AUTH_FAIL_MAX = 30;
const AUTH_FAIL_GLOBAL_MAX = 120;
const AUTH_FAIL_MAX_KEYS = 500;
const authFailMap = new Map();
let globalAuthFail = { count: 0, windowStart: 0 };

function getClientIp(req) {
  const remote = req.socket?.remoteAddress || "unknown";
  const isLoopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
  if (isLoopback && config.trustProxyHeaders !== false) {
    // Only trust Cloudflare Tunnel's cf-connecting-ip from loopback; ignore spoofable bare x-forwarded-for
    const cfIp = req.headers["cf-connecting-ip"];
    if (typeof cfIp === "string" && cfIp.trim()) return `cf:${cfIp.trim().slice(0, 64)}`;
  }
  return remote;
}

function isAuthRateLimited(ip) {
  const now = Date.now();
  const rec = authFailMap.get(ip);
  if (!rec) return false;
  if (now - rec.windowStart > AUTH_FAIL_WINDOW_MS) {
    authFailMap.delete(ip);
    return false;
  }
  return rec.count > AUTH_FAIL_MAX;
}

function recordAuthFailure(ip) {
  const now = Date.now();
  if (now - globalAuthFail.windowStart > AUTH_FAIL_WINDOW_MS) {
    globalAuthFail = { count: 1, windowStart: now };
  } else {
    globalAuthFail.count += 1;
  }
  if (authFailMap.size >= AUTH_FAIL_MAX_KEYS && !authFailMap.has(ip)) {
    for (const [k, rec] of authFailMap) {
      if (now - rec.windowStart > AUTH_FAIL_WINDOW_MS) authFailMap.delete(k);
    }
    if (authFailMap.size >= AUTH_FAIL_MAX_KEYS) {
      const oldestKey = authFailMap.keys().next().value;
      if (oldestKey !== undefined) authFailMap.delete(oldestKey);
    }
  }
  let rec = authFailMap.get(ip);
  if (!rec || now - rec.windowStart > AUTH_FAIL_WINDOW_MS) {
    rec = { count: 1, windowStart: now };
  } else {
    rec.count += 1;
  }
  authFailMap.set(ip, rec);
  return rec.count > AUTH_FAIL_MAX || globalAuthFail.count > AUTH_FAIL_GLOBAL_MAX;
}

function isAuthorized(req, pathname) {
  if (!timingSafeEqualStr(pathname, config.secretPath)) return false;
  if (config.requireBearerHeader) {
    const auth = req.headers["authorization"] || "";
    if (!timingSafeEqualStr(auth, `Bearer ${config.bearerToken}`)) return false;
  }
  return true;
}

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);

  if (url.pathname === "/health" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      service: "gemini-local-master-hub",
      version: HUB_VERSION
    }));
    return;
  }

  const clientIp = getClientIp(req);
  if (isAuthRateLimited(clientIp)) {
    res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "60" });
    res.end(JSON.stringify({ error: "Too Many Requests" }));
    return;
  }

  if (!isAuthorized(req, url.pathname)) {
    const limited = recordAuthFailure(clientIp);
    res.writeHead(
      limited ? 429 : 403,
      limited ? { "Content-Type": "application/json", "Retry-After": "60" } : { "Content-Type": "application/json" }
    );
    res.end(JSON.stringify({ error: limited ? "Too Many Requests" : "Forbidden" }));
    return;
  }

  if (req.method === "POST") {
    const MAX_BODY_BYTES = 10 * 1024 * 1024;
    const chunks = [];
    let totalBytes = 0;
    try {
      for await (const chunk of req) {
        totalBytes += chunk.length;
        if (totalBytes > MAX_BODY_BYTES) {
          res.writeHead(413, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Payload Too Large (max 10MB)" }));
          return;
        }
        chunks.push(chunk);
      }
    } catch {
      if (!res.headersSent) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Request stream error" }));
      }
      return;
    }

    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON" }));
      return;
    }

    const server = createMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      audit("http_error", err?.message || String(err));
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Internal MCP transport error" }));
      }
    }
    return;
  }

  res.writeHead(405, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Method Not Allowed (stateless Streamable HTTP MCP)" }));
});

httpServer.keepAliveTimeout = 65_000;
httpServer.headersTimeout = 66_000;
httpServer.requestTimeout = 120_000;

function maskSecretPath(p) {
  if (!p || p.length <= 10) return "/***";
  return `${p.slice(0, 9)}****`;
}

httpServer.on("error", (err) => {
  console.error(`[gemini-local-master-hub] HTTP server error (${err?.code || "UNKNOWN"}): ${err?.message || err}`);
  try { audit("http_server_error", { code: err?.code, message: err?.message }); } catch {}
  process.exit(1);
});

let fatalExiting = false;
process.on("uncaughtException", (err) => {
  console.error("[gemini-local-master-hub] Uncaught exception:", err?.stack || err);
  try { audit("uncaught_exception", err?.message || String(err)); } catch {}
  if (fatalExiting) return;
  fatalExiting = true;
  try { closeCuaBridge(); } catch {}
  try { closeDevtoolsBridge(); } catch {}
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  const msg = reason instanceof Error ? (reason.stack || reason.message) : String(reason);
  console.error("[gemini-local-master-hub] Unhandled rejection:", msg);
  try { audit("unhandled_rejection", msg.slice(0, 500)); } catch {}
});

if (IS_STDIO_MODE) {
  const stdioServer = createMcpServer();
  const stdioTransport = new StdioServerTransport();
  stdioServer.connect(stdioTransport).then(() => {
    console.error(`[gemini-local-master-hub] Running in stdio MCP mode (v${HUB_VERSION})`);
  }).catch((err) => {
    console.error("[gemini-local-master-hub] Failed to start stdio MCP transport:", err?.stack || err);
    process.exit(1);
  });
} else {
  httpServer.listen(config.port || 28790, config.host || "127.0.0.1", () => {
    console.log(`[gemini-local-master-hub] Listening on http://${config.host || "127.0.0.1"}:${config.port || 28790}${maskSecretPath(config.secretPath)}`);
    console.log(`[gemini-local-master-hub] Health check: http://${config.host || "127.0.0.1"}:${config.port || 28790}/health`);
  });
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    closeCuaBridge();
    closeDevtoolsBridge();
    process.exit(0);
  });
}
