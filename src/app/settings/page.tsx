"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  Download,
  FileArchive,
  FolderOpen,
  KeyRound,
  Loader2,
  LocateFixed,
  MapPin,
  Moon,
  Plug,
  Sliders,
  Sparkles,
  Sun,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { BatchAiPanel } from "@/components/BatchAiPanel";
import { DayOneImportPanel } from "@/components/DayOneImportPanel";
import { ExternalAccessPanel } from "@/components/ExternalAccessPanel";
import { StyleProfilePanel } from "@/components/StyleProfilePanel";
import type { AppSettingsDTO } from "@/lib/types";

type SettingsTab = "general" | "ai" | "data" | "external";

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
  {
    id: "general",
    label: "常规与偏好",
    desc: "主题、切日线、城市天气",
    icon: Sliders,
  },
  {
    id: "ai",
    label: "AI 与文风",
    desc: "API Key、文风、索引队列",
    icon: Sparkles,
  },
  {
    id: "data",
    label: "导入与备份",
    desc: "Day One 导入、MD 导出",
    icon: FileArchive,
  },
  {
    id: "external",
    label: "外部接入",
    desc: "MCP 服务、网页一键存入",
    icon: Plug,
  },
];

function isValidTab(v: string | null): v is SettingsTab {
  return v === "general" || v === "ai" || v === "data" || v === "external";
}

