import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

const DEFAULT_EXCLUDES = new Set([
  ".git",
  "node_modules",
  "library",
  "temp",
  "build",
  "dist",
  ".next",
  "__pycache__",
  ".venv",
  "venv",
  "tmp_captures",
  "_backup"
]);

function execFileAsync(exe, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { maxBuffer: 16 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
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

// 1. Safe surgical edit_file (preserves UTF-8 BOM and CRLF/LF)
export function editFileSafe({ filePath, target, replacement, replaceAll = false, dryRun = false }) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  const buf = fs.readFileSync(filePath);
  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const raw = (hasBom ? buf.subarray(3) : buf).toString("utf8");
  const isCrlf = raw.includes("\r\n");

  // Normalize to LF for matching so callers never trip over CRLF vs LF
  const normRaw = raw.replace(/\r\n/g, "\n");
  const normTarget = target.replace(/\r\n/g, "\n");
  const normReplacement = replacement.replace(/\r\n/g, "\n");

  if (!normTarget) throw new Error("target must be a non-empty string.");

  let count = 0;
  let pos = 0;
  while (true) {
    const idx = normRaw.indexOf(normTarget, pos);
    if (idx === -1) break;
    count++;
    pos = idx + normTarget.length;
  }

  if (count === 0) {
    return { ok: false, error: "Target text not found in file.", matchCount: 0 };
  }
  if (count > 1 && !replaceAll) {
    return {
      ok: false,
      error: `Target matched ${count} times. Provide more surrounding context or set replaceAll=true.`,
      matchCount: count
    };
  }

  const nextNorm = replaceAll
    ? normRaw.split(normTarget).join(normReplacement)
    : normRaw.replace(normTarget, () => normReplacement);

  const restored = isCrlf ? nextNorm.replace(/\n/g, "\r\n") : nextNorm;
  const outBuf = hasBom
    ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(restored, "utf8")])
    : Buffer.from(restored, "utf8");

  const replacedCount = replaceAll ? count : 1;
  if (!dryRun) {
    fs.writeFileSync(filePath, outBuf);
  }
  return {
    ok: true,
    dryRun,
    filePath,
    replacedCount,
    preservedEol: isCrlf ? "CRLF" : "LF",
    preservedBom: hasBom,
    bytesBefore: buf.length,
    bytesAfter: outBuf.length
  };
}

