# Changelog

All notable changes to **Gemini Local Master Hub** are documented in this file.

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
