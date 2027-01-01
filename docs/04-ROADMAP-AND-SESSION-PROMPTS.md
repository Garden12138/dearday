# DearDay 分阶段开发路线图与新会话执行提示词

> **V1.5 多媒体附件（第一步）**：图片/视频/音频/PDF 通用附件、粘贴截图、纯附件日记、Day One 媒体与 `.dearday` 备份打包，规范与执行提示词见 **`docs/07-V1.5-MULTIMEDIA-ATTACHMENTS.md`**。
>
> **V1.6「画个圈圈」（第二步）**：记起来、跨天串联、人物联动、AI 清醒军师建议与「翻篇了」闭环，规范与执行提示词见 **`docs/08-V1.6-DRAW-A-CIRCLE.md`**。
>
> **V1.2 菜单重组 · 数据迁移备份 · 年度回望**：设置页功能归位到「日记工坊」、`.dearday` 完整数据导出与恢复（Mac mini → MacBook Pro）、每年一份的「年度回望」，规范与执行提示词见 **`docs/06-V1.2-IA-BACKUP-AND-YEAR-REVIEW.md`**。
>
> **V1.1 体验与多模型升级指引**：V1 基础代码（Phase 1～5）已完成开发；针对首次启动新手指引、界面去技术黑话极简瘦身、以及**多模型服务商（阿里云百炼 / 最新 Gemini / OpenAI / Claude 等）与模型自选**的增量升级规范及专属执行提示词，请直接查看 **`docs/05-V1.1-UX-AND-MULTI-MODEL-UPGRADE.md`**。

本文档记录 V1 从零构建的五阶段里程碑与原始启动提示词。

---

## 一、 五阶段研发里程碑与验收标准

