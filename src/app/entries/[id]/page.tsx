"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { EntryEditor } from "@/components/EntryEditor";
import { ManualSplitMode } from "@/components/ManualSplitMode";
import { TimeEchoesSection } from "@/components/TimeEchoesSection";
import { formatDiaryDateCN } from "@/lib/date-utils";
import type { EntryDTO } from "@/lib/types";

export default function EntryDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { refreshMeta } = useApp();
  const [entry, setEntry] = useState<EntryDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [splitMode, setSplitMode] = useState(false);
  const [splitResult, setSplitResult] = useState<EntryDTO[] | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadEntry = useCallback(async () => {
    if (!params?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/entries/${params.id}`, {
        cache: "no-store",
      });
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setEntry(data.entry);
      }
    } finally {
      setLoading(false);
    }
  }, [params?.id]);

  useEffect(() => {
    loadEntry();
  }, [loadEntry]);

  const handleDismissFlag = async () => {
    if (!entry) return;
    setBusyAction(true);
    try {
      const res = await fetch(`/api/entries/${entry.id}/dismiss-flag`, {
        method: "POST",
      });
      if (res.ok) {
        const data = await res.json();
        setEntry(data.entry);
        await refreshMeta();
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleRestoreImport = async () => {
    if (!entry?.rawImportId) return;
    if (
      !window.confirm(
        "确定要还原为 Day One 原始单篇日记吗？此次手动拆分出的独立篇目将被合并回最初的完整原文。"
      )
    ) {
      return;
    }
    setBusyAction(true);
    try {
      const res = await fetch("/api/entries/restore-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawImportId: entry.rawImportId }),
      });
      if (res.ok) {
        const data = await res.json();
        const restored: EntryDTO = data.entry;
        setSplitResult(null);
        setSplitMode(false);
        await refreshMeta();
        if (restored.id !== entry.id) {
          router.replace(`/entries/${restored.id}`);
        } else {
          setEntry(restored);
        }
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleDelete = async () => {
    if (!entry) return;
    if (!window.confirm("确定要删除这篇日记吗？此操作无法撤销。")) return;
    const res = await fetch(`/api/entries/${entry.id}`, { method: "DELETE" });
    if (res.ok) {
      await refreshMeta();
      router.push("/timeline");
    }
  };

  if (loading) {
    return (
      <div className="journal-paper mx-auto h-[460px] max-w-[760px] animate-pulse rounded-2xl p-10" />
    );
  }

  if (notFound || !entry) {
    return (
      <div className="journal-paper mx-auto max-w-[600px] rounded-2xl p-12 text-center">
        <p className="font-journal text-lg">未找到这篇日记</p>
        <Link
          href="/timeline"
          className="mt-4 inline-block text-xs text-[var(--accent-amber)] hover:underline"
        >
          返回时间轴
        </Link>
      </div>
    );
  }

  if (splitMode) {
    return (
      <ManualSplitMode
        entry={entry}
        onCancel={() => setSplitMode(false)}
        onSplitComplete={async (created) => {
          setSplitMode(false);
          setSplitResult(created);
          if (created[0]) setEntry(created[0]);
          await refreshMeta();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="mx-auto flex max-w-[760px] flex-wrap items-center justify-between gap-2">
        <Link
          href="/timeline"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回时间轴</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSplitMode(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/50 hover:text-[var(--accent-amber)]"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>手动拆分</span>
          </button>

          {entry.canRestoreImport && (
            <button
              type="button"
              disabled={busyAction}
              onClick={handleRestoreImport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-plum)]/40 bg-[var(--accent-plum-soft)] px-2.5 py-1.5 text-xs text-[var(--accent-plum)] transition-colors hover:bg-[var(--accent-plum)]/25"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>还原为 Day One 原始单篇</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDelete}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[#C28274]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>删除</span>
          </button>
        </div>
      </div>

      {/* Split Success Confirmation Card */}
      {splitResult && splitResult.length >= 2 && (
        <div className="mx-auto max-w-[760px] rounded-2xl border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/50 p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent-amber)]">
              <CheckCircle2 className="h-4 w-4" />
              已拆分为 {splitResult.length} 篇独立日期日记（原始备份已保留，随时可还原）
            </span>
            {entry.canRestoreImport && (
              <button
                type="button"
                onClick={handleRestoreImport}
                className="text-[11px] text-[var(--text-secondary)] underline hover:text-[var(--text-primary)]"
              >
                撤销拆分，还原原始单篇
              </button>
            )}
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {splitResult.map((s) => (
              <Link
                key={s.id}
                href={`/entries/${s.id}`}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] p-3 transition-colors hover:border-[var(--accent-amber)]"
              >
                <div className="font-editorial text-sm text-[var(--text-primary)]">
                  {formatDiaryDateCN(s.logicalDate)}
                </div>
                <p className="mt-1 line-clamp-2 text-[var(--text-secondary)]">
                  {s.content}
                </p>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Gentle Multi-Day AI Flag Banner (PRD §3.2.3) */}
      {entry.multiDayFlag === "flagged" && (
        <div
          className="mx-auto max-w-[760px] rounded-2xl border p-4 sm:px-6"
          style={{
            borderColor: "rgba(157, 140, 161, 0.4)",
            backgroundColor: "var(--accent-plum-soft)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--accent-plum)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {entry.multiDayHint?.detector === "heuristic"
                    ? "预筛提示：本篇疑似记录了多日经历"
                    : "AI 提示：本篇疑似合并记录了多日经历"}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-primary)]/90">
                {entry.multiDayHint?.reason ||
                  "文中包含多日时间跨度线索，你可以按需手动拆分，或选择保留原貌。"}
              </p>
              {entry.multiDayHint?.timeClues &&
                entry.multiDayHint.timeClues.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                    <span className="text-[var(--text-muted)]">时间线索：</span>
                    {entry.multiDayHint.timeClues.map((c) => (
                      <span
                        key={c}
                        className="rounded-full bg-[var(--bg-paper)]/80 px-2 py-0.5 text-[var(--accent-amber)]"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSplitMode(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>去拆分</span>
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleDismissFlag}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/80 px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                无需拆分（忽略标记）
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Entry Editor */}
      <EntryEditor
        initialEntry={entry}
        logicalDate={entry.logicalDate}
        source={entry.source}
        onSaved={(updated) => {
          setEntry(updated);
          refreshMeta();
        }}
      />

      {/* Mentioned People Pills */}
      {entry.mentions && entry.mentions.length > 0 && (
        <section className="mx-auto max-w-[760px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 px-6 py-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Users className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            <span>这一夜提起的人</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {entry.mentions.map((m) => (
              <Link
                key={m.id}
                href={`/people/${m.personId}`}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs transition-colors hover:border-[var(--accent-amber)]"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: m.avatarColor || "var(--accent-amber)",
                  }}
                />
                <span className="text-[var(--text-primary)]">
                  {m.personName}
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  · {m.contextSnippet}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Cross-Time & Emotional Echoes */}
      <TimeEchoesSection currentEntry={entry} />
    </div>
  );
}
