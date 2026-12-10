<div align="center">

<img src="./assets/logo.svg" width="84" height="84" alt="Gemini Local Master Hub Logo" />

# Gemini Local Master Hub

**一套跨平台本地中枢，通吃 Gemini、Meta Muse、Today、Manus Cue、Claude、ChatGPT、Open WebUI 等所有云端 AI 产品 —— 瞬间解锁「本机 Antigravity（反重力）级全能开发代理 + 电脑中控大脑」**

*Windows / macOS / Linux 原生运行 · 53 个本地工具（9 大可选分组） · Streamable HTTP + OpenAPI 3.1 + stdio · 多端隔离防抢锁 · 声明式管道 & 持久 UTF-8 终端 · P95 指标 Studio 控制台*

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
  <strong>中文</strong> · <a href="./README_EN.md">English</a> · <a href="./CHANGELOG.md">更新日志</a> · <a href="./SECURITY.md">安全策略</a> · <a href="./llms.txt">llms.txt</a>
</p>

</div>

---

> **53 个本地工具（9 大可按需裁剪分组）一次打通 —— 不止 Gemini，现在全面适用 Meta Muse、Today、Manus Cue、Claude、ChatGPT、Open WebUI、Dify 等所有支持远程 MCP 或 OpenAPI 的云端 AI 产品！多端可同时接入同一台电脑不打架，既能写代码、开持久中文终端、跑多步管道、控双栈浏览器与桌面软件，也能当总指挥派活给本机任意 CLI 智能体（Claude Code / Codex / Cline / OpenCode / Aider / DSH / Antigravity / Gemini CLI）。**

平时使用 **Gemini、Meta Muse、Today、Manus Cue、Claude、ChatGPT** 等云端 AI 产品，它们都被困在云端对话框里——读不到硬盘里的代码、开不了持久化交互终端、跑不了脚本与多步本地管道、看不到浏览器报错、操作不了桌面软件，也没法和本机其他 AI 编程工具协同。

**Gemini Local Master Hub（v2.0.0）** 采用全新 **23 模块（`hub/lib/` + `hub/tools/`）架构**，原生支持 **Windows / macOS / Linux 三端运行**，通过 **Streamable HTTP MCP**、内建 **OpenAPI 3.1 REST 出口（`/openapi.json` + `/rest/<tool>`）** 与标准 **`--stdio`** 三层出口，配合 **Tailscale Funnel（零域名免费固定 `*.ts.net` HTTPS）** / **Cloudflare Tunnel** / **`ngrok`**，为你的每一款云端 AI 提供独立隔离的本地超级中枢：
- **多云端 AI 通吃 + 并发不打架**：通过 `clientPaths` 为 **Gemini / Muse / Today / Cue** 等各自分配独立入口、可选 Bearer Token、独立权限档位与 `enabledToolGroups` 工具分组裁剪（完美避开 20–30 工具上限）；叠加**桌面/浏览器防抢锁**、**Chrome DevTools 按端标签页隔离**与**跨端共享记忆交接（`MEMORY.handoff.md`）**；
- **单兵作战 = 本机反重力**：拥有 **53 个本地工具**（公平配额批量读写/检索/大纲、声明式安全多步管道 `run_pipeline`、免 `node-pty` 持久 UTF-8 交互终端 `terminal_session`、零 Shell 系统体检 `system_inspect`、原子改码自动回滚 + Checkpoint、双栈浏览器调试 + `browser_ask_user` 人机接力、桌面 GUI 与离线视觉定位）；
- **多端协同 = 总指挥 + 外部 MCP 聚合**：`dispatch_agent` 一键异步派活给本机自选 CLI 智能体；`mcp_hub` 聚合本机外部 stdio MCP，Studio 控制台内置一键挂载 `ast-grep` / `serena` / `context7` 模板与**单工具 P95 延迟看板**。

### 官方收录与第三方安全/质量评级

