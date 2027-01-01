# DearDay 技术架构、数据库 Schema 与接口规范

## 1. 技术栈选型（macOS 桌面端优先架构）

以打造原生感极强的 **macOS 独立桌面客户端（`DearDay.app`）** 为第一优先级，采用全栈统一 TypeScript 的 **`Electron + electron-vite + React`** 桌面架构，兼顾 macOS 原生能力（菜单栏托盘、全局快捷键、原生文件对话框、系统钥匙串加密）与 MCP / 本地网桥无缝共用同一套核心业务层：

| 层级 | 技术选型 | 选型理由 |
| :--- | :--- | :--- |
| **桌面端基座** | **Electron + `electron-vite` + `electron-builder`** | 极速热更新与打包构建；原生支持 macOS `hiddenInset` 沉浸式标题栏、顶部菜单栏 `Tray`、系统全局快捷键 `globalShortcut`、麦克风权限申请、系统钥匙串 `safeStorage` 与原生磁盘文件直读，一键打包 `.app` / `.dmg`。 |
| **桌面渲染层** | **React 19 + TypeScript + Tailwind CSS + Framer Motion** | 快速定制深夜暖暗色纸张质感、无边框窗口拖拽顶栏与柔和的录音呼吸、卡片浮现动效。 |
| **进程通信层** | **Typed Electron IPC (`ipcMain.handle` + `contextBridge`)** | 开启 `contextIsolation: true`，渲染进程通过强类型的 `window.dearday.*` 安全调用主进程数据库与 AI 能力，并实时监听外部 MCP 入库推送事件。 |
| **本地数据库** | **SQLite (`better-sqlite3` + Drizzle ORM)** | 运行于 Electron 主进程，零外部依赖、单文件落盘、支持 WAL 高并发读写，备份仅需拷贝单个文件。 |
| **向量检索** | **SQLite `BLOB` (`Float32Array`) + 主进程内存余弦相似度** | 600～10,000 篇日记的 768 维向量仅占约 2MB～30MB，Node 主进程内精确计算耗时 `< 3ms`，无需安装任何外部向量数据库。 |
| **统一 AI 网关** | **`@google/genai` + 原生 OpenAI 兼容 / Anthropic HTTP 适配器** | 统一封装多模型服务商（重点内置 **阿里云百炼 DashScope**、**Google Gemini**、**OpenAI**、**Anthropic Claude**、DeepSeek / OpenRouter 及任意自定义接口），支持实时拉取 `/models` 最新模型列表、自定义模型 ID 及按场景指派模型。 |
| **MCP 与本地网桥** | **`@modelcontextprotocol/sdk` + 主进程内嵌 Loopback HTTP (`127.0.0.1:3847`)** | 桌面应用启动后在后台监听 `127.0.0.1:3847`，同时服务本地 Streamable HTTP MCP 与浏览器 Gemini/ChatGPT 一键存入请求；也提供独立 `stdio` MCP 入口。 |
| **天气与地理** | **Open-Meteo API（免费免 Key）** | 支持获取写日记当晚的实时天气，也支持通过 `archive-api.open-meteo.com` 为手动拆分出的历史日期补齐真实天气。 |

---

## 2. 项目工程结构与本地数据目录

### 2.1 桌面端代码工程结构（`electron-vite` 标准多进程结构）

```text
dearday/
├── electron.vite.config.ts
├── electron-builder.yml        # macOS .app / .dmg 打包与麦克风权限声明 (NSMicrophoneUsageDescription)
├── src/
│   ├── main/                   # Electron 主进程 (Node 环境)
│   │   ├── index.ts            # BrowserWindow (hiddenInset)、Menu Bar Tray、globalShortcut 生命周期
│   │   ├── ipc.ts              # 统一注册 ipcMain.handle 路由
│   │   ├── db/                 # better-sqlite3 连接、WAL 配置与 Drizzle Schema 迁移
│   │   ├── services/           # 核心领域服务 (Diary / DayOneImport / Gemini / VectorEcho / People / Weather)
│   │   └── loopbackServer.ts   # 内嵌 127.0.0.1:3847 本地服务 (承载 /mcp 与 /api/ingest，入库即通知 UI 刷新)
│   ├── preload/
│   │   └── index.ts            # contextBridge 暴露强类型 window.dearday API
│   ├── renderer/               # React 桌面 UI 渲染进程
│   │   └── src/                # 深夜纸张主题界面、分段录音器、时间轴、月历、手动拆分器、人物羁绊与回响抽屉
│   ├── shared/
│   │   └── types.ts            # 主进程、Preload、Renderer 与 MCP 共享的 TypeScript 类型契约
│   └── mcp/
│       └── stdio.ts            # 独立 stdio MCP Server 入口 (复用 src/main/services 核心逻辑)
├── extensions/
│   └── web-clipper/            # 可选：供浏览器网页版 Gemini / ChatGPT 一键存入桌面端的轻量 Chrome 扩展
└── fixtures/
    └── sample-dayone.json      # 内置 Day One 导入与多日识别测试样本
```