### Phase 1：macOS 桌面端基建、本地 SQLite 与深夜美学主窗口
* **核心交付**：
  * 初始化 **Electron + `electron-vite` + React 19 + TypeScript + Tailwind CSS** 桌面端工程（`src/main`、`src/preload`、`src/renderer`、`src/shared`），搭配 `better-sqlite3` + Drizzle ORM。
  * 实现 macOS 原生窗口体验：`titleBarStyle: 'hiddenInset'` 无边框沉浸式纸张顶栏（红黄绿窗口按钮自然融合）、macOS 顶部菜单栏常驻新月托盘图标（`Tray`）、关闭主窗口隐藏至托盘、以及 `safeStorage` 系统钥匙串加密保存 Gemini API Key。
  * 实现 `~/.dearday/`（支持原生文件夹选择器更改目录及 `DEARDAY_DATA_DIR` 覆盖）自动初始化与完整 7 张表 Schema 迁移，通过 `contextBridge` 暴露强类型 `window.dearday` IPC 接口。
  * 完成「深夜暖暗色纸张主题」全局布局：可折叠左侧导航（`Cmd + \` 专注模式）、凌晨 `04:00` 逻辑切日计算器、Open-Meteo 免 Key 实时天气获取、沉浸式日记书写/编辑/星标/心境标签与原生目录选择导出 Markdown 功能。
* **验收标准**：`npm run build` / `electron-vite build` 零报错；桌面窗口启动后呈现温润的 macOS 原生深夜纸张质感；新建/编辑日记并重启桌面端后在时间轴与月历视图准确持久化展示。

### Phase 2：Day One 原生无损导入、AI 识别筛选与「用户主动拆分」
* **核心交付**：
  * 支持调用 macOS 原生文件选择对话框（或直接拖拽文件到桌面窗口）导入 Day One `.json` 或 `.zip` 导出包，主进程直接高速解析文本、时区时间、天气、地理位置、标签与星标，**100% 原样完整写入 `entries` 表与 `raw_imports` 备份表**。
  * 实现「日历空缺日期（Calendar Gaps）扫描器」+ Gemini Flash「疑似多日合一」智能识别打标流水线（遵循 `03-AI-PROMPTS.md` 第 1 节，只识别打标 `multi_day_flag = 'flagged'` 与保存线索提示，绝不自动切分原文）。
  * 在时间轴实现 **`✦ 待整理：疑似多日合一 (N 篇)`** 专属筛选视图，以及日记顶部的温和识别提示条（支持一键「去拆分」或「无需拆分/忽略标记」）。
  * 实现流畅的**「用户主动拆分模式」UI**（支持在段落间或任意光标处插入拆分线、自动推荐紧邻的空缺日期胶囊一键指派日期、自动继承元数据与 Open-Meteo 历史天气补全、以及随时还原为 Day One 原始单篇）。
  * 提供一份内置测试样本 `fixtures/sample-dayone.json`（含单日与“昨天…今天…”多日合一模拟数据），方便在导入真实 600 天数据前先行演练。
* **验收标准**：选择或拖入测试样本后全部日记完整原样入库，多日合一日记被 AI 准确筛选进「疑似多日合一」列表；用户点进日记主动插入拆分线并选择推荐空缺日期后，成功拆分为多篇独立日期日记，且支持一键还原回原始单篇。

### Phase 3：桌面端晚间语音舱 + 全局快捷键唤起 + 600 天个人文风成稿
* **核心交付**：
  * 实现 macOS 系统麦克风权限检测与申请（`systemPreferences.askForMediaAccess('microphone')`）及全局快捷键 `Cmd + Shift + R` 一键唤起桌面语音倾诉舱。
  * 实现「个人文风档案初始化」：从已导入日记中抽样提炼《个人日记文风指南》（支持在设置页查看与手动挑选代表作样本）。
  * 实现分段语音录制组件（支持开始、暂停思考、继续补充、琥珀色声波呼吸动效、通过 IPC 本地落盘 `~/.dearday/audios/`）。
  * 主进程接入 `@google/genai` 多模态音频成稿接口（遵循 `03-AI-PROMPTS.md` 第 3 节），一次性生成无 AI 味日记正文、忠实逐字稿、心境词与提及人物。
  * 编辑器底部实现「原声回放播放器 + 原始逐字稿」可折叠抽屉。
* **验收标准**：按下快捷键或点击录音说一段日常口语（带停顿与口头禅），生成的日记呈现自然段落且无任何标题/列表/鸡汤套话，底部可正常回放本地保存的原声录音。

### Phase 4：「跨时空同频回响」与「人物羁绊脉络」
* **核心交付**：
  * 在主进程实现后台异步批处理队列（带实时 IPC 进度推送与断点续传）：为历史导入的 600 篇日记批量生成 Gemini Embedding 向量以及提取提及人物与心境（遵循 `03-AI-PROMPTS.md` 第 5 节）。
  * 实现内存 Float32 余弦相似度检索引擎（过滤间隔 `>= 30 天` 的历史日记）+ 回响导语生成与缓存（`entry_echoes` 表），在日记详情底部展示「那年今日 / 百日回眸」与「跨时空同频回响」并排对照抽屉。
  * 实现「人物羁绊名册」、「别名一键合并工作台」（如将“我妈/老妈”合并入“妈妈”，以及隐藏无关路人）与「人物专属记忆时间轴」（高亮提及段落）。
* **验收标准**：写完或点开一篇日记能看到有温度的历史同频回响卡片；在人物页合并别名后提及次数与时间轴自动归并，点击人物能按时间顺序重温所有相关夜晚。

### Phase 5：桌面端外部 AI 接入层（MCP + 全局剪贴板快存 + 网页扩展 + `.app` 打包配置）
* **核心交付**：
  * 实现桌面主进程内嵌回环服务 `127.0.0.1:3847`（承载 `/mcp` Streamable HTTP MCP 与 `POST /api/ingest`，外部写入成功后实时通过 IPC 刷新桌面端 UI 并发送 macOS 原生系统通知）。
  * 实现 `src/mcp/stdio.ts` 标准 `stdio` MCP 入口（支持在线转发至桌面端 `127.0.0.1:3847`，离线时通过 `ELECTRON_RUN_AS_NODE=1` 直连 SQLite，彻底杜绝 `better-sqlite3` ABI 冲突），并在设置页提供一键复制的 MCP 客户端 JSON 配置。
  * 实现桌面端全局快捷键 `Cmd + Shift + D`（及菜单栏托盘菜单项）将系统剪贴板文本一键存入今晚日记；同时交付可选的 `extensions/web-clipper/` 轻量浏览器扩展（在 `gemini.google.com` 与 `chatgpt.com` 回复旁注入 `✦ 存入 DearDay` 按钮）。
  * 完善 `electron-builder.yml` macOS `.app` / `.dmg` 打包配置。
* **验收标准**：通过 MCP 调用工具或使用全局剪贴板快捷键/网页扩展写入后，桌面端时间轴实时刷新呈现新内容；整个桌面工程构建打包配置完整无误。

---

## 二、 新会话直接复制使用的启动提示词

### 方式一：全流程规划与开发提示词（推荐新开会话后配合 `/plan` 或直接使用）

将以下内容完整复制到新会话中发送：

```markdown
请先完整阅读本仓库 `docs/` 目录下的四份设计文档：
1. `docs/01-PRD-AND-UX.md`（macOS 桌面客户端原生体验、深夜暖暗色纸张视觉规范、凌晨 04:00 切日逻辑与交互细节）
2. `docs/02-ARCHITECTURE-AND-SCHEMA.md`（`Electron + electron-vite + React + TypeScript + better-sqlite3` 桌面多进程架构、7 张核心表 Schema、Day One AI 识别筛选与用户手动拆分事务、向量检索、主进程内嵌 Loopback 网桥与 MCP 双模式规范）
3. `docs/03-AI-PROMPTS.md`（内置的多日合一识别筛选、文风提炼、多模态语音成稿、跨时空回响与人物提取 System Prompts 及 JSON Schema）
4. `docs/04-ROADMAP-AND-SESSION-PROMPTS.md`（五阶段研发里程碑与验收标准）

