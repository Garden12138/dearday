"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Eye,
  EyeOff,
  GitMerge,
  Pin,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type { PersonDTO } from "@/lib/types";

export default function PeoplePage() {
  const [people, setPeople] = useState<PersonDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [showHidden, setShowHidden] = useState(false);
  const [search, setSearch] = useState("");

  // Alias merge workbench state
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [primaryId, setPrimaryId] = useState<string>("");
  const [merging, setMerging] = useState(false);

  // Add person inline form
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newRelation, setNewRelation] = useState("");
  const [newAliases, setNewAliases] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const loadPeople = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/people?includeHidden=${showHidden ? "1" : "0"}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setPeople(data.items || []);
      }
    } finally {
      setLoading(false);
    }
  }, [showHidden]);

  useEffect(() => {
    loadPeople();
  }, [loadPeople]);

  const showNote = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return people;
    return people.filter(
      (p) =>
        p.canonicalName.toLowerCase().includes(q) ||
        (p.relationshipTag || "").toLowerCase().includes(q) ||
        p.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [people, search]);

  const toggleSelectForMerge = (id: string) => {
    setSelectedIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      if (!exists && !primaryId) setPrimaryId(id);
      if (exists && primaryId === id) setPrimaryId(next[0] || "");
      return next;
    });
  };

  const handleConfirmMerge = async () => {
    if (selectedIds.length < 2 || !primaryId) return;
    const sources = selectedIds.filter((id) => id !== primaryId);
    setMerging(true);
    try {
      const res = await fetch("/api/people/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetPersonId: primaryId,
          sourcePersonIds: sources,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setMergeMode(false);
        setSelectedIds([]);
        setPrimaryId("");
        await loadPeople();
        showNote(
          `已合并为「${data.person.canonicalName}」，历史提及与后续别名自动归并`
        );
      }
    } finally {
      setMerging(false);
    }
  };

  const togglePin = async (p: PersonDTO, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await fetch(`/api/people/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPinned: !p.isPinned }),
    });
    loadPeople();
  };

  const toggleHide = async (p: PersonDTO, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await fetch(`/api/people/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isHidden: !p.isHidden }),
    });
    loadPeople();
    showNote(p.isHidden ? `已恢复展示「${p.canonicalName}」` : `已隐藏「${p.canonicalName}」`);
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const aliases = newAliases
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch("/api/people", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        canonicalName: newName.trim(),
        relationshipTag: newRelation.trim() || null,
        aliases,
      }),
    });
    if (res.ok) {
      setNewName("");
      setNewRelation("");
      setNewAliases("");
      setShowAdd(false);
      await loadPeople();
      showNote("已添加到人物羁绊名册");
    }
  };

  return (
    <div className="mx-auto max-w-[920px] space-y-7">
      {/* Header */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
              人物羁绊
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              记录生命中陪伴过你的家人、挚友与小动物 · 支持一键合并别名（如“我妈 / 老妈”→“妈妈”）与隐藏无关路人
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {toast && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-amber-soft)] px-3 py-1 text-xs text-[var(--accent-amber)]">
                <Check className="h-3.5 w-3.5" />
                {toast}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setMergeMode(!mergeMode);
                setSelectedIds([]);
                setPrimaryId("");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs transition-all"
              style={{
                borderColor: mergeMode
                  ? "var(--accent-amber)"
                  : "var(--border-subtle)",
                backgroundColor: mergeMode
                  ? "var(--accent-amber-soft)"
                  : "var(--bg-paper)",
                color: mergeMode
                  ? "var(--accent-amber)"
                  : "var(--text-secondary)",
              }}
            >
              <GitMerge className="h-3.5 w-3.5" />
              <span>{mergeMode ? "退出合并工作台" : "别名合并工作台"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAdd(!showAdd)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>添加人物</span>
            </button>
          </div>
        </div>

        {/* Search & Hidden toggle */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="按名字、别名或关系筛选…"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] py-2 pl-10 pr-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]/60"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowHidden(!showHidden)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {showHidden ? (
              <Eye className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            <span>{showHidden ? "正在显示已隐藏路人" : "查看已隐藏项"}</span>
          </button>
        </div>
      </header>

      {/* Inline Add Form */}
      {showAdd && (
        <form
          onSubmit={handleAddPerson}
          className="journal-paper flex flex-wrap items-end gap-3 rounded-2xl p-5"
        >
          <div className="min-w-[140px] flex-1 space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">
              标准称呼
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="如：妈妈、阿杰、团子"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
            />
          </div>
          <div className="min-w-[120px] space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">
              关系标签
            </label>
            <input
              type="text"
              value={newRelation}
              onChange={(e) => setNewRelation(e.target.value)}
              placeholder="家人 / 挚友 / 宠物"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
            />
          </div>
          <div className="min-w-[180px] flex-1 space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">
              常用别名（用逗号隔开）
            </label>
            <input
              type="text"
              value={newAliases}
              onChange={(e) => setNewAliases(e.target.value)}
              placeholder="如：老妈, 我妈, 母上"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-xl px-4 py-2 text-xs font-medium"
              style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
            >
              保存
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-xl border border-[var(--border-subtle)] p-2 text-[var(--text-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </form>
      )}

      {/* Alias Merge Floating Bar */}
      {mergeMode && (
        <div
          className="rounded-2xl border p-4"
          style={{
            borderColor: "rgba(212, 163, 115, 0.45)",
            backgroundColor: "var(--accent-amber-soft)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 text-xs">
              <div className="font-medium text-[var(--accent-amber)]">
                别名合并工作台 · 请勾选要归并为同一人的卡片（已选 {selectedIds.length} 位）
              </div>
              {selectedIds.length >= 2 && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[var(--text-primary)]">
                  <span>保留为主名字：</span>
                  {selectedIds.map((id) => {
                    const p = people.find((x) => x.id === id);
                    if (!p) return null;
                    const isPrimary = primaryId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPrimaryId(id)}
                        className="rounded-full border px-2.5 py-0.5 text-xs transition-all"
                        style={{
                          borderColor: isPrimary
                            ? "var(--accent-amber)"
                            : "var(--border-subtle)",
                          backgroundColor: isPrimary
                            ? "var(--accent-amber)"
                            : "var(--bg-paper)",
                          color: isPrimary ? "#151311" : "var(--text-primary)",
                        }}
                      >
                        {p.canonicalName}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={selectedIds.length < 2 || !primaryId || merging}
              onClick={handleConfirmMerge}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-40"
              style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
            >
              <GitMerge className="h-3.5 w-3.5" />
              <span>{merging ? "正在归并…" : "合并为同一人"}</span>
            </button>
          </div>
        </div>
      )}

      {/* People Wall */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="journal-paper h-36 animate-pulse rounded-2xl p-5"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="journal-paper rounded-2xl px-8 py-14 text-center">
          <Users className="mx-auto h-8 w-8 text-[var(--accent-amber)]/75" />
          <p className="font-journal mt-3 text-base text-[var(--text-primary)]">
            还没有人物出现在记忆名册里
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            导入历史日记后，在「导入与设置 → AI 索引队列」运行一次批量人物提取，或在写语音日记时自动沉淀。
          </p>
          <Link
            href="/settings?tab=ai"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>前往设置运行 AI 人物提取</span>
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((person) => {
            const selected = selectedIds.includes(person.id);
            const cardInner = (
              <div
                className="journal-paper group relative flex h-full flex-col justify-between rounded-2xl p-5 transition-all hover:-translate-y-0.5"
                style={{
                  borderColor: selected
                    ? "var(--accent-amber)"
                    : undefined,
                  opacity: person.isHidden ? 0.55 : 1,
                }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div
                        className="font-editorial flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-medium text-[#151311]"
                        style={{ backgroundColor: person.avatarColor }}
                      >
                        {person.canonicalName.slice(0, 1)}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-editorial text-base font-medium text-[var(--text-primary)]">
                            {person.canonicalName}
                          </span>
                          {person.relationshipTag && (
                            <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                              {person.relationshipTag}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          共在{" "}
                          <span className="font-medium text-[var(--accent-amber)]">
                            {person.mentionCount}
                          </span>{" "}
                          个夜晚被提起
                        </div>
                      </div>
                    </div>

                    {mergeMode ? (
                      <div
                        className="flex h-5 w-5 items-center justify-center rounded-md border"
                        style={{
                          borderColor: selected
                            ? "var(--accent-amber)"
                            : "var(--border-subtle)",
                          backgroundColor: selected
                            ? "var(--accent-amber)"
                            : "transparent",
                          color: "#151311",
                        }}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 opacity-70 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => togglePin(person, e)}
                          title={person.isPinned ? "取消置顶" : "置顶挚友/家人"}
                          className="rounded-lg p-1.5 hover:bg-[var(--bg-surface)]"
                          style={{
                            color: person.isPinned
                              ? "var(--accent-amber)"
                              : "var(--text-muted)",
                          }}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => toggleHide(person, e)}
                          title={person.isHidden ? "恢复展示" : "隐藏无关路人"}
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                        >
                          {person.isHidden ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {person.aliases.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1">
                      {person.aliases.map((a) => (
                        <span
                          key={a}
                          className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 px-2 py-0.5 text-[11px] text-[var(--text-muted)]"
                        >
                          {a}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-[11px] text-[var(--text-muted)]">
                  <span>
                    {person.firstMentionedDate
                      ? `初见于 ${person.firstMentionedDate}`
                      : "尚无日记提及"}
                  </span>
                  {!mergeMode && (
                    <span className="text-[var(--text-secondary)] group-hover:text-[var(--accent-amber)]">
                      记忆脉络 →
                    </span>
                  )}
                </div>
              </div>
            );

            return mergeMode ? (
              <button
                key={person.id}
                type="button"
                onClick={() => toggleSelectForMerge(person.id)}
                className="text-left"
              >
                {cardInner}
              </button>
            ) : (
              <Link key={person.id} href={`/people/${person.id}`}>
                {cardInner}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
