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

// 3. Pure Node zero-dependency grep_search (supports contextLines & filesOnly)
export function grepSearchSafe({
  rootDir,
  query,
  isRegex = false,
  caseSensitive = false,
  fileGlob = "*",
  maxResults = 80,
  excludeDirs = [],
  contextLines = 0,
  filesOnly = false
}) {
  if (!fs.existsSync(rootDir)) {
    throw new Error(`Directory not found: ${rootDir}`);
  }
  const ctx = Math.max(0, Math.min(5, Number(contextLines) || 0));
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
      const hitIndices = [];
      for (let i = 0; i < lines.length; i++) {
        if (searchRe.test(lines[i])) hitIndices.push(i);
      }
      if (hitIndices.length === 0) continue;
      if (filesOnly) {
        matches.push(rel);
        if (matches.length >= maxResults) {
          truncated = true;
          return;
        }
        continue;
      }
      const hitSet = ctx > 0 ? new Set(hitIndices) : null;
      const emittedLines = ctx > 0 ? new Set() : null;
      for (const i of hitIndices) {
        if (ctx > 0) {
          const lo = Math.max(0, i - ctx);
          const hi = Math.min(lines.length - 1, i + ctx);
          for (let j = lo; j <= hi; j++) {
            if (emittedLines.has(j)) continue;
            emittedLines.add(j);
            const mark = hitSet.has(j) ? ":" : "-";
            matches.push(`${rel}${mark}${j + 1}${mark} ${lines[j].trim().slice(0, 220)}`);
            if (matches.length >= maxResults) {
              truncated = true;
              return;
            }
          }
        } else {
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
    if (/^(https?|socks[45]h?):\/\//i.test(val)) return val;
    if (val.includes("=")) {
      const entries = Object.fromEntries(
        val
          .split(";")
          .map((seg) => seg.trim())
          .filter(Boolean)
          .map((seg) => {
            const idx = seg.indexOf("=");
            return idx > 0 ? [seg.slice(0, idx).trim().toLowerCase(), seg.slice(idx + 1).trim()] : null;
          })
          .filter(Boolean)
      );
      if (entries.https) return /^https?:\/\//i.test(entries.https) ? entries.https : `http://${entries.https}`;
      if (entries.http) return /^https?:\/\//i.test(entries.http) ? entries.http : `http://${entries.http}`;
      if (entries.socks) return /^socks/i.test(entries.socks) ? entries.socks : `socks5h://${entries.socks}`;
      const firstVal = Object.values(entries)[0];
      return firstVal ? `http://${firstVal}` : "";
    }
    return `http://${val}`;
  } catch {
    return "";
  }
}

// Helper: get image dimensions, optionally crop region, and downscale to maxDim via .NET System.Drawing
async function prepareImageForVision(inputPath, tmpDir, maxDim = 1280, crop = null) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const outPath = path.join(tmpDir, `vis_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.jpg`);
  const hasCrop = Boolean(crop && Number.isFinite(crop.width) && Number.isFinite(crop.height) && crop.width > 0 && crop.height > 0);
  const cx = hasCrop ? Math.max(0, Math.round(Number(crop.x) || 0)) : 0;
  const cy = hasCrop ? Math.max(0, Math.round(Number(crop.y) || 0)) : 0;
  const cw = hasCrop ? Math.max(1, Math.round(Number(crop.width))) : 0;
  const ch = hasCrop ? Math.max(1, Math.round(Number(crop.height))) : 0;

  const ps = [
    "Add-Type -AssemblyName System.Drawing",
    `$raw = [System.Drawing.Bitmap]::new('${inputPath.replace(/'/g, "''")}')`,
    "$fw = $raw.Width; $fh = $raw.Height",
    hasCrop
      ? `$rx = [Math]::Min($fw - 1, ${cx}); $ry = [Math]::Min($fh - 1, ${cy}); $rw = [Math]::Max(1, [Math]::Min(${cw}, $fw - $rx)); $rh = [Math]::Max(1, [Math]::Min(${ch}, $fh - $ry)); $src = $raw.Clone([System.Drawing.Rectangle]::new($rx, $ry, $rw, $rh), $raw.PixelFormat); $raw.Dispose()`
      : "$rx = 0; $ry = 0; $rw = $fw; $rh = $fh; $src = $raw",
    "$ow = $src.Width; $oh = $src.Height",
    `$maxD = ${Math.max(256, maxDim)}`,
    "$scale = 1.0",
    "if ($ow -gt $maxD -or $oh -gt $maxD) { $scale = [Math]::Min($maxD / $ow, $maxD / $oh) }",
    "$nw = [Math]::Max(1, [int][Math]::Round($ow * $scale))",
    "$nh = [Math]::Max(1, [int][Math]::Round($oh * $scale))",
    "$dst = [System.Drawing.Bitmap]::new($src, [System.Drawing.Size]::new($nw, $nh))",
    `$dst.Save('${outPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`,
    "$dst.Dispose(); $src.Dispose()",
    `Write-Output "$ow,$oh,$nw,$nh,$rx,$ry,$fw,$fh"`
  ].join("; ");

  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-Command", ps], { timeout: 15000 });
  const [origW, origH, sentW, sentH, cropX, cropY, fullW, fullH] = stdout.trim().split(",").map(Number);
  return {
    jpegPath: outPath,
    origW,
    origH,
    sentW,
    sentH,
    cropApplied: hasCrop ? { x: cropX, y: cropY, width: origW, height: origH, fullWidth: fullW, fullHeight: fullH } : null
  };
}

// 4. Local Vision Inspect via free-tier Gemini Flash API (bypasses client image stripping)
export async function visionInspectGemini({
  imagePath,
  prompt,
  tmpDir,
  model = "gemini-3.5-flash-lite",
  maxDimension = 1280,
  crop = null,
  apiKey,
  fallbackUrl = "",
  fallbackModels
}) {
  const key = apiKey || process.env.GEMINI_API_KEY || "";

  let prepared = null;
  let bodyFile = null;
  try {
    prepared = await prepareImageForVision(imagePath, tmpDir, maxDimension, crop);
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

    fs.mkdirSync(tmpDir, { recursive: true });
    bodyFile = path.join(tmpDir, `vis_req_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.json`);
    fs.writeFileSync(bodyFile, JSON.stringify(payload), "utf8");

    const proxy = await detectProxyUrl();
    let answerText = "";
    let usedModel = model;
    let fallbackUsed = false;
    let primaryErr = null;

    if (key) {
      try {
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
        answerText = (resp.candidates?.[0]?.content?.parts || [])
          .map((p) => p.text || "")
          .filter(Boolean)
          .join("\n")
          .trim();
      } catch (err) {
        primaryErr = err;
      }
    } else {
      primaryErr = new Error("GEMINI_API_KEY not set");
    }

    // Optional fallback OpenAI-compatible vision endpoint (configured via config.json or VISION_FALLBACK_URL)
    const resolvedFallbackUrl = (fallbackUrl || process.env.VISION_FALLBACK_URL || "").trim();
    if (!answerText && resolvedFallbackUrl) {
      const fbModels = Array.isArray(fallbackModels) && fallbackModels.length
        ? fallbackModels
        : (process.env.VISION_FALLBACK_MODELS ? process.env.VISION_FALLBACK_MODELS.split(",").map((s) => s.trim()).filter(Boolean) : ["Kimi-K2.5", "DeepSeek-V4-Flash"]);
      let lastFbErr = null;
      const isLocalFb = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::|\/|$)/i.test(resolvedFallbackUrl);
      for (const fbModel of fbModels) {
        let fbBodyFile = null;
        try {
          const fbPayload = JSON.stringify({
            model: fbModel,
            stream: false,
            max_tokens: 1024,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: `${systemHint}\n\nUser request: ${prompt}` },
                  { type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } }
                ]
              }
            ]
          });
          let fbJson;
          if (!isLocalFb && proxy) {
            fbBodyFile = path.join(tmpDir, `vis_fb_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.json`);
            fs.writeFileSync(fbBodyFile, fbPayload, "utf8");
            const { stdout: fbStdout } = await execFileAsync("curl.exe", [
              "-sS",
              "-X", "POST",
              "-H", "Content-Type: application/json",
              "--data-binary", `@${fbBodyFile}`,
              "--max-time", "35",
              "--proxy", proxy,
              resolvedFallbackUrl
            ], { timeout: 40000 });
            fbJson = JSON.parse(fbStdout);
          } else {
            const fbRes = await fetch(resolvedFallbackUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: fbPayload,
              signal: AbortSignal.timeout(35000)
            });
            if (!fbRes.ok) throw new Error(`HTTP ${fbRes.status}`);
            fbJson = await fbRes.json();
          }
          const txt = String(fbJson?.choices?.[0]?.message?.content || "").trim();
          if (txt) {
            answerText = txt;
            usedModel = fbModel;
            fallbackUsed = true;
            break;
          }
        } catch (fbErr) {
          lastFbErr = fbErr;
        } finally {
          if (fbBodyFile) {
            try { fs.unlinkSync(fbBodyFile); } catch {}
          }
        }
      }
      if (!answerText) {
        throw new Error(`Primary vision failed (${primaryErr?.message || "empty primary response"}); fallback failed (${lastFbErr?.message || "empty"})`);
      }
    } else if (!answerText) {
      throw new Error(`Primary vision failed (${primaryErr?.message || "empty primary response"}); no visionFallbackUrl configured.`);
    }

    return {
      model: usedModel,
      ...(fallbackUsed ? { fallbackUsed: true, primaryError: primaryErr?.message } : {}),
      originalSize: { width: prepared.origW, height: prepared.origH },
      sentSize: { width: prepared.sentW, height: prepared.sentH },
      ...(prepared.cropApplied ? { cropApplied: prepared.cropApplied } : {}),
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
    if (half <= 0) {
      text = text.slice(0, Math.max(0, maxChars));
    } else {
      text = text.slice(0, half) + `\n... [trimmed ${text.length - maxChars} chars; set raw=true to inspect full log] ...\n` + text.slice(-half);
    }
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
    const useSidecar = Boolean(sidecarPath) && (!memoryPath || (mainLineCount + entryLines.length + 2 > maxMainLines));
    const targetPath = useSidecar ? sidecarPath : memoryPath;
    if (!targetPath) {
      throw new Error("Neither memoryPath nor sidecarPath is configured.");
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    if (!fs.existsSync(targetPath)) {
      const header = useSidecar
        ? `# MEMORY (Gemini Shared Sidecar)\n\n> Overflow / Gemini-authored notes (main MEMORY.md stays within ${maxMainLines} lines).\n`
        : `# MEMORY\n`;
      fs.writeFileSync(targetPath, header, "utf8");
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

// =========================================================================
// v2.6.0 Batch Outline, Safe File Management & Project Diagnostics
// =========================================================================

export function batchOutlineSafe(filePaths, resolvePathSafe, { maxItemsPerFile = 60, maxTotalChars = 16000 } = {}) {
  const results = [];
  let usedChars = 0;
  let truncatedCount = 0;

  for (const rawPath of filePaths) {
    if (usedChars >= maxTotalChars) {
      truncatedCount++;
      results.push({ filePath: rawPath, ok: false, skipped: "total char budget reached" });
      continue;
    }
    try {
      const resolved = resolvePathSafe(rawPath);
      const remaining = Math.max(400, maxTotalChars - usedChars);
      const res = codeOutlineSafe(resolved, { maxItems: maxItemsPerFile, maxChars: Math.min(4000, remaining) });
      usedChars += (res.outline || "").length;
      results.push({ ok: true, ...res });
    } catch (err) {
      results.push({ filePath: rawPath, ok: false, error: err?.message || String(err) });
    }
  }
  return { count: results.length, usedChars, maxTotalChars, truncatedCount, results };
}

export function fsManageSafe({
  action,
  sourcePath,
  destPath,
  overwrite = false,
  backupOnDelete = true,
  trashDir,
  resolvePathSafe
}) {
  const src = resolvePathSafe(sourcePath);

  if (action === "mkdir") {
    fs.mkdirSync(src, { recursive: true });
    return { ok: true, action, path: src };
  }

  if (!fs.existsSync(src)) {
    throw new Error(`Source not found: ${src}`);
  }

  if (action === "delete") {
    if (backupOnDelete && trashDir) {
      const normSrc = path.resolve(src).toLowerCase();
      const normTrash = path.resolve(trashDir).toLowerCase();
      const normSrcWithSep = normSrc.endsWith(path.sep) ? normSrc : normSrc + path.sep;
      if (normTrash === normSrc || normTrash.startsWith(normSrcWithSep)) {
        throw new Error(`Refusing to backup-delete a directory containing trashDir (${trashDir}).`);
      }
      fs.mkdirSync(trashDir, { recursive: true });
      const baseName = path.basename(src);
      const trashTarget = path.join(trashDir, `${Date.now()}_${crypto.randomBytes(3).toString("hex")}_${baseName}`);
      try {
        fs.renameSync(src, trashTarget);
      } catch (err) {
        if (err?.code === "EXDEV") {
          fs.cpSync(src, trashTarget, { recursive: true });
          fs.rmSync(src, { recursive: true, force: true });
        } else {
          throw err;
        }
      }
      return { ok: true, action, deleted: src, trashBackup: trashTarget };
    }
    fs.rmSync(src, { recursive: true, force: true });
    return { ok: true, action, deleted: src, permanent: true };
  }

  if (!destPath) {
    throw new Error(`destPath is required for action='${action}'`);
  }
  const dst = resolvePathSafe(destPath);
  const isWin = process.platform === "win32";
  const samePathExact = src === dst;
  const samePathFolded = isWin ? src.toLowerCase() === dst.toLowerCase() : samePathExact;

  if (samePathExact) {
    return { ok: true, action, source: src, destination: dst, noop: true };
  }
  const normSrcForNest = isWin ? path.resolve(src).toLowerCase() : path.resolve(src);
  const normDstForNest = isWin ? path.resolve(dst).toLowerCase() : path.resolve(dst);
  const normSrcPrefix = normSrcForNest.endsWith(path.sep) ? normSrcForNest : normSrcForNest + path.sep;
  if (normDstForNest.startsWith(normSrcPrefix)) {
    throw new Error(`Cannot ${action} a directory into its own subdirectory: ${src} -> ${dst}`);
  }
  if (!samePathFolded && fs.existsSync(dst) && !overwrite) {
    throw new Error(`Destination already exists (set overwrite=true to replace): ${dst}`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });

  if (action === "copy") {
    if (samePathFolded) {
      throw new Error(`Cannot copy a file onto itself: ${src}`);
    }
    fs.cpSync(src, dst, { recursive: true, force: overwrite });
    return { ok: true, action, source: src, destination: dst };
  }

  if (action === "move") {
    if (!samePathFolded && fs.existsSync(dst) && overwrite) {
      fs.rmSync(dst, { recursive: true, force: true });
    }
    try {
      fs.renameSync(src, dst);
    } catch (err) {
      if (err?.code === "EXDEV") {
        fs.cpSync(src, dst, { recursive: true, force: true });
        fs.rmSync(src, { recursive: true, force: true });
      } else {
        throw err;
      }
    }
    return { ok: true, action, source: src, destination: dst };
  }

  throw new Error(`Unsupported fs_manage action: ${action}`);
}

export async function runProjectDiagnostics({ projectDir, kind = "auto", timeoutMs = 45000 }) {
  if (!fs.existsSync(projectDir)) {
    throw new Error(`Project directory not found: ${projectDir}`);
  }

  const hasTsConfig = fs.existsSync(path.join(projectDir, "tsconfig.json"));
  const hasPkgJson = fs.existsSync(path.join(projectDir, "package.json"));
  let resolvedKind = kind;
  if (kind === "auto") {
    if (hasTsConfig) resolvedKind = "tsc";
    else if (hasPkgJson) resolvedKind = "node_syntax";
    else resolvedKind = "node_syntax";
  }

  if (resolvedKind === "tsc") {
    try {
      const { stdout, stderr } = await execFileAsync(
        "cmd.exe",
        ["/c", "npx", "--no-install", "tsc", "--noEmit", "--pretty", "false"],
        { cwd: projectDir, timeout: timeoutMs }
      );
      return { ok: true, kind: "tsc", projectDir, errorCount: 0, output: (stdout || stderr || "0 errors").trim().slice(0, 6000) };
    } catch (err) {
      const combined = `${err.stdout || ""}\n${err.stderr || ""}`.trim();
      const errLines = combined.split(/\r?\n/).filter((l) => /error TS\d+:/i.test(l));
      return {
        ok: false,
        kind: "tsc",
        projectDir,
        errorCount: errLines.length || 1,
        diagnostics: errLines.slice(0, 60),
        rawTail: combined.slice(-4000)
      };
    }
  }

  if (resolvedKind === "eslint") {
    try {
      const { stdout, stderr } = await execFileAsync(
        "cmd.exe",
        ["/c", "npx", "--no-install", "eslint", ".", "--format", "compact"],
        { cwd: projectDir, timeout: timeoutMs }
      );
      return { ok: true, kind: "eslint", projectDir, errorCount: 0, output: (stdout || stderr || "0 issues").trim().slice(0, 6000) };
    } catch (err) {
      const combined = `${err.stdout || ""}\n${err.stderr || ""}`.trim();
      const lines = combined.split(/\r?\n/).filter(Boolean);
      return {
        ok: false,
        kind: "eslint",
        projectDir,
        errorCount: lines.filter((l) => /Error -/i.test(l)).length || 1,
        diagnostics: lines.slice(0, 60)
      };
    }
  }

  if (resolvedKind === "node_syntax") {
    const found = findFilesSafe({ rootDir: projectDir, pattern: "*.*js", maxResults: 120 });
    const jsFiles = found.files.filter((f) => /\.(m?js|cjs)$/i.test(f)).slice(0, 80);
    const errors = [];
    const deadline = Date.now() + Math.max(5000, timeoutMs);
    for (const rel of jsFiles) {
      const remaining = deadline - Date.now();
      if (remaining <= 500) {
        errors.push({ file: rel, error: `Diagnostics timeout exceeded (${timeoutMs}ms)` });
        break;
      }
      const abs = path.join(projectDir, rel);
      try {
        await execFileAsync(process.execPath, ["--check", abs], { cwd: projectDir, timeout: Math.min(10000, remaining) });
      } catch (err) {
        errors.push({ file: rel, error: (err.stderr || err.message || "").trim().slice(0, 400) });
      }
    }
    return {
      ok: errors.length === 0,
      kind: "node_syntax",
      projectDir,
      filesChecked: jsFiles.length,
      errorCount: errors.length,
      diagnostics: errors.slice(0, 40)
    };
  }

  throw new Error(`Unsupported diagnostics kind: ${kind}`);
}

// =========================================================================
// v2.7.0 Batch Search, Parallel Checks, Project Bootstrap & Storage Hygiene
// =========================================================================

export async function batchSearchSafe(queries, resolvePathSafe, { maxTotalChars = 16000 } = {}) {
  const results = [];
  let usedChars = 0;

  for (const q of queries) {
    if (usedChars >= maxTotalChars) {
      results.push({ kind: q.kind, ok: false, skipped: "total char budget reached" });
      continue;
    }
    try {
      const rootDir = resolvePathSafe(q.rootDir);
      let data;
      if (q.kind === "grep") {
        if (!q.query) throw new Error("query is required for kind='grep'");
        data = grepSearchSafe({
          rootDir,
          query: q.query,
          isRegex: Boolean(q.isRegex),
          caseSensitive: Boolean(q.caseSensitive),
          fileGlob: q.fileGlob || "*",
          maxResults: q.maxResults || 40,
          contextLines: q.contextLines || 0,
          filesOnly: Boolean(q.filesOnly)
        });
      } else if (q.kind === "find") {
        data = findFilesSafe({
          rootDir,
          pattern: q.pattern || "*",
          maxResults: q.maxResults || 60
        });
      } else if (q.kind === "git") {
        const mode = q.mode || "status";
        let args = ["-C", rootDir];
        if (mode === "status") args.push("status", "--short", "-b");
        else if (mode === "diff_stat") args.push("diff", "--stat");
        else if (mode === "log") args.push("log", `-n${Math.min(20, q.maxResults || 10)}`, "--oneline");
        else throw new Error(`Unsupported git mode in batch_search: ${mode}`);
        const { stdout } = await execFileAsync("git", args, { cwd: rootDir, timeout: 10000 });
        data = { rootDir, mode, output: (stdout || "").trim() };
      } else {
        throw new Error(`Unsupported batch_search kind: ${q.kind}`);
      }

      const serialized = JSON.stringify(data);
      const remaining = Math.max(500, maxTotalChars - usedChars);
      if (serialized.length > remaining) {
        usedChars = maxTotalChars;
        results.push({ kind: q.kind, ok: true, truncated: true, preview: serialized.slice(0, remaining) });
      } else {
        usedChars += serialized.length;
        results.push({ kind: q.kind, ok: true, ...data });
      }
    } catch (err) {
      results.push({ kind: q.kind, ok: false, error: err?.message || String(err) });
    }
  }
  return { count: results.length, usedChars, maxTotalChars, results };
}

export async function runChecksSafe(checks, resolvePathSafe, { timeoutSec = 45 } = {}) {
  const utf8Prefix = "[Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false); ";
  const settled = await Promise.all(
    checks.map(async (chk, idx) => {
      const name = chk.name || `check_${idx + 1}`;
      const cwd = resolvePathSafe(chk.cwd || "E:\\");
      const t0 = Date.now();
      try {
        const { stdout, stderr } = await execFileAsync(
          "powershell.exe",
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", utf8Prefix + chk.command],
          { cwd, timeout: (chk.timeoutSec || timeoutSec) * 1000, maxBuffer: 2 * 1024 * 1024 }
        );
        const combined = `${stdout || ""}\n${stderr || ""}`.trim();
        const compact = compactLogSafe(combined, { maxChars: 2000, headLines: 12, tailLines: 20 });
        return { name, ok: true, exitCode: 0, durationMs: Date.now() - t0, output: compact.text };
      } catch (err) {
        const combined = `${err.stdout || ""}\n${err.stderr || ""}\n${err.message || ""}`.trim();
        const compact = compactLogSafe(combined, { maxChars: 2500, headLines: 12, tailLines: 25 });
        return { name, ok: false, exitCode: err.code ?? 1, durationMs: Date.now() - t0, output: compact.text };
      }
    })
  );
  const passedCount = settled.filter((r) => r.ok).length;
  return {
    allPassed: passedCount === settled.length,
    passedCount,
    failedCount: settled.length - passedCount,
    results: settled
  };
}

export async function projectBootstrapSafe(projectDir, { memoryPath, sidecarPath, maxChars = 14000 } = {}) {
  if (!fs.existsSync(projectDir)) {
    throw new Error(`Project directory not found: ${projectDir}`);
  }
  const projectName = path.basename(projectDir);
  const entries = fs.readdirSync(projectDir, { withFileTypes: true })
    .slice(0, 50)
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));

  let git = null;
  if (fs.existsSync(path.join(projectDir, ".git"))) {
    try {
      const [st, lg] = await Promise.all([
        execFileAsync("git", ["-C", projectDir, "status", "--short", "-b"], { timeout: 5000 }),
        execFileAsync("git", ["-C", projectDir, "log", "-n5", "--oneline"], { timeout: 5000 })
      ]);
      git = {
        status: (st.stdout || "").trim().split(/\r?\n/).slice(0, 25),
        recentCommits: (lg.stdout || "").trim().split(/\r?\n/).filter(Boolean)
      };
    } catch {}
  }

  let pkg = null;
  const pkgPath = path.join(projectDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const j = JSON.parse(fs.readFileSync(pkgPath, "utf8").replace(/^\uFEFF/, ""));
      pkg = { name: j.name, version: j.version, type: j.type, scripts: j.scripts || {} };
    } catch {}
  }

  const readExcerpt = (filename, maxLines = 50) => {
    const p = path.join(projectDir, filename);
    if (!fs.existsSync(p)) return null;
    try {
      const lines = fs.readFileSync(p, "utf8").split(/\r?\n/);
      return lines.slice(0, maxLines).join("\n").slice(0, 2500);
    } catch {
      return null;
    }
  };

  const docs = {};
  for (const docName of ["AGENTS.md", "README.md", "CLAUDE.md"]) {
    const ex = readExcerpt(docName, 45);
    if (ex) docs[docName] = ex;
  }

  let memoryHits = [];
  try {
    const mem = localMemorySafe({ action: "search", query: projectName, memoryPath, sidecarPath });
    memoryHits = (mem.matches || []).slice(0, 15);
  } catch {}

  const out = { projectDir, projectName, topLevel: entries, git, packageJson: pkg, docs, memoryHits };
  const raw = JSON.stringify(out);
  if (raw.length > maxChars) {
    out.docs = Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, v.slice(0, 800)]));
  }
  return out;
}

