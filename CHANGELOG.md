# Changelog

All notable changes to **Gemini Local Master Hub** are documented in this file.

---

## [1.6.0] - 2026-12-07

### Highlights
- **48 Tools**: new pluggable **`dispatch_agent`** — Gemini can hand tasks to whichever local CLI agents *the user chooses* (Claude Code, Codex, Cline, OpenCode, Aider, DSH, Antigravity, Gemini CLI, or any custom CLI defined in `config.json -> agents`).
- **User-chosen agent setup**: `scripts/setup.ps1 -ScanAgents` detects installed agents and writes `hub/agents-detected.json`; `-EnableAgents` / `-DisableAgents` apply the user's choice. The `setup-gemini-hub` skill now instructs the installing AI to show the scan and ask the user which agents to enable.
- **Full bridge parity**: `browser_cua` adds `set_input_files` / `pointer` / `motion_policy` (cua-driver 0.73.1+); `browser_devtools` exposes all 33 chrome-devtools-mcp actions (upload_file, hover, drag, Lighthouse, performance traces, heap snapshots, logpoints, screencast); `desktop_window_control` adds `list_apps`, cursor/zoom/page, `get_accessibility_tree`, `health_report`, `verify_state`, `check_permissions`, `get_recording_state`, cua `run_script`.

### Fixed
- **`dispatch_gemini_cli` blocked Google OAuth users**: it refused to start without `GEMINI_API_KEY` and force-injected a key over OAuth logins. New `geminiCliAuthMode` (`auto` | `oauth` | `api_key`) auto-detects `~/.gemini/oauth_creds.json` / `oauth-personal`.
- **Gemini CLI global installs ran through `cmd.exe`** (quote/newline mangling): the hub now resolves the `.cmd` shim to `node bundle/gemini.js` (or the real `.exe`) for any install location; set `geminiCliDefaultModel` to avoid 404s from retired defaults.
- **Agent executable resolution**: `where.exe` results now prefer `.exe/.cmd/.bat`, skip extensionless/`.ps1` shims, and fall back to the fresh registry PATH when the daemon's PATH is stale. DSH's Electron launcher is unwrapped to `DeepSeek Harness.exe --expose-internals cli.js` so multi-line prompts survive.
- **PowerShell `#< CLIXML` progress noise**: `run_shell` / `run_checks` set `$ProgressPreference = 'SilentlyContinue'`.
- **Silent head truncation of long sync output**: `run_shell` / `run_script` now keep head + tail and spill the full output to `tmp_captures/spills/*.log` with the path in the result.
- **`local_memory(read)` dumped the whole memory file** (40KB+): reads are now bounded (default 12,000 chars, newest tail, `maxChars` / `tailLines` options) and include `MEMORY.gemini.md`.

### Added / Improved
- `edit_file` / `batch_edit` save a pre-edit backup (`backupPath`); undo with `fs_manage(action='restore_backup')` (restricted to the hub backup directory; 7-day auto-prune).
- `grep_search` uses ripgrep automatically when available (`rgPath` or PATH), falling back to the pure-Node engine (always used when `contextLines > 0`).
- `dispatch_agent(action='list_skills' | 'read_skill')` discovers local `SKILL.md` skills (`~/.agents`, `~/.claude`, `~/.codex`, `~/.gemini` plugin skills, plus `skillDirs`).
- Per-agent `env` overrides (e.g. a dedicated proxy for Gemini CLI) also apply to the built-in `agy` / `gemini` runners.
- `cocos_build` optional `cocosBuildArgMode: "inline"` passes primitive build options as semicolon-joined args (avoids hangs seen with `configPath` + `bundleConfigs`); configs with nested keys (`packages`, `bundleConfigs`) automatically stay on `configPath` so the WeChat appid and subpackages are never dropped. Platforms now include `web-desktop` and `bytedance-mini-game`.
- Daemon child processes start with `windowsHide: true` (no console flashes).

### Fixed during pre-release cross-review (Gemini live test over the public tunnel)
- `dispatch_agent(list_skills)` skipped Windows junction/symlink skill folders (e.g. `~/.claude/skills`, `~/.codex/skills`); now resolved via `stat`, de-duplicated by real path, and `~/.dsh/skills` is scanned too (34 → 57 skills on the test machine).
- `list_tasks(prefix="dsh")` missed tasks created by `dispatch_agent` (IDs `ag_<agent>_…`); prefix now matches them.
- ripgrep fast path capped at 50 hits per file and could report `truncated: false` on cut results; it now fetches `maxResults + 1` and reports truncation honestly. `batch_search` grep queries use ripgrep too.
- Codex detection now also finds the Windows desktop client (`%LOCALAPPDATA%\OpenAI\Codex\bin\*\codex.exe`) in both the hub and `setup.ps1`.
- `tools/list` drops the per-tool `$schema` boilerplate and shorter descriptions for the new tools: 46.9 KB → 43.7 KB despite the extra tool.

---

## [1.5.0] - 2026-12-05

