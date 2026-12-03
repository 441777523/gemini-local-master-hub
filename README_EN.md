# Gemini Local Master Hub

[![GitHub Stars](https://img.shields.io/github/stars/441777523/gemini-local-master-hub?style=flat-square&logo=github)](https://github.com/441777523/gemini-local-master-hub/stargazers)
[![GitHub Downloads](https://img.shields.io/github/downloads/441777523/gemini-local-master-hub/total?style=flat-square&label=Downloads&color=blue)](https://github.com/441777523/gemini-local-master-hub/releases)
[![Views](https://komarev.com/ghpvc/?username=441777523-gemini-local-master-hub&label=Views&color=brightgreen&style=flat-square)](https://github.com/441777523/gemini-local-master-hub)
[![Release](https://img.shields.io/github/v/release/441777523/gemini-local-master-hub?style=flat-square)](https://github.com/441777523/gemini-local-master-hub/releases)

[中文文档](./README.md) | **English** | [llms.txt](./llms.txt)

> **Turn Gemini Web, Gemini Desktop, and mobile browsers into a full local Windows master controller (46 tools) via standard Streamable HTTP MCP and Cloudflare Tunnel — now with dual-stack browser control, batch search/checks/outline, project bootstrap, UTF-8 PowerShell, and automatic GitHub Release update notifications (`v1.4.0`).**

Out of the box, Gemini stays in the cloud — it cannot read your local codebase, run PowerShell commands, inspect Git changes, control Windows desktop apps, or dispatch heavy tasks to local CLI agents.

**Gemini Local Master Hub** wraps your local Windows filesystem, shell, `cua-driver 0.71.1+` GUI automation, zero-dependency local vision (WinRT OCR + .NET C# template matching + Gemini Flash Vision), shared `MEMORY.md`, and local CLI agents (`Antigravity` / `Gemini CLI`) into a single **Streamable HTTP MCP server** exposed safely through a permanent **Cloudflare Named Tunnel**.

---

## Supported Clients
- **Gemini Web (`gemini.google.com`)**: ✅ Fully supported
- **Gemini Desktop**: ✅ Fully supported
- **Mobile**:
  - **Continue existing sessions**: Conversations started on Gemini Web/Desktop continue to work with MCP inside the **Gemini mobile app** ✅
  - **Start a new MCP session on mobile**: Open **`gemini.google.com` in a mobile browser** to initiate new MCP-enabled chats.

---

## Why Gemini Local Master Hub?
- **Dual-Purpose Repository**: Works both as a ready-to-install **Antigravity Plugin** (let your agent auto-deploy via `skills/setup-gemini-hub/SKILL.md`) and as a standalone repo you can clone and run in 3 minutes.
- **Zero Heavy Dependencies**: Pure Node.js + built-in Windows capabilities — **no Python, no OpenCV, no ripgrep required**.
- **Context & Quota Friendly**:
  - `code_outline` extracts classes/functions/headings with line numbers (saves 80–90% context on large files);
  - `batch_read` (up to 10 files) and atomic `batch_edit` (validates all hunks in memory before writing, preserving CRLF/LF & UTF-8 BOM);
  - Zero-API-cost local log compaction in `get_task_status` (preserves head, error lines, tail, and `git status`);
  - `dispatch_antigravity` **never hardcodes models** — choose any model per task or configure `agyStandardModel` / `agyHeavyModel` in `hub/config.json`.
- **Resilient & Safe**: Auto-reconnecting Cloudflare Tunnel daemon (`run-all.mjs`, `5s → 60s` exponential backoff + full process tree cleanup on exit), zero OAuth scraping, zero reverse-proxying, directory allowlist (`allowedRoots`) by default, timing-safe high-entropy `secretPath` with per-IP 403 rate limiting, and minimal public `/health`.

---

## Toolset Overview (45 General Tools + 1 Optional Engine Tool = 46 Tools)

| Category | Tools | Highlights |
| :--- | :--- | :--- |
| **Code, Batch & Filesystem (16)** | `project_bootstrap`, `list_dir`, `code_outline`, `batch_outline`, `read_file`, `batch_read`, `write_file`, `edit_file`, `batch_edit`, `find_files`, `grep_search`, `batch_search`, `fs_manage`, `git_inspect`, `git_action`, `project_diagnostics` | Pure Node.js, skips cache dirs, preserves CRLF/LF & UTF-8 BOM, atomic multi-file edits with post-edit verify, trash-backed delete, whitelisted Git ops |
| **Dual-Stack Browser (2)** | `browser_cua`, `browser_devtools` | Human-like browser automation via `cua-driver 0.71.1+` + deep Chrome DevTools inspection (`chrome-devtools-mcp`: DOM snapshots, JS eval, console & network logs) |
| **System, Memory & Agents (13)** | `run_shell`, `run_checks`, `manage_process`, `local_memory`, `dispatch_antigravity`, `dispatch_gemini_cli`, `wait_task`, `get_task_status`, `list_tasks`, `cancel_task`, `list_antigravity_conversations`, `read_conversation_transcript`, `cocos_build` *(optional)* | UTF-8 PowerShell, parallel checks, WMI detached services, shared `MEMORY.md` with sidecar overflow, blocking `wait_task` with incremental offsets & stdin, configurable Antigravity models |
| **Desktop GUI Control (12)** | `desktop_list_windows`, `desktop_get_window_state`, `desktop_get_desktop_state`, `desktop_bring_to_front`, `desktop_click`, `desktop_drag`, `desktop_type_text`, `desktop_hotkey`, `desktop_scroll`, `desktop_clipboard`, `desktop_run_steps`, `desktop_window_control` | Persistent `cua-driver 0.71.1+` bridge on the real interactive desktop (`WinSta0\Default`), window frame/menu/value control & recording |
| **Local Vision (3)** | `desktop_ocr_find`, `desktop_find_image`, `vision_inspect` | Offline Windows WinRT OCR, zero-Python `.NET` C# NCC template matching, local Gemini Flash vision-to-pixel coordinates with regional `crop` |

---

## Quick Start (Windows 10/11)

1. **Prerequisites**:
   - [Node.js 20+](https://nodejs.org/)
   - Standalone **`cua-driver 0.71.1+`** (`%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`)
   - [`cloudflared.exe`](https://github.com/cloudflare/cloudflared/releases) placed in `hub/bin/cloudflared.exe` (or on `PATH`)
   - *(Optional)* `GEMINI_API_KEY` user environment variable for `vision_inspect` or `dispatch_gemini_cli`
2. **Clone & Initialize**:
   ```powershell
   git clone https://github.com/441777523/gemini-local-master-hub.git
   cd gemini-local-master-hub
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -AllowedRoots @("D:\projects") -RegisterTask
   ```
   > `setup.ps1` generates a BOM-free `hub/config.json` with a random `secretPath`. You can optionally configure `agyStandardModel` / `agyHeavyModel` (run `agy models` to list IDs) and change them anytime.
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
