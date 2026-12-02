# Gemini Local Master Hub

> **这个插件 / 项目是干嘛的？**  
> 它既是标准 **Antigravity 插件**，也是开箱即用的独立 **Windows 本地 MCP 总控中枢**。  
> 它通过一条永久固定的公网 HTTPS 隧道，把 **Gemini 桌面端（Custom Apps）** 升级为可以直接指挥你整台 Windows 电脑的「超级总控大脑」——不仅能精准改代码、搜项目、看 Git、管后台进程、派活给本机其他 AI 智能体，还能直接操控桌面 GUI、跑零依赖本地 OCR 找字 / 模板找图 / 本地视觉识别。

---

## 更新日志（v1.1.0 新增 6 大核心工具 + 1 项提速优化）

### 本次更新了什么？有什么作用？

| 类别 | 新增 / 优化项 | 解决什么痛点 & 有什么作用 |
| :--- | :--- | :--- |
| **精准改码** | **`edit_file`** | 之前只有 `write_file` 全量覆写，改上千行代码慢且易写漏。现在支持精确局部替换与 `dryRun` 预览，**自动保留原文件 CRLF/LF 换行符与 UTF-8 BOM**。 |
| **极速搜项目** | **`find_files`** | `list_dir` 只能看一层，直接递归会被 `node_modules/` / `library/` / `_backup/` 几万个缓存刷爆。纯 Node 递归通配符找文件，默认屏蔽所有常见缓存与备份目录。 |
| **零依赖搜代码** | **`grep_search`** | 手拼 PowerShell 搜代码慢且易乱码，也不依赖系统 PATH 里是否装了 `rg`。纯 Node 全文/正则检索，自动跳过二进制、缓存与 `_backup/` 目录，直接返回 `文件:行号:内容`。 |
| **安全看变更** | **`git_inspect`** | 只读封装 `git status --short`、`git diff --stat`、单文件 `diff` 与 `git log`，改完代码随时核对变更范围，**绝不擅自 commit**。 |
| **进程与端口管理** | **`manage_process`** | 普通 Shell 命令退出时会带走子进程树。现支持查端口占用、用 Windows WMI（`Win32_Process Create`）脱离拉起常驻后台服务（预览服/中继服）、按 PID 精准停止或调用自定义安全清场脚本。 |
| **本地视觉绕过** | **`vision_inspect`** | 针对部分 MCP 客户端会剥离工具返回的 `image` 图片块、且 Windows 原生 OCR 认不出带描边的艺术字图标的问题：本地直接调用 Gemini Flash Vision API（`gemini-3.5-flash-lite`）看磁盘图片或实时窗口截图，**强制模型输出 `0~1000` 归一化坐标并自动换算为真实窗口像素坐标 `pixelCoords`**，支持 `click: true` 识别后一键点击。 |
| **响应提速** | **`desktop_get_window_state`** | 默认 `include_screenshot` 改为 `false`（仅拉取轻量 UIA 控件树），避免向不渲染 MCP 图片块的客户端白传数百 KB PNG，公网响应提速 **3~5 倍**。 |
| **CLI 派活修复** | **`dispatch_gemini_cli`** | 自动直跑 `bundle/gemini.js`（绕过 Windows `cmd.exe` 对空格/中文/引号的参数劈裂坑），自动补全 `-y` 非交互参数、可选 `model` 覆盖，并自动注入 `GEMINI_API_KEY` 与 Windows 系统代理。 |

---

## 架构总览

```mermaid
flowchart TB
    G["Gemini 桌面端 (Custom App 总指挥)"] -->|Streamable HTTP MCP| CF["Cloudflare Tunnel (HTTP/2)<br/>https://mcp.example.com/mcp-随机密钥"]
    CF --> HUB["Local Master Hub (Node.js :28790)"]

    HUB --> M1["1. 文件与精准改码 (6 工具)<br/>list_dir / read_file / write_file<br/>edit_file / find_files / grep_search"]
    HUB --> M2["2. 系统、Git 与多智能体总控 · 方案 B (9 工具)<br/>run_shell / git_inspect / manage_process<br/>dispatch_antigravity / dispatch_gemini_cli<br/>读历史对话 + 异步任务轮询"]
    HUB --> M3["3. 桌面 GUI 直控 · 方案 A (11 工具)<br/>cua-driver 0.71.1+ 常驻桥接<br/>UIA 控件树 / 点击 / 输入 / 拖拽 / 批量连招"]
    HUB --> M4["4. 本地零延迟视觉定位 (3 工具)<br/>desktop_ocr_find (WinRT OCR)<br/>desktop_find_image (.NET C# NCC)<br/>vision_inspect (Gemini Flash 视觉转文本/坐标)"]
```

---

## 完整工具清单（29 个通用工具 + 1 个可选引擎工具）

1. **文件与精准改码（6）**：`list_dir`、`read_file`、`write_file`、`edit_file`、`find_files`、`grep_search`
2. **命令行、Git 与进程管理（3）**：`run_shell`、`git_inspect`、`manage_process`
3. **多智能体协同 · 方案 B（6）**：`dispatch_antigravity`、`dispatch_gemini_cli`、`list_antigravity_conversations`、`read_conversation_transcript`、`get_task_status`、`list_tasks`
4. **桌面 GUI 直控 · 方案 A（11）**：`desktop_list_windows`、`desktop_get_window_state`、`desktop_get_desktop_state`、`desktop_bring_to_front`、`desktop_click`、`desktop_type_text`、`desktop_hotkey`、`desktop_scroll`、`desktop_drag`、`desktop_clipboard`、`desktop_run_steps`
5. **本地视觉定位（3）**：`desktop_ocr_find`、`desktop_find_image`、`vision_inspect`
6. **可选引擎扩展（1）**：`cocos_build`（仅在 `hub/config.json` 配置了 `cocosCreatorPath` 时自动注册）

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
5. **接入 Gemini 桌面端**：
   - 打开 **Gemini 桌面端 → 设置 → Apps / Custom apps → 添加自定义应用**
   - 填入 `hub/current-public-url.txt` 中的完整 MCP URL 并保存。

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

[MIT](./LICENSE)
