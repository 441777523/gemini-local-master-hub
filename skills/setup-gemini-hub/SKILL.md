---
name: setup-gemini-hub
description: Install, configure, and verify Gemini Local Master Hub on Windows — giving Gemini Desktop full local file/PowerShell access, multi-agent async dispatch (Antigravity / Gemini CLI), cua-driver 0.71.1+ GUI control (click, drag, run_steps), zero-dependency WinRT OCR & .NET template matching, and a permanent Cloudflare Named Tunnel running on the real interactive desktop.
---

# Setup Gemini Local Master Hub

Use this skill when the user wants to install, configure, troubleshoot, or verify **Gemini Local Master Hub** on Windows so that **Gemini Desktop (Custom Apps)** can control their local PC and dispatch work to local CLI agents.

## Prerequisites to Check First

1. **Node.js 20+**: verify with `node -v`.
2. **cua-driver 0.71.1+**: verify `%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe --version` and `cua-driver doctor`. If missing or `< 0.71.0`, guide/install the standalone `cua-driver` release first (older `0.36.x` builds break Windows UIAutomation and lack `run_steps`).
3. **cloudflared**: ensure `cloudflared.exe` is in `hub/bin/cloudflared.exe` or on `PATH`.

## Step-by-Step Installation

1. **Locate this plugin's `hub/` and `scripts/` directories** (relative to this `SKILL.md`: `../../hub` and `../../scripts`). If installing into a standalone folder (e.g. `D:\gemini-hub`), copy `hub/` and `scripts/` there first so runtime files stay outside the plugin cache.
2. **Run setup**:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -AllowedRoots @("D:\projects")
   ```
   - Never commit `hub/config.json`, `hub/tunnel-config.yml`, `hub/audit.log`, or `hub/tasks/`.
   - Keep `allowAllPaths: false` unless the user explicitly requests full-disk access.
3. **Configure Antigravity Models (Optional & Freely Changeable)**:
   - If the user has `agy.exe` installed, run `agy models` to list available Antigravity model IDs and **ask the user** which models they want for `agyStandardModel` (routine coding/edits/GUI automation) and `agyHeavyModel` (complex multi-file features/bug fixes) in `hub/config.json`.
   - Inform the user that leaving them blank uses their local `agy.exe` default model, and they can **change models at any time** either by editing `hub/config.json` or by specifying a model directly in chat (`model` parameter).
4. **Optional — Configure Permanent Cloudflare Named Tunnel** (recommended over temporary `trycloudflare.com` URLs):
   ```powershell
   cloudflared tunnel login
   cloudflared tunnel create gemini-hub
   cloudflared tunnel route dns gemini-hub mcp.<user-domain>
   ```
   Copy `hub/tunnel-config.example.yml` → `hub/tunnel-config.yml`, fill in the tunnel UUID, credentials JSON path, and hostname, and set `publicDomain` in `hub/config.json`. Always keep `--protocol http2` in `run-all.mjs` for stability.
5. **CRITICAL — Start on the Real Interactive Desktop (`WinSta0\Default`)**:
   - **DO NOT** start `run-all.mjs` directly from a sandboxed agent shell (`exebox-*` isolated desktop), or `desktop_list_windows` will return `0 windows` and `desktop_get_desktop_state` will fail with `BitBlt failed (0x80070006)`.
   - Instead, register and start the interactive Windows Scheduled Task:
     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -RegisterTask
     ```
6. **Optional — Gemini CLI Free API Key Mode**:
   - Personal OAuth login for `Gemini CLI` is deprecated; if the user wants `dispatch_gemini_cli`, configure `%USERPROFILE%\.gemini\settings.json` with `{"security":{"auth":{"selectedType":"gemini-api-key"}}}`, set User env `GEMINI_API_KEY` (from a billing-disabled free-tier Google AI Studio project) and `GEMINI_CLI_TRUST_WORKSPACE=true`.
7. **Verify End-to-End**:
   ```powershell
   node .\scripts\verify.mjs
   ```
   Confirm:
   - `/health` returns `ok: true` and `version`
   - `tools/list` returns all 47 tools (including `run_script`)
   - `desktop_list_windows` returns `> 0` visible windows
   - `desktop_ocr_find` returns detected lines and `(cx, cy)` coordinates
8. **Connect Gemini & Guide User to Enable "Always Allow"**:
   - Open **Gemini Web (`gemini.google.com`) or Gemini Desktop → Settings → Apps / Connected Apps (Custom apps) → Add Custom App**
   - Paste `https://<publicDomain><secretPath>` (or the URL printed in `hub/current-public-url.txt`) and save.
   - **Always-Allow Setup (MUST inform the user after install/upgrade)**:
     1. Tell the user to open **Gemini → Settings → Connected Apps / Custom apps**, click into **`Gemini Local Master Hub`**, and set its tool permissions to **Always allow** so Gemini won't keep popping up confirmation prompts on every tool call.
     2. Explicitly remind the user that **whenever the Hub is updated (e.g., tools added/changed and refreshed)**, Gemini may reset the app's permission state — they just need to go back into **Connected Apps** and re-enable **Always allow** once after updating.
   - **Mobile tip**: Conversations started on desktop/web continue to work with MCP inside the mobile Gemini App; to start a brand-new MCP conversation on mobile, open `gemini.google.com` in a mobile browser.