### 2.2 本地隐私数据目录结构

默认将数据存储在 `~/.dearday/`（或 macOS 标准应用数据目录 `~/Library/Application Support/DearDay/`，支持在桌面端「设置」页通过原生文件夹选择器一键更改路径——例如直接选定 **iCloud Drive** 下的文件夹以实现无感自动云备份，亦支持环境变量 `DEARDAY_DATA_DIR` 覆盖）：

```text
~/.dearday/
├── dearday.db              # SQLite 主数据库 (开启 WAL 模式)
├── audios/                 # 晚间语音原声录音文件 (按年月归档，如 2026-12/2026-12-18_231500.webm)
├── media/                  # 预留：Day One 极少量图片或未来配图
├── imports_backup/         # 原始导入的 Day One JSON 备份副本
└── exports_markdown/       # 按需一键导出的标准 Markdown 日记集 (YYYY/YYYY-MM-DD.md)
```

---

## 3. SQLite 数据库完整 Schema 设计

```sql
-- 1. 原始导入归档表（保证 Day One 历史数据 100% 可溯源、可回滚）
CREATE TABLE raw_imports (
    id TEXT PRIMARY KEY,                    -- UUID
    source_type TEXT NOT NULL DEFAULT 'dayone',
    external_uuid TEXT UNIQUE,              -- Day One entry.uuid
    raw_json TEXT NOT NULL,                 -- Day One 单条完整原始 JSON 字符串
    original_creation_date TEXT NOT NULL,   -- ISO8601 UTC
    original_timezone TEXT,                 -- 如 "Asia/Shanghai"
    split_status TEXT NOT NULL DEFAULT 'unsplit', -- 'unsplit' | 'manually_split'
    imported_at INTEGER NOT NULL            -- Unix 毫秒时间戳
);

-- 2. 日记主表
CREATE TABLE entries (
    id TEXT PRIMARY KEY,                    -- UUID
    logical_date TEXT NOT NULL,             -- 逻辑归属日期 "YYYY-MM-DD"（受凌晨 04:00 切日线影响）
    recorded_at TEXT NOT NULL,              -- 实际记录时间 ISO8601
    timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    title TEXT,                             -- 可选标题（默认留空，保持纯粹日记感）
    content TEXT NOT NULL,                  -- 日记正文（Markdown / 纯文本分段）
    raw_transcript TEXT,                    -- 语音原始逐字稿（折叠展示，可为空）
    audio_rel_path TEXT,                    -- 相对 ~/.dearday/audios/ 的音频路径（可为空）
    audio_duration_sec INTEGER,             -- 录音时长（秒）
    mood_label TEXT,                        -- 细腻心境词，如 "释怀"、"微醺"、"平静"、"怅惘"
    mood_category TEXT,                     -- 情绪色系枚举: 'warm' | 'calm' | 'melancholy' | 'joy' | 'tired' | 'anxious'
    weather_json TEXT,                      -- JSON: { condition, tempC, weatherCode, isHistoricalBackfill }
    location_json TEXT,                     -- JSON: { placeName, locality, country, lat, lng, isInherited }
    tags_json TEXT NOT NULL DEFAULT '[]',   -- JSON 字符串数组，如 ["生活", "深夜"]
    is_starred INTEGER NOT NULL DEFAULT 0,  -- 0 或 1
    source TEXT NOT NULL,                   -- 'dayone' | 'dayone_split' | 'voice' | 'manual' | 'mcp' | 'web_ingest'
    raw_import_id TEXT REFERENCES raw_imports(id) ON DELETE SET NULL,
    split_index INTEGER,                    -- 若由用户手动拆为多篇，记录序号 0, 1, 2...
    multi_day_flag TEXT NOT NULL DEFAULT 'none', -- 'none' | 'flagged' (AI识别疑似多天) | 'dismissed' (用户忽略) | 'split_done' (已手动拆分)
    multi_day_hint_json TEXT,               -- AI 识别提示 JSON: { confidence, reason, timeClues: [...], suggestedDates: [...] }
    ai_processed_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'completed' | 'failed'（标识向量与人物是否已提取）
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX idx_entries_logical_date ON entries(logical_date DESC);
CREATE INDEX idx_entries_multi_day_flag ON entries(multi_day_flag);
CREATE INDEX idx_entries_raw_import_id ON entries(raw_import_id);

-- 3. 日记语义向量表（用于跨时空同频回响与语义搜索）
CREATE TABLE entry_embeddings (
    entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
    embedding_blob BLOB NOT NULL,           -- Float32Array 原始二进制 Buffer
    dimensions INTEGER NOT NULL,            -- 向量维度（如 768）
    model_name TEXT NOT NULL,               -- 如 'gemini-embedding-001'
    updated_at INTEGER NOT NULL
);

-- 4. 跨时空同频回响导语缓存表（避免每次打开重复消耗 Token）
CREATE TABLE entry_echoes (
    id TEXT PRIMARY KEY,
    source_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    matched_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    similarity_score REAL NOT NULL,
    echo_intro TEXT NOT NULL,               -- AI 生成的一句话温柔连接语
    created_at INTEGER NOT NULL,
    UNIQUE(source_entry_id, matched_entry_id)
);

-- 5. 人物羁绊主表
CREATE TABLE people (
    id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL UNIQUE,    -- 标准展示名，如 "妈妈"、"阿杰"
    aliases_json TEXT NOT NULL DEFAULT '[]',-- 别名数组，如 ["我妈", "老妈", "母上"]
    relationship_tag TEXT,                  -- 如 "家人"、"挚友"、"同事"、"宠物"
    avatar_color TEXT,                      -- 自动分配的低饱和莫兰迪色值
    notes TEXT,                             -- 用户可选手写备注
    is_pinned INTEGER NOT NULL DEFAULT 0,
    is_hidden INTEGER NOT NULL DEFAULT 0,   -- 设为 1 则隐藏（用于过滤无关路人）
    first_mentioned_date TEXT,              -- "YYYY-MM-DD"
    last_mentioned_date TEXT,               -- "YYYY-MM-DD"
    mention_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- 6. 人物日记提及关联表
CREATE TABLE person_mentions (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    raw_mention_name TEXT NOT NULL,         -- 原文中实际出现的称呼
    paragraph_index INTEGER,                -- 所在自然段索引（用于前端精准高亮）
    context_snippet TEXT NOT NULL,          -- AI 提炼的 15~25 字当晚相关情境摘要
    sentiment TEXT NOT NULL DEFAULT 'neutral', -- 'warm' | 'joy' | 'calm' | 'miss' | 'conflict' | 'sad'
    created_at INTEGER NOT NULL,
    UNIQUE(person_id, entry_id, raw_mention_name)
);

CREATE INDEX idx_person_mentions_person ON person_mentions(person_id);
CREATE INDEX idx_person_mentions_entry ON person_mentions(entry_id);

-- 7. 个人文风样本与系统设置表
CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
-- 预置 key 示例:
-- 'onboarding_completed': true | false (控制首次启动三步向导)
-- 'day_cutoff_hour': 4 (凌晨 4 点切日)
-- 'ai_providers_config': 多服务商加密密钥、Base URL 与按功能模型分配配置
-- 'style_anchor_entry_ids': ["id1", "id2", ...] (用于文风克隆的 5~8 篇代表性亲笔日记 ID)
-- 'ingest_api_token': "dd_local_xxxxxx" (本地网页剪藏与外部 HTTP 写入鉴权 Token)
-- 'default_location': { locality: "...", lat: ..., lng: ... }
```

