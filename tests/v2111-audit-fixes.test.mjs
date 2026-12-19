import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertSafeRegex, checkSensitivePath } from "../hub/security-core.mjs";
import {
  batchSearchSafe,
  runProjectDiagnostics,
  projectBootstrapSafe,
  pruneHubStorage
} from "../hub/local-tools.mjs";
import { systemInspectSafe } from "../hub/lib/system-inspect.mjs";
import { buildOpenApiSpec } from "../hub/lib/openapi-bridge.mjs";
import { startAdminConsole } from "../hub/admin-console.mjs";
import { TOOL_GROUPS } from "../hub/tools/tool-groups.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

test("v2.11.1 audit fixes: assertSafeRegex allows bounded IPv4/IPv6 while rejecting nested ReDoS", () => {
  assert.doesNotThrow(() => assertSafeRegex("^([0-9]{1,3}\\.){3}[0-9]{1,3}$"));
  assert.doesNotThrow(() => assertSafeRegex("^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$"));
  assert.doesNotThrow(() => assertSafeRegex("([a+])+"));

  for (const unsafe of ["(a+)+$", "([a-z]+)*b", "((a+))+", "(a|aa)+", "(a+){20}", "(a{1,5}){20}", "((a{1,3}){2}){2}"]) {
    assert.throws(() => assertSafeRegex(unsafe), /Unsafe regex/i, `Expected unsafe regex rejected: ${unsafe}`);
  }
});

