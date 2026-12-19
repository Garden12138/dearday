# DearDay · 深夜私密本地日记本

面向长期写作者的 **macOS 本地优先** 私人日记应用。专为深夜记录打磨暖暗色纸张质感与人文衬线排版，100% 本地存储数据，拒绝 AI 腔与效率工具焦虑。

## 四条产品设计铁律

1. **忠于真我，拒绝 AI 腔** —— 晚间语音成稿学习你的亲笔代表作与个人文风指南，输出自然流动的日记段落，严禁标题、列表与鸡汤总结。
2. **历史原文零篡改，拆分权归于用户** —— Day One 导入先 100% 原样完整写入数据库与 `raw_imports` 原始备份；AI 仅识别筛选疑似多日合一日记并给出日期线索，由你主动进入手动拆分模式切分，随时可一键还原。
3. **深夜暖暗色纸张美学** —— 深暖炭褐 `#151311` / `#1E1B18`、温润米白 `#EAE2D6` 与琥珀暖金 `#D4A373`，同时支持日间「暖米宣纸」主题。
4. **数据 100% 本地自主** —— SQLite (`better-sqlite3` WAL) 与原声录音全部存储在 `~/.dearday/`（可通过 `DEARDAY_DATA_DIR` 自定义，如指向 iCloud Drive 目录），随时一键导出标准 Markdown。

## 快速启动

```bash
npm install
npm run dev
```

打开浏览器访问 [http://localhost:3847](http://localhost:3847)。

### 可选环境变量

* `GEMINI_API_KEY`：Gemini API Key（也可直接在应用「导入与设置」页面配置并保存在本地设置表）
* `DEARDAY_DATA_DIR`：自定义本地数据目录（默认 `~/.dearday`）

## 核心功能模块

* **今晚记录舱（`/`）**：凌晨 `04:00` 逻辑切日线、Open-Meteo 免 Key 实时天气、支持「暂停思考 / 继续补充」的分段晚间语音倾诉舱、个人文风成稿、底部折叠「原声与逐字稿」抽屉。
* **Day One 无损导入与手动拆分（`/settings` → `/timeline` → `/entries/[id]`）**：支持 `.json` / `.zip` 拖入或一键载入 `fixtures/sample-dayone.json` 测试演练；AI 识别打标后在时间轴集中呈现 `✦ 待整理：疑似多日合一` 筛选视图，点进日记即可在段落间或段内光标处插入拆分线、一键指派空缺日期、补齐历史天气，或随时还原原始单篇。
* **时间轴与月历记忆（`/timeline`、`/calendar`）**：关键词 + 语义回忆双模检索、低饱和莫兰迪心境色调月历。
* **跨时空同频回响**：每篇日记底部呈现「那年今日 / 百日回眸」与间隔 ≥ 30 天的灵魂同频回响，点击滑出并排对照抽屉。
* **人物羁绊脉络（`/people`）**：后台批量提取真实人物与宠物、别名一键合并工作台（如“老妈 / 我妈”→“妈妈”）、隐藏路人及高亮提及段落的共同记忆时间轴。
* **外部 AI 接入通道**：
  * **MCP 服务**：`npm run mcp`（`stdio` 模式）及 `http://localhost:3847/api/mcp`（Streamable HTTP），提供 `save_diary_entry`、`get_recent_diaries`、`search_memories`、`get_person_memories`。
  * **网页版一键存入**：`POST http://localhost:3847/api/ingest` + Manifest V3 Chrome 扩展 `extensions/web-clipper/`（支持 `gemini.google.com` 与 `chatgpt.com` 回复下方一键 `✦ 存入 DearDay`）。
