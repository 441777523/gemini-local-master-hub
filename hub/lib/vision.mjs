import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileAsync, execPowershellAsync, buildPowershellInvocation } from "./exec-utils.mjs";

// Helper: detect system proxy if HTTPS_PROXY isn't explicitly set (Windows registry on win32; env on macOS/Linux)
export async function detectProxyUrl() {
  if (process.env.HTTPS_PROXY) return process.env.HTTPS_PROXY;
  if (process.env.HTTP_PROXY) return process.env.HTTP_PROXY;
  if (process.env.https_proxy) return process.env.https_proxy;
  if (process.env.http_proxy) return process.env.http_proxy;
  if (process.platform !== "win32") return "";
  try {
    const { stdout } = await execPowershellAsync([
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

// Pure-Node PNG/JPEG header parser so non-Windows hosts report accurate dimensions and MIME type
function detectImageMeta(filePath) {
  try {
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.allocUnsafe(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (n >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { mimeType: "image/png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (n >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 2 <= n) {
        if (buf[i] !== 0xff) { i++; continue; }
        while (i < n && buf[i] === 0xff) i++;
        if (i >= n) break;
        const marker = buf[i];
        i++;
        // Stuffed 0x00, TEM (0x01), RST0..RST7 (0xD0..0xD7), SOI (0xD8), EOI (0xD9) carry no length field
        if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) continue;
        if (i + 2 > n) break;
        const segLen = buf.readUInt16BE(i);
        if (segLen < 2) break;
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
          if (i + 7 <= n) {
            return { mimeType: "image/jpeg", height: buf.readUInt16BE(i + 3), width: buf.readUInt16BE(i + 5) };
          }
          break;
        }
        i += segLen;
      }
      return { mimeType: "image/jpeg", width: 0, height: 0 };
    }
    if (n >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      return { mimeType: "image/webp", width: 0, height: 0 };
    }
  } catch {}
  return { mimeType: "image/jpeg", width: 0, height: 0 };
}

// Helper: get image dimensions, optionally crop region, and downscale to maxDim (Windows .NET, Python Pillow, macOS sips, or raw fallback)
async function prepareImageForVision(inputPath, tmpDir, maxDim = 1280, crop = null) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const outPath = path.join(tmpDir, `vis_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.jpg`);
  const hasCrop = Boolean(crop && Number.isFinite(crop.width) && Number.isFinite(crop.height) && crop.width > 0 && crop.height > 0);
  if (process.platform !== "win32") {
    const origMeta = detectImageMeta(inputPath);
    const cx = hasCrop ? Math.max(0, Math.round(Number(crop.x) || 0)) : 0;
    const cy = hasCrop ? Math.max(0, Math.round(Number(crop.y) || 0)) : 0;
    const cw = hasCrop ? Math.max(1, Math.round(Number(crop.width))) : 0;
    const ch = hasCrop ? Math.max(1, Math.round(Number(crop.height))) : 0;

    // Try Python3 + Pillow first when crop is requested or on Linux for accurate crop + downscale
    if (hasCrop || process.platform !== "darwin") {
      try {
        const pyCode = [
          "import json, os, sys",
          "from PIL import Image",
          "im = Image.open(os.environ['HUB_VIS_IN'])",
          "fw, fh = im.size",
          "has_crop = os.environ.get('HUB_VIS_CROP') == '1'",
          "cx, cy, cw, ch = int(os.environ['HUB_VIS_CX']), int(os.environ['HUB_VIS_CY']), int(os.environ['HUB_VIS_CW']), int(os.environ['HUB_VIS_CH'])",
          "rx, ry, rw, rh = 0, 0, fw, fh",
          "if has_crop and cw > 0 and ch > 0:",
          "    rx = min(max(0, cx), max(0, fw - 1))",
          "    ry = min(max(0, cy), max(0, fh - 1))",
          "    rw = max(1, min(cw, fw - rx))",
          "    rh = max(1, min(ch, fh - ry))",
          "    im = im.crop((rx, ry, rx + rw, ry + rh))",
          "max_d = max(256, int(os.environ['HUB_VIS_MAX']))",
          "sw, sh = im.size",
          "if max_d > 0 and (sw > max_d or sh > max_d):",
          "    scale = min(max_d / float(sw), max_d / float(sh))",
          "    sw, sh = max(1, round(sw * scale)), max(1, round(sh * scale))",
          "    im = im.resize((sw, sh))",
          "if im.mode not in ('RGB', 'L'): im = im.convert('RGB')",
          "im.save(os.environ['HUB_VIS_OUT'], format='JPEG', quality=84)",
          "print(json.dumps({'origW': fw, 'origH': fh, 'sentW': sw, 'sentH': sh, 'crop': {'x': rx, 'y': ry, 'width': rw, 'height': rh} if has_crop else None}))"
        ].join("\n");
        const { stdout } = await execFileAsync("python3", ["-c", pyCode], {
          timeout: 15000,
          env: {
            ...process.env,
            HUB_VIS_IN: inputPath,
            HUB_VIS_OUT: outPath,
            HUB_VIS_MAX: String(Math.max(256, maxDim || 1280)),
            HUB_VIS_CROP: hasCrop ? "1" : "0",
            HUB_VIS_CX: String(cx),
            HUB_VIS_CY: String(cy),
            HUB_VIS_CW: String(cw),
            HUB_VIS_CH: String(ch)
          }
        });
        const meta = JSON.parse(stdout.trim());
        return {
          jpegPath: outPath,
          mimeType: "image/jpeg",
          origW: meta.origW,
          origH: meta.origH,
          sentW: meta.sentW,
          sentH: meta.sentH,
          cropApplied: meta.crop || null
        };
      } catch {}
    }

    if (process.platform === "darwin") {
      try {
        let sipsInput = inputPath;
        let appliedCrop = null;
        if (hasCrop && origMeta.width > 0 && origMeta.height > 0) {
          const rx = Math.min(Math.max(0, cx), Math.max(0, origMeta.width - 1));
          const ry = Math.min(Math.max(0, cy), Math.max(0, origMeta.height - 1));
          const rw = Math.max(1, Math.min(cw, origMeta.width - rx));
          const rh = Math.max(1, Math.min(ch, origMeta.height - ry));
          await execFileAsync("sips", ["-c", String(rh), String(rw), "--cropOffset", String(ry), String(rx), inputPath, "--out", outPath], { timeout: 15000 });
          sipsInput = outPath;
          appliedCrop = { x: rx, y: ry, width: rw, height: rh };
        }
        await execFileAsync("sips", ["-s", "format", "jpeg", "-Z", String(Math.max(256, maxDim)), sipsInput, "--out", outPath], { timeout: 15000 });
        const sentMeta = detectImageMeta(outPath);
        return {
          jpegPath: outPath,
          mimeType: sentMeta.mimeType || "image/jpeg",
          origW: origMeta.width,
          origH: origMeta.height,
          sentW: sentMeta.width || (appliedCrop ? appliedCrop.width : origMeta.width),
          sentH: sentMeta.height || (appliedCrop ? appliedCrop.height : origMeta.height),
          cropApplied: appliedCrop
        };
      } catch {}
    }
    fs.copyFileSync(inputPath, outPath);
    return {
      jpegPath: outPath,
      mimeType: origMeta.mimeType || "image/jpeg",
      origW: origMeta.width,
      origH: origMeta.height,
      sentW: origMeta.width,
      sentH: origMeta.height,
      cropApplied: null,
      ...(hasCrop ? { cropSkippedReason: "Image processing backend (Pillow/sips) unavailable on host" } : {})
    };
  }
  const cx = hasCrop ? Math.max(0, Math.round(Number(crop.x) || 0)) : 0;
  const cy = hasCrop ? Math.max(0, Math.round(Number(crop.y) || 0)) : 0;
  const cw = hasCrop ? Math.max(1, Math.round(Number(crop.width))) : 0;
  const ch = hasCrop ? Math.max(1, Math.round(Number(crop.height))) : 0;

  const ps = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Drawing",
    "$raw = $null; $src = $null; $dst = $null",
    "try {",
    "  $raw = [System.Drawing.Bitmap]::new($env:HUB_VIS_IN)",
    "  $fw = $raw.Width; $fh = $raw.Height",
    hasCrop
      ? `  $rx = [Math]::Min($fw - 1, ${cx}); $ry = [Math]::Min($fh - 1, ${cy}); $rw = [Math]::Max(1, [Math]::Min(${cw}, $fw - $rx)); $rh = [Math]::Max(1, [Math]::Min(${ch}, $fh - $ry)); $src = $raw.Clone([System.Drawing.Rectangle]::new($rx, $ry, $rw, $rh), $raw.PixelFormat)`
      : "  $rx = 0; $ry = 0; $rw = $fw; $rh = $fh; $src = $raw",
    "  $ow = $src.Width; $oh = $src.Height",
    `  $maxD = ${Math.max(256, maxDim)}`,
    "  $scale = 1.0",
    "  if ($ow -gt $maxD -or $oh -gt $maxD) { $scale = [Math]::Min($maxD / $ow, $maxD / $oh) }",
    "  $nw = [Math]::Max(1, [int][Math]::Round($ow * $scale))",
    "  $nh = [Math]::Max(1, [int][Math]::Round($oh * $scale))",
    "  $dst = [System.Drawing.Bitmap]::new($src, [System.Drawing.Size]::new($nw, $nh))",
    "  $dst.Save($env:HUB_VIS_OUT, [System.Drawing.Imaging.ImageFormat]::Jpeg)",
    '  Write-Output "$ow,$oh,$nw,$nh,$rx,$ry,$fw,$fh"',
    "} finally {",
    "  if ($dst) { $dst.Dispose() }",
    "  if ($src -and -not [object]::ReferenceEquals($src, $raw)) { $src.Dispose() }",
    "  if ($raw) { $raw.Dispose() }",
    "}"
  ].join("\r\n");

  const inv = buildPowershellInvocation(ps, { tmpDir, prefix: "vis_prep" });
  try {
    const { stdout } = await execPowershellAsync(inv.args, {
      timeout: 15000,
      env: { ...process.env, HUB_VIS_IN: inputPath, HUB_VIS_OUT: outPath }
    });
    const [origW, origH, sentW, sentH, cropX, cropY, fullW, fullH] = stdout.trim().split(",").map(Number);
    return {
      jpegPath: outPath,
      origW,
      origH,
      sentW,
      sentH,
      cropApplied: hasCrop ? { x: cropX, y: cropY, width: origW, height: origH, fullWidth: fullW, fullHeight: fullH } : null
    };
  } finally {
    inv.cleanup();
  }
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
  proxyUrl = "",
  fallbackUrl = "",
  fallbackModels
}) {
  const key = apiKey || process.env.GEMINI_API_KEY || "";

  let prepared = null;
  let bodyFile = null;
  let curlCfgFile = null;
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
            { inline_data: { mime_type: prepared.mimeType || "image/jpeg", data: b64 } }
          ]
        }
      ],
      generationConfig: { temperature: 0.1 }
    };

    fs.mkdirSync(tmpDir, { recursive: true });
    bodyFile = path.join(tmpDir, `vis_req_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.json`);
    fs.writeFileSync(bodyFile, JSON.stringify(payload), "utf8");

    const proxy = (proxyUrl || process.env.VISION_PROXY_URL || "").trim() || (await detectProxyUrl());
    let answerText = "";
    let usedModel = model;
    let fallbackUsed = false;
    let primaryErr = null;

    if (key) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        // Pass API key via curl config file header instead of CLI URL query string so it never leaks in process lists or error output
        curlCfgFile = path.join(tmpDir, `vis_cfg_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.cfg`);
        const safeKeyHeader = String(key).replace(/[\r\n"\\]/g, "");
        fs.writeFileSync(curlCfgFile, `header = "x-goog-api-key: ${safeKeyHeader}"\n`, { encoding: "utf8", mode: 0o600 });
        const curlArgs = [
          "-sS",
          "-X", "POST",
          "-H", "Content-Type: application/json",
          "-K", curlCfgFile,
          "--data-binary", `@${bodyFile}`,
          "--max-time", "45"
        ];
        if (proxy) {
          curlArgs.push("--proxy", proxy);
        }
        curlArgs.push(url);

        const curlBin = process.platform === "win32" ? "curl.exe" : "curl";
        const { stdout } = await execFileAsync(curlBin, curlArgs, { timeout: 50000 });
        const resp = JSON.parse(stdout);
        if (resp.error) {
          throw new Error(`Gemini API error ${resp.error.code || ""}: ${resp.error.message || JSON.stringify(resp.error)}`);
        }
        answerText = (resp.candidates?.[0]?.content?.parts || [])
          .map((p) => p.text || "")
          .filter(Boolean)
          .join("\n")
          .trim();
        if (!answerText) {
          const blockReason = resp.promptFeedback?.blockReason;
          const finishReason = resp.candidates?.[0]?.finishReason;
          primaryErr = new Error(
            `Empty primary vision response${blockReason ? ` (blockReason=${blockReason})` : ""}${finishReason ? ` (finishReason=${finishReason})` : ""}`
          );
        }
      } catch (err) {
        const sanitizedMsg = String(err?.message || err).replace(/([?&]key=)[^&\s"']+/gi, "$1***");
        primaryErr = new Error(sanitizedMsg);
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
                  { type: "image_url", image_url: { url: `data:${prepared.mimeType || "image/jpeg"};base64,${b64}` } }
                ]
              }
            ]
          });
          let fbJson;
          let parsedFbUrl;
          try {
            parsedFbUrl = new URL(String(resolvedFallbackUrl || "").trim());
          } catch {
            throw new Error("Invalid vision fallbackUrl");
          }
          if (parsedFbUrl.protocol !== "http:" && parsedFbUrl.protocol !== "https:") {
            throw new Error(`Unsupported vision fallbackUrl protocol: ${parsedFbUrl.protocol}`);
          }
          const safeFallbackUrl = parsedFbUrl.toString();
          if (!isLocalFb && proxy) {
            fbBodyFile = path.join(tmpDir, `vis_fb_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.json`);
            fs.writeFileSync(fbBodyFile, fbPayload, "utf8");
            const curlBin = process.platform === "win32" ? "curl.exe" : "curl";
            const { stdout: fbStdout } = await execFileAsync(curlBin, [
              "-sS",
              "-X", "POST",
              "-H", "Content-Type: application/json",
              "--data-binary", `@${fbBodyFile}`,
              "--max-time", "35",
              "--proxy", proxy,
              "--",
              safeFallbackUrl
            ], { timeout: 40000 });
            try {
              fbJson = JSON.parse(fbStdout);
            } catch {
              throw new Error(`Invalid fallback JSON: ${String(fbStdout || "").replace(/\s+/g, " ").trim().slice(0, 200)}`);
            }
          } else {
            const fbRes = await fetch(safeFallbackUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: fbPayload,
              redirect: "error",
              signal: AbortSignal.timeout(35000)
            });
            if (!fbRes.ok) {
              const errBody = (await fbRes.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 200);
              throw new Error(`HTTP ${fbRes.status}${errBody ? `: ${errBody}` : ""}`);
            }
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
    if (prepared?.jpegPath) { try { fs.rmSync(prepared.jpegPath, { force: true }); } catch {} }
    if (bodyFile) { try { fs.rmSync(bodyFile, { force: true }); } catch {} }
    if (curlCfgFile) { try { fs.rmSync(curlCfgFile, { force: true }); } catch {} }
  }
}
