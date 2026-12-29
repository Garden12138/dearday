import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Compass,
  FileArchive,
  FolderOpen,
  FolderOutput,
  Keyboard,
  Loader2,
  MapPin,
  Moon,
  Plug,
  Sliders,
  Sparkles,
  Sun,
} from "lucide-react";
import type { AppSettingsDTO, SettingsPatchInput } from "@shared/types";
import { AiModelSettingsPanel } from "../components/AiModelSettingsPanel";
import { BackupPanel } from "../components/BackupPanel";
import { CityPicker } from "../components/CityPicker";
import { ExternalAccessPanel } from "../components/ExternalAccessPanel";
import { ShortcutRecorder } from "../components/ShortcutRecorder";
import { useDesktop, type SettingsTab } from "../context/DesktopContext";

const TABS: Array<{
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}> = [
  { id: "general", label: "通用", icon: Sliders },
  { id: "ai", label: "AI 模型", icon: Sparkles },
  { id: "data", label: "数据", icon: FileArchive },
  { id: "external", label: "连接其他工具", icon: Plug },
];

export function SettingsView({
  initialTab = "general",
}: {
  initialTab?: SettingsTab;
}) {
  const {
    settings,
    runtime,
    updateLocalSettings,
    refreshMeta,
    openOnboarding,
  } = useDesktop();
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [localSettings, setLocalSettings] = useState<AppSettingsDTO | null>(
    settings
  );
  const [dayCutoffHour, setDayCutoffHour] = useState(4);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (settings) {
      setLocalSettings(settings);
      setDayCutoffHour(settings.dayCutoffHour);
    }
  }, [settings]);

  useEffect(() => {
    window.dearday.settings
      .get()
      .then((res) => {
        if (res?.settings) {
          setLocalSettings(res.settings);
          setDayCutoffHour(res.settings.dayCutoffHour);
        }
      })
      .catch(() => {});
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const savePatch = async (patch: SettingsPatchInput, msg = "已保存") => {
    const updated = await window.dearday.settings.patch(patch);
    setLocalSettings(updated);
    updateLocalSettings(updated);
    showToast(msg);
    await refreshMeta();
  };

  const handleChooseDataDir = async () => {
    const res = await window.dearday.settings.chooseDataDir();
    if (!res.canceled && res.settings) {
      setLocalSettings(res.settings);
      updateLocalSettings(res.settings);
      await refreshMeta();
      showToast("日记存储位置已更新");
    }
  };

  const handleExportMarkdown = async (chooseFolder: boolean) => {
    setExporting(true);
    try {
      if (chooseFolder) {
        const res = await window.dearday.exportMarkdown.chooseDirAndExport();
        if (!res.canceled && res.exportDir) {
          showToast(`已导出 ${res.fileCount} 篇 Markdown`);
        }
      } else {
        const res = await window.dearday.exportMarkdown.toDefaultDir();
        showToast(`已导出 ${res.fileCount} 篇 Markdown`);
      }
    } finally {
      setExporting(false);
    }
  };

  const hasAiConfigured = Boolean(localSettings?.ai.hasAnyConfiguredProvider);

  return (
    <div className="mx-auto max-w-[820px] space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
          设置
        </h1>
        {toast && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-amber-soft)] px-3.5 py-1.5 text-xs text-[var(--accent-amber)]">
            <Check className="h-3.5 w-3.5" />
            {toast}
          </span>
        )}
      </header>

      <nav
        aria-label="设置分类"
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          const needsAiDot = tab.id === "ai" && localSettings && !hasAiConfigured;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="group relative flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition-all duration-200"
              style={{
                borderColor: active
                  ? "rgba(212, 163, 115, 0.55)"
                  : "var(--border-subtle)",
                backgroundColor: active
                  ? "var(--bg-paper)"
                  : "color-mix(in srgb, var(--bg-paper) 45%, transparent)",
                boxShadow: active ? "var(--paper-shadow)" : "none",
              }}
            >
              <span className="flex items-center gap-2">
                <Icon
                  className="h-4 w-4 transition-colors"
                  style={{
                    color: active
                      ? "var(--accent-amber)"
                      : "var(--text-muted)",
                  }}
                />
                <span
                  className="font-editorial text-sm font-medium"
                  style={{
                    color: active
                      ? "var(--text-primary)"
                      : "var(--text-secondary)",
                  }}
                >
                  {tab.label}
                </span>
              </span>

              {needsAiDot && (
                <span
                  title="尚未连接 AI 模型"
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: "var(--accent-amber)" }}
                />
              )}

              {active && (
                <span
                  className="absolute bottom-0 left-4 right-4 h-[2px] rounded-t-full"
                  style={{ backgroundColor: "var(--accent-amber)" }}
                />
              )}
            </button>
          );
        })}
      </nav>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className="space-y-5"
        >
          {/* ================= TAB 1: 通用 ================= */}
          {activeTab === "general" && (
            <>
              {!hasAiConfigured && localSettings && (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-xs"
                  style={{
                    borderColor: "rgba(212, 163, 115, 0.35)",
                    backgroundColor: "var(--accent-amber-soft)",
                  }}
                >
                  <div className="flex items-center gap-2 text-[var(--text-primary)]">
                    <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
                    <span>
                      连接 AI 模型后，即可开启语音成稿、学习写作风格与年度来信
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("ai")}
                    className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: "var(--accent-amber)",
                      color: "#151311",
                    }}
                  >
                    前往配置 →
                  </button>
                </div>
              )}

              <section className="journal-paper space-y-5 rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
                  <div>
                    <div className="text-sm text-[var(--text-primary)]">
                      纸张主题
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      夜晚推荐深夜炭纸，白天翻看可切换暖米宣纸
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {(["night", "paper"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => void savePatch({ theme: t }, "主题已切换")}
                        className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs transition-all"
                        style={{
                          borderColor:
                            localSettings?.theme === t
                              ? "var(--accent-amber)"
                              : "var(--border-subtle)",
                          backgroundColor:
                            localSettings?.theme === t
                              ? "var(--accent-amber-soft)"
                              : "var(--bg-surface)",
                          color:
                            localSettings?.theme === t
                              ? "var(--accent-amber)"
                              : "var(--text-secondary)",
                        }}
                      >
                        {t === "night" ? (
                          <Moon className="h-3.5 w-3.5" />
                        ) : (
                          <Sun className="h-3.5 w-3.5" />
                        )}
                        <span>{t === "night" ? "深夜炭纸" : "暖米宣纸"}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
                  <div>
                    <div className="text-sm text-[var(--text-primary)]">
                      熬夜记录归属
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      凌晨 {dayCutoffHour}:00 前写下的日记，仍算作前一天
                    </div>
                  </div>
                  <select
                    value={dayCutoffHour}
                    onChange={(e) => {
                      const h = Number(e.target.value);
                      setDayCutoffHour(h);
                      void savePatch(
                        { dayCutoffHour: h },
                        `已调整为凌晨 ${h}:00`
                      );
                    }}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none"
                  >
                    {[0, 2, 3, 4, 5, 6].map((h) => (
                      <option key={h} value={h}>
                        凌晨 {h}:00
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-sm text-[var(--text-primary)]">
                      <MapPin className="h-4 w-4 text-[var(--accent-amber)]" />
                      <span>所在城市</span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      用于自动记录每晚写日记时的当地天气
                    </div>
                  </div>
                  <CityPicker
                    compact
                    value={localSettings?.defaultLocation}
                    onSelect={(loc) =>
                      void savePatch(
                        { defaultLocation: loc },
                        `所在城市已设为 ${loc.locality}`
                      )
                    }
                  />
                </div>
              </section>

              <section className="journal-paper space-y-4 rounded-2xl p-6">
                <div className="flex items-center gap-2">
                  <Keyboard className="h-4 w-4 text-[var(--accent-amber)]" />
                  <h2 className="font-editorial text-base font-medium">
                    快捷键与常驻习惯
                  </h2>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <ShortcutRecorder
                    label="唤起语音倾诉"
                    value={
                      localSettings?.voiceShortcut || "CommandOrControl+Shift+R"
                    }
                    onChange={(next) =>
                      void savePatch({ voiceShortcut: next }, "语音快捷键已更新")
                    }
                  />
                  <ShortcutRecorder
                    label="剪贴板快速存入"
                    value={
                      localSettings?.clipboardShortcut ||
                      "CommandOrControl+Shift+D"
                    }
                    onChange={(next) =>
                      void savePatch(
                        { clipboardShortcut: next },
                        "剪贴板快捷键已更新"
                      )
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-3.5 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                    <span>剪贴板存入方式：</span>
                    <select
                      value={localSettings?.clipboardMode || "confirm"}
                      onChange={(e) =>
                        void savePatch(
                          {
                            clipboardMode: e.target.value as
                              | "confirm"
                              | "silent",
                          },
                          "剪贴板存入方式已更新"
                        )
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none"
                    >
                      <option value="confirm">先预览确认</option>
                      <option value="silent">直接追加到今晚</option>
                    </select>
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={localSettings?.hideToTrayOnClose ?? true}
                      onChange={(e) =>
                        void savePatch(
                          { hideToTrayOnClose: e.target.checked },
                          "已更新"
                        )
                      }
                      className="accent-[#D4A373]"
                    />
                    <span>关闭窗口时收进顶部菜单栏</span>
                  </label>
                </div>
              </section>

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={openOnboarding}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>重新打开新手指引</span>
                </button>
              </div>
            </>
          )}

          {/* ================= TAB 2: AI 模型 ================= */}
          {activeTab === "ai" && <AiModelSettingsPanel onToast={showToast} />}

          {/* ================= TAB 3: 数据 ================= */}
          {activeTab === "data" && (
            <>
              <section className="journal-paper flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4">
                <div className="flex items-start gap-3">
                  <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-amber)]" />
                  <div className="space-y-0.5 text-xs">
                    <div className="font-medium text-[var(--text-primary)]">
                      日记存储位置
                    </div>
                    <div className="font-mono text-[var(--text-secondary)]">
                      {localSettings?.dataDir || "~/.dearday"}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      选在 iCloud 云盘目录即可自动备份
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void window.dearday.settings.openDataDirInFinder()
                    }
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    打开文件夹
                  </button>
                  {!localSettings?.dataDirIsEnvOverride && (
                    <button
                      type="button"
                      onClick={() => void handleChooseDataDir()}
                      className="rounded-xl border border-[var(--accent-amber)]/40 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs text-[var(--accent-amber)]"
                    >
                      更换位置
                    </button>
                  )}
                </div>
              </section>

              <BackupPanel
                settings={localSettings}
                onSavePatch={savePatch}
                onToast={showToast}
              />

              <section className="journal-paper flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
                <div>
                  <h2 className="font-editorial text-base font-medium">
                    导出为 Markdown 文本
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    仅导出日记正文，方便用其他软件阅读存档（无法恢复回 DearDay）
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportMarkdown(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    {exporting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    )}
                    <span>导出到默认位置</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportMarkdown(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--accent-amber)] hover:border-[var(--accent-amber)]/45"
                  >
                    <FolderOutput className="h-3.5 w-3.5" />
                    <span>选择文件夹…</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {/* ================= TAB 4: 连接其他工具 ================= */}
          {activeTab === "external" && (
            <ExternalAccessPanel
              settings={localSettings}
              runtime={runtime}
              onRegenerateToken={() =>
                savePatch({ regenerateIngestToken: true }, "访问令牌已重置")
              }
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
