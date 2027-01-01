# 更新日志

## v1.6.2

- **语音原声自动去重与目录直引**：`saveAudioBuffer` 在目标月份目录内按扩展名 + 字节大小 + SHA-256 自动去重，避免重复写入同一份录音；选择本机音频文件时，若文件已位于 DearDay 录音目录内，将直接复用现有相对路径而不重复拷贝。
- **待整理语音持久化与重试条幅**：`VoiceStudio` 本地记录尚未成功转写整理的录音信息（路径、时长、日期及上次提示）；空闲状态下会显示待整理提醒，支持一键重试整理、快捷前往 AI 设置或手动忽略。
- **编辑器支持「重新整理成稿」**：`EntryEditor` 原声抽屉新增「重新整理成稿」操作，支持「追加」或「替换」两种写入方式，并完善状态提示与外部语音草稿消费回调（`onExternalDraftConsumed`）。
- **「今晚」视图静默刷新与草稿状态保护**：`TonightView` 在同日数据变更时采用静默刷新，避免闪烁及误覆盖正在新建的日记，并在切换日期、新建、选中条目或保存后及时清理 `voicePatch`。

## v1.6.1

- **修复「画个圈」时未保存附件无法同步选中的问题**：在尚未保存的新日记中点击「画个圈」且包含待保存附件时，现在会先自动保存日记，再打开「画个圈」弹窗，确保附件可正常关联。
- **优化「画个圈」弹窗异步状态与附件同步**：`AddToCircleModal` 拆分附件 ID 选中同步逻辑，并为圈子/人物列表异步加载增加取消保护，避免弹窗关闭或快速切换时覆盖状态。
- **清理编辑器冗余代码与交互防抖**：移除 `EntryEditor` 中 `useEffect` 内两处重复未使用的 `handleOpenCircleModal` 定义，并在保存期间禁用「画个圈」按钮。
- **Release Notes 自动更新机制**：CI 发布流程改为按当前 Tag 自动提取 `CHANGELOG.md` 对应章节作为 GitHub Release 更新说明（若无匹配章节则自动根据上个 Tag 以来的提交记录生成），不再使用固定文案。

## v1.6.0

- **V1.5 多媒体附件**：支持在日记中添加与预览图片/附件（`AttachmentStrip`、`LightboxModal`），并纳入 Day One 导入、Markdown 导出及 `.dearday` 备份恢复。
- **V1.6 画个圈（Circles）**：新增「画个圈」视图与圈子详情页、编辑器选中文字一键入圈弹窗、旧日记扫描入圈面板及数据库 Schema 扩展。

## v1.4.0

- **系统代理感知网络层**：新增 Electron 主进程 `net.fetch` 桥接，自动遵循系统 HTTP/HTTPS/SOCKS5 代理或 PAC 配置（解决非 TUN 模式下海外 AI API 超时）。
- **年度回望创建向导**：新增 `YearReviewCreateWizardModal`，优化年度回望播放器与卡片体验。
- **升级 `@google/genai` 至 `v3.12.0`**，并优化语音倾诉舱 `VoiceStudio` 交互。

## v1.3.0

- **年度回望 AI 主题音乐与视频生成**：接入 Gemini Lyria 音乐与 Omni 视频生成能力，扩展多模型网关与 AI 预设配置。
- **Day One 大体积 ZIP 流式导入**：使用 `yauzl` 替代 `adm-zip` 读取压缩包内日记，提升大文件导入稳定性。

## v1.2.0

- **菜单重组与「日记工坊」**：将写作风格分析、批量整理、Day One 导入与多天合写筛选从设置页移至侧边栏主菜单。
- **`.dearday` 本地备份与恢复**：新增完整本地备份导出、恢复预览弹窗与 `.dearday` 文件关联。
- **年度回望**：新增年度总结视图与播放器（支持音频引擎与视频导出）。
- **多模型 AI 网关**：支持多供应商配置、模型下拉选择、城市选择器与自定义快捷键录制。
- **CI 打包修复**：按 runner 原生架构分别打包 macOS `arm64`/`x64` 与 Windows `x64`，增加 `hdiutil verify`、`unzip -tq`、`lipo -archs` 及串行重名冲突检测。

## v0.1.0

- 迁移为基于 Electron + electron-vite + React 19 + better-sqlite3 的跨平台桌面客户端（支持 macOS Apple Silicon / Intel 与 Windows x64）。
- 完成 GitHub Actions 三端自动打包与 Release 发布工作流。
