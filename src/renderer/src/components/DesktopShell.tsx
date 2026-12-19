import React from "react";
import {
  BookOpen,
  Calendar,
  Feather,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Settings,
  Sun,
  Users,
} from "lucide-react";
import { useDesktop, type AppRoute } from "../context/DesktopContext";

const NAV_ITEMS: Array<{
  key: "tonight" | "timeline" | "calendar" | "people" | "settings";
  label: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  target: AppRoute;
}> = [
  { key: "tonight", label: "今晚记录", icon: Feather, target: { view: "tonight" } },
  { key: "timeline", label: "时间轴", icon: BookOpen, target: { view: "timeline" } },
  { key: "calendar", label: "月历记忆", icon: Calendar, target: { view: "calendar" } },
  { key: "people", label: "人物羁绊", icon: Users, target: { view: "people" } },
  {
    key: "settings",
    label: "导入与设置",
    icon: Settings,
    target: { view: "settings", tab: "general" },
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
    sidebarCollapsed,
    toggleSidebar,
    runtime,
  } = useDesktop();

  const isNavActive = (key: string) => {
    if (key === "timeline" && route.view === "entry") return true;
    if (key === "people" && route.view === "person") return true;
    return route.view === key;
  };

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="paper-grain" aria-hidden="true" />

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

        <div className="flex flex-1 flex-col justify-between px-4 pb-5 pt-2">
          <div>
            {/* Brand */}
            <button
              type="button"
              onClick={() => navigate({ view: "tonight" })}
              className="group mb-8 flex w-full items-center gap-3 px-2 text-left"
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

            {/* Primary Navigation */}
            <nav className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => navigate(item.target)}
                    className="group relative flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[14px] transition-all duration-200"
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
                        className="absolute bottom-2.5 left-0 top-2.5 w-[2.5px] rounded-r-full"
                        style={{ backgroundColor: "var(--accent-amber)" }}
                      />
                    )}
                    <span className="flex items-center gap-3">
                      <Icon
                        className="h-[17px] w-[17px] transition-colors"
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
                        title={`${flaggedCount} 篇疑似多日合一待整理`}
                        className="rounded-full px-1.5 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: "var(--accent-plum-soft)",
                          color: "var(--accent-plum)",
                        }}
                      >
                        ✦ {flaggedCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom Quiet Status */}
          <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 px-3.5 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] tracking-wider text-[var(--text-muted)]">
                  已点亮的夜晚
                </span>
                {runtime?.loopbackOnline && (
                  <span
                    title={`本地网桥 127.0.0.1:${runtime.loopbackPort} 在线`}
                    className="h-1.5 w-1.5 rounded-full bg-[#8FA89B]"
                  />
                )}
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-editorial text-xl text-[var(--accent-amber)]">
                  {totalNights}
                </span>
                <span className="text-xs text-[var(--text-secondary)]">夜</span>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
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

            <div className="space-y-1 px-3 text-[11px] text-[var(--text-muted)]">
              <div className="flex items-center justify-between">
                <span>语音倾诉</span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  ⌘⇧R
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>剪贴板入库</span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  ⌘⇧D
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area with Seamless Frameless Drag Top Bar */}
      <div className="lamp-glow relative flex h-full flex-1 flex-col overflow-hidden">
        {/* Top Frameless macOS Drag Header */}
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

        {/* Scrollable Inner Stage */}
        <main className="scroll-pane flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-[1040px] px-6 pb-14 pt-2 sm:px-10">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