---

## 4. 核心工程算法与机制设计

### 4.1 Day One JSON 字段映射与逻辑日期计算
Day One `Journal.json` 单条结构映射规则：
* `entry.creationDate`（UTC，如 `"2025-05-10T16:35:00Z"`）+ `entry.timeZone`（如 `"Asia/Shanghai"`）：
  1. 先转换为对应时区的本地时间（上例为 `2025-05-11 00:35:00`）。
  2. **切日判断**：若本地小时 `< 4`（凌晨 00:00～03:59）：
     * 检查日历上“前一天（`2025-05-10`）”是否为空缺，且“当天晚些时候（`2025-05-11` 白天或晚上）”是否已有另一篇日记。若是，则自动归属为 `2025-05-10`（也可在导入设置中一键选择“全部启用凌晨 4 点切日”或“保持 Day One 日历日”）。
* `entry.weather` -> 提取 `conditionsDescription`、`temperatureCelsius`、`weatherCode` 存入 `weather_json`。
* `entry.location` -> 提取 `placeName`、`localityName`、`country`、`latitude`、`longitude` 存入 `location_json`。
* 正文清理：移除 Day One 特有的反斜杠转义（如 `\.`、`\-`、`\!` 等 Day One Markdown 转义符），将其还原为干净可读的自然中文标点与段落。

