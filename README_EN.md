<div align="center">

<img src="./assets/logo.svg" width="84" height="84" alt="Gemini Local Master Hub Logo" />

# Gemini Local Master Hub

**Turn Gemini Web & Desktop into an Antigravity-Grade Local Coding Agent & Cross-Platform Master Hub**

*Windows / macOS / Linux · 48 Local Tools · Zero-Domain Tailscale Funnel · Studio Admin UI · Multi-Agent Orchestrator*

<p>
  <a href="https://github.com/441777523/gemini-local-master-hub/stargazers"><img src="https://img.shields.io/github/stars/441777523/gemini-local-master-hub?style=flat-square&logo=github&color=f59e0b" alt="GitHub Stars" /></a>
  <a href="https://www.npmjs.com/package/gemini-local-master-hub"><img src="https://img.shields.io/npm/dt/gemini-local-master-hub?style=flat-square&logo=npm&label=npm%20Downloads&color=cb3837" alt="npm Downloads" /></a>
  <a href="https://www.npmjs.com/package/gemini-local-master-hub"><img src="https://img.shields.io/npm/v/gemini-local-master-hub?style=flat-square&logo=npm&label=npm&color=007ec6" alt="npm Version" /></a>
  <a href="https://github.com/441777523/gemini-local-master-hub/releases"><img src="https://img.shields.io/github/v/release/441777523/gemini-local-master-hub?style=flat-square&color=2563eb" alt="Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/441777523/gemini-local-master-hub?style=flat-square&color=16a34a" alt="License" /></a>
  <a href="https://github.com/441777523/gemini-local-master-hub"><img src="https://komarev.com/ghpvc/?username=441777523-gemini-local-master-hub&label=Views&color=brightgreen&style=flat-square" alt="Views" /></a>
</p>

<p>
  <a href="https://registry.modelcontextprotocol.io/v0/servers?search=io.github.441777523/gemini-local-master-hub"><img src="https://img.shields.io/badge/MCP%20Registry-Official%20Listed-6366f1?style=flat-square&logo=modelcontextprotocol&logoColor=white" alt="Official MCP Registry" /></a>
  <a href="https://mcprush.com/to/gemini-local-master-hub-mcp?ref=badge"><img src="https://mcprush.com/badge/gemini-local-master-hub-mcp/score.svg" alt="Gemini Local Master Hub MCP on mcprush" /></a>
  <a href="https://glama.ai/mcp/servers/441777523/gemini-local-master-hub"><img src="https://img.shields.io/badge/Glama-Claimed%20%7C%20License%20A%20%7C%20TDQS%20B-22c55e?style=flat-square" alt="Glama Listed" /></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/441777523/gemini-local-master-hub"><img src="https://img.shields.io/ossf-scorecard/github.com/441777523/gemini-local-master-hub?style=flat-square&label=OpenSSF%20Scorecard" alt="OpenSSF Scorecard" /></a>
  <a href="https://github.com/Piebald-AI/awesome-gemini-cli"><img src="https://img.shields.io/badge/Awesome-Gemini%20CLI-8b5cf6?style=flat-square&logo=googlegemini&logoColor=white" alt="Awesome Gemini CLI" /></a>
  <a href="https://github.com/TensorBlock/awesome-mcp-servers"><img src="https://img.shields.io/badge/Awesome-MCP%20Servers-0ea5e9?style=flat-square" alt="Awesome MCP Servers" /></a>
  <a href="https://github.com/toolsdk-ai/toolsdk-mcp-registry/blob/main/packages/coding-agents/gemini-local-master-hub.json"><img src="https://img.shields.io/badge/ToolSDK-MCP%20Registry-14b8a6?style=flat-square" alt="ToolSDK MCP Registry" /></a>
</p>

<p>
  <a href="./README.md">中文文档</a> · <strong>English</strong> · <a href="./CHANGELOG.md">Changelog</a> · <a href="./SECURITY.md">Security</a> · <a href="./llms.txt">llms.txt</a>