export function pruneHubStorage({ auditLog, tasksDir, trashDir, maxAuditBytes = 5 * 1024 * 1024, maxTasks = 100, maxTrashAgeDays = 14 } = {}) {
  const report = { auditTrimmed: false, tasksRemoved: 0, trashRemoved: 0 };
  try {
    if (auditLog && fs.existsSync(auditLog)) {
      const st = fs.statSync(auditLog);
      if (st.size > maxAuditBytes) {
        const keepBytes = Math.floor(maxAuditBytes * 0.4);
        const buf = fs.readFileSync(auditLog);
        let slice = buf.subarray(buf.length - keepBytes);
        const nlIdx = slice.indexOf(0x0a);
        if (nlIdx >= 0 && nlIdx + 1 < slice.length) {
          slice = slice.subarray(nlIdx + 1);
        }
        fs.writeFileSync(auditLog, slice);
        report.auditTrimmed = true;
      }
    }
  } catch {}

  try {
    if (tasksDir && fs.existsSync(tasksDir)) {
      const files = fs.readdirSync(tasksDir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => {
          const full = path.join(tasksDir, f);
          try {
            return { name: f, full, mtime: fs.statSync(full).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime);
      for (const f of files.slice(maxTasks)) {
        try {
          const t = JSON.parse(fs.readFileSync(f.full, "utf8"));
          if (t.status === "running") continue;
          fs.rmSync(f.full, { force: true });
          report.tasksRemoved++;
        } catch {}
      }
    }
  } catch {}

  try {
    if (trashDir && fs.existsSync(trashDir)) {
      const cutoff = Date.now() - maxTrashAgeDays * 86400 * 1000;
      for (const name of fs.readdirSync(trashDir)) {
        const full = path.join(trashDir, name);
        try {
          if (fs.statSync(full).mtimeMs < cutoff) {
            fs.rmSync(full, { recursive: true, force: true });
            report.trashRemoved++;
          }
        } catch {}
      }
    }
  } catch {}

  return report;
}


