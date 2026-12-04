#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { configureCuaBridge, callCuaTool, getCuaStatus, closeCuaBridge } from "./cua-bridge.mjs";
import { configureDevtoolsBridge, callDevtoolsTool, getDevtoolsStatus, closeDevtoolsBridge } from "./devtools-bridge.mjs";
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
  pruneHubStorage
} from "./local-tools.mjs";

const HUB_VERSION = "1.4.1";
const IS_STDIO_MODE = process.argv.includes("--stdio") || process.env.MCP_TRANSPORT === "stdio";
const GITHUB_REPO = "441777523/gemini-local-master-hub";
const ROOT_DIR = path.resolve(import.meta.dirname);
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
    publicDomain: "",
    tunnelName: "gemini-hub",
    agyPath: path.join(LOCAL_APPDATA, "agy", "bin", "agy.exe"),
    agyStandardModel: "",
    agyHeavyModel: "",
    geminiCliPath: "gemini.cmd",
    cuaDriverPath: path.join(LOCAL_APPDATA, "Programs", "Cua", "cua-driver", "bin", "cua-driver.exe"),
    cocosCreatorPath: "",
    maxOutputChars: 32000
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf8");
  return cfg;
}

const config = loadOrCreateConfig();
configureCuaBridge(config.cuaDriverPath);
configureDevtoolsBridge(config.chromeDevtoolsScript);
const DEFAULT_WORKSPACE = config.defaultWorkspaceDir || (config.allowedRoots?.[0]) || USER_HOME || process.cwd();
const AGY_BIN = config.agyPath || path.join(LOCAL_APPDATA, "agy", "bin", "agy.exe");
const GEMINI_CLI_BIN = config.geminiCliPath || "gemini.cmd";
const ALLOWED_ROOTS = (config.allowedRoots || []).map((p) => path.resolve(p).toLowerCase());

function audit(tool, detail) {
  const line = `[${new Date().toISOString()}] ${tool}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}\n`;
  fs.appendFileSync(AUDIT_LOG, line, "utf8");
}