</p>

</div>

---

> **Cross-platform (Windows / macOS / Linux) all-in-one local MCP hub (49 tools, `v1.8.1`) — featuring OAuth 2.1 + one-time local PIN approval, Secret Shield auto-redaction, Sensitive Path Guard, loopback-only Studio Admin Console (`:28791`), zero-domain Tailscale Funnel / Cloudflare Tunnel, pluggable user-selectable `dispatch_agent`, indentation-tolerant fuzzy edits & write receipts, dual-stack browser (`cua-driver 0.73.1+` & 33-action Chrome DevTools), and Windows GUI / WinRT OCR.**

Out of the box, Gemini stays in the cloud — it cannot read your local codebase, run scripts or PowerShell commands, inspect live browser DevTools, control Windows desktop apps, or dispatch heavy tasks to local CLI agents.

**Gemini Local Master Hub (`v1.8.1`)** runs natively across **Windows, macOS, and Linux**, wrapping your local filesystem, native Node/Python script runner, cross-platform Shell, dual-stack browser bridges (`cua-driver 0.73.1+` + `chrome-devtools-mcp`), zero-dependency local vision (WinRT OCR + `.NET` C# template matching + Gemini Flash Vision), shared `MEMORY.md`, and **any local CLI agents you choose** (`Claude Code` / `Codex` / `Cline` / `DSH` / `Antigravity` / `Gemini CLI` / custom) into a single **Streamable HTTP & stdio MCP server** — exposed safely via **Tailscale Funnel (free permanent `*.ts.net` HTTPS, no domain needed)** or **Cloudflare Tunnel**, governed by a **loopback-only Studio Admin Console (`:28791`)**.

---

## Featured In & Independent Audits

| Platform / Directory | Status & Rating | Highlights |
| :--- | :--- | :--- |
| **[Official MCP Registry](https://github.com/modelcontextprotocol/registry)** | **Officially Listed (`active`)** | Verified namespace `io.github.441777523/gemini-local-master-hub` synced to latest `v1.8.1` |
| **[mcprush](https://mcprush.com/to/gemini-local-master-hub-mcp?ref=badge)** | **Security `A`** | Top security grade **`A`** (`high access, no sign-in`) despite full local system automation scope |
| **[Glama](https://glama.ai/mcp/servers/441777523/gemini-local-master-hub)** | **Claimed · License `A` · TDQS `B` (`3.2/5.0`)** | Container-inspected listing: License **`A`**, Completeness **`4/5`**, Naming **`4/5`**, Quality **`B`**, Maintenance **`B`** |
| **[OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/441777523/gemini-local-master-hub)** | **Live Automated Supply-Chain Audit (CodeQL + Dependabot)** | **`10/10`** across `Vulnerabilities`, `SAST`, `Security-Policy`, `Token-Permissions`, `Dependency-Update-Tool`, `Binary-Artifacts`, `Dangerous-Workflow`, and `License` |
| **Curated Awesome Lists & Directories** | **4 Awesome Lists + Multi-Directory** | Merged into [Piebald-AI/awesome-gemini-cli](https://github.com/Piebald-AI/awesome-gemini-cli), [TensorBlock/awesome-mcp-servers](https://github.com/TensorBlock/awesome-mcp-servers), [MobinX/awesome-mcp-list](https://github.com/MobinX/awesome-mcp-list), and [Sagargupta16/awesome-mcp-servers](https://github.com/Sagargupta16/awesome-mcp-servers); indexed on [ToolSDK MCP Registry](https://github.com/toolsdk-ai/toolsdk-mcp-registry/blob/main/packages/coding-agents/gemini-local-master-hub.json), Glama, mcprush, FindMCP & AgentAtlas |

---

## Supported Clients
- **Gemini Web (`gemini.google.com`)**: ✅ Fully supported
- **Gemini Desktop**: ✅ Fully supported
- **Standard stdio MCP clients**: ✅ `npx -y gemini-local-master-hub --stdio`
- **Mobile**:
  - **Continue existing sessions**: Conversations started on Gemini Web/Desktop continue to work with MCP inside the **Gemini mobile app** ✅
  - **Start a new MCP session on mobile**: Open **`gemini.google.com` in a mobile browser** to initiate new MCP-enabled chats.

---

## What's New in `v1.8.1` (Full Notes: [CHANGELOG.md](./CHANGELOG.md))
- **First-Run `doctor` & `install-rule` CLIs (`hub/doctor.mjs`)** — Run `gemini-local-master-hub doctor` to inspect Node, config, `:28790`/`:28791`, Tailscale/Cloudflare/ngrok, Chrome `9222`, and enabled agents; run `install-rule` to idempotently add hub rules for Antigravity, Claude Code, or Cursor.
- **`ngrok` Tunnel & Desktop Notifications** — Added `--ngrok` (`ngrokDomain` + `4040` probe) and cross-platform rate-limited `notifyDesktop` (`GEMINI_HUB_NO_NOTIFY=1` opt-out).

## What's New in `v1.8.0`
- **External `stdio` MCP Aggregator (`mcp_hub`, Tool #49)** — Scans local IDE MCP configs and bridges external `stdio` servers in `catalog` (`search` + `call`) or `direct` mode with 600s idle reaping, crash circuit-breaking, env secret stripping, and Secret Shield redaction.
- **Edit Safety & Checkpoints** — `expectedSha256` optimistic lock, `rollbackOnFail` on `batch_edit(verify)`, framework-aware `compactLogSafe`, and automatic edit Checkpoints (`fs_manage` & Admin Console `/api/checkpoints`).
- **3-Tier Profiles & `pauseWrites` (`423 Locked`)** — `power` / `standard` / `readonly` profiles plus instant emergency write-pause kill-switch.
- **Offline Cross-Platform OCR, SSE Progress Keepalive & CI Test Suite** — `desktop_ocr_find(imagePath=...)` supports Apple Vision (`darwin`) & `tesseract` (`linux`), `wait_task` emits `notifications/progress` heartbeats, and `tests/hub.test.mjs` runs on Ubuntu & Windows CI.

## What's New in `v1.7.2`
- **Multi-Instance Task & Atomic Batch-Edit Safety** — `loadTask`/`reconcileTaskIfDead` re-reads disk before marking `orphaned` (preventing stale caches from overwriting `done`), and `batchEditSafe` commits via same-dir temp files + pre-registered rollback entries.
- **Restart-Safe Dedupe, Batch `wait_task`, Sync Spill & Cross-Platform `verify.mjs`** — Hydrates `file-receipts.jsonl` on startup; batch `wait_task` treats `missingIds` as `allFinished: false` and honors `offsets[taskId]`/`stdoutOffset`; sync spill awaits stream finish and reports `spillComplete`; `scripts/verify.mjs` skips Windows-only GUI/OCR checks on Linux/macOS servers.

## What's New in `v1.7.1`
- **Zero Open CodeQL Alerts & Dependency CVE Fix** — Fixed modulo-biased PIN generation, ReDoS-prone regexes, and 500 error exposure across `oauth2.mjs`, `security-core.mjs`, `devtools-bridge.mjs`, and `admin-console.mjs`; upgraded `zod` to `^4.6.6` (`4.6.7` locked, resolving `GHSA-mrhx-c7xc-m3w5`, 0 `npm audit` vulnerabilities) with `package-lock.json` + `npm ci`.
- **Task Cancellation & Log Integrity** — `cancel_task` (including `cocos_build`) waits for actual process termination instead of prematurely writing `cancelled` (and returns `isError: true` for unowned tasks after restart); `get_task_status` exposes `firstStdoutOffset` / `stdoutDroppedBeforeOffset` and accurate tail-log hints.
- **Config Hot-Reload, UTF-8 Chunk Decoding & Tunnel/CLI Compatibility** — Hot-reload replaces `config` cleanly so deleted keys take effect immediately; `StringDecoder("utf8")` & `.setEncoding("utf8")` prevent split-chunk CJK `\uFFFD` corruption; `--named` stops on missing `tunnel-config.yml` instead of falling back to Quick Tunnel; `run-all.mjs` & `scripts/verify.mjs` now work across Node `>=20.0.0` with OAuth verification support; added **ToolSDK MCP Registry** listing.

## What's New in `v1.7.0`
- **Cross-Platform (Windows / macOS / Linux)** — Shell (`PowerShell` / `bash`), `run_script`, `manage_process`, `dispatch_agent`, Chrome DevTools, OAuth 2.1, Admin Console, and `scripts/start.sh` / `setup.sh` / `start-ui.bat` now run natively across all 3 OSes (Windows-only WinRT OCR / Win32 GUI degrade gracefully).
- **Zero-Domain Permanent HTTPS (`--tailscale`)** — Built-in **Tailscale Funnel** integration gives you a free permanent `https://<node>.<tailnet>.ts.net/mcp` URL without owning a domain, alongside Cloudflare Named/Quick Tunnel and `--local`.
- **Clean Binary Auth Mode + Standard MCP Annotations + Defense-in-Depth Security** — Defaults to zero-handshake **Quick Direct URL (`SecretPath`)** with zero `.well-known` discovery conflicts and **One-Click Rotate SecretPath**; toggle to strict **OAuth 2.1 + Local One-Time PIN** (RFC 9728/8414/7591 DCR + PKCE `S256` + `scrypt` PIN + 30-day tokens + 5-minute concurrent refresh grace window) anytime. All 48 tools carry standard MCP `annotations` (`17` read-only tools tagged `readOnlyHint: true`), protected by **Secret Shield** auto-redaction (source-code safe), **Sensitive Path Hard Blacklist** (`.ssh`, `.aws`, AI CLI creds, `config.json`, browser upload guards, dangling symlinks), live **Read-Only / Disable-Shell** kill-switches, and single-row **JSONL Audit Log**.
- **Local-Only Studio Admin Console (`http://127.0.0.1:28791`)** — Strict loopback/no-proxy/CSRF Studio UI with mode-linked cards (hiding inactive auth links/PINs), one-click SecretPath rotation, PIN rotation & emergency Revoke All Tokens, live security switches, native OS folder picker, one-click `dispatch_agent` toggles, and live audit inspection.
- **Reliability Polish** — Indentation-preserving fuzzy matching + `closestMatchHint` in `edit_file`/`batch_edit`, cross-platform wake lock (`SetThreadExecutionState` / `caffeinate` / `systemd-inhibit`), and SHA-256 idempotent write receipts (`file-receipts.jsonl`).

## What's New in `v1.6.0`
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
- **Triple-Mode, Cross-Platform Deployment**: Runs natively on **Windows / macOS / Linux** as a ready-to-install **Antigravity Plugin** (`skills/setup-gemini-hub/SKILL.md`), a standalone **Tailscale Funnel / Cloudflare Tunnel HTTP MCP server**, or an instant **`npx --stdio`** server.
- **Zero Heavy Dependencies**: Pure Node.js core (+ built-in Windows GUI/WinRT OCR/C# template matching on Windows) — **no Python, no OpenCV, no ripgrep required** (optional Python & ripgrep are auto-detected when installed).
- **Context & Quota Friendly**:
  - `code_outline` & `batch_outline` extract structure with line numbers (saves 80–90% context);
  - Water-filling `batch_read` / `batch_outline` / `batch_search` prevent large early items from starving later ones;
  - Zero-API-cost local log compaction in `get_task_status` (preserves head, error lines, tail, and `git status`);
  - `dispatch_agent` & `dispatch_antigravity` **never hardcode models** — choose any enabled local CLI agent or model per task.
- **Resilient & Defense-in-Depth**: Auto-reconnecting **Tailscale Funnel / Cloudflare Tunnel** daemon (`run-all.mjs`, `5s → 60s` backoff + full process tree cleanup), zero OAuth scraping, zero reverse-proxying, symlink-safe `allowedRoots`, **SecretPath (1-click rotate) / OAuth 2.1 + PIN**, **Secret Shield**, **Sensitive Path Guard**, and loopback-only **Studio Admin Console (`:28791`)**.

---

## Architecture Overview

![Gemini Local Master Hub v1.7.0 Architecture Overview](./assets/architecture_en.svg)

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

## Quick Start (Windows / macOS / Linux)

### Option A — Instant stdio MCP
```bash
npx -y gemini-local-master-hub --stdio
```

### Option B — Full HTTP MCP + Tailscale Funnel / Cloudflare Tunnel + Studio Admin UI (`:28791`)
1. **Prerequisites**:
   - [Node.js 20+](https://nodejs.org/)
   - **Tunnel (pick one)**: [Tailscale](https://tailscale.com/) (`--tailscale` for free permanent `*.ts.net` HTTPS, zero domain required) OR [`cloudflared`](https://github.com/cloudflare/cloudflared/releases) (Quick/Named Tunnel)
   - *(Windows GUI optional)* Standalone **`cua-driver 0.73.1+`** (`%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`)
   - *(Optional)* `GEMINI_API_KEY` (or separate `visionGeminiApiKey` / `geminiCliApiKey` in `hub/config.json`)
2. **Clone & Initialize**:
   ```powershell
   # Windows
   git clone https://github.com/441777523/gemini-local-master-hub.git
   cd gemini-local-master-hub
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -AllowedRoots @("D:\projects") -RegisterTask
   # Zero-domain permanent HTTPS + Studio Admin UI:
   node .\hub\run-all.mjs --tailscale --open-ui
   ```
   ```bash
   # macOS / Linux
   git clone https://github.com/441777523/gemini-local-master-hub.git
   cd gemini-local-master-hub
   ./scripts/setup.sh && ./scripts/start.sh --tailscale --open-ui
   ```
   > `setup.ps1` / `setup.sh` generates a BOM-free `hub/config.json` defaulting to **Quick Direct URL (`SecretPath`)** with zero `.well-known` discovery conflicts. Open **`http://127.0.0.1:28791`** anytime to rotate the SecretPath lock in one click, toggle strict **OAuth 2.1 + PIN**, pick workspace folders, flip Read-Only / No-Shell switches, or enable local CLI agents (`claude`, `codex`, `dsh`, `gemini`…).
3. **Verify End-to-End**:
   ```bash
   node ./scripts/verify.mjs
   ```
4. **Connect to Gemini & Enable "Always Allow"**:
   - Open **Gemini Web (`gemini.google.com`) or Gemini Desktop → Settings → Connected Apps (Custom apps) → Add Custom App** and paste the URL from `hub/current-public-url.txt`.
   - Click into **`Gemini Local Master Hub`** under **Connected Apps** and set tool permissions to **Always allow** to avoid repeated confirmation prompts (re-enable once whenever tools are updated).

---

## Compliance & License
Strictly adheres to official Google / Antigravity Terms of Service: zero OAuth token extraction, zero client modification, zero raw model proxying — built exclusively on official MCP Custom Apps and unmodified official CLIs for personal single-machine use.

Licensed under [GNU AGPL-3.0](./LICENSE). Free for personal and open-source use; any modified distribution or network/commercial service built on this software must disclose its source code under AGPL-3.0. For closed-source commercial licensing, please contact the author.