| 权威平台 / 榜单 | 收录与评级状态 | 实测亮点 |
| :--- | :--- | :--- |
| **[Official MCP Registry](https://github.com/modelcontextprotocol/registry)** | **官方总注册表已认证（`active`）** | 官方命名空间 `io.github.441777523/gemini-local-master-hub` 已同步至 **`v2.0.0`**，供全球 MCP 客户端与目录索引 |
| **[mcprush](https://mcprush.com/to/gemini-local-master-hub-mcp?ref=badge)** | **Security `A`**（最高安全等级） | 本地高权限系统操控类 MCP 仍通过安全审计获评 **`A`**，且支持本地免登录直用（`high access, no sign-in`） |
| **[Glama](https://glama.ai/mcp/servers/441777523/gemini-local-master-hub)** | **作者认证（Claimed）· License `A` · TDQS `B` (`3.2/5.0`)** | 容器自动探测已通过：开源合规 **`A`**、功能完备度 **`4/5`**、命名规范性 **`4/5`**、质量 **`B`**、维护 **`B`** |
| **[OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/441777523/gemini-local-master-hub)** | **实时动态安全评分（已接入 CodeQL SAST & Dependabot）** | `Vulnerabilities`、`SAST`、`Security-Policy`、`Token-Permissions`、`Dependency-Update-Tool`、`Binary-Artifacts`、`Dangerous-Workflow`、`License` 均获 **`10/10`** |
| **GitHub Awesome 精选榜与生态目录** | **4 个 Awesome 榜正式合入 + 多站收录** | 已收录于 [Piebald-AI/awesome-gemini-cli](https://github.com/Piebald-AI/awesome-gemini-cli)、[TensorBlock/awesome-mcp-servers](https://github.com/TensorBlock/awesome-mcp-servers)、[MobinX/awesome-mcp-list](https://github.com/MobinX/awesome-mcp-list)、[Sagargupta16/awesome-mcp-servers](https://github.com/Sagargupta16/awesome-mcp-servers)，以及 [ToolSDK MCP Registry](https://github.com/toolsdk-ai/toolsdk-mcp-registry/blob/main/packages/coding-agents/gemini-local-master-hub.json) / Glama / mcprush / FindMCP / AgentAtlas |

### 全平台云端 AI 兼容矩阵（一套中枢通吃）

| 云端 AI / 客户端 | 接入协议 | 实测亮点与接入方式 |
| :--- | :--- | :--- |
| **Gemini（网页版 / 桌面端 / 手机端）** | 远程 MCP（Streamable HTTP） | 默认 SecretPath 一步直连（`Custom apps`）或 OAuth 2.1 + PIN；电脑开会话后手机 Gemini App 续聊生效，手机浏览器网页版可新开 MCP 会话 ✅ |
| **Meta Muse** | 远程 MCP（Streamable HTTP） | 独立 `clientPaths.muse` 专属路由，自带 `[muse]` 身份、资源防抢锁、DevTools 独立标签页与共享记忆交接 ✅ |
| **Today** | 远程 MCP（Streamable HTTP） | 原生适配 HTTPS Streamable HTTP，支持免填 Token 直连或连接卡片配专属 `Bearer Token` 双重鉴权 ✅ |
| **Manus Cue** | 远程 MCP（Streamable HTTP） | 独立 `clientPaths.cue` 专属路由，可按需用 `enabledToolGroups` 裁剪工具省 60%+ 上下文 ✅ |
| **Claude.ai（网页/手机）& ChatGPT（开发者模式）** | 远程 MCP（OAuth 2.1 + PIN / SecretPath） | 完整 RFC 9728 / 8414 / 7591 DCR + PKCE `S256` + 一次性本地 PIN 审批门禁 ✅ |
| **ChatGPT Custom GPT Actions / Open WebUI / Dify / Coze** | 内建 **OpenAPI 3.1 REST** | 导入 `<专属地址>/openapi.json?groups=core,git,exec&maxOps=25`，自动走 `POST .../rest/<工具名>` 并复用全套安全与审计 ✅ |
| **纯网页端 AI（通过浏览器扩展如 MCP-SuperAssistant）** | Streamable HTTP + 显式 CORS 白名单 | 在 `config.json -> allowedOrigins` 填入精确域名（拒绝 `*` 通配符）即可安全桥接 ✅ |
| **本地 IDE / 桌面客户端（Cursor / Claude Desktop / VS Code / Antigravity）** | 标准 `--stdio` | `npx -y gemini-local-master-hub --stdio`（无需隧道，即开即用）✅ |

---

### 装完之后，你的云端 AI 直接拥有哪些核心能力？（53 工具 · 9 大分组）

1. **反重力级本地编程、声明式管道、系统体检与工程校验（`core` 14 + `git` 3 = 17 工具）**
   - **声明式多步编排（`run_pipeline`，安全版 Code Mode）**：零 `vm`/`eval` 风险，1 次公网往返串行执行 1–15 步工具调用，支持 `{{steps.<id>.json.field}}` 跨步插值（防原型链污染、防递归调用、精确区分成功/失败步数），大幅砍掉公网往返延迟与中间 Token；
   - **零 Shell 硬件与系统体检（`system_inspect`）**：7 项纯只读体检（磁盘含小容量盘 MB 展示、目录体积、文件编码/精确行数/SHA-256、工具链含 `<hubDir>/bin/cloudflared` 检测、进程、监听端口与计划任务、整机硬件/GPU/代理概览）；
   - **一键上手 + 水漫公平配额批量组合拳**：`project_bootstrap`、`batch_search`（10 查）、`batch_read`（10 文件含防 OOM/二进制跳过）、`batch_outline`（40 文件）、`edit_file`（原子落盘 + 缩进容错 + `expectedSha256`）与 `batch_edit`（`verify` 失败自动 `rollbackOnFail` + Checkpoint 一键回滚）；`read_file` / `batch_read` / `code_outline` / `file_stat` 行数口径 100% 统一。
2. **持久交互终端、免 Shell 脚本与多智能体总指挥（`exec` 6 + `agents` 7 + `memory` 3 + `mcp_hub` 1 + `cocos` 1 = 18 工具）**
   - **纯 Node 持久交互终端（`terminal_session`，免 `node-pty` 编译）**：支持 `powershell`（Windows 5.1 采用 UTF-8 Base64 帧循环 + 点源 `*>&1` 全流合并 + `-InputFormat Text`，**彻底根治中文乱码与 `#< CLIXML`，完整保留本地/全局变量、`Write-Error`、cmdlet 报错、`Write-Host` 与原生 `stderr`**）、`bash`（Windows 自动找 Git Bash）、`python`（UTF-8 REPL）与 `node` REPL，支持 `expectRegex` 提前就绪、600s 空闲回收与进程树清理；
   - **可插拔多智能体派活（`dispatch_agent`）+ 外部 MCP 聚合（`mcp_hub`）**：支持按需勾选接入 Claude Code / Codex / Cline / OpenCode / Aider / DSH / Antigravity / Gemini CLI 或自定义 CLI；`mcp_hub` 聚合外部 stdio MCP（带进程树清理、递归自调用熔断、Admin Console 一键挂载 `+ ast-grep` / `+ serena` / `+ context7` 预设）；
   - **免 Shell 脚本 & 并发任务**：`run_script`（Node CJS/ESM & Python）、`run_shell`、`run_checks`、`manage_process`（带 `localAddress` 去重的端口查询 + WMI 脱离启动）、`wait_task`（单/多任务 `any`/`all` + SSE 进度保活）、跨端共享记忆 `local_memory`（`MEMORY.md` + `MEMORY.handoff.md` 自动过滤临时目录噪点）。
3. **双栈浏览器深度接管 + 人机接力（`browser` 3 工具）**
   - **`browser_devtools`（全 33 动作 + 多端标签页隔离）**：自动附着 `127.0.0.1:9222` 或独立 Profile（撞锁自动 `--isolated` 重试），按 `clientId` 绑定并自动切回各云端 AI 专属标签页，全路径参数过 `resolvePathSafe`；
   - **`browser_cua`（桥接 `cua-driver 0.73.1+`）**：拟人导航/点击/输入/下拉/弹窗/下载/上传文件；
   - **`browser_ask_user`**：遇到 2FA / 登录 / 验证码时弹本机桌面提醒交由人工完成，绝不绕过安全校验。
4. **Windows 全桌面操控与三套本地视觉定位（`desktop` 15 工具）**
   - 12 个 `desktop_*` 窗口/UIA/键鼠/剪贴板/连招工具：自动复用本机共享管道 `\\.\pipe\cua-driver`（不重复拉起冗余悬浮窗），**所有多段文本块统一合并输出**（彻底解决云端客户端只显示最后一段导致 UIA 树丢失的问题）；
   - `desktop_ocr_find`（Windows WinRT / macOS Apple Vision / Linux tesseract 离线 OCR）、`desktop_find_image`（纯 `.NET` C# NCC 模板找图）、`vision_inspect`（区域 `crop`、`visionProxyUrl` 独立代理、跨平台 `curl` 与兜底错误透传）。
5. **网关级可观测、拼写纠错、防呆热重载与企业级安全**
   - **Studio 控制台（`:28791`）**：新增**单工具调用量 / 错误率 / Avg / P95 / Max 延迟看板（`GET /api/metrics`）**、**9 大工具分组可视化开关**、**多端路由与资源锁实时查看/强释**、**Checkpoint 一键回滚**与**防呆热重载校验**（拒绝无鉴权 `secretPath` 与 `*` CORS 通配符，明确提示 `restartRequired` 项）；
   - **工具拼写纠错**：调错工具名自动提示 Levenshtein 最相近候选（如 `reed_file` → `Did you mean: read_file, write_file, edit_file?`）；
   - **深度安全硬化**：`SensitivePathGuard` 封堵 Windows `\\?\` / `\\.\` 设备前缀、NTFS `::$DATA` 备用数据流、8.3 短文件名（`realpathSync.native`）与悬空符号链接逃逸；全局+源 IP 双层鉴权限流；**23 / 23 自动化单元与端到端回归测试**。

### 为什么选它？
- **一库多用、三端通吃**：原生支持 **Windows / macOS / Linux**，既是标准 **Antigravity 插件**，也是自带 **Tailscale Funnel（零域名免费固定 `*.ts.net`）** / **Cloudflare Tunnel** 的 Streamable HTTP 服务，同时支持标准 **`npx --stdio`** 模式；
- **零重型环境依赖**：无需装 Python / OpenCV / ripgrep 即可运行全部核心能力（若本机有 Python / ripgrep，自动启用加速与 Python 脚本支持）；
- **企业级安全防线 + 本地可视化控制台**：零 OAuth 凭证窃取、零逆向反代；默认锁定 `allowedRoots` 目录白名单（含 `realpathSync` 符号链接/Junction 逃逸拦截）+ **二选一鉴权（一键换锁 `SecretPath` / 严格 `OAuth 2.1 + 一次性 PIN`）** + **Secret Shield 自动脱敏** + **敏感目录硬黑名单** + **仅限本机 `:28791` Studio 控制台** + 删除进回收站备份。

---

## 更新日志（已同步至 v2.0.0，完整记录见 [CHANGELOG.md](./CHANGELOG.md)）

| 版本 | 新增 / 修复核心项 | 解决什么痛点 & 有什么作用 |
| :--- | :--- | :--- |
| **v2.0.0**（最新） | **全云端 AI 通用版（53 工具 / 9 大分组）+ OpenAPI 3.1 + 声明式管道 + 持久 UTF-8 终端 + P95 看板 + Windows 安全硬化**：<br>1. **全云端多端隔离（`clientPaths`）+ 内建 OpenAPI 3.1 出口 + CORS 白名单**：同时服务 **Gemini / Meta Muse / Today / Manus Cue / Claude / ChatGPT / Open WebUI / Dify**；新增 `GET /openapi.json?groups=...&maxOps=30` 与 `POST /rest/<tool>`，叠加桌面/浏览器防抢锁、DevTools 按端标签页隔离与跨端共享记忆同步；<br>2. **新增 4 大高频工具**：`run_pipeline`（无 `vm`/`eval` 安全多步编排）、`terminal_session`（纯 Node 持久交互终端，PowerShell 5.1 全流 UTF-8 零乱码/零 CLIXML）、`system_inspect`（7 项零 Shell 硬件/工具链/端口体检）、`browser_ask_user`（2FA/登录人工接力提醒）；<br>3. **9 大工具分组（`enabledToolGroups`）+ 网关可观测**：单工具 P95 延迟/错误率看板（`/api/metrics`）、工具拼写纠错、防呆热重载、Admin 1 键 `ast-grep`/`serena`/`context7` 预设、`cua-driver` 共享管道复用、单文本块合并防 UIA 树覆盖与 23 文件模块化拆分；<br>4. **安全与稳定性大扫除**：封堵 Windows `\\?\`/`\\.\`、NTFS `::$DATA` 与 8.3 短路径绕过，补齐 DevTools 全路径/写策略守卫，修复 `batch_edit(rollbackOnFail)`、端口去重、行数口径统一与 23/23 自动化回归测试。 | 从单一 Gemini 插件正式跃升为**全云端 AI 通用本地中枢**，一套本地内核同时赋能你手机和电脑上的所有云端 AI 产品，公网往返更少、上下文更省、安全与稳定性拉满。 |
| **v1.8.1** | **首跑诊断 `doctor` + 一键规则注入 `install-rule` + `ngrok` 隧道 + 桌面气泡提醒**：<br>1. 新增 `gemini-local-master-hub doctor` 一键体检（Node、配置、`:28790`/`:28791`、三大隧道、Chrome `9222`、已启用 Agent）；<br>2. 新增 `install-rule --agent antigravity\|claude\|cursor` 一键幂等写入规则；<br>3. 新增 `--ngrok`（含 `ngrokDomain` 与 `4040` 探测）及跨平台限频桌面通知 `notifyDesktop`。 | 吸收了首跑排障与一键接入体验，降低新手配置与排错门槛。 |
| **v1.8.0** | **49 工具：外部 MCP 聚合 + `rollbackOnFail`/Checkpoints + 三档权限 + CI 单元测试**：<br>1. **新增 `mcp_hub`（`hub/mcp-hub.mjs`）**：一键扫描并聚合本机第三方 `stdio` MCP（支持 `catalog` 防爆上下文检索与 `direct` 模式、600s 空闲回收、3 次崩溃熔断与密钥环境变量剥离）；<br>2. **改码安全升级**：`edit_file`/`batch_edit` 新增 `expectedSha256` 并发锁、`rollbackOnFail` 验证失败自动回滚与框架感知测试压缩；每次改码自动生成 Checkpoint（`fs_manage` + `:28791` 控制台支持列表与一键还原）；<br>3. **三档权限（`power`/`standard`/`readonly`）+ 紧急 `pauseWrites`（`423 Locked`）**：`standard` 档允许改码跑 `run_checks` 但禁用任意 Shell；<br>4. **跨平台离线 OCR 兜底 + SSE `notifications/progress` 保活 + GitHub Actions CI（`tests/hub.test.mjs`）**。 | 把单机中枢升级为可扩展的外部 MCP 聚合平台，补齐验证失败自动回滚、整批 Checkpoint、细粒度权限与自动化 CI 测试。 |
| **v1.7.2** | **7 项并发、回滚、重放去重与跨平台验收加固**：<br>1. `loadTask` / `reconcileTaskIfDead` 判定失联前重读磁盘，防止多实例并发把已完成的 `done` 覆盖成 `orphaned`；<br>2. `batch_edit` 改同目录临时文件写入 + 原子替换并前置入回滚清单，消除写坏残缺文件风险；<br>3. `file-receipts.jsonl` 启动回放窗口内记录，重启后重试不再重复追加；<br>4. 批量 `wait_task` 修复 `missingIds` 误判 `allFinished: true` 与忽略 `stdoutOffset`/`offsets[taskId]` 重复吐日志；<br>5. 同步命令 `spillStream` 等待落盘并区分完整 / 50MB 截断 / 写入失败；<br>6. `scripts/verify.mjs` 按 `/health` 的 `platform` 自动跳过非 Windows 独占的 GUI/OCR 检查。 | 彻底堵住多实例任务状态覆盖、批量改码半写损坏、重启重复追加与 Linux/macOS 验收误报。 |
| **v1.7.1** | **安全漏洞清零 + 7 项稳定性/兼容性修复**：<br>1. **CodeQL 0 告警 & 依赖 CVE 清零**：修复 `oauth2`/`security-core`/`devtools-bridge`/`admin-console` 的随机取模偏差、ReDoS 正则与 500 堆栈暴露；升级 `zod` 至 `4.6.7` 修复 `GHSA-mrhx-c7xc-m3w5`（`npm audit` 0 漏洞），补齐 `package-lock.json` 并切换 `npm ci`；<br>2. **任务取消与日志完整性**：`cancel_task`（含 `cocos_build`）改为确认进程退出后再写 `cancelled`，重启失管任务明确报错；`get_task_status` 返回 `firstStdoutOffset`/`stdoutDroppedBeforeOffset` 并修正截断提示；<br>3. **热加载、中文解码与隧道/脚本加固**：`config.json` 热加载改为整表替换（删键即时生效）；大文件流与子进程输出改 `StringDecoder` / `setEncoding("utf8")` 防跨块中文乱码；`--named` 缺配置停止隧道不误开 Quick Tunnel；`run-all.mjs` 与 `verify.mjs` 兼容 Node `>=20.0.0` 并支持 OAuth 验收；新增 **ToolSDK MCP Registry** 收录。 | 彻底清零代码扫描告警与依赖漏洞，消除重启后假取消、删权限配置残留、长日志误导、跨块中文 `` 乱码与误开临时公网隧道风险。 |
| **v1.7.0** | **跨平台 + 无域名固定穿透 + 二选一鉴权（一键换锁 / OAuth 2.1）+ 本地 Studio 控制台**：<br>1. **跨平台（Windows / macOS / Linux）**：Shell（PowerShell / bash）、`run_script`、`manage_process`、`dispatch_agent`、DevTools 与启动脚本（`scripts/start.sh` / `setup.sh` / `start-ui.bat`）三端通用；<br>2. **原生 Tailscale Funnel（`--tailscale`）**：不用买域名也能获得永久固定 `*.ts.net` HTTPS 端点 + 外网 `/health` 自检；<br>3. **干净的二选一鉴权 + 标准只读注解 + 多层安全防线**：默认 **快速直连链接（`SecretPath`）** 零 `.well-known` 探测冲突且支持**控制台一键换锁**；可一键切换严格 **OAuth 2.1 + 本地一次性 PIN**（RFC 9728/8414/7591 + PKCE S256 + 30 天 Token + 5 分钟并发刷新宽限期）；全 48 工具补齐 MCP `annotations`（17 只读工具标 `readOnlyHint: true`）；内置 **Secret Shield**（精准脱敏不伤源码）、**敏感目录黑名单**（拦截 `.ssh`/`.aws`/AI CLI 凭证/`config.json`/浏览器上传逃逸与悬空软链）、实时 **只读/禁 Shell** 策略与单行 **JSONL 审计**；<br>4. **独立本地端口 Studio 控制台（`http://127.0.0.1:28791`）**：严禁代理穿透，模式卡片联动防复制错链接，支持一键换锁、换 PIN、紧急全撤权、系统弹窗选目录、热切安全开关、一键勾选 8 大本地 Agent 与实时查审计；<br>5. **工程稳定性加餐**：`edit_file`/`batch_edit` 保留层级缩进的模糊容错匹配与近似行提示、三端防休眠唤醒锁、SHA-256 写入幂等防重复回执。 | 彻底解决“没域名重启就换地址”、Gemini 关联应用探测 `.well-known` 弹窗冲突、公网接入安全感不足、命令行改配置麻烦、云端重试双写日志以及非 Windows 用户用不了的痛点。 |
| **v1.6.0** | **48 工具：可插拔 `dispatch_agent` + 用户自选接入 + 全桥接补齐**：<br>1. **新增 `dispatch_agent`**：派活给你自己启用的本机智能体（内置 Claude Code / Codex / Cline / OpenCode / Aider / DSH / Antigravity / Gemini CLI 模板 + 任意自定义 CLI），`setup.ps1 -ScanAgents` 扫描、`-EnableAgents` 勾选，安装技能会让 AI 先问你要接哪些；附带本机 `SKILL.md` 技能发现；<br>2. **修复 Gemini CLI**：支持 Google OAuth 登录（不再强制 API Key）、全局 `.cmd` 自动解包、默认模型可配；<br>3. **全桥接补齐**：`browser_cua` 网页上传文件/悬停、`browser_devtools` 全 33 动作、`desktop_window_control` 驱动体检/光标/缩放；<br>4. **输出与改码更安全**：消灭 `#< CLIXML` 乱码、超长输出保头尾并全文落盘、`local_memory` 读取限量、`edit_file` 自动备份 + `fs_manage restore_backup` 一键回滚、`grep_search` 自动用 ripgrep 加速。 | 实现「Gemini 当总指挥、电脑里装了哪个 AI 就能派给哪个」的初衷；修掉 Gemini CLI 派活 80% 失败、大输出被静默砍头、读记忆一次吃掉 1 万+ token 等实测痛点。 |
| **v1.5.0** | **47 工具 + 20 余项实测缺陷根治与全面安全加固**：<br>1. **新增 `run_script`**（原生免 Shell 跑 Node.js CJS/ESM 与 Python 脚本）；`run_shell`/`run_checks` 升级 UTF-16LE `-EncodedCommand`（超 28KB 自动落 UTF-8 BOM `.ps1`）与超时杀进程树；<br>2. **双栈桥接彻底修通**：`cua-bridge` / `devtools-bridge` 保留并按需呈现 `structuredContent`；`desktop_clipboard` 修复读回空文本假成功并接通 `image_path`/`file_path` 写入；`browser_devtools` 自动附着 `9222` + 独立 Chrome Profile + 撞锁自动 `--isolated` 重试；<br>3. **队列、批量与多任务升级**：`list_tasks` 改为按时间降序 + 状态/前缀过滤；`wait_task` 支持 `taskIds[]`（`any`/`all`）多任务等待；`batch_read`/`batch_outline`/`batch_search` 升级水漫公平配额；<br>4. **派活与构建生命周期重构**：`dispatch_antigravity` 模型后缀去 `--effort` 冲突、Win10 自动切 `accept-edits` 并注入本地代理；`dispatch_gemini_cli` 支持独立 Key 与超时熔断；`cocos_build` 增加单工程互斥锁、环境净化、产物变更**假成功拦截**、挂死收割与严格串行后处理；<br>5. **安全与稳定性加固**：`resolvePathSafe` 拦截符号链接逃逸；`vision_inspect` 改用 `curl -K` 隐藏 API Key；`batch_edit` Windows 大小写归并+回滚；`fs_manage` 覆写移动防丢；`git_action` 禁交互提示+白名单加固；`manage_process` 端口恒数组+防自杀；大文件流式读与 6h 定时清理。 | 经过 47 工具全量真机断言实测，彻底消除剪贴板假成功、DevTools Profile 撞锁崩溃、PS 5.1 吞引号、任务列表隐身、构建假成功与挂死、批量大文件饿死后续条目等高频生产痛点。 |
| **v1.4.1** | **标准 `--stdio` 传输 & 注册表就绪** | 新增 `--stdio` MCP 模式、`GEMINI_HUB_DATA_DIR` 数据目录隔离、`npx` 入口、`Dockerfile`、`server.json` / `glama.json` / `smithery.yaml`，并加固鉴权限流与守护进程指数退避。 |
| **v1.4.0** | **46 工具完全体 + 双栈浏览器 + 批量效率包 + 自动更新提醒** | 新增 `browser_cua`、`browser_devtools`、`batch_search`、`run_checks`、`project_bootstrap`、`batch_outline`、`wait_task`、`fs_manage`、`git_action`、`project_diagnostics`、`desktop_window_control`；升级 UTF-8 PowerShell、`vision_inspect` 区域裁剪与 GitHub Release 自动更新提醒。 |
| **v1.3.1** | **稳定性安全加固 + 「始终允许」引导** | 修复 PS 5.1 生成 `config.json` 带 BOM 导致启动失败；加固 `read_conversation_transcript` 与 `cancel_task`；HTTP POST 10MB 限制与退出 `taskkill /T` 进程树清理。 |
| **v1.3.0** | **省上下文 4 件套 + 共享记忆与保错日志** | 新增 `code_outline`、`batch_read`、`batch_edit`、`local_memory`（满百行旁路写 `MEMORY.gemini.md`）以及 `get_task_status` 零 API 本地日志智能压缩。 |
| **v1.2.0** | **Antigravity 模型自由选择 + `cancel_task` + 断网重连** | `dispatch_antigravity` 不写死模型（支持 `model` 参数或 `standard`/`heavy` 配置）；新增 `cancel_task`；`run-all.mjs` 支持断网自动重连守护。 |
| **v1.1.0–1.1.2** | **6 大核心工具 + 视觉坐标换算 + Gemini CLI 直跑** | 新增 `edit_file`、`find_files`、`grep_search`、`git_inspect`、`manage_process`、`vision_inspect`；`dispatch_gemini_cli` 直跑 `bundle/gemini.js` 避开 `cmd.exe` 引号劈裂。 |

---

## 架构总览

![Gemini Local Master Hub v1.7.0 架构总览](./assets/architecture.svg)

---

## 完整工具功能速查表（53 工具 · 9 大可选分组 `enabledToolGroups`）

| 分组 | 工具名称 | 能帮你干啥 | 啥时候用 |
| :--- | :--- | :--- | :--- |
| **`core`（14）** | `run_pipeline` *(v2.0 新增)* | **安全声明式多步编排**（无 `vm`/`eval`，1–15 步跨步 `{{steps.id.json.field}}` 插值） | 1 次公网往返连跑「查→读→改→验」，省 70%+ 往返与 Token |
|  | `system_inspect` *(v2.0 新增)* | **零 Shell 硬件与系统体检**（磁盘含 MB、目录体积、文件编码/SHA-256、工具链、进程、端口/计划任务、整机概览） | 免开 Shell 秒查电脑状态与环境工具链 |
|  | `list_dir` | 列出目录内文件与子文件夹（含精确字节大小与修改时间） | 查看目录结构 |
|  | `code_outline` | 纯 Node 提取类/函数/标题行号目录（支持去 BOM JSON，省 80%+ 上下文） | 改大文件前先快速定位目标行段 |
|  | `batch_outline` | 1 趟扫描最多 40 个文件大纲（水漫公平配额） | 跨模块快速摸清代码结构 |
|  | `read_file` | 按行读取代码或文档（`>10MB` 大文件自动流式读，自动提示图片/二进制） | 检查具体实现、配置或日志 |
|  | `batch_read` | 1 趟读取最多 10 个文件/行段（水漫公平配额 + 10MB/二进制保护） | 跨多文件联查逻辑减少公网往返 |
|  | `write_file` | 新建、覆写或追加写入文件（SHA-256 幂等防重回执） | 生成新脚本、配置或文档 |
|  | `edit_file` | 原子局部替换（保 CRLF/LF/BOM、缩进容错、`expectedSha256` 并发锁、自动备份+Checkpoint） | 精准修 Bug、改配置 |
|  | `batch_edit` | 多文件多段原子替换（`rollbackOnFail` 验证失败自动回滚 + 自动 Checkpoint） | 一次改多文件并当场校验 |
|  | `find_files` | 按文件名通配符递归搜文件（自动跳过缓存、`_backup*`、`trash/`） | 定位某个文件藏在哪个目录 |
|  | `grep_search` | 全项目搜文本/正则（优先 ripgrep 加速 + 0 命中自动正则回退） | 查函数定义与引用 |
|  | `batch_search` | 1 趟打包最多 10 条 `grep`/`find`/`git` 查询（公平配额 + 短错误截断） | 多关键字并行摸排 |
|  | `fs_manage` | 安全 `mkdir`/`copy`/`move`/`delete`（进 `trash/`）、`restore_backup`、`list_checkpoints`/`restore_checkpoint` | 整理文件与一键整批回滚 |
| **`git`（3）** | `project_bootstrap` | 一键汇总项目目录、Git 状态/提交、`package.json`、文档摘要与关联记忆 | 刚切进新项目 1 趟拿齐上下文 |
|  | `git_inspect` | 只读查看 `git status` / `diff_stat` / `diff` / `log` | 核对改动与历史记录 |
|  | `git_action` | 非交互式安全 Git 写操作（`add`/`commit`/`push`/`pull`/`stash`/`checkout`/`branch` 白名单） | 提交、暂存、切分支与推送 |
| **`exec`（6）** | `terminal_session` *(v2.0 新增)* | **纯 Node 持久交互终端/REPL**（PowerShell 全流 UTF-8 零乱码、Bash/Git Bash、Python UTF-8、Node REPL） | 跨轮保留变量、交互命令与多步调试 |
|  | `run_script` | **免 Shell 原生直跑 Node.js（CJS/ESM）或 Python 脚本**，支持传参、同步/异步与超时回收 | 跑数据处理与验证脚本，彻底避开引号转义 |
|  | `run_shell` | 执行 PowerShell / Bash 命令（UTF-16LE `-EncodedCommand` + 超长溢出落盘 + 进程树超时回收） | 查系统环境、跑构建或命令行工具 |
|  | `run_checks` | 并发执行最多 6 条校验命令并输出紧凑摘要 | 一次跑完语法、单测与构建校验 |
|  | `project_diagnostics` | 自动跑 `tsc --noEmit` / `eslint` / `node --check` | 改完代码做静态类型与语法体检 |
|  | `manage_process` | 查监听端口（含 `localAddress` 去重）、WMI 脱离拉起常驻服务、按 PID 杀进程树 | 启动/重启本地服务或清理进程 |
| **`agents`（7）** | `dispatch_agent` | **派活给本机自选 CLI 智能体**（Claude Code/Codex/Cline/OpenCode/Aider/DSH/Antigravity/Gemini CLI/自定义）+ 读 `SKILL.md` | 大工程交给本机专业 Agent 后台跑 |
|  | `dispatch_antigravity` | 异步派活本机 Antigravity（`agy.exe`）：自由选模型、去 `--effort` 冲突、Win10 免沙箱回退 | 大型跨模块重构或重度本地自动化 |
|  | `dispatch_gemini_cli` | 异步派活本机官方 Gemini CLI（自动识别 OAuth/API Key、自动解包 `.cmd`） | 批量读文档、查仓、独立生成草稿 |
|  | `wait_task` | 阻塞等待单/多异步任务（`taskIds[]` `any`/`all` + 增量偏移 + `sendInput` + SSE 进度保活） | 等构建/代理跑完，少轮询 |
|  | `get_task_status` | 查异步任务状态与增量日志（框架感知本地压缩，结案附 `git status`） | 随时查看后台任务实时进展 |
|  | `list_tasks` | 按时间降序查看后台任务列表（支持 `status`/`prefix`/`limit` 筛选） | 统一总览所有后台任务 |
|  | `cancel_task` | 按 `taskId` 中止运行中的后台任务及其整棵子进程树 | 叫停卡死或跑偏的任务 |
| **`memory`（3）** | `local_memory` | 跨端共享 `MEMORY.md` + `MEMORY.gemini.md` + `MEMORY.handoff.md` | Gemini/Muse/Today/Cue 与本机共享项目共识 |
|  | `list_antigravity_conversations` | 列出本机 Antigravity 历史对话目录 | 找回历史会话 ID |
|  | `read_conversation_transcript` | 尾窗低内存读取指定 Antigravity 历史会话最新记录 | 续接上次中断的工作上下文 |
| **`browser`（3）** | `browser_devtools` | 桥接 `chrome-devtools-mcp` 全 33 动作（自动附着 9222、独立 Profile、**按端标签页隔离**） | 多端同时深度调试网页、查报错与抓包 |
|  | `browser_cua` | 桥接 `cua-driver 0.73.1+` 拟人控制本地浏览器（导航/点击/输入/下拉/弹窗/下载/上传） | 操作日常已登录浏览器页面 |
|  | `browser_ask_user` *(v2.0 新增)* | **人机接力桌面提醒**：遇登录/2FA/验证码时弹桌面通知请人工操作 | 合规接力，绝不绕过安全检查 |
| **`desktop`（15）** | `desktop_list_windows` 等 12 个 GUI 工具 | 常驻桥接 `cua-driver 0.73.1+`（共享管道复用 + 单文本块合并）：窗口/UIA/键鼠/拖拽/剪贴板/多步连招/录制 | 操作任意桌面软件与窗口 |
|  | `desktop_ocr_find` | 离线文字定位（Windows WinRT OCR / macOS Apple Vision / Linux tesseract） | 找常规桌面软件或画布文字按钮 |
|  | `desktop_find_image` | 纯 `.NET` C# 两阶段 NCC 模板找图（零 Python/OpenCV 依赖） | 精准找固定图标、红点与自绘按钮 |
|  | `vision_inspect` | 本地视觉识图并输出真实像素坐标（`crop`、`visionProxyUrl`、`curl -K` 隐密钥、兜底透传） | 识别复杂图形或花体字 |
| **`mcp_hub`（1）** | `mcp_hub` | **外部 stdio MCP 聚合网关**（IDE 扫描、`catalog`/`direct`、防泄漏防递归、控制台 1 键预设 `ast-grep`/`serena`/`context7`） | 无限扩展第三方 MCP 而不爆上下文 |
| **`cocos`（1）** | `cocos_build` *(可选)* | 受控后台构建 Cocos 项目（互斥锁、环境净化、防假成功校验、卡死收割、串行后处理） | 仅配引擎路径时按需启用 |

---

## 核心设计亮点

- **零额外 Python / OpenCV / ripgrep 依赖**：
  - `find_files` / `grep_search` / `edit_file` / `code_outline` 全部纯 Node.js 实现；
  - `desktop_ocr_find` 直接调用 Windows 原生 `WinRT OCR`（中英文）；
  - `desktop_find_image` 直接调用 Windows 原生 `.NET System.Drawing` 内联 C# 两阶段 NCC 找图；
  - `vision_inspect` 自动读取 `GEMINI_API_KEY`（或独立 `visionGeminiApiKey`）与 Windows 系统代理，并通过临时 `curl -K` 配置以请求头传参避免密钥暴露。
- **方案 A + 方案 B 双轨分工**：
  - **方案 A（直连）**：精准改码、免 Shell 脚本执行、双栈浏览器调试、本地 OCR/找图/视觉坐标与桌面键鼠控制，一步到位。
  - **方案 B（委派）**：复杂多步长流程、大型功能开发或重度视觉交互，异步派活给本机 Antigravity / Gemini CLI（0 公网延迟）。
- **真桌面静默常驻 + 开机自启**：通过 Windows 交互式计划任务（`LogonType Interactive`）运行在 `WinSta0\Default` 真实桌面，彻底规避沙箱隔离桌面导致 `EnumWindows=0` / `BitBlt` 失败的坑。

---

## 快速开始（3 分钟上手）

### 方式一：作为 Antigravity 插件使用
将本仓库安装为 Antigravity 插件后，直接对智能体说：
> 「帮我按 `setup-gemini-hub` 技能在这台电脑上安装并验收 Gemini Local Master Hub」

### 方式二：标准 stdio 模式（无需隧道）
适用于支持本地 stdio MCP 的桌面客户端或 IDE：
```powershell
npx -y gemini-local-master-hub --stdio
```

### 方式三：独立克隆 + 永久公网隧道（推荐用于 Gemini Web / Desktop / 手机）

1. **前置软件**：
   - 安装 [Node.js 20+](https://nodejs.org/)
   - **公网穿透（二选一）**：安装 [Tailscale](https://tailscale.com/)（`--tailscale` 零域名免费永久 `*.ts.net` HTTPS），或下载 [`cloudflared`](https://github.com/cloudflare/cloudflared/releases) 放到 `hub/bin/cloudflared.exe`（或加入 `PATH`）
   - （Windows 桌面 GUI 可选）安装独立版 **`cua-driver 0.73.1+`**（默认路径 `%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`；macOS / Linux 核心代码、脚本、DevTools 与多智能体功能无需安装）
   - （可选）如需使用 `vision_inspect` 或 `dispatch_gemini_cli`，配置用户环境变量 `GEMINI_API_KEY`（或分别在 `hub/config.json` 配置 `visionGeminiApiKey` / `geminiCliApiKey` 隔离配额）
   - （可选）如需在 `run_script` 中使用 Python，可配置 `hub/config.json` 的 `pythonPath`（留空则自动查找系统 `python`）
2. **克隆并一键初始化**：
   ```powershell
   git clone https://github.com/441777523/gemini-local-master-hub.git
   cd gemini-local-master-hub
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -AllowedRoots @("D:\projects") -RegisterTask
   ```
   > 首次运行会自动生成无 BOM UTF-8 的 `hub/config.json` 及高熵随机 `secretPath`（已被 `.gitignore` 忽略，切勿提交）。
   >
   > **提示（自由配置 Antigravity 模型）**：可在 `hub/config.json` 按需配置 `agyStandardModel` 和 `agyHeavyModel`（运行 `agy models` 查看本机可用模型 ID）；留空则跟随本机 `agy.exe` 默认模型，**也可在每次派活时通过 `model` 参数随时切换**。
   >
   > **提示（自选派活智能体）**：`setup.ps1` 会扫描你电脑里装了哪些 CLI 智能体（结果写入 `hub/agents-detected.json`），默认**一个都不自动开启**；想让 Gemini 派活给谁就运行 `.\scripts\setup.ps1 -ScanAgents -EnableAgents claude,dsh`（或直接改 `hub/config.json -> agents.<id>.enabled`），随时可 `-DisableAgents` 关掉。
3. **（推荐）选择永久公网固定地址（两种方式任选其一）**：
   - **方案 1 — Tailscale Funnel（无需买域名，免费永久 `*.ts.net`）**：安装并登录 [Tailscale](https://tailscale.com/) 后，直接运行：
     ```powershell
     # Windows
     node .\hub\run-all.mjs --tailscale --open-ui
     # macOS / Linux
     ./scripts/setup.sh && ./scripts/start.sh --tailscale --open-ui
     ```
   - **方案 2 — Cloudflare Named Tunnel（已有自有域名）**：
     ```powershell
     cloudflared tunnel login
     cloudflared tunnel create gemini-hub
     cloudflared tunnel route dns gemini-hub mcp.yourdomain.com
     ```
     复制 `hub/tunnel-config.example.yml` 为 `hub/tunnel-config.yml` 并填入你的 Tunnel UUID 与域名，在 `hub/config.json` 中设置 `"publicDomain": "mcp.yourdomain.com"`，然后重启计划任务 `GeminiLocalMasterHub`。
4. **打开本地 Studio 控制台（仅限本机 `http://127.0.0.1:28791`）**：
   - 双击 `scripts/start-ui.bat`（或浏览器访问 `http://127.0.0.1:28791`）即可可视化管理：
     - **二选一鉴权模式**：默认 **快速直连链接（`SecretPath`，推荐 Gemini 使用）**，支持**一键换锁**即时吊销旧链接；如需高安全门禁或接入 Claude/ChatGPT，可一键切换为 **OAuth 2.1 + 一次性本地 PIN** 并支持随时一键全撤权；
     - 实时切换 **只读模式 / 禁 Shell / Secret Shield / 敏感目录红线**、弹窗选项目白名单目录、一键勾选接入本机 8 大 AI Agent 及实时查阅 JSONL 审计日志。
5. **端到端验收**：
   ```powershell
   node .\scripts\verify.mjs
   ```
6. **接入 Gemini 并设置「始终允许」（避免频繁弹窗）**：
   - 打开 **Gemini 网页版（`gemini.google.com`）或 Gemini 桌面端 → 设置 → 关联应用（Apps / Custom apps）→ 添加自定义应用**
   - 填入 `hub/current-public-url.txt` 中的完整 MCP URL 并保存。
   - **开启「始终允许」步骤**：
     1. 保存后，在 **设置 → 关联应用（Apps / Custom apps）** 列表中点进 **`Gemini Local Master Hub`**；
     2. 在工具权限选项里自定义设为 **「始终允许（Always allow）」**，平时调用就不会反复弹窗要你点确认了。
     3. **更新提醒**：每次更新本插件（新增/变更工具并刷新列表）后，Gemini 可能会重置权限，**只需要在关联应用里重新点一次「始终允许」即可**。
   - **手机远程使用提示**：在电脑网页版/桌面端已开启的会话，切到**手机 Gemini App** 里可以继续正常触发 MCP；如需在手机上**新开会话**使用 MCP，请用**手机浏览器登录网页版 Gemini**（`gemini.google.com`）发起。

---

## 安全与合规声明

### 隐私与访问安全
- 默认 `allowAllPaths: false`，仅允许访问 `hub/config.json` 中 `allowedRoots` 指定的目录，并强制 `fs.realpathSync` 校验阻断符号链接/Junction 逃逸；如需全盘访问请自行修改。
- `secretPath` 等同于公网访问凭证，采用常量时间比对 + 防伪造请求头按源 IP 403 限流；如客户端支持自定义 Header，可开启 `requireBearerHeader: true` 启用双重校验。
- `vision_inspect` 使用临时 `curl -K` 配置文件在请求头传递 `x-goog-api-key`，不在系统进程列表中暴露密钥。
- 所有敏感配置文件、审计日志、临时截图和二进制均已列入 `.gitignore`。

### Google / Antigravity 账号合规说明（不会因本插件本身封号）
本仓库严格遵守官方服务条款（包含 Antigravity Additional Terms of Service Clause 6）：
- **零凭证窃取**：不读取、不提取、不转发任何 Antigravity / Gemini 客户端的 OAuth Token 或登录态。
- **零逆向反代**：不修改官方客户端，不剥离官方运行时，也不提供任何“裸模型代理（Raw Model Proxy）”。
- **纯官方标准接口**：仅通过 Gemini 官方 `Custom apps`（MCP 协议）、官方未修改的 `agy.exe -p` CLI 子调用，以及用户本人在 Google AI Studio 申请的正规 `GEMINI_API_KEY` 工作。
- **使用红线提醒**：本项目仅供**个人单机自用**；请勿将其改造为多人共享账号池或对外公开代理，也请勿将桌面自动化用于违反第三方软件/游戏用户协议的高频外挂行为。

## License

[GNU AGPL-3.0](./LICENSE) — 个人与开源项目可免费使用；任何修改、二次分发或基于本项目对外提供网络/商业服务的衍生版本，须遵循 AGPL-3.0 协议开源全部对应源码。如需闭源商业授权，请联系作者。