### 4.2 多日合一 AI 识别筛选与「用户主动拆分」事务机制
遵循**「AI 只负责精准识别打标，用户自己动手拆分」**的设计原则：

1. **第一阶段：全量原样入库 + 日历缺口预筛**
   * 导入时所有条目先 100% 原样写入 `entries` 表与 `raw_imports` 备份表。
   * 按 `logical_date` 构建日历图谱，为每篇日记计算前 7 天内的空缺日期列表 `preceding_missing_dates`。
   * 本地快速预筛（命中时间跨度正则如 `昨天|前天|前两天|这几天|补记|补昨天|周[一二三四五六日天].*周[一二三四五六日天]|\d{1,2}[月\.\/]\d{1,2}`，或前序有空缺日期且篇幅较长；也可在导入时勾选全量扫描），送入 Gemini Flash 识别。
2. **第二阶段：AI 识别打标（只读不改原文）**
   * Gemini 仅判断 `is_multi_day`（布尔值），并返回一句话判断依据 `reason`、文中的时间线索词 `time_clues`（用于在阅读/拆分界面高亮提示）以及推测涉及的日期列表 `suggested_dates`。
   * 若 `is_multi_day === true`，将该日记更新为 `multi_day_flag = 'flagged'` 并写入 `multi_day_hint_json`，供时间轴顶部的「疑似多日合一」筛选器集中展示。
3. **第三阶段：用户主动拆分与一键还原事务（桌面端 IPC 调用）**
   * 用户在手动拆分界面插入 1 个或多个拆分点并指定各段 `logical_date` 后，通过桌面端 IPC 调用 `window.dearday.entries.split(entryId, segments)`：
     * 主进程在单个 SQLite 事务中：更新原日记为其中对应日期的一篇（标记 `multi_day_flag = 'split_done'`, `split_index = 0`），并插入拆分出的新日记条目（共享同一个 `raw_import_id`，`source = 'dayone_split'`，`split_index = 1, 2...`，继承标签与城市位置，若存在经纬度可异步调用 Open-Meteo Historical API 补齐对应日期的历史天气）。
     * 触发拆分后各篇日记的向量重新生成与人物提及重新关联。
   * **一键还原**：由于 `raw_imports` 保存了原始完整文本与元数据，用户随时可通过 `window.dearday.entries.restoreImport(rawImportId)` 删掉拆出的子篇并恢复原始单篇状态。

### 4.3 600 天个人文风样本自动遴选机制
导入 Day One 数据完成后，系统自动初始化用户的**专属文风档案（Style Profile）**：
1. 从已入库的单日亲笔日记中，筛选字数在 `200～700` 字之间、包含自然分段、情感表达自然（优先包含 `is_starred = 1` 或不同心境类别）的 `6` 篇代表性日记存入 `app_settings('style_anchor_entry_ids')`（用户可在设置页随时手动更换自己最满意的几篇代表作）。
2. 还可以让 Gemini 一次性对这批样本总结出一段 150 字以内的《个人行文特征画像》（例如：偏爱长短句交错、习惯用破折号或省略号表达情绪留白、常用口头禅与连接词、结尾习惯等），与 3 篇原文范例一起动态注入语音成稿 Prompt。

### 4.4 跨时空同频回响检索算法
当目标日记 $E_{now}$（日期为 $D_{now}$）生成向量 $V_{now}$ 后：
1. 从内存/SQLite 读取所有满足 `abs(days_between(entry.logical_date, D_now)) >= 30` 的历史日记向量（排除前后 30 天内连续记录同一近期事件的日记，确保回响具有“跨时空感”）。
2. 计算余弦相似度 $\cos(\theta) = \frac{V_{now} \cdot V_i}{\|V_{now}\| \|V_i\|}$。
3. 取 Top 2 且 `similarity >= 0.72`（阈值可根据 Embedding 模型微调）的历史日记，先查 `entry_echoes` 缓存表；若无缓存，异步调用 Gemini Flash 生成一句 40 字以内的温柔回响导语并落库缓存。

