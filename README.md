# DearDay · macOS 深夜私密日记桌面客户端

面向长期写作者的 **macOS 原生优先桌面客户端（`Electron + electron-vite + React 19 + TypeScript + better-sqlite3`）**。专为深夜倾诉与沉浸书写打磨暖暗色纸张质感与人文衬线排版，100% 本地自主存储数据，拒绝 AI 腔与打卡焦虑。

## 四条产品设计铁律

1. **忠于真我，拒绝 AI 腔** —— 晚间语音成稿学习你的亲笔代表作与个人文风指南，输出自然流动的日记段落，严禁标题、列表与鸡汤总结。
2. **历史原文零篡改，拆分权归于用户** —— Day One 导入先 100% 原样完整写入数据库与 `raw_imports` 原始备份；AI 仅识别筛选疑似多日合一日记并给出日期线索，由你主动进入手动拆分模式切分，随时可一键还原。
3. **深夜暖暗色纸张美学** —— 深暖炭褐 `#151311` / `#1E1B18`、温润米白 `#EAE2D6` 与琥珀暖金 `#D4A373`，同时提供日间「暖米宣纸 `#F7F3EC`」主题。
4. **数据 100% 本地自主** —— SQLite (`better-sqlite3` WAL) 与原声录音全部存储在 `~/.dearday/`（支持在设置页通过 macOS 原生文件夹选择器指向 iCloud Drive 目录，或用 `DEARDAY_DATA_DIR` 覆盖），随时可导出纯文本 Markdown。

## macOS 桌面原生体验

* **无边框沉浸式纸张窗口（`hiddenInset`）**：左上角红黄绿控制按钮自然融入暖炭褐顶栏；按 `⌘\` 一键收起侧栏进入专注书写/阅读态。
* **顶部菜单栏常驻托盘（`Tray`）**：关闭窗口安静隐藏至顶部新月托盘，随叫随到（`⌘Q` 真正退出）。
* **系统级全局快捷键（可在设置页自定义）**：
  * `⌘⇧R`：任意界面唤起 DearDay 并进入语音倾诉舱（内置 macOS 麦克风权限检测）。
  * `⌘⇧D`：将系统剪贴板文本一键存入今晚日记（支持弹窗确认或静默直接追加并弹出 macOS 系统通知）。
* **系统钥匙串加密（`safeStorage`）**：Gemini API Key 通过 macOS Keychain 加密保存在本地（同时兼容环境变量 `GEMINI_API_KEY`）。
* **原生文件与文件夹直读**：Day One 导入支持原生文件对话框或直接拖入 `.json`/`.zip`，无网页上传体积与超时限制。

## 启动与打包

```bash
# 安装依赖（会自动为 Electron ABI 准备 better-sqlite3）
npm install

# 开发模式启动 macOS 桌面应用
npm run dev

# 类型检查 + 桌面端生产构建 (main / preload / renderer / mcp stdio)
npm run typecheck
npm run build

# 打包 macOS .app / .dmg
npm run package:mac
```

## 外部 AI 接入（MCP 双模式 + 网页版一键存入）

* **内嵌回环网桥（`127.0.0.1:3847`）**：仅监听本机回环地址，承载 Streamable HTTP MCP（`http://127.0.0.1:3847/mcp`）与 `POST http://127.0.0.1:3847/api/ingest`，外部写入瞬间桌面端界面实时刷新并弹出系统通知。
* **ABI 零冲突 `dearday-mcp`（`src/mcp/stdio.ts`）**：桌面端在线时自动转发至 `127.0.0.1:3847/mcp`；离线时通过 `ELECTRON_RUN_AS_NODE=1` 运行，彻底消除 Node 与 Electron 原生模块 ABI 冲突。在设置页「外部接入」可一键复制客户端 JSON 配置。
* **网页版 Gemini / ChatGPT 一键存入**：除全局 `⌘⇧D` 外，附带 Manifest V3 Chrome 扩展 [extensions/web-clipper/](file:///Users/cengjiada/Documents/github/dearday/extensions/web-clipper/README.md)。