// Simple wildcard (* and ?) matcher
function globToRegex(pattern) {
  const esc = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${esc}$`, "i");
}

// 2. Pure Node recursive find_files
export function findFilesSafe({ rootDir, pattern = "*", maxResults = 100, excludeDirs = [] }) {
  if (!fs.existsSync(rootDir)) {
    throw new Error(`Directory not found: ${rootDir}`);
  }
  const excludes = new Set([...DEFAULT_EXCLUDES, ...excludeDirs.map((d) => d.toLowerCase())]);
  const re = globToRegex(pattern);
  const results = [];
  let scannedDirs = 0;
  let truncated = false;

  function walk(dir) {
    if (results.length >= maxResults) {
      truncated = true;
      return;
    }
    scannedDirs++;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (results.length >= maxResults) {
        truncated = true;
        return;
      }
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!excludes.has(e.name.toLowerCase())) {
          walk(full);
        }
      } else if (e.isFile()) {
        const rel = path.relative(rootDir, full);
        if (re.test(e.name) || re.test(rel.replace(/\\/g, "/"))) {
          results.push(rel.replace(/\\/g, "/"));
        }
      }
    }
  }

  walk(rootDir);
  return { rootDir, pattern, count: results.length, truncated, scannedDirs, files: results };
}

// 3. Pure Node zero-dependency grep_search
export function grepSearchSafe({
  rootDir,
  query,
  isRegex = false,
  caseSensitive = false,
  fileGlob = "*",
  maxResults = 80,
  excludeDirs = []
}) {
  if (!fs.existsSync(rootDir)) {
    throw new Error(`Directory not found: ${rootDir}`);
  }
  const excludes = new Set([...DEFAULT_EXCLUDES, ...excludeDirs.map((d) => d.toLowerCase())]);
  const fileRe = globToRegex(fileGlob);
  const searchRe = isRegex
    ? new RegExp(query, caseSensitive ? "" : "i")
    : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), caseSensitive ? "" : "i");

  const matches = [];
  let filesSearched = 0;
  let truncated = false;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;

  function walk(dir) {
    if (matches.length >= maxResults) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (matches.length >= maxResults) {
        truncated = true;
        return;
      }
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!excludes.has(e.name.toLowerCase())) walk(full);
        continue;
      }
      if (!e.isFile() || !fileRe.test(e.name)) continue;

      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      if (stat.size === 0 || stat.size > MAX_FILE_BYTES) continue;

      let buf;
      try {
        buf = fs.readFileSync(full);
      } catch {
        continue;
      }
      // Skip binary files (NUL byte in first 4KB)
      const probeLen = Math.min(buf.length, 4096);
      let isBin = false;
      for (let i = 0; i < probeLen; i++) {
        if (buf[i] === 0) {
          isBin = true;
          break;
        }
      }
      if (isBin) continue;

      filesSearched++;
      const lines = buf.toString("utf8").split(/\r?\n/);
      const rel = path.relative(rootDir, full).replace(/\\/g, "/");
      for (let i = 0; i < lines.length; i++) {
        if (searchRe.test(lines[i])) {
          matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 220)}`);
          if (matches.length >= maxResults) {
            truncated = true;
            return;
          }
        }
      }
    }
  }

  walk(rootDir);
  return { rootDir, query, matchCount: matches.length, filesSearched, truncated, matches };
}

// Helper: detect Windows system proxy if HTTPS_PROXY isn't explicitly set
export async function detectProxyUrl() {
  if (process.env.HTTPS_PROXY) return process.env.HTTPS_PROXY;
  if (process.env.HTTP_PROXY) return process.env.HTTP_PROXY;
  try {
    const { stdout } = await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-Command",
      "$p = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -ErrorAction SilentlyContinue; if ($p.ProxyEnable -eq 1 -and $p.ProxyServer) { $p.ProxyServer }"
    ], { timeout: 5000 });
    const val = stdout.trim();
    if (!val) return "";
    return val.startsWith("http") ? val : `http://${val}`;
  } catch {
    return "";
  }
}

// Helper: get image dimensions and optionally downscale to maxDim via .NET System.Drawing
async function prepareImageForVision(inputPath, tmpDir, maxDim = 1280) {
  const outPath = path.join(tmpDir, `vis_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.jpg`);
  const ps = [
    "Add-Type -AssemblyName System.Drawing",
    `$src = [System.Drawing.Bitmap]::new('${inputPath.replace(/'/g, "''")}')`,
    "$ow = $src.Width; $oh = $src.Height",
    `$maxD = ${Math.max(256, maxDim)}`,
    "$scale = 1.0",
    "if ($ow -gt $maxD -or $oh -gt $maxD) { $scale = [Math]::Min($maxD / $ow, $maxD / $oh) }",
    "$nw = [Math]::Max(1, [int][Math]::Round($ow * $scale))",
    "$nh = [Math]::Max(1, [int][Math]::Round($oh * $scale))",
    "$dst = [System.Drawing.Bitmap]::new($src, [System.Drawing.Size]::new($nw, $nh))",
    `$dst.Save('${outPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`,
    "$dst.Dispose(); $src.Dispose()",
    `Write-Output "$ow,$oh,$nw,$nh"`
  ].join("; ");

  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { timeout: 15000 });
  const [origW, origH, sentW, sentH] = stdout.trim().split(",").map(Number);
  return { jpegPath: outPath, origW, origH, sentW, sentH };
}