### 4.5 人物别名合并逻辑
当用户在 UI 中将人物 $B$（如 `"老妈"`）合并进人物 $A$（如 `"妈妈"`）时，在一个 SQLite 事务内执行：
1. 将 $B$ 的 `canonical_name` 及其 `aliases_json` 并入 $A$ 的 `aliases_json`（去重）。
2. 将 `person_mentions` 表中所有 `person_id = B.id` 的记录更新为 `person_id = A.id`（处理同一篇日记同时出现两个别名的唯一索引冲突）。
3. 重新聚合更新 $A$ 的 `first_mentioned_date`、`last_mentioned_date` 与去重日记篇数 `mention_count`，删除人物 $B$。
4. 后续新日记提取出 `"老妈"` 时，先匹配所有 `people.canonical_name` 及 `aliases_json`，直接命中人物 $A$。

### 4.6 统一多服务商 AI 网关与「阿里云百炼」深度适配规范

严禁在业务代码中硬编码单一厂商或低版本模型常量，所有 AI 调用统一收口至 `src/main/services/ai/gateway.ts`：

1. **内置服务商预设与协议分类**：
   * **`bailian`（阿里云百炼 · DashScope，一级重点支持）**：
     * 协议：`openai_compatible`。
     * 默认 Base URL：`https://dashscope.aliyuncs.com/compatible-mode/v1`（允许用户修改为专属业务空间地址如 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` 或新加坡国际站 `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`，并兼容环境变量 `DASHSCOPE_API_KEY`）。
     * 推荐最新模型预设（同时支持在线拉取与手输任意新模型 ID）：
       * 旗舰写作/文风成稿：`qwen-max-latest`、`qwen-plus-latest`（及账号拉取出的最新 `qwen3.x-max` / `qwen3.x-plus` / `deepseek-v3` 等）；
       * 轻量快速整理：`qwen-turbo-latest` / `qwen-flash` / `qwen-plus-latest`；
       * 全模态语音理解：`qwen-omni-turbo`（或最新 `qwen3.5-omni-flash` / `qwen3.8-omni-flash`）；
       * 文本向量：`text-embedding-v4`、`text-embedding-v3`（支持传入 `dimensions: 1024` 或 `768`）。
   * **`gemini`（Google Gemini）**：使用 `@google/genai`（支持自定义 Base URL），预设包含最新高阶模型（如 `gemini-3.1-pro-preview`、`gemini-3-flash-preview`、`gemini-2.5-pro`、`gemini-2.5-flash`、`gemini-embedding-001`）并支持 `ai.models.list()` 在线拉取全部最新模型。
   * **`openai` / `deepseek` / `openrouter` / `siliconflow` / `custom_openai`**：标准 OpenAI 兼容协议（`/chat/completions`、`/models`、`/embeddings`、`/audio/transcriptions`）。
   * **`anthropic`（Claude）**：标准 `/v1/messages` 与 `/v1/models` 协议。
   * **密钥安全**：每个服务商的 API Key 独立通过 Electron `safeStorage` 加密存储，切换服务商不丢失已填密钥。

2. **跨服务商语音成稿兼容机制（关键避坑设计）**：
   * **统一 `16kHz 单声道 WAV` 音频转换**：浏览器 `MediaRecorder` 默认录制的 `.webm` 格式在阿里云百炼 `Qwen-Omni` 与 OpenAI `input_audio` 接口中不受支持（它们要求 `wav` 或 `mp3`）。因此渲染进程在结束录音时，利用 Web Audio `AudioContext.decodeAudioData` 在纯前端将音频重采样编码为标准 **`16kHz 16-bit PCM .wav`** 发送给主进程落盘，从而 100% 原生兼容阿里云百炼、Gemini 与 OpenAI！
   * **阿里云百炼 `Qwen-Omni` 调用细节**：调用百炼 Omni 模型传入 `input_audio: { data: "data:;base64,<wavBase64>", format: "wav" }` 时，**必须开启 `stream: true`** 并在主进程拼接流式文本块（百炼 Omni 模型强制要求流式模式）。
   * **单步成稿 vs 双步接力成稿自动路由**：
     * 若用户选定的语音模型本身支持多模态音频对话（如阿里云百炼 `qwen-omni-*`、Google `gemini-*`、OpenAI `gpt-4o-audio-*`）：若语音模型与日记成稿模型相同，直接**单次调用**一步输出日记与逐字稿；
     * 若用户希望“用百炼 Omni / Whisper 听音识字 + 用 `qwen-max` / `Claude` / `DeepSeek` 等纯文本旗舰模型润色成稿”：网关自动执行**「Step 1 音频提取精准逐字稿 -> Step 2 主力写作模型按 600 天个人文风成稿」**双步流水线，让任何纯文本顶级大模型都能完美支持睡前语音写日记！

3. **结构化 JSON 输出与向量维度安全**：
   * Gemini 走原生 `responseSchema`；阿里云百炼及 OpenAI 兼容模型将 JSON 字段约束注入 Prompt，配合鲁棒的 JSON 代码块解析器提取结果（兼容思考模型或流式 Omni 输出）。
   * 向量检索时按当前 `entry_embeddings.dimensions === queryVector.length` 匹配计算余弦相似度；当用户切换了不同向量模型时，界面温和提示可一键重新整理历史记忆索引。

---

## 5. 桌面端原生系统集成与外部 AI 接入层规范

### 5.1 macOS 桌面端原生能力集成清单
* **麦克风与音频录制**：主进程启动录音前通过 `systemPreferences.getMediaAccessStatus('microphone')` / `askForMediaAccess('microphone')` 检查系统麦克风权限（`electron-builder.yml` 中配置 `extendInfo.NSMicrophoneUsageDescription`）；渲染进程通过 `MediaRecorder` 采集音频并通过 IPC 将 Buffer 直接写入 `~/.dearday/audios/`，主进程读取该音频文件直传 `@google/genai`。
* **菜单栏托盘（Tray）与全局快捷键**：
  * 主窗口点击关闭按钮（红灯）时默认隐藏到后台托盘（`Cmd + Q` 才真正退出），保证菜单栏快速记录与后台本地 MCP/Ingest 服务随时在线。
  * 注册全局快捷键 `CommandOrControl+Shift+R`（唤起主窗口并聚焦语音倾诉舱）与 `CommandOrControl+Shift+D`（读取系统剪贴板 `clipboard.readText()`，弹出轻量确认或直接写入今晚日记并发送 macOS 原生系统通知）。
* **API Key 安全存储**：优先利用 Electron `safeStorage.encryptString()` 调用 macOS Keychain 加密存储用户填入的 Gemini API Key（开发环境亦兼容读取环境变量 `GEMINI_API_KEY`）。

### 5.2 主进程内嵌 Loopback HTTP 写入接口（供网页版 Gemini / ChatGPT 一键入库）
桌面应用主进程在后台启动轻量本地监听服务（仅绑定本机回环地址 `127.0.0.1:3847`，绝不暴露公网或局域网，极度安全）：
* **端点**：`POST http://127.0.0.1:3847/api/ingest`
* **鉴权与跨域**：
  * Header `Authorization: Bearer <ingest_api_token>`。
  * 显式配置 CORS 允许 `https://gemini.google.com` 与 `https://chatgpt.com` 发起请求（含 `Access-Control-Allow-Private-Network: true`）。
  * **桌面端联动**：每当收到外部写入请求并落库成功后，主进程立即通过 `mainWindow.webContents.send('entries:changed')` 通知桌面界面实时刷新，并弹出一条温和的 macOS 系统通知（*“已将最新内容存入今晚日记”*）。