### Highlights
- **47 Tools Total** (46 general tools + 1 optional engine tool): adds native shell-free **`run_script`** for Node.js & Python execution.
- **Bridge & Protocol Fidelity**: `cua-bridge` and `devtools-bridge` preserve MCP `structuredContent`; `desktop_clipboard` now returns real clipboard text and supports `image_path` / `file_path` writes; `browser_devtools` auto-attaches to local Chrome debugging ports with isolated fallback profiles.
- **Reliability, Fair Quotas & Security Hardening**: 20+ real-world bug fixes covering task ordering, multi-task waiting, water-filling batch budgets, Windows case-insensitive atomic edits, symlink escape guards, header-only API key transport, and managed engine builds.

### Added
- **`run_script` (Tool #47)**: Execute Node.js (CJS/ESM) or Python scripts directly via temporary script files without shell wrapping — eliminates Windows PowerShell 5.1 double-quote stripping when passing inline code. Supports `args`, `cwd`, `asyncMode`, and `timeoutSec` with process-tree cleanup.
- **Multi-Task `wait_task`**: Supports waiting on multiple async tasks in a single round-trip via `taskIds[]` and `waitMode: "any" | "all"`, while remaining 100% backward compatible with single `taskId`.
- **`desktop_clipboard` Full Support**:
  - `action="read"` now passes `include_text: true` by default (configurable) and surfaces structured clipboard text & available formats.
  - `action="write"` now supports `text`, `image_path`, or `file_path` (mutually exclusive validation + `resolvePathSafe` & file existence checks).
- **DevTools Bridge Smart Attach & Profile Isolation (`hub/devtools-bridge.mjs`)**:
  - Auto-probes `http://127.0.0.1:9222` when `chromeDevtoolsBrowserUrl: "auto"`, or attaches to explicit `chromeDevtoolsBrowserUrl` / `chromeDevtoolsWsEndpoint` / `chromeDevtoolsAutoConnect`.
  - Uses a dedicated user data directory (`~/.cache/gemini-hub-chrome-profile`, configurable via `chromeDevtoolsUserDataDir` / `chromeDevtoolsIsolated`) when launching Chrome so it does not collide with another MCP server's Chrome profile.
  - Automatically resets and retries once with `--isolated` if a Chrome profile lock error is detected.
  - Supports runtime `reconnect: true` and `browserUrl` overrides on `browser_devtools`.
- **Dedicated Config Keys**: Added optional `geminiCliApiKey`, `geminiCliDefaultModel`, `visionGeminiApiKey`, `pythonPath`, `tunnelProtocol`, `chromeDevtoolsBrowserUrl`, `chromeDevtoolsWsEndpoint`, `chromeDevtoolsAutoConnect`, `chromeDevtoolsChannel`, `chromeDevtoolsUserDataDir`, and `chromeDevtoolsIsolated` in `hub/config.example.json` and `scripts/setup.ps1`.

### Improved
- **Water-Filling Fair Quotas (`batch_read`, `batch_outline`, `batch_search`)**: Replaced greedy first-come truncation with max-min water-filling allocation so large early files/queries no longer starve later entries; `batch_outline` and `batch_search` trim structured arrays/lines cleanly instead of slicing serialized JSON mid-string.
- **UTF-16LE `-EncodedCommand` & Oversized Script Fallback (`run_shell`, `run_checks`)**: Encodes PowerShell commands as UTF-16LE Base64 (automatically falling back to temporary UTF-8 BOM `.ps1` files above 28 KB) and uses managed process-tree termination on timeout (`taskkill /T /F`).
- **Task Queue Visibility & Auditing (`list_tasks`, `get_task_status`)**:
  - `list_tasks` sorts newest-first by `startedAt` / `mtimeMs` instead of alphabetical filename order (fixing non-shell tasks being hidden behind `sh_*`), and adds `status`, `prefix`, and `limit` filters.
  - Added audit logging to both `list_tasks` and `get_task_status`, plus dead-PID reconciliation on read.
- **Multi-Agent Dispatch Hardening (`dispatch_antigravity`, `dispatch_gemini_cli`)**:
  - `dispatch_antigravity` omits conflicting `--effort` flags when the selected model already embeds an effort suffix (e.g. `-medium`), automatically switches `--mode auto` to `accept-edits` on Windows builds `< 26100` without sandbox support, injects detected local proxy env vars (`HTTP_PROXY`/`HTTPS_PROXY`), and enforces configurable `timeoutSec`.
  - `dispatch_gemini_cli` supports isolated API keys (`geminiCliApiKey`), configurable default model, and a timeout circuit breaker (default 180s).
- **Managed Engine Build Lifecycle (`cocos_build`)**:
  - Rebuilt with per-project mutex locking, proxy & `ELECTRON_RUN_AS_NODE` env sanitization, post-`Finished in` hung-process tree reaping, idle-pipe handling for GUI launchers, disk-settle wait (`waitForDirSettle`), pre/post output snapshot **false-success guard** (fails if process exits `0` silently without logging `Finished in` and without creating/updating output files), and strictly serial `postbuild_wechat.py` execution whose exit code determines final task status.
- **Memory & Streaming Guards**:
  - `read_file` streams files larger than 10 MB instead of reading the whole file into memory.
  - `read_conversation_transcript` reads a bounded 512 KB tail window instead of loading entire JSONL logs.
  - Periodic 6-hour `pruneHubStorage()` background cleanup and tuned HTTP server `keepAliveTimeout` / `headersTimeout` / `requestTimeout`.

### Fixed & Hardened
- **`cua-bridge` & `devtools-bridge` `structuredContent` Passthrough**: Prevented silent loss of structured tool results (`clipboard_read`, `clipboard_write`, `launch_app`, `bring_to_front`, `set_window_frame`, `kill_app`, `browser_prepare`, etc.); switched bridge `stderr` to `"pipe"` with a 2 KB ring buffer appended to error diagnostics and reset client state on timeouts.
- **Windows Case-Normalized Atomic `batch_edit` + Rollback**: Normalized file path keys case-insensitively on Windows so mixed-case paths targeting the same file merge cleanly, and rolled back already-written files if a later write fails.
- **Crash-Safe `fs_manage(move, overwrite=true)`**: Moves existing destination to a temporary backup path before moving the source, restoring the backup if the move fails.
- **`grep_search` Edge Cases**: Matches path-containing `fileGlob` patterns against both basename and relative path, rejects empty queries, and enforces scan/time bounds.
- **Symlink / Junction Path Escape Guard (`resolvePathSafe`)**: Verifies canonical `fs.realpathSync` against `allowedRoots` when `allowAllPaths` is `false`.
- **Auth Rate-Limit & Spoof Resistance**: Ignores untrusted `X-Forwarded-For` headers, only trusts `CF-Connecting-IP` from loopback tunnel proxies, and keeps rate limiting per-IP to avoid self-DoS against authenticated callers.
- **API Key Privacy in `vision_inspect`**: Passes `x-goog-api-key` via a temporary `curl -K` config file (zero process-list / CLI argument exposure), surfaces safety `blockReason` / `finishReason`, and wraps `.NET Bitmap` in `try/finally` disposal.
- **`git_action` Hardening**: Sets `GIT_TERMINAL_PROMPT=0` to prevent interactive hangs, enforces per-action `extraArgs` allowlists, and fixes `stash` subcommand + path dispatch.
- **`manage_process` Fixes**: Wraps `list_ports` in `@(...)` so 0/1/N ports always return a JSON array; runs `start_detached` via safe PowerShell invocation and flags non-zero WMI return codes as errors; blocks `stop_pid` on the hub's own PID/PPID and terminates full process trees.
- **PowerShell Vision Scripts (`winrt-ocr.ps1`, `template-match.ps1`)**: Guaranteed JSON array output for 0/1/N OCR lines, explicit null engine checks & `Dispose()` cleanup in `try/finally`, and filtered invalid/empty `scales` entries (`0.05..5.0`).
- **BOM & Date Hygiene**: `code_outline` strips UTF-8 BOM before `JSON.parse`; `local_memory` stamps entries using local calendar date instead of UTC; `run-all.mjs` adds `uncaughtException`/`unhandledRejection` guards and a 4 KB sliding buffer for Quick Tunnel URL parsing.

---

## [1.4.1] - 2026-12-03
- Added native `--stdio` MCP transport (`npx gemini-local-master-hub --stdio`), `GEMINI_HUB_DATA_DIR` data isolation, `Dockerfile`, `server.json`, `glama.json`, and `smithery.yaml` registry metadata.
- Hardened auth rate limiting, bridge lifecycle resets, proxy parsing, filesystem guards, and daemon exponential backoff (`5s → 60s`).

## [1.4.0] - 2026-12-02
- Expanded to 46 tools with dual-stack browser control (`browser_cua`, `browser_devtools`), batch efficiency pack (`batch_search`, `run_checks`, `project_bootstrap`, `batch_outline`, `wait_task`, `fs_manage`, `git_action`, `project_diagnostics`, `desktop_window_control`), UTF-8 PowerShell, `vision_inspect` regional `crop`, orphan task cleanup, and automatic GitHub Release update checks.

## [1.3.1] - 2026-12-01
- Fixed BOM-free `config.json` generation in PowerShell 5.1, hardened `read_conversation_transcript` / `cancel_task`, added 10 MB POST body cap, and `taskkill /T` cleanup on daemon exit.

## [1.3.0] - 2026-11-30
- Added `code_outline`, `batch_read`, `batch_edit`, `local_memory` (with 100-line sidecar overflow), and zero-API local log compaction in `get_task_status`.

## [1.2.0] - 2026-11-29
- Added configurable Antigravity models (`model` override + `agyStandardModel`/`agyHeavyModel`), `cancel_task`, and auto-reconnecting `run-all.mjs` daemon.

## [1.1.0 - 1.1.2] - 2026-11-28
- Added `edit_file`, `find_files`, `grep_search`, `git_inspect`, `manage_process`, `vision_inspect` (0–1000 normalized coordinate mapping & click), and direct `bundle/gemini.js` invocation for `dispatch_gemini_cli`.
