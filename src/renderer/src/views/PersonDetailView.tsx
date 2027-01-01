import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Edit3,
  Pin,
} from "lucide-react";
import { formatDiaryDateCN } from "@shared/date-utils";
import {
  SENTIMENT_META,
  type CircleDTO,
  type PersonDTO,
  type PersonTimelineItemDTO,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

const RELATION_PRESETS = ["家人", "挚友", "伴侣", "同事", "宠物", "熟人"];

export function PersonDetailView({ personId }: { personId: string }) {
  const { navigate } = useDesktop();
  const [person, setPerson] = useState<PersonDTO | null>(null);
  const [timeline, setTimeline] = useState<PersonTimelineItemDTO[]>([]);
  const [linkedCircles, setLinkedCircles] = useState<CircleDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState(false);

  const [editName, setEditName] = useState("");
  const [editRelation, setEditRelation] = useState("");
  const [editAliases, setEditAliases] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savedMsg, setSavedMsg] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const [data, circles] = await Promise.all([
        window.dearday.people.getDetail(personId),
        window.dearday.circles.listForPerson(personId).catch(() => []),
      ]);
      setLinkedCircles(circles || []);
      if (data) {
        setPerson(data.person);
        setTimeline(data.timeline || []);
        setEditName(data.person.canonicalName);
        setEditRelation(data.person.relationshipTag || "");
        setEditAliases((data.person.aliases || []).join("，"));
        setEditNotes(data.person.notes || "");
      } else {
        setPerson(null);
      }
    } finally {
      setLoading(false);
    }
  }, [personId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const saveProfile = async () => {
    if (!person) return;
    const aliases = editAliases
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const updated = await window.dearday.people.update(person.id, {
      canonicalName: editName.trim() || person.canonicalName,
      relationshipTag: editRelation.trim() || null,
      aliases,
      notes: editNotes.trim() || null,
    });
    if (updated) {
      setPerson(updated);
      setEditing(false);
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 2500);
    }
  };

  if (loading) {
    return (
      <div className="journal-paper mx-auto h-64 max-w-[820px] animate-pulse rounded-2xl p-8" />
    );
  }

  if (!person) {
    return (
      <div className="journal-paper mx-auto max-w-[600px] rounded-2xl p-12 text-center">
        <p className="font-journal text-lg">未找到该人物档案</p>
        <button
          type="button"
          onClick={() => navigate({ view: "people" })}
          className="mt-4 inline-block text-xs text-[var(--accent-amber)] hover:underline"
        >
          返回人物羁绊
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[820px] space-y-7">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate({ view: "people" })}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回人物羁绊</span>
        </button>

        {savedMsg && (
          <span className="inline-flex items-center gap-1 text-xs text-[var(--accent-amber)]">
            <Check className="h-3.5 w-3.5" />
            档案已更新
          </span>
        )}
      </div>

      <section className="journal-paper rounded-2xl p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className="font-editorial flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-medium text-[#151311]"
              style={{ backgroundColor: person.avatarColor }}
            >
              {person.canonicalName.slice(0, 1)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-editorial text-2xl font-medium text-[var(--text-primary)]">
                  {person.canonicalName}
                </h1>
                {person.relationshipTag && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs"
                    style={{
                      backgroundColor: "var(--accent-amber-soft)",
                      color: "var(--accent-amber)",
                    }}
                  >
                    {person.relationshipTag}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                {person.firstMentionedDate
                  ? `初次记录于 ${person.firstMentionedDate
                      .replace(/-/, "年")
                      .replace(/-/, "月")}日 · `
                  : ""}
                共在{" "}
                <span className="font-medium text-[var(--accent-amber)]">
                  {person.mentionCount}
                </span>{" "}
                个夜晚被提起
              </p>

              {person.aliases.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[var(--text-muted)]">关联别名：</span>
                  {person.aliases.map((a) => (
                    <span
                      key={a}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]"
                    >
                      {a}
                    </span>
                  ))}
                </div>
              )}

              {person.notes && !editing && (
                <p className="journal-prose mt-3 text-sm text-[var(--text-secondary)]">
                  {person.notes}
                </p>
              )}

              {linkedCircles.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    <CircleDashed className="h-3 w-3 text-[var(--accent-amber)]" />
                    <span>和 TA 有关的圈圈：</span>
                  </span>
                  {linkedCircles.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        navigate({ view: "circle", circleId: c.id })
                      }
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/45 hover:text-[var(--accent-amber)]"
                    >
                      {c.title}
                      {c.status === "closed" ? "（已翻篇）" : ""}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const updated = await window.dearday.people.update(person.id, {
                  isPinned: !person.isPinned,
                });
                if (updated) setPerson(updated);
              }}
              className="rounded-xl border border-[var(--border-subtle)] p-2 text-xs hover:bg-[var(--bg-surface)]"
              style={{
                color: person.isPinned
                  ? "var(--accent-amber)"
                  : "var(--text-muted)",
              }}
              title={person.isPinned ? "取消置顶" : "置顶"}
            >
              <Pin className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setEditing(!editing)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{editing ? "收起编辑" : "编辑铭牌"}</span>
            </button>
          </div>
        </div>

        {editing && (
          <div className="mt-5 space-y-3 border-t border-[var(--border-hairline)] pt-5 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">
                  标准名字
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">
                  关系标签
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <input
                    type="text"
                    value={editRelation}
                    onChange={(e) => setEditRelation(e.target.value)}
                    placeholder="家人 / 挚友…"
                    className="w-28 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                  />
                  {RELATION_PRESETS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setEditRelation(tag)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-amber)]"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">
                别名列表（用逗号隔开，新日记提到任意别名都将自动归入 TA 名下）
              </label>
              <input
                type="text"
                value={editAliases}
                onChange={(e) => setEditAliases(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-primary)] outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">
                手写备注
              </label>
              <textarea
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="写一句关于 TA 的记忆备忘…"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] outline-none"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void saveProfile()}
                className="rounded-xl px-4 py-2 font-medium"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                保存铭牌修改
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-3 px-1">
          <h2 className="font-editorial text-base font-medium text-[var(--text-secondary)]">
            共同记忆时间轴
          </h2>
          <div className="h-px flex-1 bg-[var(--border-hairline)]" />
          <span className="text-xs text-[var(--text-muted)]">
            {timeline.length} 条记忆片段
          </span>
        </div>

        {timeline.length === 0 ? (
          <div className="journal-paper rounded-2xl p-10 text-center text-xs text-[var(--text-secondary)]">
            还没有串联到关于 {person.canonicalName} 的日记条目。
          </div>
        ) : (
          <div className="relative space-y-4 pl-5 before:absolute before:bottom-3 before:left-1.5 before:top-3 before:w-px before:bg-[var(--border-subtle)]">
            {timeline.map((item) => {
              const paragraphs = item.content
                .split(/\n{2,}/)
                .map((p) => p.trim())
                .filter(Boolean);
              const highlightIdx =
                item.paragraphIndex != null &&
                item.paragraphIndex >= 0 &&
                item.paragraphIndex < paragraphs.length
                  ? item.paragraphIndex
                  : Math.max(
                      0,
                      paragraphs.findIndex((p) =>
                        p.includes(item.rawMentionName)
                      )
                    );
              const isExpanded = Boolean(expandedIds[item.mentionId]);
              const sentimentInfo =
                SENTIMENT_META[item.sentiment] || SENTIMENT_META.calm;

              return (
                <article
                  key={item.mentionId}
                  className="journal-paper relative rounded-2xl p-5 sm:p-6"
                >
                  <span
                    className="absolute -left-[22px] top-7 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-canvas)]"
                    style={{ backgroundColor: person.avatarColor }}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-editorial text-base text-[var(--text-primary)]">
                        {formatDiaryDateCN(item.logicalDate, {
                          includeNightSuffix: true,
                        })}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px]"
                        style={{
                          backgroundColor: `${sentimentInfo.color}20`,
                          color: sentimentInfo.color,
                        }}
                      >
                        {sentimentInfo.label}
                      </span>
                      {item.rawMentionName !== person.canonicalName && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          文中称呼：{item.rawMentionName}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        navigate({ view: "entry", entryId: item.entryId })
                      }
                      className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-amber)]"
                    >
                      <span>打开当晚</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="mt-2 text-xs text-[var(--accent-amber)]">
                    “{item.contextSnippet}”
                  </p>

                  <div className="mt-3 space-y-3">
                    {isExpanded ? (
                      paragraphs.map((para, pIdx) => (
                        <p
                          key={pIdx}
                          className="journal-prose rounded-xl px-3.5 py-2.5 text-[15px]"
                          style={
                            pIdx === highlightIdx
                              ? {
                                  backgroundColor: "var(--accent-amber-soft)",
                                  borderLeft: "2.5px solid var(--accent-amber)",
                                }
                              : undefined
                          }
                        >
                          {para}
                        </p>
                      ))
                    ) : (
                      <p
                        className="journal-prose rounded-xl px-3.5 py-2.5 text-[15px]"
                        style={{
                          backgroundColor: "var(--accent-amber-soft)",
                          borderLeft: "2.5px solid var(--accent-amber)",
                        }}
                      >
                        {paragraphs[highlightIdx] || item.content}
                      </p>
                    )}
                  </div>

                  {paragraphs.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [item.mentionId]: !isExpanded,
                        }))
                      }
                      className="mt-3 inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          <span>收起其余段落</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          <span>展开整晚日记（共 {paragraphs.length} 段）</span>
                        </>
                      )}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