* **请求体**：
  ```json
  {
    "content": "今晚在海边走了很久……",
    "logicalDate": "2026-12-18",
    "mode": "append_or_create",
    "rawTranscript": "可选：原始对话记录",
    "moodLabel": "可选：平静",
    "source": "web_ingest"
  }
  ```
* **配套浏览器扩展（可选增强）**：在 `extensions/web-clipper/` 提供轻量 Chrome 扩展（Manifest V3），在 `gemini.google.com` 和 `chatgpt.com` 回复底部注入 `✦ 存入 DearDay` 按钮，点击直连桌面端 `127.0.0.1:3847/api/ingest`（若不想装浏览器扩展，直接复制后按桌面端全局快捷键 `Cmd + Shift + D` 同样一键入库）。

### 5.3 `dearday-mcp` Server 双模式接入与原生模块 ABI 避坑规范
* **模式一（推荐：桌面端运行时直连 HTTP MCP）**：主进程内嵌服务同时暴露 `http://127.0.0.1:3847/mcp`（Streamable HTTP MCP），支持 HTTP MCP 的客户端可直接连接，且写入后桌面 UI 实时同步刷新。
* **模式二（标准 `stdio` MCP，兼容 Claude Desktop / Gemini CLI / Cursor / Cherry Studio 等）**：
  * 提供 `src/mcp/stdio.ts` 入口。
  * **关键工程避坑规范（`better-sqlite3` ABI 一致性）**：由于 `better-sqlite3` 会针对 Electron 内置的 Node ABI 编译，若外部 MCP 客户端使用系统 `node` 直接运行可能会触发 `NODE_MODULE_VERSION` 不匹配。因此：
    1. `stdio.ts` 优先检测 `127.0.0.1:3847` 桌面端是否在线，在线时直接通过本地 HTTP 代理转发工具调用（零原生依赖，且能触发桌面 UI 实时刷新！）；
    2. 若桌面端未启动，设置页生成的 MCP 客户端配置命令统一使用 Electron 可执行文件配合环境变量 `ELECTRON_RUN_AS_NODE=1` 启动 `stdio.js`，从根源上 100% 消除 Node 与 Electron 原生模块 ABI 冲突。
