# Gemini Local Master Hub

[![GitHub Stars](https://img.shields.io/github/stars/441777523/gemini-local-master-hub?style=flat-square&logo=github)](https://github.com/441777523/gemini-local-master-hub/stargazers)
[![GitHub Downloads](https://img.shields.io/github/downloads/441777523/gemini-local-master-hub/total?style=flat-square&label=Downloads&color=blue)](https://github.com/441777523/gemini-local-master-hub/releases)
[![Views](https://komarev.com/ghpvc/?username=441777523-gemini-local-master-hub&label=Views&color=brightgreen&style=flat-square)](https://github.com/441777523/gemini-local-master-hub)
[![Release](https://img.shields.io/github/v/release/441777523/gemini-local-master-hub?style=flat-square)](https://github.com/441777523/gemini-local-master-hub/releases)
[![Gemini Local Master Hub MCP on mcprush](https://mcprush.com/badge/gemini-local-master-hub-mcp/score.svg)](https://mcprush.com/to/gemini-local-master-hub-mcp?ref=badge)

[中文文档](./README.md) | **English** | [Changelog](./CHANGELOG.md) | [llms.txt](./llms.txt)

> **Turn Gemini Web, Gemini Desktop, mobile browsers, and any stdio MCP client into a full local Windows master controller (48 tools) — featuring a pluggable user-selectable `dispatch_agent` (Claude Code / Codex / Cline / OpenCode / Aider / DSH / Antigravity / Gemini CLI / custom CLIs), native shell-free `run_script` (Node.js/Python), full `cua-driver 0.73.1+` & 33-action Chrome DevTools bridges, fair-quota batch tools, bounded shared memory, local WinRT OCR & Vision inspect (`v1.6.0`).**

Out of the box, Gemini stays in the cloud — it cannot read your local codebase, run scripts or PowerShell commands, inspect live browser DevTools, control Windows desktop apps, or dispatch heavy tasks to local CLI agents.

**Gemini Local Master Hub** wraps your local Windows filesystem, native Node/Python script runner, UTF-8 PowerShell, dual-stack browser bridges (`cua-driver 0.73.1+` + `chrome-devtools-mcp`), zero-dependency local vision (WinRT OCR + `.NET` C# template matching + Gemini Flash Vision), shared `MEMORY.md`, and **any local CLI agents you choose** (`Claude Code` / `Codex` / `Cline` / `DSH` / `Antigravity` / `Gemini CLI` / custom) into a single **Streamable HTTP & stdio MCP server** exposed safely through a permanent **Cloudflare Named Tunnel**.

---

## Supported Clients
- **Gemini Web (`gemini.google.com`)**: ✅ Fully supported
- **Gemini Desktop**: ✅ Fully supported
- **Standard stdio MCP clients**: ✅ `npx -y gemini-local-master-hub --stdio`
- **Mobile**:
  - **Continue existing sessions**: Conversations started on Gemini Web/Desktop continue to work with MCP inside the **Gemini mobile app** ✅
  - **Start a new MCP session on mobile**: Open **`gemini.google.com` in a mobile browser** to initiate new MCP-enabled chats.

---

## What's New in `v1.6.0` (Full Notes: [CHANGELOG.md](./CHANGELOG.md))
- **`dispatch_agent` (Tool #48)** — dispatch to the local CLI agents *you* enable in `config.json -> agents` (built-in presets: `claude`, `codex`, `cline`, `opencode`, `aider`, `dsh`, `agy`, `gemini`; any custom CLI via `command` + `args` template). `setup.ps1 -ScanAgents [-EnableAgents claude,dsh]` detects and applies your choice; the setup skill asks you which agents to enable. Also lists/reads local `SKILL.md` skills.
- **Gemini CLI fixed** — Google OAuth login supported (`geminiCliAuthMode: auto|oauth|api_key`), global `.cmd` shims unwrapped to `node gemini.js`, configurable default model.
- **Full bridge parity** — `browser_cua` file upload / pointer; all 33 `browser_devtools` actions (upload_file, hover, Lighthouse, performance traces…); `desktop_window_control` diagnostics (`health_report`, `verify_state`, cursor, zoom…).
- **Safer output & edits** — head+tail with full-output spill files, no more `#< CLIXML` noise, bounded `local_memory` reads, `edit_file` backups with `fs_manage(restore_backup)`, ripgrep-accelerated `grep_search`.

## What's New in `v1.5.0`
- **Native Shell-Free `run_script` (Tool #47)**: Run Node.js (CJS/ESM) and Python scripts directly via temp script files — completely avoids Windows PowerShell 5.1 double-quote stripping.
- **DevTools & CUA Bridge Overhaul**:
  - `browser_devtools` auto-probes `127.0.0.1:9222`, supports custom `browserUrl`/`wsEndpoint`/`autoConnect`, launches Chrome with a dedicated profile (`~/.cache/gemini-hub-chrome-profile`), and auto-retries with `--isolated` if a profile lock occurs.
  - `cua-bridge` & `devtools-bridge` preserve `structuredContent`; `desktop_clipboard` now returns real clipboard text (`include_text: true` by default) and supports writing `text`, `image_path`, or `file_path`.
- **Fair Quotas & Multi-Task Orchestration**:
  - Water-filling fair quotas for `batch_read`, `batch_outline`, and `batch_search`; `wait_task` supports waiting on `taskIds[]` (`any` / `all`); `list_tasks` sorts newest-first with `status`/`prefix` filters.
  - `dispatch_antigravity` prevents model-suffix `--effort` conflicts, auto-falls back from `--mode auto` to `accept-edits` on Windows builds `< 26100`, and injects local proxy env vars; `dispatch_gemini_cli` supports isolated API keys & timeout circuit-breakers.
  - `cocos_build` adds per-project mutex locking, clean env, hung-process tree reaping, pre/post output **false-success guards**, and strictly serial postbuild execution.
- **Security & Reliability Hardening**:
  - `resolvePathSafe` symlink/junction escape guard via `fs.realpathSync`; `vision_inspect` hides API keys via temporary `curl -K` config files; atomic Windows case-normalized `batch_edit` with rollback; crash-safe `fs_manage` overwrite-move; `GIT_TERMINAL_PROMPT=0` + allowlisted `git_action`; streaming `read_file` (>10 MB) & tail-window transcript reading; 6h periodic storage pruning.

---

## Why Gemini Local Master Hub?
- **Triple-Mode Deployment**: Ready-to-install **Antigravity Plugin** (`skills/setup-gemini-hub/SKILL.md`), standalone **Cloudflare Tunnel HTTP MCP server**, or instant **`npx --stdio`** server.
- **Zero Heavy Dependencies**: Pure Node.js + built-in Windows capabilities — **no Python, no OpenCV, no ripgrep required** (optional Python runtime supported automatically by `run_script`).
- **Context & Quota Friendly**:
  - `code_outline` & `batch_outline` extract structure with line numbers (saves 80–90% context);
  - Water-filling `batch_read` / `batch_outline` / `batch_search` prevent large early items from starving later ones;
  - Zero-API-cost local log compaction in `get_task_status` (preserves head, error lines, tail, and `git status`);
  - `dispatch_antigravity` **never hardcodes models** — choose any model per task or configure `agyStandardModel` / `agyHeavyModel` in `hub/config.json`.
- **Resilient & Safe**: Auto-reconnecting Cloudflare Tunnel daemon (`run-all.mjs`, `5s → 60s` backoff + full process tree cleanup), zero OAuth scraping, zero reverse-proxying, symlink-safe `allowedRoots`, timing-safe high-entropy `secretPath` with spoof-resistant per-IP 403 rate limiting, and minimal public `/health`.

---

## Architecture Overview

![Gemini Local Master Hub v1.6.0 Architecture Overview](./assets/architecture_en.svg)

---

## Toolset Overview (47 General Tools + 1 Optional Engine Tool = 48 Tools)

| Category | Tools | Highlights |
| :--- | :--- | :--- |
| **Code, Batch & Filesystem (16)** | `project_bootstrap`, `list_dir`, `code_outline`, `batch_outline`, `read_file`, `batch_read`, `write_file`, `edit_file`, `batch_edit`, `find_files`, `grep_search`, `batch_search`, `fs_manage`, `git_inspect`, `git_action`, `project_diagnostics` | Pure Node.js, water-filling fair quotas, streaming >10 MB reads, Windows case-normalized atomic multi-file edits with rollback & post-edit `verify`, trash-backed delete, non-interactive whitelisted Git ops |
| **Scripts, System, Memory & Agents (15)** | `dispatch_agent`, `run_script`, `run_shell`, `run_checks`, `manage_process`, `local_memory`, `dispatch_antigravity`, `dispatch_gemini_cli`, `wait_task`, `get_task_status`, `list_tasks`, `cancel_task`, `list_antigravity_conversations`, `read_conversation_transcript`, `cocos_build` *(optional)* | User-selectable multi-agent dispatch (Claude/Codex/Cline/OpenCode/Aider/DSH/Antigravity/Gemini CLI/custom), shell-free Node/Python `run_script`, UTF-16LE `-EncodedCommand` PowerShell with head+tail spill, parallel checks, WMI detached services, bounded shared `MEMORY.md`, multi-task `wait_task(any/all)`, managed `cocos_build` |
| **Dual-Stack Browser (2)** | `browser_cua`, `browser_devtools` | Human-like browser automation via `cua-driver 0.73.1+` (incl. file upload) + all 33 Chrome DevTools actions (`chrome-devtools-mcp`) with auto-attach (`9222`), dedicated profile & `--isolated` retry |
| **Desktop GUI Control (12)** | `desktop_list_windows`, `desktop_get_window_state`, `desktop_get_desktop_state`, `desktop_bring_to_front`, `desktop_click`, `desktop_drag`, `desktop_type_text`, `desktop_hotkey`, `desktop_scroll`, `desktop_clipboard`, `desktop_run_steps`, `desktop_window_control` | Persistent `cua-driver 0.73.1+` bridge on `WinSta0\Default` with `structuredContent` passthrough, clipboard text/image/file, window/menu/value control, diagnostics (`health_report`, `verify_state`) & recording |
| **Local Vision (3)** | `desktop_ocr_find`, `desktop_find_image`, `vision_inspect` | Offline Windows WinRT OCR, zero-Python `.NET` C# NCC template matching, local Gemini Flash vision-to-pixel coordinates with regional `crop` & `curl -K` header-only API key protection |

---

## Quick Start (Windows 10/11)

### Option A — Instant stdio MCP
```powershell
npx -y gemini-local-master-hub --stdio
```

### Option B — Full HTTP MCP + Cloudflare Tunnel (Gemini Web / Desktop / Mobile)
1. **Prerequisites**:
   - [Node.js 20+](https://nodejs.org/)
   - Standalone **`cua-driver 0.73.1+`** (`%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`)
   - [`cloudflared.exe`](https://github.com/cloudflare/cloudflared/releases) placed in `hub/bin/cloudflared.exe` (or on `PATH`)
   - *(Optional)* `GEMINI_API_KEY` (or separate `visionGeminiApiKey` / `geminiCliApiKey` in `hub/config.json`)
2. **Clone & Initialize**:
   ```powershell
   git clone https://github.com/441777523/gemini-local-master-hub.git
   cd gemini-local-master-hub
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -AllowedRoots @("D:\projects") -RegisterTask
   ```
   > `setup.ps1` generates a BOM-free `hub/config.json` with a random `secretPath` and scans which local CLI agents are installed. Choose the ones Gemini may dispatch work to with `-EnableAgents claude,dsh` (or edit `hub/config.json -> agents`). You can optionally configure `agyStandardModel` / `agyHeavyModel` (run `agy models` to list IDs) and change them anytime.
3. **Verify End-to-End**:
   ```powershell
   node .\scripts\verify.mjs
   ```
4. **Connect to Gemini & Enable "Always Allow"**:
   - Open **Gemini Web (`gemini.google.com`) or Gemini Desktop → Settings → Connected Apps (Custom apps) → Add Custom App** and paste the URL from `hub/current-public-url.txt`.
   - Click into **`Gemini Local Master Hub`** under **Connected Apps** and set tool permissions to **Always allow** to avoid repeated confirmation prompts (re-enable once whenever tools are updated).

---

## Compliance & License
Strictly adheres to official Google / Antigravity Terms of Service: zero OAuth token extraction, zero client modification, zero raw model proxying — built exclusively on official MCP Custom Apps and unmodified official CLIs for personal single-machine use.

Licensed under [GNU AGPL-3.0](./LICENSE). Free for personal and open-source use; any modified distribution or network/commercial service built on this software must disclose its source code under AGPL-3.0. For closed-source commercial licensing, please contact the author.