test("v2.11.1 audit fixes: batchSearchSafe, runProjectDiagnostics, projectBootstrapSafe & systemInspectSafe(dir_size) enforce isSensitivePath", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gmh-v2111-sens-"));
  try {
    const dataDir = path.join(tmp, "hubdata");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "config.json"), '{"secretPath":"/mcp-TOPSECRET_TEST_123"}\n', "utf8");

    const blockedJs = path.join(tmp, "secret-broken.js");
    fs.writeFileSync(blockedJs, "const SECRET_SYNTAX_ERR = (((;\n", "utf8");
    fs.writeFileSync(path.join(tmp, "ok.js"), "export const x = 1;\n", "utf8");

    const isSens = (p) =>
      checkSensitivePath(p, {
        userHome: tmp,
        dataDir,
        blockedPaths: [blockedJs]
      }).blocked;

    // 1. batchSearchSafe excludes dataDir/config.json and blockedPaths
    const bs = await batchSearchSafe(
      [
        { kind: "find", rootDir: tmp, pattern: "*" },
        { kind: "grep", rootDir: tmp, query: "TOPSECRET_TEST_123" },
        { kind: "grep", rootDir: tmp, query: "SECRET_SYNTAX_ERR" }
      ],
      (p) => path.resolve(p),
      { isSensitivePath: isSens }
    );
    assert.ok(bs.results[0].files.includes("ok.js"));
    assert.ok(!bs.results[0].files.some((f) => f.includes("config.json") || f.includes("secret-broken.js")));
    assert.equal(bs.results[1].matchCount, 0);
    assert.equal(bs.results[2].matchCount, 0);

    // 2. runProjectDiagnostics(node_syntax) skips blockedJs
    const diag = await runProjectDiagnostics({
      projectDir: tmp,
      kind: "node_syntax",
      isSensitivePath: isSens
    });
    assert.equal(diag.ok, true);
    assert.equal(diag.errorCount, 0);

    // 3. systemInspectSafe(dir_size) skips sensitive files & directories
    const sshDir = path.join(tmp, ".ssh");
    fs.mkdirSync(sshDir, { recursive: true });
    fs.writeFileSync(path.join(sshDir, "id_rsa"), "PRIVATE_KEY_PAYLOAD_999999", "utf8");
    const ds = await systemInspectSafe({
      action: "dir_size",
      dirPath: tmp,
      resolvePathSafe: (p) => path.resolve(p),
      isSensitivePath: isSens
    });
    assert.ok(!ds.topChildren.some((c) => c.name === ".ssh" || c.name === "secret-broken.js"));
    assert.ok(!ds.topFiles.some((f) => f.relPath.includes("id_rsa") || f.relPath.includes("config.json") || f.relPath.includes("secret-broken.js")));

    // 4. projectBootstrapSafe filters sensitive top-level entries
    const boot = await projectBootstrapSafe(tmp, { isSensitivePath: isSens });
    assert.ok(!boot.entries?.includes?.("secret-broken.js"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.11.1 audit fixes: pruneHubStorage prunes stale top-level tmp_captures files without deleting spills subdir", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gmh-v2111-prune-"));
  try {
    const capDir = path.join(tmp, "tmp_captures");
    const spillDir = path.join(capDir, "spills");
    fs.mkdirSync(spillDir, { recursive: true });
    const oldPng = path.join(capDir, "desktop_1700000000000_abc123.png");
    const freshPng = path.join(capDir, "desktop_fresh.png");
    fs.writeFileSync(oldPng, "old", "utf8");
    fs.writeFileSync(freshPng, "fresh", "utf8");
    const twoDaysAgo = new Date(Date.now() - 2 * 86400 * 1000);
    fs.utimesSync(oldPng, twoDaysAgo, twoDaysAgo);

    const rep = pruneHubStorage({ spillDir, tmpCapturesDir: capDir, maxTmpCaptureAgeDays: 1 });
    assert.equal(rep.tmpCapturesRemoved, 1);
    assert.equal(fs.existsSync(oldPng), false);
    assert.equal(fs.existsSync(freshPng), true);
    assert.equal(fs.existsSync(spillDir), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.11.1 audit fixes: OpenAPI dual & requireBearerHeader emit bearerAuth, and Admin Console renders Permission Center UI", async () => {
  const dualSpec = buildOpenApiSpec({ tools: [], authMode: "dual" });
  assert.ok(dualSpec.components?.securitySchemes?.bearerAuth);
  const bearerLegacySpec = buildOpenApiSpec({ tools: [], authMode: "legacy", requireBearerHeader: true });
  assert.ok(bearerLegacySpec.components?.securitySchemes?.bearerAuth);
  const plainLegacySpec = buildOpenApiSpec({ tools: [], authMode: "legacy", requireBearerHeader: false });
  assert.equal(plainLegacySpec.components, undefined);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gmh-v2111-adm-"));
  const handle = startAdminConsole({
    port: 0,
    mcpPort: 29992,
    version: "2.11.0-test",
    dataDir: tmp,
    getConfig: () => ({ secretPath: "/mcp-test1234567890", authMode: "legacy", allowedRoots: [tmp] }),
    updateConfig: (p) => p,
    getOAuthStatus: () => ({ enabled: false }),
    rotatePin: () => "AAAA-BBBB-CCCC",
    revokeAllTokens: () => 0,
    revokeToken: () => false,
    getAgents: () => [],
    setAgentEnabled: () => {},
    readAuditRecent: () => [],
    toolGroupsCatalog: TOOL_GROUPS,
    maskSecretPath: (p) => p
  });
  await new Promise((r) => handle.server.once("listening", r));
  const port = handle.server.address().port;
  try {
    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    const html = await htmlRes.text();
    assert.ok(html.includes("permissionCenterCard"), "Expected Permission Center card in Admin Console HTML");
    assert.ok(html.includes("/api/clients/permissions"), "Expected /api/clients/permissions wiring in Admin Console JS");
  } finally {
    handle.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.11.1 audit fixes: ask-gemini-mcp symlink bin, CLI --result exitCode=1 on missing receipt, stdio EOF async drain & Dockerfile parity", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gmh-v2111-ask-"));
  try {
    const realBin = path.join(REPO_ROOT, "hub", "ask-gemini-mcp.mjs");
    const symBin = path.join(tmp, process.platform === "win32" ? "ask-gemini-link.mjs" : "ask-gemini-mcp");
    let targetToRun = realBin;
    try {
      fs.symlinkSync(realBin, symBin);
      targetToRun = symBin;
    } catch {
      // Windows non-elevated environments without Developer Mode may disallow file symlinks
      targetToRun = realBin;
    }

    // 1. CLI --result returns exit code 1 when receipt is pending_or_missing (and works via symlink when supported)
    const miss = spawnSync(process.execPath, [targetToRun, "--result", "missing_task_999"], {
      env: { ...process.env, ASK_GEMINI_TASKS_DIR: tmp, GEMINI_HUB_DATA_DIR: tmp },
      encoding: "utf8",
      timeout: 8000
    });
    assert.equal(miss.status, 1, `Expected exitCode 1 on missing receipt, got ${miss.status} (stderr: ${miss.stderr})`);
    const missJson = JSON.parse(miss.stdout);
    assert.equal(missJson.ok, false);
    assert.equal(missJson.status, "pending_or_missing");

    // 2. stdio EOF waits for async handleRpc(gemini_bridge_status) before exiting
    const stdioRes = await new Promise((resolve) => {
      const child = spawn(process.execPath, [targetToRun], {
        env: { ...process.env, ASK_GEMINI_TASKS_DIR: tmp, GEMINI_HUB_DATA_DIR: tmp, GEMINI_HUB_URL: "http://127.0.0.1:29999" },
        stdio: ["pipe", "pipe", "pipe"]
      });
      let out = "";
      child.stdout.on("data", (d) => { out += d.toString("utf8"); });
      child.on("close", (code) => resolve({ code, out }));
      child.stdin.end(
        JSON.stringify({ jsonrpc: "2.0", id: 77, method: "tools/call", params: { name: "gemini_bridge_status", arguments: {} } }) + "\n"
      );
    });
    assert.equal(stdioRes.code, 0);
    assert.ok(stdioRes.out.trim().length > 0, "stdio response must not be lost when stdin closes immediately");
    const rpcMsg = JSON.parse(stdioRes.out.trim().split(/\r?\n/)[0]);
    assert.equal(rpcMsg.id, 77);
    assert.ok(rpcMsg.result?.content?.[0]?.text);

    // 3. Dockerfile includes hub/ask-gemini-mcp.mjs and setup.ps1 includes ngrok + dual
    const dockerfile = fs.readFileSync(path.join(REPO_ROOT, "Dockerfile"), "utf8");
    assert.ok(dockerfile.includes("hub/ask-gemini-mcp.mjs"));
    const setupPs1 = fs.readFileSync(path.join(REPO_ROOT, "scripts", "setup.ps1"), "utf8");
    assert.ok(setupPs1.includes('"ngrok"') && setupPs1.includes('"dual"'));
    const serverSrc = fs.readFileSync(path.join(REPO_ROOT, "hub", "server.mjs"), "utf8");
    assert.ok(!serverSrc.includes('toolName === "project_bootstrap"'), "project_bootstrap must not prematurely call markClientSynced");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

import http from "node:http";
import { createOAuth2Manager } from "../hub/oauth2.mjs";
import { scanLocalMcpConfigs } from "../hub/mcp-hub.mjs";
import { normalizeToolGroups } from "../hub/tools/tool-groups.mjs";

test("v2.11.1 round-2 fixes: OAuth2 trusts ngrok-free.app forwarded host without falling back to 127.0.0.1", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gmh-v2111-oauth-"));
  const oauth = createOAuth2Manager({
    dataDir: tmp,
    getConfig: () => ({ port: 28790, publicDomain: "" })
  });
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://127.0.0.1:28790");
    const handled = await oauth.handleOAuthHttp(req, res, u);
    if (!handled) { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/.well-known/oauth-authorization-server`, {
      headers: {
        "X-Forwarded-Host": "demo-hub-test.ngrok-free.app",
        "X-Forwarded-Proto": "https"
      }
    });
    assert.equal(res.status, 200);
    const meta = await res.json();
    assert.equal(meta.issuer, "https://demo-hub-test.ngrok-free.app");
    assert.equal(meta.authorization_endpoint, "https://demo-hub-test.ngrok-free.app/oauth/authorize");
  } finally {
    srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.11.1 round-2 fixes: scanLocalMcpConfigs discovers .gemini/config/mcp_config.json and filters ask-gemini recursion", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gmh-v2111-mcpscan-"));
  try {
    const cfgDir = path.join(tmp, ".gemini", "config");
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(
      path.join(cfgDir, "mcp_config.json"),
      JSON.stringify({
        mcpServers: {
          "ask-gemini_bridge": { command: "npx", args: ["-y", "--package=gemini-local-master-hub", "ask-gemini-mcp"] },
          "self-bridge": { command: "node", args: ["E:/gemini-hub/ask-gemini-mcp.mjs"] },
          "context7": { command: "npx", args: ["-y", "@upstash/context7-mcp"] }
        }
      }),
      "utf8"
    );
    const found = scanLocalMcpConfigs({ userHome: tmp });
    assert.equal(found.length, 1);
    assert.equal(found[0].id, "context7");
    assert.equal(found[0].source, "antigravity");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.11.1 round-2 fixes: startAdminConsole defaults dataDir when omitted and 0-group sentinel ['none'] normalizes fail-closed", async () => {
  const handle = startAdminConsole({
    port: 0,
    mcpPort: 29995,
    version: "2.11.1-test",
    getConfig: () => ({ secretPath: "/mcp-test1234567890", authMode: "legacy", allowedRoots: [] }),
    updateConfig: (p) => p,
    getOAuthStatus: () => ({ enabled: false }),
    rotatePin: () => "AAAA-BBBB-CCCC",
    revokeAllTokens: () => 0,
    revokeToken: () => false,
    getAgents: () => [],
    setAgentEnabled: () => {},
    readAuditRecent: () => [],
    toolGroupsCatalog: TOOL_GROUPS,
    maskSecretPath: (p) => p
  });
  await new Promise((r) => handle.server.once("listening", r));
  handle.close();

  const normNone = normalizeToolGroups(["none"]);
  assert.ok(Array.isArray(normNone) && normNone.length === 0, "['none'] must return empty array (0 groups allowed, fail-closed)");
});

test("v2.11.1 round-2 fixes: win32-desktop.ps1 supports drag action and desktop_drag wires fallback", () => {
  const psSrc = fs.readFileSync(path.join(REPO_ROOT, "hub", "win32-desktop.ps1"), "utf8");
  assert.ok(psSrc.includes('"drag"') && psSrc.includes("public static int[] Drag("));
  const dtSrc = fs.readFileSync(path.join(REPO_ROOT, "hub", "tools", "desktop-tools.mjs"), "utf8");
  assert.ok(dtSrc.includes('"-Action", "drag"') && dtSrc.includes('"-ToX"'));
});

test("v2.11.1 round-2 fixes: .gitattributes enforces LF on shell/mjs scripts and start.sh includes --ngrok", () => {
  const ga = fs.readFileSync(path.join(REPO_ROOT, ".gitattributes"), "utf8");
  assert.ok(ga.includes("*.sh text eol=lf") && ga.includes("*.mjs text eol=lf"));
  const startSh = fs.readFileSync(path.join(REPO_ROOT, "scripts", "start.sh"), "utf8");
  assert.ok(!startSh.includes("\r"), "scripts/start.sh must use LF line endings");
  assert.ok(startSh.includes("--ngrok"));
  const setupSh = fs.readFileSync(path.join(REPO_ROOT, "scripts", "setup.sh"), "utf8");
  assert.ok(!setupSh.includes("\r"), "scripts/setup.sh must use LF line endings");
});
