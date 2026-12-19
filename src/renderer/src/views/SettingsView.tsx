import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  FileArchive,
  FolderOpen,
  FolderOutput,
  KeyRound,
  Keyboard,
  Loader2,
  MapPin,
  Moon,
  Plug,
  Shield,
  Sliders,
  Sparkles,
  Sun,
} from "lucide-react";
import type { AppSettingsDTO, SettingsPatchInput } from "@shared/types";
import { BatchAiPanel } from "../components/BatchAiPanel";
import { DayOneImportPanel } from "../components/DayOneImportPanel";
import { ExternalAccessPanel } from "../components/ExternalAccessPanel";
import { StyleProfilePanel } from "../components/StyleProfilePanel";
import { useDesktop, type SettingsTab } from "../context/DesktopContext";

const CITY_PRESETS: Array<{ label: string; lat: number; lng: number }> = [
  { label: "上海", lat: 31.2304, lng: 121.4737 },
  { label: "北京", lat: 39.9042, lng: 116.4074 },
  { label: "深圳", lat: 22.5431, lng: 114.0579 },
  { label: "杭州", lat: 30.2741, lng: 120.1551 },
  { label: "成都", lat: 30.5728, lng: 104.0668 },
  { label: "广州", lat: 23.1291, lng: 113.2644 },
  { label: "南京", lat: 32.0603, lng: 118.7969 },
  { label: "香港", lat: 22.3193, lng: 114.1694 },
  { label: "台北", lat: 25.033, lng: 121.5654 },
  { label: "东京", lat: 35.6762, lng: 139.6503 },
];

const TABS: Array<{
  id: SettingsTab;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}> = [
  { id: "general", label: "常规与偏好", desc: "主题、快捷键、目录", icon: Sliders },
  { id: "ai", label: "AI 与文风", desc: "Key、文风、索引队列", icon: Sparkles },
  { id: "data", label: "导入与备份", desc: "Day One、MD 导出", icon: FileArchive },
  { id: "external", label: "外部接入", desc: "MCP 服务、剪贴板/扩展", icon: Plug },
];

