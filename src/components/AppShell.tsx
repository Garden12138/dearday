"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Calendar,
  Feather,
  Menu,
  Moon,
  Settings,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useApp } from "./AppProvider";

const NAV_ITEMS = [
  { href: "/", label: "今晚记录", icon: Feather, key: "tonight" },
  { href: "/timeline", label: "时间轴", icon: BookOpen, key: "timeline" },
  { href: "/calendar", label: "月历记忆", icon: Calendar, key: "calendar" },
  { href: "/people", label: "人物羁绊", icon: Users, key: "people" },
  { href: "/settings", label: "导入与设置", icon: Settings, key: "settings" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme, totalNights, flaggedCount } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Global shortcut: Cmd/Ctrl + Shift + R opens Tonight Voice Studio
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        if (pathname !== "/") {
          router.push("/?voice=1");
        } else {
          window.dispatchEvent(new CustomEvent("dearday:trigger-voice"));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pathname, router]);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(href + "/");
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between px-4 py-6">
      <div>
        {/* Brand */}
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="group mb-9 flex items-center gap-3 px-2.5"
        >
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl border transition-colors"
            style={{
              backgroundColor: "var(--accent-amber-soft)",
              borderColor: "rgba(212, 163, 115, 0.25)",
              color: "var(--accent-amber)",
            }}
          >
            <Moon className="h-4 w-4 stroke-[1.75]" />
          </div>
          <div>
            <div className="font-editorial text-lg font-medium tracking-wide text-[var(--text-primary)]">
              DearDay
            </div>
            <div className="text-[11px] tracking-[0.14em] text-[var(--text-muted)]">
              深夜私人日记
            </div>
          </div>
        </Link>

        {/* Nav items */}
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="group relative flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] transition-all duration-200"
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
                    className="absolute left-0 top-2.5 bottom-2.5 w-[2.5px] rounded-r-full"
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
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Bottom gentle quiet status */}
      <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 px-3.5 py-3">
          <div className="text-[11px] tracking-wider text-[var(--text-muted)]">
            已点亮的夜晚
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

        <div className="px-3 text-[11px] text-[var(--text-muted)]">
          <span className="opacity-75">快捷键</span>{" "}
          <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
            ⌘⇧R
          </kbd>{" "}
          <span className="opacity-75">语音倾诉</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop quiet left rail */}
      <aside
        className="sticky top-0 hidden h-screen w-[228px] shrink-0 border-r border-[var(--border-hairline)] md:block"
        style={{ backgroundColor: "var(--bg-rail)" }}
      >
        {navContent}
      </aside>

      {/* Mobile header */}
      <div
        className="fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border-hairline)] px-4 backdrop-blur-md md:hidden"
        style={{ backgroundColor: "color-mix(in srgb, var(--bg-rail) 88%, transparent)" }}
      >
        <Link href="/" className="flex items-center gap-2">
          <Moon className="h-4 w-4 text-[var(--accent-amber)]" />
          <span className="font-editorial text-base tracking-wide">DearDay</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
          aria-label="切换导航菜单"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className="relative h-full w-[240px] border-r border-[var(--border-subtle)]"
            style={{ backgroundColor: "var(--bg-rail)" }}
          >
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content Stage with warm bedside lamp top vignette */}
      <main className="lamp-glow relative flex-1 overflow-x-hidden pt-14 md:pt-0">
        <div className="mx-auto min-h-screen w-full max-w-[1040px] px-4 py-7 sm:px-8 md:py-10">
          {children}
        </div>
      </main>
    </div>
  );
}
