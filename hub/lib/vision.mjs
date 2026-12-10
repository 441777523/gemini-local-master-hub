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

// Helper: get image dimensions, optionally crop region, and downscale to maxDim (Windows .NET, macOS sips, or raw fallback)
async function prepareImageForVision(inputPath, tmpDir, maxDim = 1280, crop = null) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const outPath = path.join(tmpDir, `vis_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.jpg`);
  const hasCrop = Boolean(crop && Number.isFinite(crop.width) && Number.isFinite(crop.height) && crop.width > 0 && crop.height > 0);
  if (process.platform !== "win32") {
    if (process.platform === "darwin") {
      try {
        await execFileAsync("sips", ["-s", "format", "jpeg", "-Z", String(Math.max(256, maxDim)), inputPath, "--out", outPath], { timeout: 15000 });
        return { jpegPath: outPath, origW: 0, origH: 0, sentW: 0, sentH: 0, cropApplied: null };
      } catch {}
    }
    fs.copyFileSync(inputPath, outPath);
    return { jpegPath: outPath, origW: 0, origH: 0, sentW: 0, sentH: 0, cropApplied: null };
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
            { inline_data: { mime_type: "image/jpeg", data: b64 } }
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
                  { type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } }
                ]
              }
            ]
          });
          let fbJson;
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
              resolvedFallbackUrl
            ], { timeout: 40000 });
            try {
              fbJson = JSON.parse(fbStdout);
            } catch {
              throw new Error(`Invalid fallback JSON: ${String(fbStdout || "").replace(/\s+/g, " ").trim().slice(0, 200)}`);
            }
          } else {
            const fbRes = await fetch(resolvedFallbackUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: fbPayload,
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
    if (prepared?.jpegPath) fs.rmSync(prepared.jpegPath, { force: true });
    if (bodyFile) fs.rmSync(bodyFile, { force: true });
    if (curlCfgFile) fs.rmSync(curlCfgFile, { force: true });
  }
}