// 4. Local Vision Inspect via free-tier Gemini Flash API (bypasses client image stripping)
export async function visionInspectGemini({
  imagePath,
  prompt,
  tmpDir,
  model = "gemini-3.5-flash-lite",
  maxDimension = 1280,
  apiKey
}) {
  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error("GEMINI_API_KEY is not set in environment or config.json.");
  }

  let prepared = null;
  let bodyFile = null;
  try {
    prepared = await prepareImageForVision(imagePath, tmpDir, maxDimension);
    const b64 = fs.readFileSync(prepared.jpegPath).toString("base64");
    const systemHint = [
      `Image original resolution: ${prepared.origW}x${prepared.origH} pixels.`,
      `IMPORTANT: Whenever the user asks for UI element coordinates (x, y) or a click target, you MUST ALWAYS return normalized coordinates in the 0 to 1000 range (top-left origin 0,0; bottom-right 1000,1000) — NEVER raw pixel coordinates — and include a compact JSON object in the exact format {"x": 0..1000, "y": 0..1000} (for example {"x": 500, "y": 850}) where x is horizontal (0=left, 1000=right) and y is vertical (0=top, 1000=bottom).`
    ].join(" ");

    const payload = {
      contents: [
        {
          parts: [
            { text: `${systemHint}\n\nUser request: ${prompt}` },
            { inline_data: { mime_type: "image/jpeg", data: b64 } }
          ]
        }
      ],
      generationConfig: { temperature: 0.1 }
    };

    bodyFile = path.join(tmpDir, `vis_req_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.json`);
    fs.writeFileSync(bodyFile, JSON.stringify(payload), "utf8");

    const proxy = await detectProxyUrl();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const curlArgs = [
      "-sS",
      "-X", "POST",
      "-H", "Content-Type: application/json",
      "--data-binary", `@${bodyFile}`,
      "--max-time", "45"
    ];
    if (proxy) {
      curlArgs.push("--proxy", proxy);
    }
    curlArgs.push(url);

    const { stdout } = await execFileAsync("curl.exe", curlArgs, { timeout: 50000 });
    const resp = JSON.parse(stdout);
    if (resp.error) {
      throw new Error(`Gemini API error ${resp.error.code || ""}: ${resp.error.message || JSON.stringify(resp.error)}`);
    }
    const answerText = (resp.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || "")
      .filter(Boolean)
      .join("\n")
      .trim();

    return {
      model,
      originalSize: { width: prepared.origW, height: prepared.origH },
      sentSize: { width: prepared.sentW, height: prepared.sentH },
      answer: answerText || "(empty model response)"
    };
  } finally {
    if (prepared?.jpegPath) fs.rmSync(prepared.jpegPath, { force: true });
    if (bodyFile) fs.rmSync(bodyFile, { force: true });
  }
}

