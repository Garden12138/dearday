import React, { useState } from "react";
import {
  BookOpen,
  Calendar,
  CircleDashed,
  Feather,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Settings,
  Sparkles,
  Sun,
  Users,
  Wand2,
} from "lucide-react";
import { useDesktop, type AppRoute } from "../context/DesktopContext";
import { formatAcceleratorForMac } from "../utils/shortcuts";

type NavItemDef = {
  key:
    | "tonight"
    | "timeline"
    | "calendar"
    | "people"
    | "circles"
    | "yearReview"
    | "workshop";
  label: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  target: AppRoute;
};

const NAV_GROUPS: Array<{ title: string; items: NavItemDef[] }> = [
  {
    title: "写日记",
    items: [
      { key: "tonight", label: "今晚", icon: Feather, target: { view: "tonight" } },
      { key: "timeline", label: "时间轴", icon: BookOpen, target: { view: "timeline" } },
      { key: "calendar", label: "月历", icon: Calendar, target: { view: "calendar" } },
    ],
  },
  {
    title: "回忆",
    items: [
      { key: "people", label: "人物", icon: Users, target: { view: "people" } },
      {
        key: "circles",
        label: "画个圈圈",
        icon: CircleDashed,
        target: { view: "circles" },
      },
      {
        key: "yearReview",
        label: "年度回望",
        icon: Sparkles,
        target: { view: "yearReview" },
      },
    ],
  },
  {
    title: "工具",
    items: [
      {
        key: "workshop",
        label: "日记工坊",
        icon: Wand2,
        target: { view: "workshop" },
      },
    ],
  },
];

