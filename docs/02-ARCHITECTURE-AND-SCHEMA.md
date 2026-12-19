# DearDay 技术架构、数据库 Schema 与接口规范

## 1. 技术栈选型（Mac 本地优先，平滑兼容未来跨端）

| 层级 | 技术选型 | 选型理由 |
| :--- | :--- | :--- |
| **应用框架** | **Next.js (App Router, TypeScript)** | 前后端同构单仓库，本地启动一个进程即可同时提供优雅的 Web UI 与本地 REST API；未来若需部署到私有云或局域网供手机 PWA 访问，零前端重写。 |
| **UI 与动效** | **Tailwind CSS + Lucide Icons + Framer Motion** | 快速定制深夜暖暗色纸张质感与柔和的录音呼吸、卡片浮现动效。 |
| **本地数据库** | **SQLite (`better-sqlite3` + Drizzle ORM)** | 零外部依赖、单文件落盘、支持 WAL 高并发读写，备份仅需拷贝单个文件。 |
| **向量检索** | **SQLite `BLOB` (`Float32Array`) + 内存余弦相似度** | 600～10,000 篇日记的 768 维向量仅占约 2MB～30MB，Node.js 进程内精确计算耗时 `< 3ms`，无需引入繁重的外部向量库。 |
| **AI SDK** | **`@google/genai` (官方 Google Gen AI SDK)** | 原生支持 Gemini 多模态音频直接输入、Structured Outputs（严格 JSON Schema 输出）以及文本 Embedding。 |
| **MCP 服务** | **`@modelcontextprotocol/sdk`** | 官方 TypeScript MCP SDK，与主库共享同一套 SQLite 数据访问层，同时支持 `stdio` 模式与 HTTP `/api/mcp` 接入。 |
| **天气与地理** | **Open-Meteo API（免费免 Key）** | 支持获取写日记当晚的实时天气，也支持通过 `archive-api.open-meteo.com` 为拆篇补齐历史某天的真实天气。 |

---

## 2. 本地数据存储目录结构

默认将数据存储在用户目录 `~/.dearday/`（可通过环境变量 `DEARDAY_DATA_DIR` 自定义，例如指向 iCloud Drive 同步目录以实现自动云备份），与代码仓库完全解耦，防止误提交隐私日记到 Git：

```text
~/.dearday/
├── dearday.db              # SQLite 主数据库 (开启 WAL 模式)
├── audios/                 # 晚间语音原声录音文件 (按年月归档，如 2026-12/2026-12-18_231500.webm)
├── media/                  # 预留：Day One 极少量图片或未来配图
├── imports_backup/         # 原始上传的 Day One JSON 备份副本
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
-- 'day_cutoff_hour': 4 (凌晨 4 点切日)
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
3. **第三阶段：用户主动拆分与一键还原事务**
   * 用户在手动拆分界面插入 1 个或多个拆分点并指定各段 `logical_date` 后提交 `POST /api/entries/[id]/split`：
     * 在单个 SQLite 事务中：更新原日记为其中对应日期的一篇（标记 `multi_day_flag = 'split_done'`, `split_index = 0`），并插入拆分出的新日记条目（共享同一个 `raw_import_id`，`source = 'dayone_split'`，`split_index = 1, 2...`，继承标签与城市位置，若存在经纬度可异步调用 Open-Meteo Historical API 补齐对应日期的历史天气）。
     * 触发拆分后各篇日记的向量重新生成与人物提及重新关联。
   * **一键还原**：由于 `raw_imports` 保存了原始完整文本与元数据，用户随时可调用 `POST /api/entries/restore-import` 根据 `raw_import_id` 删掉拆出的子篇并恢复原始单篇状态。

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

---

## 5. 外部接入层规范（MCP + 网页版一键入库）

### 5.1 本地 HTTP 写入接口（供网页版 Gemini / ChatGPT 小工具调用）
* **端点**：`POST http://localhost:3847/api/ingest`
* **鉴权与跨域**：
  * Header `Authorization: Bearer <ingest_api_token>`（或请求体携带 `token` 以兼容 Bookmarklet 表单/Fetch）。
  * 服务端对 `/api/ingest` 显式配置 CORS 允许 `https://gemini.google.com` 与 `https://chatgpt.com` 发起的本地请求（并支持 `Access-Control-Allow-Private-Network: true` 以兼容 Chromium 本地网络访问策略）。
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
* **配套前端交付物**：在 DearDay「设置 -> 外部接入」页面内置：
  1. **Tampermonkey 油猴脚本 / 轻量 Chrome 扩展目录（`extensions/web-clipper/`）**：在 `gemini.google.com` 和 `chatgpt.com` 每条 AI 回复底部自动渲染一个低调的 `✦ 存入 DearDay` 按钮，点击即通过扩展后台脚本发送至 `localhost:3847/api/ingest`（完全绕过网页 CSP 限制，体验最丝滑）。
  2. **快捷粘贴/全局唤起模式**：若不装扩展，复制后切回 DearDay 按 `Cmd + V` 快捷入库。

### 5.2 `dearday-mcp` Server 工具定义
提供独立入口脚本 `mcp/server.ts`（支持 `stdio` 挂载到 Claude Desktop / Gemini CLI / Cursor / Cherry Studio，也挂载到 Next.js `/api/mcp`）：

1. **`save_diary_entry`**
   * 描述：创建今晚（或指定日期）的日记，或向已有日记追加段落。写入后自动触发向量化、天气补全与人物提取。
   * 参数：`{ content: string, date?: string, mode?: "create" | "append", mood_label?: string, tags?: string[] }`
2. **`get_recent_diaries`**
   * 描述：读取最近 `days` 天（默认 7 天，最大 30 天）的日记内容与心境，帮助 AI 在睡前聊天时了解近期生活脉络。
   * 参数：`{ days?: number }`
3. **`search_memories`**
   * 描述：在过去 600+ 天的日记库中进行语义向量 + 关键词混合搜索。
   * 参数：`{ query: string, limit?: number }`
4. **`get_person_memories`**
   * 描述：查询某个重要人物/朋友在过往日记中的出现时间线与故事摘要。
   * 参数：`{ name: string, limit?: number }`
