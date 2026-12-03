# Gemini Local Master Hub

[![GitHub Stars](https://img.shields.io/github/stars/441777523/gemini-local-master-hub?style=flat-square&logo=github)](https://github.com/441777523/gemini-local-master-hub/stargazers)
[![GitHub Downloads](https://img.shields.io/github/downloads/441777523/gemini-local-master-hub/total?style=flat-square&label=Downloads&color=blue)](https://github.com/441777523/gemini-local-master-hub/releases)
[![Views](https://komarev.com/ghpvc/?username=441777523-gemini-local-master-hub&label=Views&color=brightgreen&style=flat-square)](https://github.com/441777523/gemini-local-master-hub)
[![Release](https://img.shields.io/github/v/release/441777523/gemini-local-master-hub?style=flat-square)](https://github.com/441777523/gemini-local-master-hub/releases)

**中文** | [English](./README_EN.md) | [llms.txt](./llms.txt)

> **把 Gemini 网页版 / 桌面端直接变成「本机 Antigravity（反重力）级全能开发代理 + Windows 电脑中控大脑」——46 个本地工具，既能自己亲手写代码、控浏览器、控桌面，也能当中控指挥本机其他 AI 代理协同干活。**

平时使用 **Gemini 网页版或桌面端**，它只能停留在云端聊天——读不到你硬盘里的代码、跑不了 PowerShell、看不到浏览器报错、操作不了桌面软件，也没法和本机其他 AI 编程工具协同。

**Gemini Local Master Hub（v1.4.0）** 通过一条**永久固定的公网 HTTPS 隧道（Cloudflare Named Tunnel）**，把全套本机开发工具链、双栈浏览器、Windows 桌面键鼠驱动、本地视觉识别、共享记忆库以及本机 CLI 智能体统一封装为标准 MCP 服务（共 **46 个工具**），直接接入 Gemini 的 `Custom apps`：
- **单兵作战 = 本机反重力**：直接拥有与 Antigravity 对齐的本地编程、批量检索、并发测试、双栈浏览器调试、桌面自动化与视觉定位能力；
- **多端协同 = 中控大脑**：遇到超大型多文件工程或长耗时任务，一键异步派活给本机 `Antigravity (agy)` 或 `Gemini CLI` 在后台跑，自己实时盯进度、读增量日志、共享 `MEMORY.md` 记忆并做验收。

### 支持哪些客户端？
- **Gemini 网页版（Web）**：✅ 完整支持（`gemini.google.com`）
- **Gemini 桌面端（Desktop）**：✅ 完整支持
- **手机端使用方式**：
  - **续聊已开会话**：在**电脑网页版 / 桌面端开启过的会话**，切到**手机 Gemini App** 里继续聊天，MCP 依然正常生效 ✅
  - **手机上新开会话**：如需在手机上**新建**一个带 MCP 的对话，请用**手机浏览器登录网页版 Gemini**（`gemini.google.com`）发起，才能生效 MCP。

---

### 装完之后，Gemini 直接拥有哪些核心能力？（46 工具全景）

1. **反重力级本地编程与批量工程工具**
   - **一键上手项目（`project_bootstrap`）**：1 次调用拿齐顶层目录、Git 状态与近期提交、`package.json` 脚本、`AGENTS.md`/`README.md` 摘要以及关联 `MEMORY.md` 记忆；
   - **批量省流组合拳**：`batch_search`（1 次打包最多 10 条 `grep`/`find`/`git` 查询，支持上下文行与纯文件模式）、`batch_read`（批量读区间）、`batch_outline`（1 次扫最多 40 个文件大纲）、`batch_edit`（多文件原子替换，保 CRLF/LF 与 UTF-8 BOM，**改完自动执行 `verify` 校验**）；
   - **工程体检与并发校验**：`project_diagnostics`（自动跑 `tsc --noEmit` / `eslint` / `node --check`）与 `run_checks`（并发跑多条校验命令并输出紧凑摘要）；
   - **安全文件与 Git 读写**：`fs_manage`（安全移动/复制/创建/删除，**删除默认备份至 `trash/`**）、`git_inspect`（只读）与 `git_action`（严格参数白名单的安全 `add/commit/push/pull/stash/checkout/branch`）。
2. **中控大脑：异步派活、多智能体协同与共享记忆**
   - **异步派活**：把大型重构、复杂 Bug 修复或长耗时脚本一键派给本机 **`Antigravity (agy)`**（不写死任何模型，支持自由指定或 `standard`/`heavy` 分流）或官方 **`Gemini CLI`** 后台执行；
   - **任务全生命周期管控**：`wait_task`（最长 55 秒阻塞等待，**支持增量 `offset` 读日志不重复吃上下文**，支持向运行中的 shell 任务发 `sendInput`）、`get_task_status`、`list_tasks`、`cancel_task`，Hub 重启自动校准孤儿任务；
   - **跨端共享记忆与对话考古**：直连本机 `MEMORY.md`（`local_memory`，自动防超行溢出到 `MEMORY.gemini.md`），并可随时查阅本机 Antigravity 历史会话（`list_antigravity_conversations` / `read_conversation_transcript`）。
3. **双栈浏览器深度接管（拟人操作 + DevTools 调试）**
   - **`browser_cua`（桥接 `cua-driver 0.71.1+`）**：拟人打开/导航/点击/输入/下拉选择/弹窗处理/下载，适配真实日常浏览操作；
   - **`browser_devtools`（桥接 `chrome-devtools-mcp`）**：深度接管 Chrome DevTools——支持 `take_snapshot`（DOM 快照）、`evaluate_script`（执行 JS）、`list_console_messages`（抓控制台报错）、`list_network_requests`（抓网络请求与响应）、填表、截图与设备/网络模拟。
4. **Windows 全桌面软件与窗口操控**
   - 常驻桥接 `cua-driver 0.71.1+`，支持枚举窗口、读取 UIA 控件树、后台静默点击/拖拽/输入/组合键/滚轮/剪贴板与多步连招（`desktop_run_steps`）；
   - **`desktop_window_control`**：支持精确调整窗口位置尺寸（`set_window_frame`）、启停应用（`launch_app`/`kill_app`）、点原生菜单栏（`invoke_menu`）、直接写入控件值（`set_value`）、视觉区域解析（`parse_visual_regions`）以及操作录制回放。
5. **三套本地视觉定位 + 区域裁剪（专治纯 Canvas / 游戏界面）**
   - **离线文字定位（`desktop_ocr_find`）**：调用 Windows 原生 WinRT OCR，零依赖毫秒级找文字并点击；
   - **离线模板找图（`desktop_find_image`）**：纯 `.NET` C# 实现，无需 Python/OpenCV，精准定位图标与红点；
   - **本地视觉识图（`vision_inspect`）**：绕过客户端剥离图片块的限制，**支持 `crop` 局部裁剪精细识别**，自动把 `0~1000` 坐标回算为全图真实像素并一键点击（支持可选配置 `VISION_FALLBACK_URL` 备用通道）。
6. **零乱码 UTF-8 PowerShell & 常驻后台服务**
   - `run_shell` 同步/异步模式自动强制 UTF-8 编码，彻底告别 Windows PowerShell 中文乱码；
   - `manage_process` 查端口占用并用 WMI 脱离拉起常驻本地服务；支持按需开启 Cocos Creator 等引擎构建扩展。
7. **自动更新提醒 & 长期常驻自维护**
   - 内置 **GitHub Release 自动检测**（启动及每 24 小时静默检查），有新版本时在终端与 `project_bootstrap` 中主动提醒用户升级（可配 `disableUpdateCheck: true` 关闭）；
   - 启动自动执行 `pruneHubStorage`，按上限裁剪 `audit.log`、历史 `tasks/` 与 14 天前 `trash/` 备份；守护进程 `run-all.mjs` 内置 `5s → 60s` 指数退避重启机制。

### 为什么选它？
- **一库两用**：既是标准 **Antigravity 插件**（装完让智能体照内置 `SKILL.md` 全自动部署），也能独立 `git clone` 3 分钟跑起；
- **零重型环境依赖**：无需装 Python / OpenCV / ripgrep，纯 Node.js + Windows 原生能力即可全功能运行；
- **安全合规**：零 OAuth 凭证窃取、零逆向反代，全部走官方 MCP 与未修改官方 CLI，默认锁定目录白名单 + 高熵随机密钥路径（常量时间比对 + 按源 IP 403 限流）+ 精简公网 `/health` + Git 参数白名单 + 删除进回收站备份。

---

## 更新日志（已同步至 v1.4.0）

| 版本 | 新增 / 优化项 | 解决什么痛点 & 有什么作用 |
| :--- | :--- | :--- |
| **v1.4.0**（最新） | **46 工具完全体 + 双栈浏览器 + 批量效率包 + 自动更新提醒**：<br>1. 新增 `devtools-bridge.mjs` 与 **`browser_cua`** / **`browser_devtools`**（直连 `cua-driver` 拟人浏览器 + `chrome-devtools-mcp` DOM/JS/Console/Network 调试）；<br>2. 新增 **`batch_search`**、**`run_checks`**、**`project_bootstrap`**、**`batch_outline`**、**`wait_task`**（支持增量偏移与 `sendInput`）、**`fs_manage`**（删除默认进 `trash/` 备份）、**`git_action`**（严格参数白名单）、**`project_diagnostics`**、**`desktop_window_control`**；<br>3. 升级 `run_shell` 强制 UTF-8 彻底根治中文乱码；`vision_inspect` 支持 `crop` 区域裁剪并自动回算全图坐标；启动自动清理孤儿任务与日志裁剪；<br>4. **内置 GitHub Release 自动更新提醒**：启动及每 24h 自动检查最新 Release，有新版本时在终端、`/health` 与 `project_bootstrap` 中自动提示（可配置 `disableUpdateCheck: true` 关闭）。 | 把 Gemini 网页端/桌面端的本机操控、工程排查、浏览器调试与长任务续航全面拉齐至接近本地 IDE Agent 体验，公网隧道往返轮次直接砍半。 |
| **v1.3.1** | **稳定性安全加固 + 「始终允许」配置引导** | ① 修复 Windows PowerShell 5.1 生成 `config.json` 带 UTF-8 BOM 导致启动失败的问题（无 BOM 写入 + 全链路读配置剥离 BOM）；② `read_conversation_transcript` 与 `cancel_task` 加固（路径白名单校验 + 防重启后误杀复用 PID）；③ HTTP POST 增加 10MB 限制与 `try/catch` 兜底，`run-all.mjs` 退出时 `taskkill /T` 清理进程树防孤儿残留；④ `README` 与 `SKILL.md` 补充 Gemini 关联应用「始终允许」设置步骤及更新后需重设提醒。 |
| **v1.3.0** | **省上下文 4 件套 + 共享记忆与保错日志** | ① 新增 **`code_outline`**（纯 Node 代码大纲，先看目录再精准读行，省 80%~90% 上下文）；② 新增 **`batch_read`**（最多 10 文件 1 趟读完）与 **`batch_edit`**（多文件多段原子替换，1 处失败全撤回，保留 CRLF/LF 与 BOM）；③ 新增 **`local_memory`**（与本机 Antigravity 共用 `MEMORY.md`，带只读/限行追加保护，满 100 行自动安全写旁路 `MEMORY.gemini.md`）；④ **`get_task_status`** 零 API 消耗纯本地智能裁剪超长日志（保头尾 + 关键报错原文 + 附完整日志路径 + 结案自动附带 `git status`）。 |
| **v1.2.0** | **Antigravity 模型自由选择 + `cancel_task` + 断网自动重连** | ① `dispatch_antigravity` **不写死任何模型**，支持每次派活通过 `model` 参数自由指定任意模型，也可在 `hub/config.json` 中自定义 `agyStandardModel` / `agyHeavyModel` 分流档位（留空则自动跟随本机 `agy.exe` 默认模型）；② 新增 `cancel_task` 一键中止卡死或跑偏的后台任务进程树；③ `run-all.mjs` 升级为断网/掉线 5 秒自动重连守护（含异常防崩与防重复拉起）。 |
| **v1.1.2** | **`dispatch_gemini_cli` 直跑修复** | 自动直跑 `bundle/gemini.js`（绕过 Windows `cmd.exe` 对空格/中文/引号的参数劈裂坑），自动补全 `-y` 非交互参数、可选 `model` 覆盖，并自动注入 `GEMINI_API_KEY` 与 Windows 系统代理。 |
| **v1.1.1** | **`vision_inspect` 坐标换算 & 过滤优化** | 强制模型输出 `0~1000` 归一化坐标并自动换算为真实窗口像素坐标 `pixelCoords`，支持 `click: true` 识别后一键点击；`find_files` / `grep_search` 默认排除 `_backup/` 目录。 |
| **v1.1.0** | **新增 6 大核心工具 + 响应提速** | 新增 `edit_file`（保留 CRLF/LF 与 BOM）、`find_files`、`grep_search`、`git_inspect`（只读）、`manage_process`（WMI 脱离拉起常驻服务）、`vision_inspect`；并将 `desktop_get_window_state` 默认 `include_screenshot` 改为 `false`，公网响应提速 **3~5 倍**。 |

---

## 架构总览

```mermaid
flowchart TB
    G["Gemini 网页版 / 桌面端<br/>(手机续聊用App，新会话用手机浏览器)"] -->|Streamable HTTP MCP| CF["Cloudflare Tunnel (HTTP/2)<br/>https://mcp.example.com/mcp-随机密钥"]
    CF --> HUB["Local Master Hub (Node.js :28790)"]

    HUB --> M1["1. 文件、代码大纲与批量改码 (9 工具)<br/>list_dir / code_outline / read_file / batch_read<br/>write_file / edit_file / batch_edit / find_files / grep_search"]
    HUB --> M2["2. 系统、记忆、Git 与多智能体总控 · 方案 B (11 工具)<br/>run_shell / git_inspect / manage_process / local_memory<br/>dispatch_antigravity (自由选模型) / dispatch_gemini_cli<br/>读历史对话 + 任务轮询 / cancel_task"]
    HUB --> M3["3. 桌面 GUI 直控 · 方案 A (11 工具)<br/>cua-driver 0.71.1+ 常驻桥接<br/>UIA 控件树 / 点击 / 输入 / 拖拽 / 批量连招"]
    HUB --> M4["4. 本地零延迟视觉定位 (3 工具)<br/>desktop_ocr_find (WinRT OCR)<br/>desktop_find_image (.NET C# NCC)<br/>vision_inspect (Gemini Flash 视觉转文本/坐标)"]
```

---

## 完整工具功能速查表（34 个通用工具 + 1 个可选引擎工具）

| 大类 | 工具名称 | 大白话：能帮你干啥 | 啥时候用 |
| :--- | :--- | :--- | :--- |
| **看文件和改代码（10）** | `list_dir` | 打开文件夹看看里面有啥文件 | 想看某个目录下有哪些东西 |
|  | `code_outline` | 先扫一眼大文件的类、函数、标题“目录”和行号（省 80%+ 上下文） | 动几千行大文件前先快速定位目标函数 |
|  | `read_file` | 打开代码或文档按行看具体内容 | 检查代码逻辑、看配置或读文档 |
|  | `batch_read` | 一趟同时读多个文件/指定行段（最多 10 个，防撑爆上限） | 需要跨多个文件联查逻辑时减少往返 |
|  | `write_file` | 新建文件，或把新内容写入/追加进文件 | 生成新脚本、写新文档或覆盖配置 |
|  | `edit_file` | 精准替换代码里的某几行（自动保留 CRLF/LF 与 UTF-8 BOM） | 局部改 Bug、改参数、改配置 |
|  | `batch_edit` | 多文件多段原子精准替换（1 处失败全撤回，保留 CRLF/LF 与 BOM） | 一次改多个文件或多处代码，提速防改漏 |
|  | `find_files` | 按文件名通配符递归搜文件（自动跳过缓存与 `_backup/`） | 忘了某个文件藏在哪个子目录里 |
|  | `grep_search` | 纯 Node 全项目搜关键词或正则（不依赖 `rg`） | 找某个函数、变量在哪定义和调用 |
|  | `git_inspect` | 只看不改地检查 `git status` / `diff` / `log` | 核对改了多少文件、确认没改乱 |
| **跑命令、记忆与派活（11）** | `run_shell` | 在电脑上直接执行 PowerShell 命令（支持同步/后台异步） | 跑脚本、查环境、批量处理文件 |
|  | `manage_process` | 查端口占用、WMI 脱离拉起后台常驻服务或按 PID 停止 | 重启本地服务、清理卡死的后台程序 |
|  | `local_memory` | 与本机 Antigravity 共用 `MEMORY.md`（只读/搜索/安全追加，满百行自动写旁路） | 让 Gemini 和 Antigravity 记忆互通、不重复交代背景 |
|  | `dispatch_antigravity` | **主力外包（方案 B）**：异步派活给本机 Antigravity（不写死模型，支持 `model` 自由选模型或在 `config.json` 自配 `standard`/`heavy` 档位） | 改大量代码、复杂多步本地 GUI 自动化 |
|  | `dispatch_gemini_cli` | **轻量外包**：异步派活给本机 Gemini CLI（自动带代理与 Key） | 读文档做总结、查代码、写小脚本 |
|  | `get_task_status` | 查派出去的后台任务结果（超长日志 0 成本本地提取头尾+报错行，结案附 `git status`） | 等 Antigravity / CLI / 构建跑完看汇报 |
|  | `list_tasks` | 查看最近派出去的所有后台任务记录 | 翻历史任务状态和日志 |
|  | `cancel_task` | 按 `taskId` 一键中止正在运行的后台任务及其子进程树 | 派出去的任务卡死或方向跑偏，立刻叫停 |
|  | `list_antigravity_conversations` | 列出本机 Antigravity 的历史对话列表 | 找到之前某次会话的 ID |
|  | `read_conversation_transcript` | 读取指定 Antigravity 历史对话的最新记录 | 接着上次中断的进度继续干 |
|  | `cocos_build` *(可选)* | 后台一键打包 Cocos 项目（仅在 `config.json` 配了路径时启用） | 改完游戏代码后重新出测试包 |
| **看屏幕与找目标（7）** | `vision_inspect` | **长眼睛**：本地调视觉模型看图或截屏，转纯文本 + 真实像素坐标（支持 `click: true`） | 绕过客户端剥离图片限制、认花体字按钮/图标并直点 |
|  | `desktop_ocr_find` | Windows 原生 WinRT OCR 离线认普通文字并算中心坐标 | 找常规桌面软件或网页上的文字按钮 |
|  | `desktop_find_image` | 拿一张小图模板在屏幕上找一模一样的位置（零 Python 依赖） | 专门找固定图标、红点、自绘按钮 |
|  | `desktop_list_windows` | 查看电脑当前开着哪些可见窗口及 `pid`/`window_id` | 找目标软件或游戏窗口的编号 |
|  | `desktop_get_window_state` | 读取窗口的 UIA 控件树与元素编号（默认不传图以提速） | 精准后台操控普通 Windows 桌面软件 |
|  | `desktop_get_desktop_state` | 截取主屏并返回分辨率与截图数据（适合支持 MCP 图片块的客户端；若客户端剥离图片请改用 `vision_inspect`） | 获取桌面坐标系或原图 |
|  | `desktop_clipboard` | 读取或写入 Windows 系统剪贴板文本 | 读写复制出来的文本内容 |
| **模拟人手操作（7）** | `desktop_bring_to_front` | 把指定软件或窗口切到最前面 | 需要前台聚焦某个窗口时 |
|  | `desktop_click` | 模拟鼠标左/右/中键单击或双击（优先支持后台静默点） | 点按钮、领奖励、点软件菜单 |
|  | `desktop_drag` | 模拟按住鼠标从 `(from_x, from_y)` 拖到 `(to_x, to_y)` | 拖节点、拖图标、滑动列表 |
|  | `desktop_type_text` | 模拟键盘往指定控件或焦点输入框里打字 | 自动填表单、输入搜索词 |
|  | `desktop_hotkey` | 模拟单键（如回车/ESC）或组合键（如 `Ctrl+C`、`Alt+F4`） | 关弹窗、复制粘贴、快捷操作 |
|  | `desktop_scroll` | 模拟鼠标滚轮上下左右滚动 | 翻看长网页或长列表 |
|  | `desktop_run_steps` | 把多步点击/输入/按键打包为一次往返连续执行 | 减少公网延迟，一口气连招操作 |

---

## 核心设计亮点

- **零额外 Python / OpenCV / ripgrep 依赖**：
  - `find_files` / `grep_search` / `edit_file` 全部纯 Node.js 实现；
  - `desktop_ocr_find` 直接调用 Windows 原生 `WinRT OCR`（支持中英文）；
  - `desktop_find_image` 直接调用 Windows 原生 `.NET System.Drawing` 内联 C# 两阶段 NCC 找图；
  - `vision_inspect` 自动读取环境变量 `GEMINI_API_KEY` 与 Windows 系统代理（兼容代理环境）。
- **方案 A + 方案 B 双轨分工**：
  - **方案 A（直连）**：轻量 GUI 操作、精准改码、搜代码、查端口、本地 OCR/找图/视觉找坐标，一步到位。
  - **方案 B（委派）**：复杂多步长流程、大型功能开发或重度视觉交互，异步派活给本机 Antigravity / Gemini CLI（0 公网延迟）。
- **真桌面静默常驻 + 开机自启**：通过 Windows 交互式计划任务（`LogonType Interactive`）运行在 `WinSta0\Default` 真实桌面，彻底规避沙箱隔离桌面导致 `EnumWindows=0` / `BitBlt` 失败的坑。

---

## 快速开始（3 分钟上手）

### 方式一：作为 Antigravity 插件使用
将本仓库安装为 Antigravity 插件后，直接对智能体说：
> 「帮我按 `setup-gemini-hub` 技能在这台 Windows 上安装并验收 Gemini Local Master Hub」

### 方式二：独立克隆运行（Windows 10/11）

1. **前置软件**：
   - 安装 [Node.js 20+](https://nodejs.org/)
   - 安装独立版 **`cua-driver 0.71.1+`**（默认路径 `%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`）
   - 下载 [`cloudflared.exe`](https://github.com/cloudflare/cloudflared/releases) 放到 `hub/bin/cloudflared.exe`（或加入 `PATH`）
   - （可选）如需使用 `vision_inspect` 或 `dispatch_gemini_cli`，配置用户环境变量 `GEMINI_API_KEY`（推荐使用 Google AI Studio 纯免费隔离项目）
2. **克隆并一键初始化**：
   ```powershell
   git clone https://github.com/441777523/gemini-local-master-hub.git
   cd gemini-local-master-hub
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -AllowedRoots @("D:\projects") -RegisterTask
   ```
   > 首次运行会自动生成高熵随机 `secretPath` 并写入 `hub/config.json`（已被 `.gitignore` 忽略，切勿提交）。
   >
   > **提示（自由配置 Antigravity 模型）**：安装时脚本会提醒你按需配置 `hub/config.json` 中的 `agyStandardModel`（日常轻量档）和 `agyHeavyModel`（复杂重活档），可运行 `agy models` 查看本机可用模型 ID；留空则自动使用本机 `agy.exe` 默认模型，**后续可随时修改配置或在对话里直接指定模型切换**。
3. **（推荐）升级为永久固定域名**：
   ```powershell
   cloudflared tunnel login
   cloudflared tunnel create gemini-hub
   cloudflared tunnel route dns gemini-hub mcp.yourdomain.com
   ```
   复制 `hub/tunnel-config.example.yml` 为 `hub/tunnel-config.yml` 并填入你的 Tunnel UUID 与域名，在 `hub/config.json` 中设置 `"publicDomain": "mcp.yourdomain.com"`，然后重启计划任务 `GeminiLocalMasterHub`。
4. **端到端验收**：
   ```powershell
   node .\scripts\verify.mjs
   ```
5. **接入 Gemini 并设置「始终允许」（避免频繁弹窗）**：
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
- 默认 `allowAllPaths: false`，仅允许访问 `hub/config.json` 中 `allowedRoots` 指定的目录；如需全盘访问请自行修改。
- `secretPath` 等同于公网访问凭证，请妥善保管；如客户端支持自定义 Header，可开启 `requireBearerHeader: true` 启用双重校验。
- 所有敏感配置文件、审计日志、临时截图和二进制均已列入 `.gitignore`。

### Google / Antigravity 账号合规说明（不会因本插件本身封号）
本仓库严格遵守官方服务条款（包含 2026 年 12 月更新的 Antigravity Additional Terms of Service Clause 6）：
- **零凭证窃取**：不读取、不提取、不转发任何 Antigravity / Gemini 客户端的 OAuth Token 或登录态。
- **零逆向反代**：不修改官方客户端，不剥离官方运行时，也不提供任何“裸模型代理（Raw Model Proxy）”。
- **纯官方标准接口**：仅通过 Gemini 官方 `Custom apps`（MCP 协议）、官方未修改的 `agy.exe -p` CLI 子调用，以及用户本人在 Google AI Studio 申请的正规 `GEMINI_API_KEY` 工作。
- **使用红线提醒**：本项目仅供**个人单机自用**；请勿将其改造为多人共享账号池或对外公开代理，也请勿将桌面自动化用于违反第三方软件/游戏用户协议的高频外挂行为。

## License

[GNU AGPL-3.0](./LICENSE) — 个人与开源项目可免费使用；任何修改、二次分发或基于本项目对外提供网络/商业服务的衍生版本，须遵循 AGPL-3.0 协议开源全部对应源码。如需闭源商业授权，请联系作者。
