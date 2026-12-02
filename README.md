# Gemini Local Master Hub

> **一库两用**：既是标准 **Antigravity 插件**，也是开箱即用的独立 **Windows 本地 MCP 总控中枢**。  
> 让 **Gemini 桌面端（Custom Apps）** 通过一条永久固定 HTTPS 地址，同时拥有：**本地文件与 PowerShell 控制 + 多智能体异步派活（方案 B）+ `cua-driver 0.71.1+` 桌面视觉/键鼠直控（方案 A）+ 零依赖本地 WinRT OCR 找字 & `.NET` C# 找图**。

---

## 架构总览

```mermaid
flowchart TB
    G["Gemini 桌面端 (Custom App 总指挥)"] -->|Streamable HTTP MCP| CF["Cloudflare Tunnel (HTTP/2)<br/>https://mcp.example.com/mcp-随机密钥"]
    CF --> HUB["Local Master Hub (Node.js :28790)"]

    HUB --> M1["1. 文件与命令行 (4 工具)<br/>list_dir / read_file / write_file / run_shell"]
    HUB --> M2["2. 多智能体总控 · 方案 B (6 工具)<br/>dispatch_antigravity / dispatch_gemini_cli<br/>读历史对话 + 异步任务轮询"]
    HUB --> M3["3. 桌面 GUI 直控 · 方案 A (11 工具)<br/>cua-driver 0.71.1+ 常驻桥接<br/>看图 / UIA 控件树 / 点击 / 拖拽 / 批量连招"]
    HUB --> M4["4. 零依赖本地视觉定位 (2 工具)<br/>desktop_ocr_find (WinRT OCR)<br/>desktop_find_image (.NET C# NCC)"]
```

## 核心亮点

- **零额外 Python / OpenCV 依赖**：
  - `desktop_ocr_find` 直接调用 Windows 原生 `WinRT OCR`（支持中英文），不传图过公网，毫秒级定位并可选 `click: true` 直接点击。
  - `desktop_find_image` 直接调用 Windows 原生 `.NET System.Drawing` 内联 C# 两阶段 NCC 模板匹配，支持多缩放比例与 `click: true`。
- **方案 A + 方案 B 双轨分工**：
  - **方案 A（直连）**：看窗口、截屏、OCR 找字点按钮、找图点图标、拖拽、剪贴板、`desktop_run_steps` 单次往返连招。
  - **方案 B（委派）**：复杂多步 GUI / 大工程写代码通过 `dispatch_antigravity` / `dispatch_gemini_cli` 异步派给本机智能体（0 公网传图延迟）。
- **真桌面静默常驻 + 开机自启**：通过 Windows 交互式计划任务（`LogonType Interactive`）运行在 `WinSta0\Default` 真实桌面，彻底规避沙箱隔离桌面导致 `EnumWindows=0` / `BitBlt` 失败的坑。
- **可选引擎扩展**：在 `hub/config.json` 中填写 `cocosCreatorPath` 后自动解锁 `cocos_build` 一键异步构建工具；不填则保持纯净 23 工具。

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

## 安全说明

- 默认 `allowAllPaths: false`，仅允许访问 `hub/config.json` 中 `allowedRoots` 指定的目录；如需全盘访问请自行修改。
- `secretPath` 等同于公网访问凭证，请妥善保管；如客户端支持自定义 Header，可开启 `requireBearerHeader: true` 启用双重校验。
- 所有敏感配置文件、审计日志、临时截图和二进制均已列入 `.gitignore`。

## License

[MIT](./LICENSE)