export function SettingsView({
  initialTab = "general",
}: {
  initialTab?: SettingsTab;
}) {
  const { settings, runtime, updateLocalSettings, refreshMeta } = useDesktop();
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [localSettings, setLocalSettings] = useState<AppSettingsDTO | null>(
    settings
  );
  const [dayCutoffHour, setDayCutoffHour] = useState(4);
  const [locality, setLocality] = useState("上海");
  const [lat, setLat] = useState("31.2304");
  const [lng, setLng] = useState("121.4737");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [voiceShortcut, setVoiceShortcut] = useState("CommandOrControl+Shift+R");
  const [clipboardShortcut, setClipboardShortcut] = useState(
    "CommandOrControl+Shift+D"
  );
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    window.dearday.settings
      .get()
      .then((res) => {
        if (res?.settings) {
          const s = res.settings;
          setLocalSettings(s);
          setDayCutoffHour(s.dayCutoffHour);
          setLocality(s.defaultLocation?.locality || "上海");
          setLat(String(s.defaultLocation?.lat ?? 31.2304));
          setLng(String(s.defaultLocation?.lng ?? 121.4737));
          setVoiceShortcut(s.voiceShortcut);
          setClipboardShortcut(s.clipboardShortcut);
        }
      })
      .catch(() => {});
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const savePatch = async (patch: SettingsPatchInput, msg = "设置已保存") => {
    setSaving(true);
    try {
      const updated = await window.dearday.settings.patch(patch);
      setLocalSettings(updated);
      updateLocalSettings(updated);
      showToast(msg);
      await refreshMeta();
    } finally {
      setSaving(false);
    }
  };

  const handleChooseDataDir = async () => {
    const res = await window.dearday.settings.chooseDataDir();
    if (!res.canceled && res.settings) {
      setLocalSettings(res.settings);
      updateLocalSettings(res.settings);
      await refreshMeta();
      showToast(`已切换数据目录至 ${res.settings.dataDir}`);
    }
  };

  const handleExport = async (chooseFolder: boolean) => {
    setExporting(true);
    try {
      if (chooseFolder) {
        const res = await window.dearday.exportMarkdown.chooseDirAndExport();
        if (!res.canceled && res.exportDir) {
          showToast(`已导出 ${res.fileCount} 篇 Markdown 至 ${res.exportDir}`);
        }
      } else {
        const res = await window.dearday.exportMarkdown.toDefaultDir();
        showToast(`已导出 ${res.fileCount} 篇至 ${res.exportDir}`);
      }
    } finally {
      setExporting(false);
    }
  };

  const keyConfigured = Boolean(localSettings?.geminiApiKeyConfigured);

  return (
    <div className="mx-auto max-w-[860px] space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
            导入与设置
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            按场景分组管理桌面偏好、钥匙串加密 API Key、Day One 迁移与外部 AI 接入
          </p>
        </div>
        {toast && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-amber-soft)] px-3.5 py-1.5 text-xs text-[var(--accent-amber)]">
            <Check className="h-3.5 w-3.5" />
            {toast}
          </span>
        )}
      </header>

      {/* Clean 4-Tab Bar */}
      <nav
        aria-label="设置分类导航"
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          const needsKeyDot = tab.id === "ai" && localSettings && !keyConfigured;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="group relative flex flex-col items-start rounded-2xl border px-4 py-3.5 text-left transition-all duration-200"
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
              <div className="flex w-full items-center justify-between">
                <div className="flex items-center gap-2">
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
                </div>
                {needsKeyDot && (
                  <span
                    title="尚未配置 Gemini API Key"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--accent-amber)" }}
                  />
                )}
              </div>
              <span className="mt-1.5 line-clamp-1 text-[11px] text-[var(--text-muted)]">
                {tab.desc}
              </span>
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
          {/* ================= TAB 1: 常规与偏好 ================= */}
          {activeTab === "general" && (
            <>
              {!keyConfigured && localSettings && (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-xs"
                  style={{
                    borderColor: "rgba(212, 163, 115, 0.35)",
                    backgroundColor: "var(--accent-amber-soft)",
                  }}
                >
                  <div className="flex items-center gap-2 text-[var(--text-primary)]">
                    <KeyRound className="h-4 w-4 text-[var(--accent-amber)]" />
                    <span>
                      尚未配置 Gemini API Key（语音成稿、个人文风提炼、AI 多日识别与人物提取需要用到）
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

              {/* Writing Habits & Aesthetics */}
              <section className="journal-paper space-y-5 rounded-2xl p-6">
                <h2 className="font-editorial text-base font-medium">
                  深夜习惯与纸张美学
                </h2>

                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
                  <div>
                    <div className="text-sm text-[var(--text-primary)]">
                      纸张主题
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      夜晚推荐「深夜炭纸」，白天回顾可随时切换「暖米宣纸」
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
                      深夜切日线（Logical Day Cutoff）
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      在此时间前写下的日记默认归属昨夜，避免跨过零点记错日期
                    </div>
                  </div>
                  <select
                    value={dayCutoffHour}
                    onChange={(e) => {
                      const h = Number(e.target.value);
                      setDayCutoffHour(h);
                      void savePatch(
                        { dayCutoffHour: h },
                        `切日线已更新为凌晨 0${h}:00`
                      );
                    }}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none"
                  >
                    {[0, 2, 3, 4, 5, 6].map((h) => (
                      <option key={h} value={h}>
                        凌晨 0{h}:00
                      </option>
                    ))}
                  </select>
                </div>

                {/* Default Location */}
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 text-sm text-[var(--text-primary)]">
                    <MapPin className="h-4 w-4 text-[var(--accent-amber)]" />
                    <span>常驻城市与天气坐标（Open-Meteo 免 Key）</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CITY_PRESETS.map((c) => {
                      const isCurrent = locality === c.label;
                      return (
                        <button
                          key={c.label}
                          type="button"
                          onClick={() => {
                            setLocality(c.label);
                            setLat(String(c.lat));
                            setLng(String(c.lng));
                            void savePatch(
                              {
                                defaultLocation: {
                                  locality: c.label,
                                  country: "中国",
                                  lat: c.lat,
                                  lng: c.lng,
                                },
                              },
                              `常驻城市已设为 ${c.label}`
                            );
                          }}
                          className="rounded-full border px-2.5 py-1 text-[11px] transition-colors"
                          style={{
                            borderColor: isCurrent
                              ? "var(--accent-amber)"
                              : "var(--border-subtle)",
                            backgroundColor: isCurrent
                              ? "var(--accent-amber-soft)"
                              : "var(--bg-surface)",
                            color: isCurrent
                              ? "var(--accent-amber)"
                              : "var(--text-secondary)",
                          }}
                        >
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                    <input
                      type="text"
                      value={locality}
                      onChange={(e) => setLocality(e.target.value)}
                      placeholder="城市名"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                    />
                    <input
                      type="text"
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                      placeholder="纬度 lat"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                    />
                    <input
                      type="text"
                      value={lng}
                      onChange={(e) => setLng(e.target.value)}
                      placeholder="经度 lng"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void savePatch(
                          {
                            defaultLocation: {
                              locality: locality.trim() || "上海",
                              country: "中国",
                              lat: Number(lat) || 31.2304,
                              lng: Number(lng) || 121.4737,
                            },
                          },
                          "常驻城市已更新"
                        )
                      }
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--accent-amber)] hover:bg-[var(--bg-surface-hover)]"
                    >
                      保存自定义坐标
                    </button>
                  </div>
                </div>
              </section>

              {/* macOS Native Shortcuts & Menu Bar Tray */}
              <section className="journal-paper space-y-4 rounded-2xl p-6">
                <div className="flex items-center gap-2">
                  <Keyboard className="h-4 w-4 text-[var(--accent-amber)]" />
                  <h2 className="font-editorial text-base font-medium">
                    macOS 桌面原生体验与全局快捷键
                  </h2>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 text-xs">
                    <label className="text-[var(--text-secondary)]">
                      全局唤起语音倾诉舱
                    </label>
                    <input
                      type="text"
                      value={voiceShortcut}
                      onChange={(e) => setVoiceShortcut(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none"
                    />
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <label className="text-[var(--text-secondary)]">
                      全局剪贴板快速入库
                    </label>
                    <input
                      type="text"
                      value={clipboardShortcut}
                      onChange={(e) => setClipboardShortcut(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                      <span>剪贴板入库方式：</span>
                      <select
                        value={localSettings?.clipboardMode || "confirm"}
                        onChange={(e) =>
                          void savePatch(
                            {
                              clipboardMode: e.target.value as
                                | "confirm"
                                | "silent",
                            },
                            "剪贴板入库模式已更新"
                          )
                        }
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none"
                      >
                        <option value="confirm">弹窗预览确认</option>
                        <option value="silent">静默直接追加到今晚</option>
                      </select>
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={localSettings?.hideToTrayOnClose ?? true}
                        onChange={(e) =>
                          void savePatch(
                            { hideToTrayOnClose: e.target.checked },
                            "窗口关闭行为已更新"
                          )
                        }
                        className="accent-[#D4A373]"
                      />
                      <span>关闭主窗口时隐藏到顶部菜单栏托盘</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void savePatch(
                        { voiceShortcut, clipboardShortcut },
                        "全局快捷键已重新注册"
                      )
                    }
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--accent-amber)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    保存快捷键
                  </button>
                </div>
              </section>

              {/* Local Data Directory with Native iCloud Folder Picker */}
              <section className="journal-paper flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4">
                <div className="flex items-start gap-3">
                  <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-amber)]" />
                  <div className="space-y-0.5 text-xs">
                    <div className="font-medium text-[var(--text-primary)]">
                      本地隐私数据目录
                    </div>
                    <div className="font-mono text-[var(--text-secondary)]">
                      {localSettings?.dataDir || "~/.dearday"}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {localSettings?.dataDirIsEnvOverride
                        ? "当前由环境变量 DEARDAY_DATA_DIR 指定"
                        : "可直接选定 iCloud Drive 目录实现无感云同步备份"}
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
                    在 Finder 打开
                  </button>
                  {!localSettings?.dataDirIsEnvOverride && (
                    <button
                      type="button"
                      onClick={() => void handleChooseDataDir()}
                      className="rounded-xl border border-[var(--accent-amber)]/40 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs text-[var(--accent-amber)]"
                    >
                      更改目录…
                    </button>
                  )}
                </div>
              </section>
            </>
          )}

          {/* ================= TAB 2: AI 与文风 ================= */}
          {activeTab === "ai" && (
            <>
              <section className="journal-paper space-y-4 rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[var(--accent-amber)]" />
                    <h2 className="font-editorial text-base font-medium">
                      Gemini API Key 配置
                    </h2>
                    {runtime?.safeStorageAvailable && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[#8FA89B]">
                        <Shield className="h-2.5 w-2.5" />
                        macOS Keychain 加密保护
                      </span>
                    )}
                  </div>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px]"
                    style={{
                      backgroundColor: keyConfigured
                        ? "var(--accent-amber-soft)"
                        : "var(--bg-surface)",
                      color: keyConfigured
                        ? "var(--accent-amber)"
                        : "var(--text-secondary)",
                    }}
                  >
                    {localSettings?.geminiApiKeySource === "keychain"
                      ? `钥匙串加密已保存 (${localSettings.geminiApiKeyMasked})`
                      : localSettings?.geminiApiKeySource === "settings"
                        ? `本地已保存 (${localSettings.geminiApiKeyMasked})`
                        : localSettings?.geminiApiKeySource === "env"
                          ? `来自环境变量 GEMINI_API_KEY (${localSettings.geminiApiKeyMasked})`
                          : "尚未配置"}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  通过 Electron{" "}
                  <code className="font-mono">safeStorage</code> 调用 macOS
                  系统钥匙串加密保存（同时兼容读取环境变量{" "}
                  <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono">
                    GEMINI_API_KEY
                  </code>
                  ）。
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="粘贴你的 Gemini API Key (AIza...)"
                    className="min-w-[260px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                  />
                  <button
                    type="button"
                    disabled={saving || !apiKeyInput.trim()}
                    onClick={async () => {
                      await savePatch(
                        { geminiApiKey: apiKeyInput.trim() },
                        "Gemini API Key 已加密保存在本机"
                      );
                      setApiKeyInput("");
                    }}
                    className="rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
                    style={{
                      backgroundColor: "var(--accent-amber)",
                      color: "#151311",
                    }}
                  >
                    加密保存 Key
                  </button>
                  {(localSettings?.geminiApiKeySource === "keychain" ||
                    localSettings?.geminiApiKeySource === "settings") && (
                    <button
                      type="button"
                      onClick={() =>
                        void savePatch(
                          { clearGeminiApiKey: true },
                          "已清除本地保存的 Key"
                        )
                      }
                      className="rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[#C28274]"
                    >
                      清除
                    </button>
                  )}
                </div>
              </section>

              <StyleProfilePanel />
              <BatchAiPanel />
            </>
          )}

          {/* ================= TAB 3: 导入与备份 ================= */}
          {activeTab === "data" && (
            <>
              <DayOneImportPanel onGoToAiTab={() => setActiveTab("ai")} />

              <section className="journal-paper flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
                <div>
                  <h2 className="font-editorial text-base font-medium">
                    Markdown 纯文本导出
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    按 <code className="font-mono">YYYY/YYYY-MM-DD.md</code>{" "}
                    无损写入本地目录或通过 macOS 原生面板指定任意导出文件夹。
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    {exporting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    )}
                    <span>导出到默认目录</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExport(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                    style={{
                      backgroundColor: "var(--accent-amber)",
                      color: "#151311",
                    }}
                  >
                    <FolderOutput className="h-3.5 w-3.5" />
                    <span>选择目录导出…</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {/* ================= TAB 4: 外部接入 ================= */}
          {activeTab === "external" && (
            <ExternalAccessPanel
              settings={localSettings}
              runtime={runtime}
              onRegenerateToken={() =>
                savePatch(
                  { regenerateIngestToken: true },
                  "本地 Ingest API Token 已重置"
                )
              }
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