* **提供的 4 个核心 MCP 工具**：
  1. **`save_diary_entry`**：创建今晚（或指定日期）的日记，或向已有日记追加段落。写入后自动触发向量化、天气补全与人物提取。参数：`{ content: string, date?: string, mode?: "create" | "append", mood_label?: string, tags?: string[] }`
  2. **`get_recent_diaries`**：读取最近 `days` 天（默认 7 天，最大 30 天）的日记内容与心境，帮助 AI 在睡前聊天时了解近期生活脉络。参数：`{ days?: number }`
  3. **`search_memories`**：在过去 600+ 天的日记库中进行语义向量 + 关键词混合搜索。参数：`{ query: string, limit?: number }`
  4. **`get_person_memories`**：查询某个重要人物/朋友在过往日记中的出现时间线与故事摘要。参数：`{ name: string, limit?: number }`


---

## 6. V1.2 新增：完整数据备份恢复与年度回望

### 6.1 `.dearday` 备份包格式

`.dearday` 本质为 zip 包，由 `src/main/services/backup.ts` 生成与解析：

```text
<备份文件>.dearday
├── manifest.json      # format / formatVersion / appVersion / schemaVersion / createdAt / sourceDevice /
│                      # encrypted / includesAudio / includesSecrets / stats / files[{path, sha256, bytes}]
├── dearday.db         # 由 better-sqlite3 db.backup() 或 VACUUM INTO 生成的一致性快照
├── audios/            # 可选
├── imports_backup/    # Day One 原始导入备份
└── secrets.enc        # 可选，仅在设置备份密码时允许：各服务商 AI 密钥（以备份密码加密）
```

* **加密**：启用备份密码时，`scrypt(password, salt)` 派生 256 位密钥，`AES-256-GCM` 流式加密 zip 内容（manifest 的预览字段 `sourceDevice / createdAt / stats / encrypted` 以明文头部保留，便于恢复前预览；其余全部加密）。
* **密钥迁移**：`safeStorage` 加密结果与本机钥匙串绑定，不可跨机解密。导出时用本机 `safeStorage` 解密 → 用备份密码加密写入 `secrets.enc`；恢复时反向操作后用新机 `safeStorage` 重新加密写入 `app_settings`。
* **不迁移的本机专属项**：数据目录路径、MCP 配置中的本机可执行文件路径、本地网桥 Token（恢复后重新生成）。
* **校验与版本**：恢复前逐文件校验 sha256；`schemaVersion` 低于当前 → 恢复后执行迁移；高于当前 → 拒绝恢复。

### 6.2 恢复流程与合并规则

1. 暂停 `batch-queue`、暂停 `loopbackServer` 写入与 MCP 写入、关闭数据库连接。
2. **替换模式**：先将当前数据导出为 `~/.dearday/backups/恢复前自动备份-<时间>.dearday`，再解包覆盖数据库与录音目录。
3. **合并模式**：将备份数据库以只读方式 `ATTACH` 到当前连接，在单个事务中按规则合并：
   * `entries` 按 `id` 匹配，`updated_at` 新者胜出；
   * `raw_imports` 按 `external_uuid` 去重；
   * `people` 先按 `id`、再按 `canonical_name` / `aliases_json` 匹配，`person_mentions` 重新指向本地人物后调用 `recalculatePersonStats`；
   * `entry_embeddings` 随日记合并，维度与当前向量模型不一致的日记标记 `ai_processed_status = 'pending'`；
   * `entry_echoes` 不合并；
   * `year_reviews` 同年份 `generated_at` 新者胜出；
   * `app_settings` 不覆盖本地，仅在本地写作风格为空时采用备份值；
   * 录音同路径同 sha256 跳过，同路径不同内容重命名后加入并更新对应 `audio_rel_path`。