export default function SettingsPage() {
  const { settings, updateLocalSettings, refreshMeta } = useApp();
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [localSettings, setLocalSettings] = useState<AppSettingsDTO | null>(
    settings
  );
  const [repoPath, setRepoPath] = useState("");
  const [dayCutoffHour, setDayCutoffHour] = useState(4);
  const [locality, setLocality] = useState("上海");
  const [lat, setLat] = useState("31.2304");
  const [lng, setLng] = useState("121.4737");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);

  // Sync initial tab from ?tab=... query string
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("tab");
    if (isValidTab(t)) setActiveTab(t);
  }, []);

  const switchTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", tab);
      window.history.replaceState({}, "", url.toString());
    }
  };

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.repoPath) setRepoPath(data.repoPath);
        if (data?.settings) {
          const s: AppSettingsDTO = data.settings;
          setLocalSettings(s);
          setDayCutoffHour(s.dayCutoffHour);
          setLocality(s.defaultLocation?.locality || "上海");
          setLat(String(s.defaultLocation?.lat ?? 31.2304));
          setLng(String(s.defaultLocation?.lng ?? 121.4737));
        }
      });
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const saveGeneral = async (
    patch: Record<string, unknown>,
    msg = "设置已保存"
  ) => {
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        setLocalSettings(data.settings);
        updateLocalSettings(data.settings);
        showToast(msg);
        refreshMeta();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleGeolocate = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      showToast("当前浏览器不支持地理定位，请直接点选常用城市");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(4));
        const nextLng = Number(pos.coords.longitude.toFixed(4));
        setLat(String(nextLat));
        setLng(String(nextLng));
        setLocating(false);
        saveGeneral(
          {
            defaultLocation: {
              locality: locality.trim() || "当前位置",
              country: "中国",
              lat: nextLat,
              lng: nextLng,
            },
          },
          "已更新为当前位置坐标"
        );
      },
      () => {
        setLocating(false);
        showToast("未能获取定位权限，可直接点选下方城市快捷预设");
      },
      { timeout: 6000 }
    );
  };

  const handleExportMarkdown = async (downloadZip: boolean) => {
    setExporting(true);
    try {
      const res = await fetch(
        `/api/export/markdown${downloadZip ? "?download=1" : ""}`,
        { method: "POST" }
      );
      if (res.ok) {
        if (downloadZip) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "dearday-markdown-export.zip";
          a.click();
          URL.revokeObjectURL(url);
          showToast("已打包下载 Markdown 日记集");
        } else {
          const data = await res.json();
          showToast(`已导出 ${data.fileCount} 篇到 ${data.exportDir}`);
        }
      }
    } finally {
      setExporting(false);
    }
  };

  const copyDataDir = async () => {
    const dir = localSettings?.dataDir || "~/.dearday";
    try {
      await navigator.clipboard.writeText(dir);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 2000);
    } catch {
      // ignore
    }
  };

  const keyConfigured = Boolean(localSettings?.geminiApiKeyConfigured);

  return (
    <div className="mx-auto max-w-[860px] space-y-6">
      {/* Page Title + Live Toast */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
            导入与设置
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            按场景分组管理偏好、AI 文风、历史导入与外部接入，全部数据 100% 本地自主
          </p>
        </div>
        {toast && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-amber-soft)] px-3.5 py-1.5 text-xs text-[var(--accent-amber)]">
            <Check className="h-3.5 w-3.5" />
            {toast}
          </span>
        )}
      </header>

      {/* Clean 4-Category Tab Bar */}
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
              onClick={() => switchTab(tab.id)}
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

      {/* Active Tab Panel Content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="space-y-5"
        >
          {/* ================= TAB 1: 常规与偏好 ================= */}
          {activeTab === "general" && (
            <>
              {/* Quick Status Summary Strip */}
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
                    onClick={() => switchTab("ai")}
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

                {/* Theme */}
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
                        onClick={() => saveGeneral({ theme: t }, "主题已切换")}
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

                {/* Day Cutoff Hour */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
                  <div>
                    <div className="text-sm text-[var(--text-primary)]">
                      深夜切日线（Logical Day Cutoff）
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      在此时间之前写下的日记默认归属昨夜，避免跨过零点记错日期
                    </div>
                  </div>
                  <select
                    value={dayCutoffHour}
                    onChange={(e) => {
                      const h = Number(e.target.value);
                      setDayCutoffHour(h);
                      saveGeneral(
                        { dayCutoffHour: h },
                        `切日线已更新为凌晨 0${h}:00`
                      );
                    }}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                  >
                    {[0, 2, 3, 4, 5, 6].map((h) => (
                      <option key={h} value={h}>
                        凌晨 0{h}:00
                      </option>
                    ))}
                  </select>
                </div>

                {/* Default City & Coordinates */}
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sm text-[var(--text-primary)]">
                      <MapPin className="h-4 w-4 text-[var(--accent-amber)]" />
                      <span>常驻城市与天气坐标（Open-Meteo 免 Key）</span>
                    </div>
                    <button
                      type="button"
                      disabled={locating}
                      onClick={handleGeolocate}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-amber)]"
                    >
                      {locating ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <LocateFixed className="h-3 w-3" />
                      )}
                      <span>自动定位当前坐标</span>
                    </button>
                  </div>

                  {/* Quick city preset pills */}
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
                            saveGeneral(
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
                      placeholder="城市名，如 上海"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                    />
                    <input
                      type="text"
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                      placeholder="纬度 lat"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                    />
                    <input
                      type="text"
                      value={lng}
                      onChange={(e) => setLng(e.target.value)}
                      placeholder="经度 lng"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        saveGeneral(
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

              {/* Compact Local Storage Info */}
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
                      含 SQLite 主库、原声录音与原始备份；可通过环境变量{" "}
                      <code className="font-mono">DEARDAY_DATA_DIR</code> 指向 iCloud 目录
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copyDataDir}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {copiedPath ? (
                    <Check className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedPath ? "已复制路径" : "复制路径"}</span>
                </button>
              </section>
            </>
          )}

          {/* ================= TAB 2: AI 与文风 ================= */}
          {activeTab === "ai" && (
            <>
              {/* Gemini API Key (Top of AI tab!) */}
              <section className="journal-paper space-y-4 rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[var(--accent-amber)]" />
                    <h2 className="font-editorial text-base font-medium">
                      Gemini API Key 配置
                    </h2>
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
                    {localSettings?.geminiApiKeySource === "settings"
                      ? `已保存在本地 (${localSettings.geminiApiKeyMasked})`
                      : localSettings?.geminiApiKeySource === "env"
                        ? `来自环境变量 GEMINI_API_KEY (${localSettings.geminiApiKeyMasked})`
                        : "尚未配置"}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  用于晚间语音成稿、个人文风提炼、Day One 多日合一识别、语义向量与人物羁绊提取。支持从环境变量{" "}
                  <code className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono">
                    GEMINI_API_KEY
                  </code>{" "}
                  自动读取，或在此保存至本地设置表。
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
                      await saveGeneral(
                        { geminiApiKey: apiKeyInput.trim() },
                        "Gemini API Key 已保存在本地"
                      );
                      setApiKeyInput("");
                    }}
                    className="rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
                    style={{
                      backgroundColor: "var(--accent-amber)",
                      color: "#151311",
                    }}
                  >
                    保存 Key
                  </button>
                  {localSettings?.geminiApiKeySource === "settings" && (
                    <button
                      type="button"
                      onClick={() =>
                        saveGeneral(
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

              {/* Style Profile */}
              <StyleProfilePanel />

              {/* Batch AI Queue */}
              <BatchAiPanel />
            </>
          )}

          {/* ================= TAB 3: 导入与备份 ================= */}
          {activeTab === "data" && (
            <>
              <DayOneImportPanel onGoToAiTab={() => switchTab("ai")} />

              {/* Markdown Export */}
              <section className="journal-paper flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
                <div>
                  <h2 className="font-editorial text-base font-medium">
                    Markdown 纯文本导出
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    按 <code className="font-mono">YYYY/YYYY-MM-DD.md</code>{" "}
                    写入本地目录或打包下载，随时可带走全部日记。
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => handleExportMarkdown(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    {exporting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    )}
                    <span>写入本地目录</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => handleExportMarkdown(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                    style={{
                      backgroundColor: "var(--accent-amber)",
                      color: "#151311",
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>下载 ZIP</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {/* ================= TAB 4: 外部接入 ================= */}
          {activeTab === "external" && (
            <ExternalAccessPanel
              settings={localSettings}
              repoPath={repoPath}
              onRegenerateToken={() =>
                saveGeneral(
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
