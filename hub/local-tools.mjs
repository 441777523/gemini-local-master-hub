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