4. 重新打开数据库 → 运行迁移 → 恢复队列与网桥 → 通知渲染进程整体刷新。

### 6.3 新增 `year_reviews` 表

```sql
CREATE TABLE year_reviews (
    year INTEGER PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'draft',          -- 'draft' | 'final'
    range_end_date TEXT NOT NULL,                  -- 统计截止日期 YYYY-MM-DD
    stats_json TEXT NOT NULL,                      -- 本地统计结果
    ai_json TEXT,                                  -- monthlyDigests / yearMoodWord / keywords / highlights / quote / lowPeriod / letter
    letter_to_next_year TEXT,                      -- 用户写给明年的话
    model_used TEXT,
    generator_version INTEGER NOT NULL DEFAULT 1,
    generated_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
```

### 6.4 年度统计（`src/main/services/year-review.ts`，纯本地 SQL）

以 `logical_date LIKE '<year>-%'` 为范围（当年预览截止到今天）计算：

* **规模**：夜数（不同 `logical_date` 数）、篇数、总字数（去空白字符数）、最长一篇、录音总时长（`audio_duration_sec` 求和）。
* **时间习惯**：按 `recorded_at` 本地小时分布求众数时段；最晚一次落笔取「本地时间 00:00–04:00 中最晚」那一篇；星期分布。
* **坚持**：按日期排序计算最长连续记录区间；生成 365 格热力图数据。
* **心情**：按月统计 `mood_category` 占比与众数、`mood_label` 词频 Top 3；低谷期判定为连续 ≥ 7 天以 `melancholy / anxious / tired` 为主的区间。
* **人物**：`person_mentions` 按人物去重日记数 Top 5、当年首次出现的新人物、与每位 Top 人物的首末篇日期。
* **足迹与天气**：`location_json.locality` 去重城市数、`weather_json.icon = 'rain'` 篇数、最低温一夜。
* **对比**：若上一年有数据，计算夜数 / 字数 / 主心境对比，以及「去年今天 vs 今年今天」。

### 6.5 年度 AI 生成与防编造校验

1. **按月提炼**：每月日记按日期排序、每篇截断前 600 字，经统一 AI 网关以「日常快速整理」模型调用 `03-AI-PROMPTS.md` 第 7 节提示词，结果缓存到 `ai_json.monthlyDigests[month]`，重新生成时只补缺失月份。
2. **候选预选**：本地按「星标 > 字数 > 情绪强度 > 人物数」选出约 30 篇候选（id + 日期 + 前 300 字）。
3. **年度汇总**：以「主力写作模型」调用第 8 节提示词，输入月度摘要 + 统计数字 + 候选，输出结构化 JSON。
4. **逐字校验**：`highlights[].quote`、`quote.text`、`low_period.quote` 必须满足 `normalize(entry.content).includes(normalize(quote))`（`normalize` 去除全部空白），且 `entry_id` 必须属于候选集合；不通过的条目直接丢弃。
5. 生成结束写入 `year_reviews`；已过去的年份置为 `final`，之后该年新增或拆分出的日记只触发「可重新生成」提示，不自动改写。


---

## 7. V1.5 / V1.6 增量架构索引（多媒体附件与「画个圈圈」）

* **V1.5（Schema v7 → v8，多媒体附件）**：新增 `entry_attachments` 表，物理文件存 `~/.dearday/media/entries/YYYY-MM/`，直接复用主进程 `dearday-media://local/...` 分段流式协议与 `backup.ts` 的 sha256 备份去重机制。完整 DDL、MIME 补全与交互规范见 `07-V1.5-MULTIMEDIA-ATTACHMENTS.md`。
* **V1.6（Schema v8 → v9，「画个圈圈」）**：新增 `circles`、`circle_items`、`circle_people` 三张表，以及 `entries.circle_scan_flag` / `circle_scan_hint_json` 扫描标记字段；所有 AI 筛选与建议均走现有统一 AI 网关（纯文本模型自动降级跳过图片不报错）。完整 DDL 与联动规范见 `08-V1.6-DRAW-A-CIRCLE.md`。