// 5. Zero-dependency code outline extractor (saves 80-90% context on large files)
export function codeOutlineSafe(filePath, { maxItems = 200, maxChars = 12000 } = {}) {
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const ext = path.extname(filePath).toLowerCase();
  const items = [];

  if (ext === ".json") {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        for (const key of Object.keys(obj).slice(0, maxItems)) {
          const val = obj[key];
          const kind = Array.isArray(val) ? `array(${val.length})` : (val === null ? "null" : typeof val);
          const idx = lines.findIndex((l) => l.includes(`"${key}"`));
          items.push({ line: idx >= 0 ? idx + 1 : 1, kind: "key", text: `${key}: ${kind}` });
        }
      }
    } catch {}
  } else if (ext === ".md" || ext === ".markdown") {
    for (let i = 0; i < lines.length && items.length < maxItems; i++) {
      const m = lines[i].match(/^(#{1,4})\s+(.+?)\s*$/);
      if (m) items.push({ line: i + 1, kind: `h${m[1].length}`, text: m[0].slice(0, 120) });
    }
  } else {
    const patterns = [
      { kind: "class", re: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:public\s+|private\s+|internal\s+)?class\s+([A-Za-z_$][\w$]*)/ },
      { kind: "interface", re: /^\s*(?:export\s+)?(?:interface|type|enum|struct|trait)\s+([A-Za-z_$][\w$]*)/ },
      { kind: "function", re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([A-Za-z_$][\w$]*)\s*\(/ },
      { kind: "def", re: /^\s*(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*\(/ },
      { kind: "func", re: /^\s*func\s+(?:\([^)]+\)\s+)?([A-Za-z_][\w]*)\s*\(/ },
      { kind: "const_fn", re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
      { kind: "method", re: /^\s*(?:public|private|protected|static|async|override|readonly|\s){0,3}(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*[^={]+)?\s*\{/ },
      { kind: "ps_fn", re: /^\s*function\s+([A-Za-z_-][\w-]*)/i },
      { kind: "mcp_tool", re: /^\s*server\.tool\(\s*["']([^"']+)["']/ }
    ];
    const skipNames = new Set(["if", "for", "while", "switch", "catch", "constructor", "return", "else", "try"]);
    for (let i = 0; i < lines.length && items.length < maxItems; i++) {
      const line = lines[i];
      if (!line.trim() || line.trim().startsWith("//") || line.trim().startsWith("*")) continue;
      for (const p of patterns) {
        const m = line.match(p.re);
        if (m) {
          if (p.kind === "method" && skipNames.has(m[1])) break;
          items.push({ line: i + 1, kind: p.kind, text: line.trim().slice(0, 120) });
          break;
        }
      }
    }
  }

  const outLines = items.map((it) => `L${it.line} [${it.kind}] ${it.text}`);
  let outline = outLines.join("\n");
  let truncated = false;
  if (outline.length > maxChars) {
    outline = outline.slice(0, maxChars) + "\n... [outline truncated]";
    truncated = true;
  }

  return {
    filePath,
    totalLines: lines.length,
    symbolCount: items.length,
    truncated,
    outline: outline || "(no structural symbols detected; use read_file with line ranges)"
  };
}

// 6. Batch read multiple files / line ranges in a single MCP round-trip
export function batchReadSafe(items, resolvePathSafe, { maxTotalChars = 14000 } = {}) {
  const results = [];
  let remaining = maxTotalChars;

  for (const item of items.slice(0, 10)) {
    const startLine = Math.max(1, item.startLine || 1);
    const endLine = Math.max(startLine, item.endLine || (startLine + 120));
    try {
      const resolved = resolvePathSafe(item.filePath);
      const lines = fs.readFileSync(resolved, "utf8").split(/\r?\n/);
      const slice = lines.slice(startLine - 1, endLine);
      let body = slice.map((l, idx) => `${startLine + idx}: ${l}`).join("\n");
      let truncated = false;
      if (remaining <= 0) {
        body = "(skipped: batch character budget reached)";
        truncated = true;
      } else if (body.length > remaining) {
        body = body.slice(0, remaining) + "\n... [batch budget truncated]";
        truncated = true;
        remaining = 0;
      } else {
        remaining -= body.length;
      }
      results.push({
        ok: true,
        filePath: resolved,
        startLine,
        endLine: Math.min(endLine, lines.length),
        totalLines: lines.length,
        truncated,
        content: body
      });
    } catch (err) {
      results.push({
        ok: false,
        filePath: item.filePath,
        error: err.message
      });
    }
  }

  return { count: results.length, maxTotalChars, results };
}

// 7. Atomic multi-file / multi-hunk surgical edit (preserves CRLF/LF & UTF-8 BOM)
export function batchEditSafe(edits, resolvePathSafe, { dryRun = false } = {}) {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new Error("edits array must be non-empty.");
  }
  if (edits.length > 20) {
    throw new Error("Maximum 20 edits per batch_edit call.");
  }

  // Stage 1: in-memory simulation across all files (atomic validation)
  const fileStates = new Map();
  const plan = [];

  for (let i = 0; i < edits.length; i++) {
    const e = edits[i];
    if (!e || typeof e.target !== "string" || !e.target.length) {
      throw new Error(`Edit #${i + 1}: target must be a non-empty string.`);
    }
    const resolved = resolvePathSafe(e.filePath);
    if (!fileStates.has(resolved)) {
      const rawBuf = fs.readFileSync(resolved);
      const hasBom = rawBuf.length >= 3 && rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf;
      const rawText = (hasBom ? rawBuf.subarray(3) : rawBuf).toString("utf8");
      const usesCrlf = rawText.includes("\r\n");
      const norm = rawText.replace(/\r\n/g, "\n");
      fileStates.set(resolved, { hasBom, usesCrlf, norm, bytesBefore: rawBuf.length, editCount: 0 });
    }

    const st = fileStates.get(resolved);
    const normTarget = e.target.replace(/\r\n/g, "\n");
    const normRep = (e.replacement ?? "").replace(/\r\n/g, "\n");
    const parts = st.norm.split(normTarget);
    const matchCount = parts.length - 1;

    if (matchCount === 0) {
      throw new Error(`Edit #${i + 1} (${resolved}): target text not found. Atomic batch aborted (no files modified).`);
    }
    if (matchCount > 1 && !e.replaceAll) {
      throw new Error(`Edit #${i + 1} (${resolved}): target matched ${matchCount} times; set replaceAll=true or provide more context. Atomic batch aborted.`);
    }

    st.norm = e.replaceAll ? parts.join(normRep) : (parts[0] + normRep + parts.slice(1).join(normTarget));
    st.editCount += 1;
    plan.push({ index: i + 1, filePath: resolved, replacedCount: e.replaceAll ? matchCount : 1 });
  }

  // Stage 2: commit all validated files
  const filesSummary = [];
  for (const [resolved, st] of fileStates.entries()) {
    const outText = st.usesCrlf ? st.norm.replace(/\n/g, "\r\n") : st.norm;
    const outBuf = st.hasBom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(outText, "utf8")]) : Buffer.from(outText, "utf8");
    if (!dryRun) {
      fs.writeFileSync(resolved, outBuf);
    }
    filesSummary.push({
      filePath: resolved,
      editsApplied: st.editCount,
      preservedEol: st.usesCrlf ? "CRLF" : "LF",
      preservedBom: st.hasBom,
      bytesBefore: st.bytesBefore,
      bytesAfter: outBuf.length
    });
  }

  return { ok: true, dryRun, totalEdits: plan.length, files: filesSummary, details: plan };
}

// 8. Zero-API-cost smart log compaction (preserves head + error/warning lines + tail)
export function compactLogSafe(rawText, { maxChars = 6000, headLines = 30, tailLines = 45 } = {}) {
  if (!rawText || typeof rawText !== "string") {
    return { compacted: false, originalChars: 0, text: "" };
  }
  if (rawText.length <= maxChars) {
    return { compacted: false, originalChars: rawText.length, text: rawText };
  }

  const lines = rawText.split(/\r?\n/);
  const total = lines.length;
  const keepIdx = new Set();

  for (let i = 0; i < Math.min(headLines, total); i++) keepIdx.add(i);
  for (let i = Math.max(0, total - tailLines); i < total; i++) keepIdx.add(i);

  const errRe = /\b(error|err!|exception|fatal|failed|failure|traceback|syntaxerror|typeerror|referenceerror|enoent|econnrefused|unhandled|exit code [1-9])\b|报错|失败|异常/i;
  let errHits = 0;
  for (let i = headLines; i < Math.max(headLines, total - tailLines); i++) {
    if (errRe.test(lines[i])) {
      errHits++;
      if (i > 0) keepIdx.add(i - 1);
      keepIdx.add(i);
      if (i + 1 < total) keepIdx.add(i + 1);
      if (errHits >= 40) break;
    }
  }

  const sorted = [...keepIdx].sort((a, b) => a - b);
  const out = [];
  let prev = -1;
  for (const idx of sorted) {
    if (prev !== -1 && idx > prev + 1) {
      out.push(`... [omitted ${idx - prev - 1} lines] ...`);
    }
    out.push(`${idx + 1}: ${lines[idx]}`);
    prev = idx;
  }

  let text = out.join("\n");
  if (text.length > maxChars) {
    const half = Math.floor(maxChars / 2) - 40;
    text = text.slice(0, half) + `\n... [trimmed ${text.length - maxChars} chars; set raw=true to inspect full log] ...\n` + text.slice(-half);
  }

  return {
    compacted: true,
    originalChars: rawText.length,
    originalLines: total,
    errorLinesMatched: errHits,
    text
  };
}

// 9. Safe shared local memory bridge (read/search MEMORY.md, guarded append with 100-line overflow to sidecar)
export function localMemorySafe({ action = "read", query = "", entry = "", memoryPath, sidecarPath, maxMainLines = 100 }) {
  const readIfExists = (p) => (p && fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "");

  if (action === "read") {
    const mainText = readIfExists(memoryPath);
    const sideText = readIfExists(sidecarPath);
    return {
      ok: true,
      action: "read",
      memoryPath,
      mainLines: mainText ? mainText.split(/\r?\n/).length : 0,
      sidecarPath,
      sidecarLines: sideText ? sideText.split(/\r?\n/).length : 0,
      mainContent: mainText || "(MEMORY.md not found)",
      sidecarContent: sideText || ""
    };
  }

  if (action === "search") {
    if (!query || !query.trim()) throw new Error("query is required for action='search'.");
    const q = query.trim().toLowerCase();
    const hits = [];
    for (const [label, p] of [["MEMORY.md", memoryPath], ["MEMORY.gemini.md", sidecarPath]]) {
      const txt = readIfExists(p);
      if (!txt) continue;
      txt.split(/\r?\n/).forEach((line, idx) => {
        if (line.toLowerCase().includes(q)) {
          hits.push(`${label}:${idx + 1}: ${line}`);
        }
      });
    }
    return { ok: true, action: "search", query, matchCount: hits.length, matches: hits.slice(0, 60) };
  }

  if (action === "append") {
    const cleaned = (entry || "").trim();
    if (!cleaned) throw new Error("entry is required for action='append'.");
    const entryLines = cleaned.split(/\r?\n/);
    if (entryLines.length > 10) {
      throw new Error(`Append rejected: entry has ${entryLines.length} lines (max 10 lines per append to keep memory concise).`);
    }
    const today = new Date().toISOString().slice(0, 10);
    const formatted = cleaned.startsWith("## ") || cleaned.startsWith("- ")
      ? `\n${cleaned}\n`
      : `\n## [${today}] Gemini Note\n- ${cleaned}\n`;

    const mainText = readIfExists(memoryPath);
    const mainLineCount = mainText ? mainText.split(/\r?\n/).length : 0;
    const useSidecar = !memoryPath || (mainLineCount + entryLines.length + 2 > maxMainLines);
    const targetPath = useSidecar ? sidecarPath : memoryPath;

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, `# MEMORY (Gemini Shared Sidecar)\n\n> Overflow / Gemini-authored notes (main MEMORY.md stays within ${maxMainLines} lines).\n`, "utf8");
    }
    fs.appendFileSync(targetPath, formatted, "utf8");
    return {
      ok: true,
      action: "append",
      targetPath,
      routedToSidecar: useSidecar,
      reason: useSidecar ? `Main MEMORY.md has ${mainLineCount} lines (threshold ${maxMainLines}); safely appended to sidecar.` : "Appended to main MEMORY.md."
    };
  }

  throw new Error(`Unsupported action: ${action}`);
}
