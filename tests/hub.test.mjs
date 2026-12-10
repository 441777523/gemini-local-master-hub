import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  evaluateToolPolicy,
  createFileReceiptLedger,
  redactSecrets
} from "../hub/security-core.mjs";
import {
  editFileSafe,
  batchEditSafe,
  compactLogSafe,
  createCheckpointStore
} from "../hub/local-tools.mjs";
import { createMcpHubManager, scanLocalMcpConfigs } from "../hub/mcp-hub.mjs";
import { runDoctor, installAgentRule } from "../hub/doctor.mjs";
import { notifyDesktop } from "../hub/local-tools.mjs";

test("evaluateToolPolicy enforces pauseWrites (423) and standard/readonly profiles", () => {
  const paused = evaluateToolPolicy("edit_file", {}, { pauseWrites: true });
  assert.equal(paused.allowed, false);
  assert.match(paused.reason, /423 Locked/);

  const stdShell = evaluateToolPolicy("run_shell", {}, { securityProfile: "standard" });
  assert.equal(stdShell.allowed, false);

  const stdEdit = evaluateToolPolicy("edit_file", {}, { securityProfile: "standard" });
  assert.equal(stdEdit.allowed, true);

  const stdChecks = evaluateToolPolicy("run_checks", {}, { securityProfile: "standard" });
  assert.equal(stdChecks.allowed, true);

  const roEdit = evaluateToolPolicy("edit_file", {}, { securityProfile: "readonly" });
  assert.equal(roEdit.allowed, false);
});

test("editFileSafe detects expectedSha256 conflicts before writing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-test-sha-"));
  try {
    const filePath = path.join(dir, "sample.txt");
    fs.writeFileSync(filePath, "hello world\n", "utf8");
    const conflict = editFileSafe({
      filePath,
      target: "hello",
      replacement: "hi",
      expectedSha256: "0000000000000000000000000000000000000000000000000000000000000000"
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.conflict, true);
    assert.equal(fs.readFileSync(filePath, "utf8"), "hello world\n");

    const ok = editFileSafe({
      filePath,
      target: "hello",
      replacement: "hi",
      expectedSha256: conflict.actualSha256,
      dryRun: true
    });
    assert.equal(ok.ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("batchEditSafe + createCheckpointStore record and restore checkpoints cleanly", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-test-cp-"));
  const dataDir = path.join(dir, "data");
  try {
    const f1 = path.join(dir, "a.txt");
    const f2 = path.join(dir, "b.txt");
    fs.writeFileSync(f1, "v1\n", "utf8");
    fs.writeFileSync(f2, "v1\n", "utf8");

    const bak1 = path.join(dataDir, "bak_a");
    const bak2 = path.join(dataDir, "bak_b");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(bak1, "v1\n", "utf8");
    fs.writeFileSync(bak2, "v1\n", "utf8");

    const res = batchEditSafe(
      [
        { filePath: f1, target: "v1", replacement: "v2" },
        { filePath: f2, target: "v1", replacement: "v2" }
      ],
      (p) => path.resolve(p),
      { dryRun: false }
    );
    assert.equal(res.ok, true);
    assert.equal(fs.readFileSync(f1, "utf8"), "v2\n");

    const cpStore = createCheckpointStore({ dataDir });
    const cp = cpStore.recordCheckpoint({
      tool: "batch_edit",
      files: [
        { ...res.files[0], backupPath: bak1 },
        { ...res.files[1], backupPath: bak2 }
      ]
    });
    const list = cpStore.listCheckpoints();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, cp.id);

    const restored = cpStore.restoreCheckpoint(cp.id);
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredCount, 2);
    assert.equal(fs.readFileSync(f1, "utf8"), "v1\n");
    assert.equal(fs.readFileSync(f2, "utf8"), "v1\n");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compactLogSafe identifies test/build frameworks", () => {
  const head = Array.from({ length: 40 }, (_, i) => `ok line ${i}`).join("\n");
  const tail = Array.from({ length: 50 }, (_, i) => `tail line ${i}`).join("\n");
  const pytestRaw = `${head}\n=== test session starts ===\nFAILED tests/test_a.py::test_x\n${tail}`.repeat(4);
  const res = compactLogSafe(pytestRaw, { maxChars: 1200 });
  assert.equal(res.compacted, true);
  assert.equal(res.framework, "pytest");
});

test("createFileReceiptLedger hydrates dedupe keys across restarts", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-test-rcpt-"));
  try {
    const f = path.join(dir, "doc.txt");
    fs.writeFileSync(f, "line1\n", "utf8");
    const led1 = createFileReceiptLedger({ dataDir: dir });
    const chk1 = led1.checkDuplicate({ op: "write_append", filePath: f, payload: "line1\n", idempotencyKey: "k1" });
    assert.equal(chk1.duplicate, false);
    const sha = led1.computeFileSha256(f);
    led1.record({ op: "write_append", filePath: f, sha256Before: null, sha256After: sha, bytesBefore: 0, bytesAfter: 6, changed: true, key: chk1.key, payloadHash: chk1.payloadHash });

    const led2 = createFileReceiptLedger({ dataDir: dir });
    const chk2 = led2.checkDuplicate({ op: "write_append", filePath: f, payload: "line1\n", idempotencyKey: "k1" });
    assert.equal(chk2.duplicate, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mcpHub lists configured servers, scans configs without crashing, and redacts output", () => {
  const mgr = createMcpHubManager({
    getServersConfig: () => ({
      playwright: { command: "npx", args: ["-y", "@playwright/mcp"], mode: "catalog" }
    }),
    redactText: (s) => redactSecrets(s, { enabled: true }).text
  });
  const list = mgr.listServers();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "playwright");
  assert.equal(list[0].mode, "catalog");
  assert.ok(Array.isArray(scanLocalMcpConfigs({ userHome: os.tmpdir() })));
  mgr.closeAll();
});

test("runDoctor & installAgentRule work cleanly in isolated directories", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-test-doc-"));
  try {
    const doc = await runDoctor({ dataDir: dir, rootDir: dir });
    assert.ok(Array.isArray(doc.checks));
    assert.ok(doc.checks.some((c) => c.name === "node" && c.level === "OK"));

    const ruleRes = installAgentRule({ agent: "antigravity", mention: "TestHub", userHome: dir, scope: "global" });
    assert.equal(ruleRes.ok, true);
    assert.ok(fs.readFileSync(ruleRes.targetFile, "utf8").includes("@TestHub"));

    const claudeRes = installAgentRule({ agent: "claude", mention: "TestHub", userHome: dir, scope: "global" });
    assert.equal(claudeRes.ok, true);
    installAgentRule({ agent: "claude", mention: "TestHub2", userHome: dir, scope: "global" });
    const claudeText = fs.readFileSync(claudeRes.targetFile, "utf8");
    assert.equal(claudeText.includes("@TestHub2"), true);
    assert.equal((claudeText.match(/GEMINI-LOCAL-MASTER-HUB:START/g) || []).length, 1);

    process.env.GEMINI_HUB_NO_NOTIFY = "1";
    assert.equal(notifyDesktop("Test", "Msg"), false);
    delete process.env.GEMINI_HUB_NO_NOTIFY;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