function resolvePathSafe(targetPath) {
  if (!targetPath || typeof targetPath !== "string") {
    throw new Error("Path is required.");
  }
  const resolved = path.resolve(targetPath);
  if (!config.allowAllPaths) {
    const lower = resolved.toLowerCase();
    const ok = ALLOWED_ROOTS.some((root) => lower === root || lower.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
    if (!ok) {
      throw new Error(`Access denied: "${resolved}" is outside allowedRoots. Add it to hub/config.json or set allowAllPaths: true.`);
    }
  }
  return resolved;
}

const tasks = new Map();
const taskProcesses = new Map();

function isValidTaskId(taskId) {
  return typeof taskId === "string" && /^[a-zA-Z0-9_-]{3,80}$/.test(taskId);
}

function saveTask(task) {
  tasks.set(task.id, task);
  fs.writeFileSync(path.join(TASKS_DIR, `${task.id}.json`), JSON.stringify(task, null, 2), "utf8");
}

function loadTask(taskId) {
  if (!isValidTaskId(taskId)) return null;
  if (tasks.has(taskId)) return tasks.get(taskId);
  const file = path.join(TASKS_DIR, `${taskId}.json`);
  if (fs.existsSync(file)) {
    const t = JSON.parse(fs.readFileSync(file, "utf8"));
    tasks.set(taskId, t);
    return t;
  }
  return null;
}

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

function isPidAlive(pid) {
  if (!pid || typeof pid !== "number" || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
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
        if (t && t.status === "running" && !taskProcesses.has(t.id) && !isPidAlive(t.pid)) {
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
  if (reqOffset <= 0) return { text: str, nextOffset: total, droppedBeforeTail: false };
  if (reqOffset >= total) return { text: "", nextOffset: total, droppedBeforeTail: false };
  if (reqOffset < tailStart) return { text: str, nextOffset: total, droppedBeforeTail: true };
  return { text: str.slice(reqOffset - tailStart), nextOffset: total, droppedBeforeTail: false };
}

function spawnAsyncJob({ prefix, exe, args, cwd, label, shell = false, env }) {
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

  const allowStdin = prefix === "sh";
  const child = spawn(exe, args, {
    cwd,
    shell,
    env: env ? { ...process.env, ...env } : process.env,
    windowsHide: true,
    stdio: [allowStdin ? "pipe" : "ignore", "pipe", "pipe"]
  });
  if (child.stdin) {
    child.stdin.on("error", () => {});
  }

  task.pid = child.pid || null;
  taskProcesses.set(taskId, child);
  saveTask(task);

  const appendTail = (prev, chunkStr) => {
    const next = prev + chunkStr;
    const cap = config.maxOutputChars || 32000;
    return next.length > cap ? next.slice(-cap) : next;
  };

  child.stdout.on("data", (c) => {
    const s = c.toString("utf8");
    task.stdoutTotalChars += s.length;
    task.stdoutTail = appendTail(task.stdoutTail, s);
  });
  child.stderr.on("data", (c) => {
    const s = c.toString("utf8");
    task.stderrTotalChars += s.length;
    task.stderrTail = appendTail(task.stderrTail, s);
  });
  child.on("error", (err) => {
    taskProcesses.delete(taskId);
    if (task.status !== "cancelled") {
      task.status = "failed";
      task.finishedAt = new Date().toISOString();
    }
    const errMsg = `\nSpawn error: ${err.message}`;
    task.stderrTotalChars += errMsg.length;
    task.stderrTail = appendTail(task.stderrTail, errMsg);
    saveTask(task);
  });
  child.on("close", (code) => {
    taskProcesses.delete(taskId);
    task.exitCode = code;
    if (task.status !== "cancelled") {
      task.status = code === 0 ? "done" : "failed";
    }
    task.finishedAt = new Date().toISOString();
    saveTask(task);
  });

  return task;
}

reconcileOrphanedTasks();
pruneHubStorage({ auditLog: AUDIT_LOG, tasksDir: TASKS_DIR, trashDir: TRASH_DIR });
if (!IS_STDIO_MODE) {
  checkForUpdates().catch(() => {});
  setInterval(() => checkForUpdates().catch(() => {}), 24 * 60 * 60 * 1000).unref();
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

function createMcpServer() {
  const server = new McpServer({
    name: "gemini-local-master-hub",
    version: HUB_VERSION
  });

  // 1. Filesystem: list
  server.tool(
    "list_dir",
    "List files and subdirectories in an allowed local directory.",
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
      const entries = fs.readdirSync(resolved, { withFileTypes: true }).slice(0, maxEntries);
      const lines = entries.map((e) => `${e.isDirectory() ? "[DIR] " : "[FILE]"} ${e.name}`);
      return { content: [{ type: "text", text: `Directory: ${resolved} (${lines.length} shown)\n\n${lines.join("\n")}` }] };
    }
  );

  // 2. Filesystem: read
  server.tool(
    "read_file",
    "Read a local text file with optional line range.",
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
      const allLines = fs.readFileSync(resolved, "utf8").split(/\r?\n/);
      const s = Math.max(1, startLine);
      const e = Math.min(allLines.length, Math.max(s, endLine));
      const slice = allLines.slice(s - 1, e).map((l, i) => `${s + i}: ${l}`).join("\n");
      const cap = config.maxOutputChars || 32000;
      const out = slice.length > cap ? slice.slice(0, cap) + "\n...[truncated]" : slice;
      return { content: [{ type: "text", text: `File: ${resolved} (lines ${s}-${e}/${allLines.length})\n\n${out}` }] };
    }
  );

  // 3. Filesystem: write
  server.tool(
    "write_file",
    "Create, overwrite, or append to a local text file (creates parent directories automatically).",
    {
      filePath: z.string().describe("Absolute file path"),
      content: z.string().describe("UTF-8 content to write"),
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

  // 4. Local PowerShell execution (sync or async)
  server.tool(
    "run_shell",
    "Execute a PowerShell command on this Windows machine. Set asyncMode=true for long-running builds/scripts.",
    {
      command: z.string().describe("PowerShell command to execute"),
      cwd: z.string().optional().default(DEFAULT_WORKSPACE).describe("Working directory"),
      asyncMode: z.boolean().optional().default(false),
      timeoutSec: z.number().int().min(5).max(120).optional().default(45)
    },
    async ({ command, cwd, asyncMode, timeoutSec }) => {
      const resolvedCwd = resolvePathSafe(cwd);
      audit("run_shell", { cwd: resolvedCwd, asyncMode, command: command.slice(0, 300) });
      const utf8Prefix = "[Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false); ";
      const wrappedCommand = utf8Prefix + command;

      if (asyncMode) {
        const task = spawnAsyncJob({
          prefix: "sh",
          exe: "powershell.exe",
          args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", wrappedCommand],
          cwd: resolvedCwd,
          label: command.slice(0, 100)
        });
        return { content: [{ type: "text", text: JSON.stringify({ taskId: task.id, status: "running" }, null, 2) }] };
      }

      return await new Promise((resolve) => {
        execFile(
          "powershell.exe",
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", wrappedCommand],
          { cwd: resolvedCwd, timeout: timeoutSec * 1000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
          (err, stdout, stderr) => {
            const cap = config.maxOutputChars || 32000;
            const out = (stdout || "").slice(-cap);
            const errOut = (stderr || "").slice(-8000);
            resolve({
              content: [{
                type: "text",
                text: `ExitCode: ${err ? (err.code ?? 1) : 0}\n--- STDOUT ---\n${out}\n--- STDERR ---\n${errOut}`
              }],
              isError: Boolean(err)
            });
          }
        );
      });
    }
  );

  // 5. List local Antigravity conversations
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

  // 6. Read an Antigravity conversation transcript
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
      const lines = fs.readFileSync(p, "utf8").trim().split(/\r?\n/).slice(-tailLines);
      const joined = lines.join("\n");
      const cap = config.maxOutputChars || 32000;
      const out = joined.length > cap ? joined.slice(-cap) : joined;
      return { content: [{ type: "text", text: out }] };
    }
  );

  // 7. Dispatch task asynchronously to local Antigravity (Plan B)
  server.tool(
    "dispatch_antigravity",
    "Dispatch a task asynchronously to local Antigravity (agy.exe) to write code, fix bugs, run tests, continue an existing conversation, OR execute complex multi-step GUI/desktop/browser workflows locally. Supports explicit model override via `model`, or configurable tier routing (`tier`: 'standard' / 'heavy') mapped from hub/config.json (`agyStandardModel` / `agyHeavyModel`); if both are empty, uses your local Antigravity default model.",
    {
      prompt: z.string().describe("Clear task instruction for Antigravity"),
      workspaceDir: z.string().optional().default(DEFAULT_WORKSPACE).describe("Target project directory"),
      tier: z.enum(["standard", "heavy"]).optional().default("standard").describe("Optional routing tier mapped to config.json `agyStandardModel` / `agyHeavyModel` (ignored when `model` is explicitly provided; falls back to agy default if unconfigured)"),
      model: z.string().optional().describe("Optional explicit Antigravity model ID (run `agy models` locally to see available IDs; overrides `tier` and config defaults)"),
      mode: z.enum(["plan", "accept-edits", "auto"]).optional().default("auto"),
      effort: z.enum(["low", "medium", "high"]).optional().default("medium"),
      fullPermissions: z.boolean().optional().default(true).describe("Pass --dangerously-skip-permissions for autonomous execution"),
      conversationId: z.string().optional().describe("Optional conversation ID to resume")
    },
    async ({ prompt, workspaceDir, tier, model, mode, effort, fullPermissions, conversationId }) => {
      const resolvedDir = resolvePathSafe(workspaceDir);
      const tierModel = tier === "heavy" ? (config.agyHeavyModel || "") : (config.agyStandardModel || "");
      const resolvedModel = (model && model.trim()) || (tierModel && tierModel.trim()) || "";
      audit("dispatch_antigravity", { workspaceDir: resolvedDir, tier, model: resolvedModel || "(agy-default)", mode, effort, conversationId, prompt: prompt.slice(0, 200) });
      if (!fs.existsSync(AGY_BIN)) {
        return { content: [{ type: "text", text: `agy.exe not found at ${AGY_BIN}. Set agyPath in hub/config.json.` }], isError: true };
      }
      const args = ["-p", prompt];
      if (resolvedModel) args.push("--model", resolvedModel);
      args.push("--mode", mode, "--effort", effort, "--output-format", "text", "--add-dir", resolvedDir);
      if (fullPermissions) args.push("--dangerously-skip-permissions");
      if (conversationId) args.push("--resume", conversationId);

      const task = spawnAsyncJob({
        prefix: "agy",
        exe: AGY_BIN,
        args,
        cwd: resolvedDir,
        label: `[${resolvedModel || "default"}] ${prompt.slice(0, 90)}`
      });
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            taskId: task.id,
            status: "running",
            tier,
            model: resolvedModel || "(agy default)",
            effort,
            workspaceDir: resolvedDir,
            tip: "Call get_task_status(taskId) after 15-30s to inspect progress/output."
          }, null, 2)
        }]
      };
    }
  );

  // 8. Dispatch task asynchronously to official Gemini CLI
  server.tool(
    "dispatch_gemini_cli",
    "Dispatch a task asynchronously to local official Gemini CLI (directly invokes bundle/gemini.js without shell when available to avoid Windows cmd.exe quoting issues, auto-injects GEMINI_API_KEY and system proxy).",
    {
      prompt: z.string().describe("Prompt for Gemini CLI"),
      workspaceDir: z.string().optional().default(DEFAULT_WORKSPACE),
      model: z.string().optional().describe("Optional Gemini model override (e.g. gemini-3.5-flash-lite)")
    },
    async ({ prompt, workspaceDir, model }) => {
      const resolvedDir = resolvePathSafe(workspaceDir);
      audit("dispatch_gemini_cli", { workspaceDir: resolvedDir, model, prompt: prompt.slice(0, 200) });

      const apiKey = config.geminiApiKey || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return {
          content: [{ type: "text", text: "GEMINI_API_KEY is not configured in hub/config.json or environment variables." }],
          isError: true
        };
      }

      const candidateBundle = path.resolve(path.dirname(GEMINI_CLI_BIN), "..", "@google", "gemini-cli", "bundle", "gemini.js");
      const useBundle = fs.existsSync(candidateBundle);
      const cliArgs = ["--skip-trust", "-y"];
      if (model) cliArgs.push("-m", model);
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
        shell: !useBundle,
        env: extraEnv
      });
      return { content: [{ type: "text", text: JSON.stringify({ taskId: task.id, status: "running", useBundle }, null, 2) }] };
    }
  );

  // 9. Check async task status & output
  server.tool(
    "get_task_status",
    "Get live status and output of any async task (agy / shell / gemini_cli / build). Automatically compacts very long logs locally (0 API cost, preserves head + error lines + tail) unless raw=true, and appends concise git status when finished.",
    {
      taskId: z.string().describe("Task ID returned by dispatch_* or run_shell(asyncMode=true)"),
      raw: z.boolean().optional().default(false).describe("If true, return uncompacted stdout/stderr tail")
    },
    async ({ taskId, raw }) => {
      const task = loadTask(taskId);
      if (!task) return { content: [{ type: "text", text: `Task not found: ${taskId}` }], isError: true };
      const outRaw = task.stdoutTail || "(no stdout yet)";
      const errRaw = task.stderrTail || "";
      const outCompact = raw ? { compacted: false, text: outRaw } : compactLogSafe(outRaw, { maxChars: 6000 });
      const errCompact = raw ? { compacted: false, text: errRaw } : compactLogSafe(errRaw, { maxChars: 3000 });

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

  // 10. List recent tasks
  server.tool(
    "list_tasks",
    "List recent background tasks dispatched through this hub.",
    {},
    async () => {
      const files = fs.readdirSync(TASKS_DIR).filter((f) => f.endsWith(".json")).sort().slice(-15).reverse();
      const summary = files.map((f) => {
        const t = JSON.parse(fs.readFileSync(path.join(TASKS_DIR, f), "utf8"));
        return { id: t.id, status: t.status, startedAt: t.startedAt, cwd: t.cwd, label: t.label };
      });
      return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
    }
  );

  // 11. Cancel a running async task
  server.tool(
    "cancel_task",
    "Cancel/terminate a running background task (and its child process tree) by taskId.",
    {
      taskId: z.string().describe("Task ID returned by dispatch_* or run_shell(asyncMode=true)")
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
      const pid = child?.pid || null;
      task.status = "cancelled";
      task.finishedAt = new Date().toISOString();
      task.stderrTail = (task.stderrTail || "") + "\n[Cancelled by cancel_task]";
      saveTask(task);
      taskProcesses.delete(taskId);

      let killed = false;
      if (pid) {
        try {
          await execFileAsync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { timeout: 10000 });
          killed = true;
        } catch {
          try {
            child?.kill("SIGKILL");
            killed = true;
          } catch {}
        }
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
            ...(pid ? {} : { note: "Process handle not owned by current hub instance (skipped PID kill to avoid killing a reused PID)." })
          }, null, 2)
        }]
      };
    }
  );

  // =========================================================================
  // Plan A: Curated cua-driver 0.71.1+ Desktop GUI Control Bridge (11 tools)
  // =========================================================================

  server.tool(
    "desktop_list_windows",
    "List top-level Windows desktop windows with pid, window_id (HWND), app_name, title, and bounds.",
    {
      app: z.string().optional().describe("Optional case-insensitive app name filter"),
      pid: z.number().int().optional().describe("Optional process ID filter"),
      on_screen_only: z.boolean().optional().default(true)
    },
    async ({ app, pid, on_screen_only }) => {
      audit("desktop_list_windows", { app, pid, on_screen_only });
      return await callCuaTool("list_windows", { app, pid, on_screen_only });
    }
  );

  server.tool(
    "desktop_get_window_state",
    "Read a window's Windows UIA accessibility tree (returns element_tokens like s00000001:5) and optional screenshot.",
    {
      pid: z.number().int().describe("Process ID from desktop_list_windows"),
      window_id: z.number().int().describe("HWND window_id from desktop_list_windows"),
      include_screenshot: z.boolean().optional().default(false),
      include_accessibility_tree: z.boolean().optional().default(true),
      query: z.string().optional().describe("Optional case-insensitive substring filter (a|b for either)"),
      max_elements: z.number().int().min(1).max(1000).optional().default(150),
      max_image_dimension: z.number().int().min(0).max(2560).optional().default(1280),
      since: z.string().optional().describe("Pass 'latest' or prior snapshot_id for UIA tree diffs")
    },
    async (args) => {
      audit("desktop_get_window_state", { pid: args.pid, window_id: args.window_id, include_screenshot: args.include_screenshot, query: args.query });
      return await callCuaTool("get_window_state", args);
    }
  );

  server.tool(
    "desktop_get_desktop_state",
    "Capture the full primary desktop screenshot (vision-only, no UIA tree).",
    {
      max_image_dimension: z.number().int().min(0).max(2560).optional().default(1280)
    },
    async ({ max_image_dimension }) => {
      audit("desktop_get_desktop_state", { max_image_dimension });
      return await callCuaTool("get_desktop_state", { max_image_dimension });
    }
  );

  server.tool(
    "desktop_bring_to_front",
    "Activate and bring a window to the OS foreground.",
    {
      pid: z.number().int(),
      window_id: z.number().int().optional()
    },
    async ({ pid, window_id }) => {
      audit("desktop_bring_to_front", { pid, window_id });
      return await callCuaTool("bring_to_front", { pid, window_id });
    }
  );

  server.tool(
    "desktop_click",
    "Click a UI element by element_token (preferred, works in background) OR by x/y screenshot pixels.",
    {
      element_token: z.string().optional(),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      scope: z.enum(["window", "desktop"]).optional(),
      button: z.enum(["left", "right", "middle"]).optional().default("left"),
      count: z.number().int().min(1).max(3).optional().default(1),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async (args) => {
      audit("desktop_click", args);
      return await callCuaTool("click", args);
    }
  );

  server.tool(
    "desktop_type_text",
    "Type text into a UIA element (element_token), a window pixel location (pid + x/y), or foreground app (scope='desktop').",
    {
      text: z.string(),
      element_token: z.string().optional(),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      scope: z.enum(["window", "desktop"]).optional(),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async (args) => {
      audit("desktop_type_text", { ...args, text: args.text.slice(0, 100) });
      return await callCuaTool("type_text", args);
    }
  );

  server.tool(
    "desktop_hotkey",
    "Press a single key (e.g. ['return']) or key combination (e.g. ['ctrl','c']).",
    {
      keys: z.array(z.string()).min(1),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      element_token: z.string().optional(),
      scope: z.enum(["window", "desktop"]).optional(),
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

  server.tool(
    "desktop_drag",
    "Press-drag-release mouse gesture from (from_x, from_y) to (to_x, to_y).",
    {
      from_x: z.number(),
      from_y: z.number(),
      to_x: z.number(),
      to_y: z.number(),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      scope: z.enum(["window", "desktop"]).optional(),
      button: z.enum(["left", "right", "middle"]).optional().default("left"),
      duration_ms: z.number().int().min(0).max(10000).optional().default(500),
      steps: z.number().int().min(1).max(200).optional().default(20),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async (args) => {
      audit("desktop_drag", args);
      return await callCuaTool("drag", args);
    }
  );

  server.tool(
    "desktop_clipboard",
    "Read or write the Windows system clipboard.",
    {
      action: z.enum(["read", "write"]),
      text: z.string().optional()
    },
    async ({ action, text }) => {
      audit("desktop_clipboard", { action, len: text?.length || 0 });
      if (action === "read") return await callCuaTool("clipboard_read", {});
      if (typeof text !== "string") {
        return { content: [{ type: "text", text: "text is required when action='write'" }], isError: true };
      }
      return await callCuaTool("clipboard_write", { text });
    }
  );

  server.tool(
    "desktop_run_steps",
    "Execute multiple GUI actions in ONE round-trip with optional end-of-batch observation.",
    {
      steps: z.array(z.record(z.any())).min(1).max(32),
      app: z.string().optional(),
      window: z.string().optional(),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      delay_ms: z.number().int().min(0).max(2000).optional().default(0),
      delivery_mode: z.enum(["background", "foreground"]).optional(),
      foreground_fallback: z.boolean().optional().default(true),
      observe: z.record(z.any()).optional()
    },
    async (args) => {
      audit("desktop_run_steps", { stepCount: args.steps.length, app: args.app, pid: args.pid });
      return await callCuaTool("run_steps", args, 90000);
    }
  );

  // =========================================================================
  // Zero-dependency Local Vision: WinRT OCR + .NET C# Template Matching (2)
  // =========================================================================

  server.tool(
    "desktop_ocr_find",
    "Run fast local Windows WinRT OCR on a window or full desktop without uploading any screenshot over the network. Returns exact (cx, cy) coordinates of matched text (supports 'a|b' OR queries), and optionally clicks the match immediately.",
    {
      query: z.string().optional().default(""),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      click: z.boolean().optional().default(false),
      matchIndex: z.number().int().min(0).optional().default(0),
      delivery_mode: z.enum(["background", "foreground"]).optional()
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
        return { content: [{ type: "text", text: JSON.stringify({ ...parsed, clicked }, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[desktop_ocr_find error] ${err?.message || err}` }], isError: true };
      } finally {
        if (tmpPng) fs.rmSync(tmpPng, { force: true });
      }
    }
  );

  server.tool(
    "desktop_find_image",
    "Locate a local template PNG/JPG inside a window or full desktop using zero-dependency .NET C# normalized cross-correlation. Optionally clicks (cx, cy) immediately when click=true.",
    {
      templatePath: z.string().describe("Absolute path to the template PNG/JPG image"),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      threshold: z.number().min(0.1).max(1.0).optional().default(0.8),
      scales: z.string().optional().default("1.0"),
      click: z.boolean().optional().default(false),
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
        return { content: [{ type: "text", text: JSON.stringify({ ...parsed, clicked }, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[desktop_find_image error] ${err?.message || err}` }], isError: true };
      } finally {
        if (tmpPng) fs.rmSync(tmpPng, { force: true });
      }
    }
  );

  // =========================================================================
  // Coding, Git Inspection, Process Management & Local Vision Bypass (6 tools)
  // =========================================================================

  server.tool(
    "edit_file",
    "Perform an exact substring replacement in a local text file while preserving CRLF/LF line endings and UTF-8 BOM. Supports dryRun and replaceAll.",
    {
      filePath: z.string().describe("Absolute file path"),
      target: z.string().describe("Exact text block to replace"),
      replacement: z.string().describe("Replacement text"),
      replaceAll: z.boolean().optional().default(false),
      dryRun: z.boolean().optional().default(false)
    },
    async ({ filePath, target, replacement, replaceAll, dryRun }) => {
      const resolved = resolvePathSafe(filePath);
      audit("edit_file", { resolved, replaceAll, dryRun, targetLen: target.length, repLen: replacement.length });
      try {
        const res = editFileSafe({ filePath: resolved, target, replacement, replaceAll, dryRun });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }], isError: !res.ok };
      } catch (err) {
        return { content: [{ type: "text", text: `[edit_file error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "find_files",
    "Recursively search for files by wildcard pattern using pure Node.js. Automatically excludes library/, temp/, node_modules/, build/, dist/, _backup/, and .git/.",
    {
      rootDir: z.string().describe("Absolute root directory to search"),
      pattern: z.string().optional().default("*"),
      maxResults: z.number().int().min(1).max(300).optional().default(100),
      excludeDirs: z.array(z.string()).optional().default([])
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

  server.tool(
    "grep_search",
    "Search text or regex across project files using pure Node.js (zero external rg dependency, skips binaries and cache dirs). Returns 'path:line:content'.",
    {
      rootDir: z.string().describe("Absolute root directory to search"),
      query: z.string().describe("Text or regex pattern to find"),
      isRegex: z.boolean().optional().default(false),
      caseSensitive: z.boolean().optional().default(false),
      fileGlob: z.string().optional().default("*"),
      maxResults: z.number().int().min(1).max(200).optional().default(80),
      excludeDirs: z.array(z.string()).optional().default([])
    },
    async ({ rootDir, query, isRegex, caseSensitive, fileGlob, maxResults, excludeDirs }) => {
      const resolved = resolvePathSafe(rootDir);
      audit("grep_search", { resolved, query, isRegex, fileGlob, maxResults });
      try {
        const res = grepSearchSafe({ rootDir: resolved, query, isRegex, caseSensitive, fileGlob, maxResults, excludeDirs });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[grep_search error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "git_inspect",
    "Read-only git inspection (status, diff_stat, diff, log). Never modifies git state or commits.",
    {
      repoDir: z.string().describe("Absolute path to git repository"),
      mode: z.enum(["status", "diff_stat", "diff", "log"]).optional().default("status"),
      filePath: z.string().optional(),
      limit: z.number().int().min(1).max(50).optional().default(10)
    },
    async ({ repoDir, mode, filePath, limit }) => {
      const resolved = resolvePathSafe(repoDir);
      audit("git_inspect", { resolved, mode, filePath, limit });
      let args;
      if (mode === "status") args = ["-C", resolved, "status", "--short", "-b"];
      else if (mode === "diff_stat") args = ["-C", resolved, "diff", "--stat"];
      else if (mode === "diff") args = filePath ? ["-C", resolved, "diff", "--", filePath] : ["-C", resolved, "diff"];
      else args = ["-C", resolved, "log", "--oneline", "-n", String(limit)];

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

  server.tool(
    "manage_process",
    "Inspect listening ports/processes, launch detached persistent background services via WMI Win32_Process Create, stop a specific PID, or run an optional configured safe cleanup script.",
    {
      action: z.enum(["list_ports", "start_detached", "stop_pid", "safe_cleanup"]),
      ports: z.array(z.number().int()).optional(),
      commandLine: z.string().optional(),
      cwd: z.string().optional(),
      pid: z.number().int().optional()
    },
    async ({ action, ports, commandLine, cwd, pid }) => {
      audit("manage_process", { action, ports, pid, commandLine: commandLine?.slice(0, 150) });
      try {
        if (action === "list_ports") {
          const filter = Array.isArray(ports) && ports.length > 0
            ? `Where-Object { $_.LocalPort -in @(${ports.join(",")}) }`
            : "Select-Object -First 40";
          const ps = `Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ${filter} | Sort-Object LocalPort | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; [ordered]@{ port=$_.LocalPort; pid=$_.OwningProcess; name=$p.ProcessName } } | ConvertTo-Json -Compress`;
          const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { timeout: 15000 });
          return { content: [{ type: "text", text: stdout.trim() || "[]" }] };
        }
        if (action === "start_detached") {
          if (!commandLine) return { content: [{ type: "text", text: "commandLine is required for start_detached" }], isError: true };
          const workDir = cwd ? resolvePathSafe(cwd) : ROOT_DIR;
          const ps = `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${commandLine.replace(/'/g, "''")}'; CurrentDirectory = '${workDir.replace(/'/g, "''")}' }; [ordered]@{ returnValue=$r.ReturnValue; processId=$r.ProcessId; cwd='${workDir.replace(/'/g, "''")}' } | ConvertTo-Json -Compress`;
          const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { timeout: 15000 });
          return { content: [{ type: "text", text: stdout.trim() }] };
        }
        if (action === "stop_pid") {
          if (!pid) return { content: [{ type: "text", text: "pid is required for stop_pid" }], isError: true };
          await execFileAsync("powershell.exe", ["-NoProfile", "-Command", `Stop-Process -Id ${pid} -Force -ErrorAction Stop`], { timeout: 10000 });
          return { content: [{ type: "text", text: JSON.stringify({ stoppedPid: pid, ok: true }) }] };
        }
        if (action === "safe_cleanup") {
          const cleanupScript = config.safeCleanupScript;
          if (!cleanupScript || !fs.existsSync(cleanupScript)) {
            return { content: [{ type: "text", text: "safeCleanupScript is not configured in hub/config.json." }], isError: true };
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

  server.tool(
    "vision_inspect",
    "Inspect a local image file (imagePath) OR a live window/desktop screenshot locally using Gemini Flash Vision API (requires GEMINI_API_KEY), returning pure-text analysis and real pixel coordinates (pixelCoords, converted from 0~1000 normalized model coordinates). Bypasses MCP clients that strip image blocks and recognizes stylized fonts/icons that WinRT OCR misses. Set click=true to auto-click the converted pixelCoords.",
    {
      prompt: z.string(),
      imagePath: z.string().optional(),
      pid: z.number().int().optional(),
      window_id: z.number().int().optional(),
      model: z.string().optional().default("gemini-3.5-flash-lite"),
      maxDimension: z.number().int().min(256).max(2048).optional().default(1280),
      click: z.boolean().optional().default(false),
      delivery_mode: z.enum(["background", "foreground"]).optional()
    },
    async ({ prompt, imagePath, pid, window_id, model, maxDimension, click, delivery_mode }) => {
      audit("vision_inspect", { imagePath, pid, window_id, model, click, prompt: prompt.slice(0, 120) });
      let tmpPng = null;
      try {
        const targetImg = imagePath ? resolvePathSafe(imagePath) : (tmpPng = await captureToTempPng({ pid, window_id }));
        const res = await visionInspectGemini({
          imagePath: targetImg,
          prompt,
          tmpDir: TMP_CAPTURES_DIR,
          model,
          maxDimension,
          apiKey: config.geminiApiKey || process.env.GEMINI_API_KEY
        });
        const coordRegex = /\{\s*"x"\s*:\s*(-?\d+(?:\.\d+)?)\s*,\s*"y"\s*:\s*(-?\d+(?:\.\d+)?)\s*\}/g;
        const allMatches = [...res.answer.matchAll(coordRegex)];
        let pixelCoords = null;
        let allPixelCoords;
        if (allMatches.length > 0 && res.originalSize?.width && res.originalSize?.height) {
          const w = Math.max(1, Number(res.originalSize.width));
          const h = Math.max(1, Number(res.originalSize.height));
          const toPixel = (nx, ny) => ({
            x: Math.max(0, Math.min(w - 1, Math.round((Number(nx) * w) / 1000))),
            y: Math.max(0, Math.min(h - 1, Math.round((Number(ny) * h) / 1000)))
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
  // Optional Engine Extension: Cocos Creator CLI Build (registered only if configured)
  // =========================================================================
  if (config.cocosCreatorPath && fs.existsSync(config.cocosCreatorPath)) {
    server.tool(
      "cocos_build",
      "Run a headless Cocos Creator CLI build asynchronously for wechatgame or web-mobile.",
      {
        platform: z.enum(["wechatgame", "web-mobile"]).optional().default("wechatgame"),
        projectDir: z.string().describe("Cocos project root directory"),
        configPath: z.string().describe("Path to Cocos build config JSON"),
        postbuildCommand: z.string().optional().describe("Optional PowerShell post-build command")
      },
      async ({ platform, projectDir, configPath, postbuildCommand }) => {
        const resolvedProject = resolvePathSafe(projectDir);
        const cfgFile = resolvePathSafe(configPath);
        audit("cocos_build", { platform, resolvedProject, cfgFile });
        if (!fs.existsSync(cfgFile)) {
          return { content: [{ type: "text", text: `Build config not found: ${cfgFile}` }], isError: true };
        }
        const parts = [
          `& '${config.cocosCreatorPath.replace(/'/g, "''")}' --project '${resolvedProject.replace(/'/g, "''")}' --build "configPath=${cfgFile.replace(/\\/g, "/")}"`,
          `$code = $LASTEXITCODE`,
          `if ($code -ne 0 -and $code -ne 36) { exit $code }`
        ];
        if (postbuildCommand) parts.push(postbuildCommand);
        const task = spawnAsyncJob({
          prefix: "cocos",
          exe: "powershell.exe",
          args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", parts.join("; ")],
          cwd: resolvedProject,
          label: `cocos_build ${platform} (${path.basename(resolvedProject)})`
        });
        return { content: [{ type: "text", text: JSON.stringify({ taskId: task.id, status: "running", platform }, null, 2) }] };
      }
    );
  }

  // =========================================================================
  // v1.3.0 Context-Saving & Shared-Memory Tools (4 tools)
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
    "Read multiple files or specific line ranges in a single MCP round-trip (up to 10 items, capped at 14000 chars total to keep context lean).",
    {
      items: z.array(z.object({
        filePath: z.string().describe("Absolute file path"),
        startLine: z.number().int().min(1).optional().default(1),
        endLine: z.number().int().min(1).optional()
      })).min(1).max(10).describe("List of files/ranges to read"),
      maxTotalChars: z.number().int().min(1000).max(24000).optional().default(14000)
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
    "Apply multiple exact substring replacements across one or more files atomically (validates all edits in memory first; aborts all if any fails; preserves CRLF/LF & UTF-8 BOM).",
    {
      edits: z.array(z.object({
        filePath: z.string().describe("Absolute file path"),
        target: z.string().describe("Exact text block to replace"),
        replacement: z.string().describe("Replacement text"),
        replaceAll: z.boolean().optional().default(false)
      })).min(1).max(20).describe("Ordered list of edits to apply atomically"),
      dryRun: z.boolean().optional().default(false).describe("Preview validation without writing files")
    },
    async ({ edits, dryRun }) => {
      audit("batch_edit", { count: edits.length, dryRun });
      try {
        const res = batchEditSafe(edits, resolvePathSafe, { dryRun });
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
  // v1.4.0 Parity & Efficiency Pack (11 new tools + auto update notifications)
  // =========================================================================

  server.tool(
    "browser_cua",
    "Control local browsers via cua-driver (prepare, get_state, navigate, click, type, select, dialog, download). Call desktop_list_windows first to get pid and window_id, then call action='prepare' with {pid, window_id, strategy:{kind:'existing_profile'}} before action='get_state'. For get_state, pass either {pid, window_id, include_screenshot:false} (attached mode) or {target_id, tab_id, include_screenshot:false} (snapshot mode).",
    {
      action: z.enum(["prepare", "get_state", "navigate", "click", "type", "select", "dialog", "download"]).describe("cua-driver browser action"),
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
      audit("browser_cua", { action });
      return await callCuaTool(toolMap[action], args || {}, 60000);
    }
  );

  server.tool(
    "browser_devtools",
    "Deep Chrome DevTools inspection & automation via chrome-devtools-mcp (DOM snapshots, JS eval, Console logs, Network requests).",
    {
      action: z.enum([
        "list_pages", "new_page", "select_page", "close_page", "navigate_page",
        "take_snapshot", "take_screenshot", "click", "fill", "fill_form", "type_text",
        "press_key", "evaluate_script", "list_console_messages", "get_console_message",
        "list_network_requests", "get_network_request", "wait_for", "handle_dialog",
        "emulate", "resize_page", "get_css_styles"
      ]),
      args: z.record(z.any()).optional().default({})
    },
    async ({ action, args }) => {
      audit("browser_devtools", { action });
      return await callDevtoolsTool(action, args || {}, 60000);
    }
  );

  server.tool(
    "wait_task",
    "Wait up to maxWaitSec (default 45s) for an async task to finish. Supports optional sendInput (stdin for shell tasks) and incremental stdoutOffset/stderrOffset.",
    {
      taskId: z.string(),
      maxWaitSec: z.number().int().min(1).max(55).optional().default(45),
      pollMs: z.number().int().min(200).max(5000).optional().default(1000),
      raw: z.boolean().optional().default(false),
      stdoutOffset: z.number().int().min(0).optional().default(0),
      stderrOffset: z.number().int().min(0).optional().default(0),
      sendInput: z.string().optional()
    },
    async ({ taskId, maxWaitSec, pollMs, raw, stdoutOffset, stderrOffset, sendInput }) => {
      audit("wait_task", { taskId, maxWaitSec, hasInput: Boolean(sendInput) });
      const started = Date.now();
      const deadline = started + maxWaitSec * 1000;
      let task = loadTask(taskId);
      if (!task) return { content: [{ type: "text", text: `Task not found: ${taskId}` }], isError: true };
      let inputSent = false;
      if (typeof sendInput === "string" && sendInput.length > 0) {
        const child = taskProcesses.get(taskId);
        if (child && child.stdin && !child.stdin.destroyed && child.stdin.writable) {
          try { child.stdin.write(sendInput); inputSent = true; } catch {}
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
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            id: task.id,
            status: task.status,
            waitedSec: Math.round((Date.now() - started) / 1000),
            ...(typeof sendInput === "string" ? { inputSent } : {}),
            exitCode: task.exitCode,
            nextStdoutOffset: outSlice.nextOffset,
            nextStderrOffset: errSlice.nextOffset,
            output: outCompact.text,
            errors: errCompact.text
          }, null, 2)
        }]
      };
    }
  );

  server.tool(
    "fs_manage",
    "Safely move, copy, delete (backed up to hub/trash by default), or mkdir files and directories.",
    {
      action: z.enum(["move", "copy", "delete", "mkdir"]),
      sourcePath: z.string(),
      destPath: z.string().optional(),
      overwrite: z.boolean().optional().default(false),
      backupOnDelete: z.boolean().optional().default(true)
    },
    async ({ action, sourcePath, destPath, overwrite, backupOnDelete }) => {
      audit("fs_manage", { action, sourcePath, destPath });
      try {
        const res = fsManageSafe({ action, sourcePath, destPath, overwrite, backupOnDelete, trashDir: TRASH_DIR, resolvePathSafe });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[fs_manage error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "git_action",
    "Run structured Git write operations (add, commit, push, pull, stash, checkout, branch) with strict argument safety.",
    {
      repoDir: z.string(),
      action: z.enum(["add", "commit", "push", "pull", "stash", "checkout", "branch"]),
      paths: z.array(z.string()).optional(),
      message: z.string().optional(),
      remote: z.string().optional().default("origin"),
      branchName: z.string().optional(),
      extraArgs: z.array(z.string()).optional().default([])
    },
    async ({ repoDir, action, paths, message, remote, branchName, extraArgs }) => {
      const resolved = resolvePathSafe(repoDir);
      audit("git_action", { resolved, action, branchName });
      const SAFE_EXTRA_FLAGS = new Set([
        "-u", "--set-upstream", "-b", "--force-with-lease", "--no-verify",
        "--amend", "--allow-empty", "--tags", "--rebase", "--autostash",
        "-d", "-D", "-a", "pop", "list", "apply", "drop"
      ]);
      for (const flag of extraArgs || []) {
        if (!SAFE_EXTRA_FLAGS.has(flag)) return { content: [{ type: "text", text: `Disallowed git extraArg: ${flag}` }], isError: true };
      }
      if (remote && remote.startsWith("-")) return { content: [{ type: "text", text: `Invalid remote: ${remote}` }], isError: true };
      if (branchName && branchName.startsWith("-")) return { content: [{ type: "text", text: `Invalid branchName: ${branchName}` }], isError: true };
      const gitArgs = ["-C", resolved];
      if (action === "add") {
        if (paths && paths.length) {
          const normRepo = resolved.toLowerCase();
          for (const p of paths) {
            if (p.startsWith("-")) return { content: [{ type: "text", text: `Invalid path: ${p}` }], isError: true };
            const absP = path.resolve(resolved, p).toLowerCase();
            if (absP !== normRepo && !absP.startsWith(normRepo + path.sep)) return { content: [{ type: "text", text: `Path escapes repoDir: ${p}` }], isError: true };
          }
          gitArgs.push("add", "--", ...paths);
        } else {
          gitArgs.push("add", "-A");
        }
      } else if (action === "commit") {
        if (!message) return { content: [{ type: "text", text: "message is required for commit" }], isError: true };
        gitArgs.push("commit", "-m", message, ...extraArgs);
      } else if (action === "push") {
        gitArgs.push("push", ...extraArgs, "--", remote, ...(branchName ? [branchName] : []));
      } else if (action === "pull") {
        gitArgs.push("pull", ...extraArgs, "--", remote, ...(branchName ? [branchName] : []));
      } else if (action === "stash") {
        gitArgs.push("stash", ...(message ? ["push", "-m", message] : []), ...extraArgs);
      } else if (action === "checkout") {
        if (!branchName) return { content: [{ type: "text", text: "branchName is required for checkout" }], isError: true };
        gitArgs.push("checkout", ...extraArgs, branchName);
      } else if (action === "branch") {
        gitArgs.push("branch", ...extraArgs, ...(branchName ? [branchName] : []));
      }
      try {
        const { stdout, stderr } = await execFileAsync("git", gitArgs, { cwd: resolved, timeout: 45000 });
        return { content: [{ type: "text", text: JSON.stringify({ ok: true, action, stdout: (stdout || "").trim(), stderr: (stderr || "").trim() }, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, action, error: err?.message, stderr: (err.stderr || "").trim() }, null, 2) }], isError: true };
      }
    }
  );

  server.tool(
    "project_diagnostics",
    "Run static diagnostics (auto-detects tsconfig.json -> tsc --noEmit, eslint, or node --check).",
    {
      projectDir: z.string(),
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

  server.tool(
    "desktop_window_control",
    "Extended cua-driver desktop/visual control: set_window_frame, launch_app, kill_app, invoke_menu, set_value, parse_visual_regions, start_recording, stop_recording, replay_trajectory.",
    {
      action: z.enum([
        "set_window_frame", "launch_app", "kill_app", "invoke_menu", "set_value",
        "parse_visual_regions", "start_recording", "stop_recording", "replay_trajectory"
      ]),
      args: z.record(z.any()).optional().default({})
    },
    async ({ action, args }) => {
      audit("desktop_window_control", { action });
      return await callCuaTool(action, args || {}, 60000);
    }
  );

  server.tool(
    "batch_outline",
    "Extract structural code outlines across up to 40 files in one MCP round-trip.",
    {
      filePaths: z.array(z.string()).min(1).max(40),
      maxItemsPerFile: z.number().int().min(5).max(200).optional().default(60),
      maxTotalChars: z.number().int().min(1000).max(24000).optional().default(16000)
    },
    async ({ filePaths, maxItemsPerFile, maxTotalChars }) => {
      audit("batch_outline", { count: filePaths.length });
      try {
        const res = batchOutlineSafe(filePaths, resolvePathSafe, { maxItemsPerFile, maxTotalChars });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[batch_outline error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "batch_search",
    "Run up to 10 read-only queries (grep, find, git status/diff_stat/log) in a single MCP round-trip.",
    {
      queries: z.array(z.object({
        kind: z.enum(["grep", "find", "git"]),
        rootDir: z.string(),
        query: z.string().optional(),
        pattern: z.string().optional(),
        fileGlob: z.string().optional(),
        isRegex: z.boolean().optional(),
        caseSensitive: z.boolean().optional(),
        contextLines: z.number().int().min(0).max(5).optional(),
        filesOnly: z.boolean().optional(),
        mode: z.enum(["status", "diff_stat", "log"]).optional(),
        maxResults: z.number().int().min(1).max(100).optional()
      })).min(1).max(10),
      maxTotalChars: z.number().int().min(1000).max(24000).optional().default(16000)
    },
    async ({ queries, maxTotalChars }) => {
      audit("batch_search", { count: queries.length });
      try {
        const res = await batchSearchSafe(queries, resolvePathSafe, { maxTotalChars });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[batch_search error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "run_checks",
    "Run up to 6 verification commands concurrently (UTF-8 PowerShell) and return a compact pass/fail summary.",
    {
      checks: z.array(z.object({
        name: z.string().optional(),
        command: z.string(),
        cwd: z.string().optional().default(DEFAULT_WORKSPACE),
        timeoutSec: z.number().int().min(5).max(55).optional()
      })).min(1).max(6),
      timeoutSec: z.number().int().min(5).max(55).optional().default(45)
    },
    async ({ checks, timeoutSec }) => {
      audit("run_checks", { count: checks.length });
      try {
        const res = await runChecksSafe(checks, resolvePathSafe, { timeoutSec });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: `[run_checks error] ${err?.message || err}` }], isError: true };
      }
    }
  );

  server.tool(
    "project_bootstrap",
    "One-shot project context snapshot: top-level files, git status/recent commits, package.json scripts, docs excerpts, MEMORY.md hits, and hub update notice.",
    {
      projectDir: z.string(),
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
const AUTH_FAIL_MAX_KEYS = 500;
const authFailMap = new Map();

function getClientIp(req) {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) return cfIp.trim();
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) return xff.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function isAuthRateLimited(ip) {
  const rec = authFailMap.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.windowStart > AUTH_FAIL_WINDOW_MS) {
    authFailMap.delete(ip);
    return false;
  }
  return rec.count > AUTH_FAIL_MAX;
}

function recordAuthFailure(ip) {
  const now = Date.now();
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
  return rec.count > AUTH_FAIL_MAX;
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