export function DesktopShell({ children }: { children: React.ReactNode }) {
  const {
    route,
    navigate,
    theme,
    toggleTheme,
    totalNights,
    flaggedCount,
    hasWorkshopPending,
    sidebarCollapsed,
    toggleSidebar,
    runtime,
    settings,
    openRestoreFile,
  } = useDesktop();
  const [draggingBackup, setDraggingBackup] = useState(false);

  const isNavActive = (key: string) => {
    if (key === "timeline" && route.view === "entry") return true;
    if (key === "people" && route.view === "person") return true;
    if (key === "circles" && route.view === "circle") return true;
    if (key === "yearReview" && route.view === "yearReviewPlayer") return true;
    return route.view === key;
  };

  const handleGlobalDragOver = (e: React.DragEvent) => {
    const items = Array.from(e.dataTransfer.items || []);
    const hasFile = items.some((i) => i.kind === "file");
    if (!hasFile) return;
    const files = Array.from(e.dataTransfer.files || []);
    if (files.some((f) => f.name.toLowerCase().endsWith(".dearday"))) {
      e.preventDefault();
      setDraggingBackup(true);
    }
  };

  const handleGlobalDrop = (e: React.DragEvent) => {
    setDraggingBackup(false);
    const files = Array.from(e.dataTransfer.files || []);
    const backupFile = files.find((f) =>
      f.name.toLowerCase().endsWith(".dearday")
    );
    if (!backupFile) return;
    e.preventDefault();
    const diskPath = window.dearday.getPathForFile(backupFile);
    if (diskPath) {
      openRestoreFile(diskPath);
    }
  };

  const settingsActive = route.view === "settings";

  return (
    <div
      onDragOver={handleGlobalDragOver}
      onDragLeave={() => setDraggingBackup(false)}
      onDrop={handleGlobalDrop}
      className="relative flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
    >
      <div className="paper-grain" aria-hidden="true" />

      {draggingBackup && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs">
          <div className="journal-paper rounded-2xl border-2 border-dashed border-[var(--accent-amber)] px-10 py-8 text-center">
            <div className="font-editorial text-lg text-[var(--accent-amber)]">
              松开即可预览这份备份
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              确认后再决定替换或合并到当前日记本
            </p>
          </div>
        </div>
      )}

      {/* Left Quiet Sidebar (Smoothly collapsible with Cmd+\ for Focus Mode) */}
      <aside
        className="flex h-full shrink-0 flex-col border-r border-[var(--border-hairline)] transition-[width,opacity] duration-300 ease-out"
        style={{
          width: sidebarCollapsed ? 0 : 228,
          opacity: sidebarCollapsed ? 0 : 1,
          overflow: "hidden",
          backgroundColor: "var(--bg-rail)",
        }}
      >
        {/* macOS hiddenInset Traffic Lights Safe Drag Zone */}
        <div className="app-drag flex h-12 shrink-0 items-center justify-end px-3 pt-1">
          <button
            type="button"
            onClick={toggleSidebar}
            title="收起侧栏进入专注模式 (⌘\)"
            className="app-no-drag rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        <div className="scroll-pane flex flex-1 flex-col justify-between overflow-y-auto px-4 pb-5 pt-2">
          <div>
            {/* Brand */}
            <button
              type="button"
              onClick={() => navigate({ view: "tonight" })}
              className="group mb-6 flex w-full items-center gap-3 px-2 text-left"
            >
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors"
                style={{
                  backgroundColor: "var(--accent-amber-soft)",
                  borderColor: "rgba(212, 163, 115, 0.25)",
                  color: "var(--accent-amber)",
                }}
              >
                <Moon className="h-4 w-4 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <div className="font-editorial text-lg font-medium tracking-wide text-[var(--text-primary)]">
                  DearDay
                </div>
                <div className="text-[11px] tracking-[0.14em] text-[var(--text-muted)]">
                  深夜私人日记
                </div>
              </div>
            </button>

            {/* Grouped Primary Navigation */}
            <nav className="space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1">
                  <div className="px-3 pb-0.5 text-[10px] tracking-[0.18em] text-[var(--text-muted)]/70">
                    {group.title}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(item.key);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => navigate(item.target)}
                        className="group relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13.5px] transition-all duration-200"
                        style={{
                          backgroundColor: active
                            ? "var(--bg-surface)"
                            : "transparent",
                          color: active
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {active && (
                          <span
                            className="absolute bottom-2 left-0 top-2 w-[2.5px] rounded-r-full"
                            style={{ backgroundColor: "var(--accent-amber)" }}
                          />
                        )}
                        <span className="flex items-center gap-3">
                          <Icon
                            className="h-[16px] w-[16px] transition-colors"
                            style={{
                              color: active
                                ? "var(--accent-amber)"
                                : "var(--text-muted)",
                            }}
                          />
                          <span className={active ? "font-medium" : "font-normal"}>
                            {item.label}
                          </span>
                        </span>

                        {item.key === "timeline" && flaggedCount > 0 && (
                          <span
                            title="有多天合写日记待你决定"
                            className="rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
                            style={{
                              backgroundColor: "var(--accent-plum-soft)",
                              color: "var(--accent-plum)",
                            }}
                          >
                            ✦ {flaggedCount}
                          </span>
                        )}

                        {item.key === "workshop" && hasWorkshopPending && (
                          <span
                            title="有待整理的日记"
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: "var(--accent-amber)" }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </div>

          {/* Bottom Quiet Controls & Settings Gear */}
          <div className="mt-6 space-y-2 border-t border-[var(--border-hairline)] pt-3.5">
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 px-3.5 py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] tracking-wider text-[var(--text-muted)]">
                  已点亮的夜晚
                </span>
                {runtime?.loopbackOnline && (
                  <span
                    title="本地服务就绪"
                    className="h-1.5 w-1.5 rounded-full bg-[#8FA89B]"
                  />
                )}
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span className="font-editorial text-lg text-[var(--accent-amber)]">
                  {totalNights}
                </span>
                <span className="text-xs text-[var(--text-secondary)]">夜</span>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <span className="flex items-center gap-2">
                {theme === "night" ? (
                  <Moon className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                ) : (
                  <Sun className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                )}
                <span>{theme === "night" ? "深夜炭纸" : "暖米宣纸"}</span>
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">切换</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: "settings", tab: "general" })}
              className="relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs transition-all"
              style={{
                backgroundColor: settingsActive
                  ? "var(--bg-surface)"
                  : "transparent",
                color: settingsActive
                  ? "var(--text-primary)"
                  : "var(--text-secondary)",
              }}
            >
              <span className="flex items-center gap-2.5">
                <Settings
                  className="h-4 w-4"
                  style={{
                    color: settingsActive
                      ? "var(--accent-amber)"
                      : "var(--text-muted)",
                  }}
                />
                <span className={settingsActive ? "font-medium" : ""}>设置</span>
              </span>
              {settings && !settings.ai.hasAnyConfiguredProvider && (
                <span
                  title="尚未连接 AI 模型"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: "var(--accent-amber)" }}
                />
              )}
            </button>

            <div className="space-y-1 px-3 pt-1 text-[10.5px] text-[var(--text-muted)]">
              <div className="flex items-center justify-between">
                <span>语音倾诉</span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  {formatAcceleratorForMac(
                    settings?.voiceShortcut || "CommandOrControl+Shift+R",
                    true
                  )}
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>剪贴板存入</span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  {formatAcceleratorForMac(
                    settings?.clipboardShortcut || "CommandOrControl+Shift+D",
                    true
                  )}
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area with Seamless Frameless Drag Top Bar */}
      <div className="lamp-glow relative flex h-full flex-1 flex-col overflow-hidden">
        <header className="app-drag flex h-12 shrink-0 items-center justify-between px-4">
          <div
            className="flex items-center gap-2"
            style={{
              paddingLeft: sidebarCollapsed ? 76 : 0,
              transition: "padding-left 0.25s ease",
            }}
          >
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={toggleSidebar}
                title="展开侧栏 (⌘\)"
                className="app-no-drag inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-amber)]"
              >
                <PanelLeft className="h-3.5 w-3.5" />
                <span>专注模式</span>
              </button>
            )}
          </div>
          <div className="text-[11px] tracking-[0.16em] text-[var(--text-muted)]/60">
            {sidebarCollapsed ? "DearDay · 专注夜读" : ""}
          </div>
          <div className="w-16" />
        </header>

        <main className="scroll-pane flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1040px] px-6 pb-14 pt-2 sm:px-10">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