请严格遵循上述文档的设计规范与四条产品铁律（拒绝 AI 腔、历史原文零篡改且由用户主动掌控拆分、深夜暖暗色纸张美学、数据 100% 本地存储在 `~/.dearday/` 并支持自定义目录），采用 **macOS 桌面端优先架构（Electron + `electron-vite` + React）**，按 Phase 1 到 Phase 5 的顺序为我开发 DearDay 桌面客户端。

注意事项：
- 必须是真正的 **macOS 桌面客户端应用**（不要做成普通 Next.js 网页）：需实现 `hiddenInset` 无边框沉浸式标题栏（红黄绿按钮融入暖炭褐顶栏）、macOS 顶部菜单栏常驻托盘（`Tray`）、全局快捷键（`Cmd+Shift+R` 唤起语音倾诉、`Cmd+Shift+D` 剪贴板一键入库）以及原生文件对话框直读本地文件。
- UI 请用心打磨「深夜暖暗色纸张质感」与人文衬线排版，避免做成冰冷的后台管理系统。
- Gemini API Key 支持在桌面端「设置」页面配置并通过 Electron `safeStorage` 加密存储（同时兼容读取环境变量 `GEMINI_API_KEY`）。
- Day One 导入请严格采用“先 100% 原样入库 -> AI 仅识别筛选出疑似多日合一列表并给出日期线索 -> 用户自己主动进入手动拆分界面点击拆分”的机制；请准备一份真实的测试用 `fixtures/sample-dayone.json`（包含多篇单日日记和至少 2 篇“昨天…今天…”多日合一日记）供直接测试验证。
- `dearday-mcp` 请严格按照架构文档处理 `better-sqlite3` 的 Electron/Node ABI 一致性（桌面端在线时走本地 `127.0.0.1:3847` Loopback 转发并实时刷新 UI，离线时通过 `ELECTRON_RUN_AS_NODE=1` 运行）。
- 每完成一个阶段请进行 `electron-vite build` / 类型检查与功能自检，确保桌面端可直接启动运行。
```

---

### 方式二：分阶段渐进开发提示词（适合每做完一步亲自试用体验）

如果你希望稳扎稳打、每做完一个模块自己先点开玩一下再继续，可以在不同新会话中依次发送以下单阶段提示词：

#### ▶ 会话 1（执行 Phase 1：macOS 桌面端底座与深夜日记主窗口）
```markdown
请阅读 `docs/01-PRD-AND-UX.md`、`docs/02-ARCHITECTURE-AND-SCHEMA.md` 和 `docs/04-ROADMAP-AND-SESSION-PROMPTS.md`，执行 **Phase 1：macOS 桌面端基建、本地 SQLite 与深夜美学主窗口**。
请初始化 Electron + `electron-vite` + React + TypeScript + Tailwind + `better-sqlite3` 桌面端项目，建好全部 SQLite 数据表（默认存储在 `~/.dearday/`，支持原生目录选择），实现 `hiddenInset` 沉浸式无边框窗口、菜单栏托盘图标、`contextBridge` 强类型 IPC、深夜暖暗色纸张视觉布局、凌晨 04:00 切日逻辑、Open-Meteo 自动天气、沉浸式日记书写/编辑、时间轴与月历视图，并验证 `electron-vite build` 通过（暂不开发 Phase 2~5）。
```

#### ▶ 会话 2（执行 Phase 2：Day One 原生无损导入、AI 识别筛选与用户主动拆分）
```markdown
请阅读 `docs/` 目录下的全部设计文档（重点阅读 `01-PRD-AND-UX.md` 第 3.2 节、`02-ARCHITECTURE-AND-SCHEMA.md` 第 4.1~4.2 节与 `03-AI-PROMPTS.md` 第 1 节），在现有桌面端代码基础上执行 **Phase 2：Day One 原生无损导入、AI 识别筛选与「用户主动拆分」**。
请实现通过 macOS 原生文件选择对话框或拖拽导入 Day One `.json`/`.zip`（100% 原样解析入库与 `raw_imports` 备份）、日历空缺日期辅助的 AI「疑似多日合一」识别打标（只筛选打标不自动切分）、时间轴专属筛选视图、用户主动插入拆分线与推荐空缺日期指派 UI 及一键还原原始单篇机制，并附带 `fixtures/sample-dayone.json` 测试数据完成验证。
```

#### ▶ 会话 3（执行 Phase 3：桌面端晚间语音舱与 600 天个人文风成稿）
```markdown
请阅读 `docs/` 目录下的设计文档（重点阅读 `01-PRD-AND-UX.md` 第 2.0、3.1 节、`02-ARCHITECTURE-AND-SCHEMA.md` 第 4.3、5.1 节与 `03-AI-PROMPTS.md` 第 2~3 节），在现有桌面端代码基础上执行 **Phase 3：桌面端晚间语音舱 + 全局快捷键唤起 + 600 天个人文风成稿**。
请实现 macOS 麦克风权限检查、全局快捷键 `Cmd+Shift+R` 唤起录音、个人文风样本提炼与配置、支持暂停与继续的分段麦克风录音、IPC 本地音频落盘、Gemini 多模态音频一键转个人文风日记（严格去 AI 味）以及底部的原声回放与逐字稿折叠抽屉。
```

#### ▶ 会话 4（执行 Phase 4：跨时空同频回响与人物羁绊脉络）
```markdown
请阅读 `docs/` 目录下的设计文档（重点阅读 `01-PRD-AND-UX.md` 第 3.4~3.5 节、`02-ARCHITECTURE-AND-SCHEMA.md` 第 4.4~4.5 节与 `03-AI-PROMPTS.md` 第 4~5 节），在现有桌面端代码基础上执行 **Phase 4：「跨时空同频回响」与「人物羁绊脉络」**。
请在主进程实现历史日记后台批量向量化与人物心境提取队列（带 IPC 实时进度推送与断点续传）、跨 30 天以上的余弦相似度同频回响卡片与并排对照抽屉、人物名册与别名一键合并工作台、以及高亮提及段落的人物专属记忆时间轴。
```

#### ▶ 会话 5（执行 Phase 5：桌面端 MCP 服务、全局剪贴板快存与网页扩展）
```markdown
请阅读 `docs/` 目录下的设计文档（重点阅读 `02-ARCHITECTURE-AND-SCHEMA.md` 第 5 节与 `04-ROADMAP-AND-SESSION-PROMPTS.md` Phase 5），在现有桌面端代码基础上执行 **Phase 5：桌面端外部 AI 接入层与打包配置**。
请实现主进程内嵌 `127.0.0.1:3847` 回环服务（写入后实时刷新桌面 UI 并发送系统通知）、消除原生模块 ABI 冲突的 `dearday-mcp` 双模式服务（HTTP + `ELECTRON_RUN_AS_NODE=1` stdio）、全局快捷键 `Cmd+Shift+D` 剪贴板一键入库、`extensions/web-clipper/` 浏览器一键存入扩展，并完善 `electron-builder` macOS 打包配置。
```
