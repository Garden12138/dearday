import React, { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed, Plus } from "lucide-react";
import type { CircleDTO, CircleStatus } from "@shared/types";
import { AddToCircleModal } from "../components/AddToCircleModal";
import { useDesktop } from "../context/DesktopContext";

export function CirclesView() {
  const { navigate, dataRevision } = useDesktop();
  const [circles, setCircles] = useState<CircleDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<CircleStatus>("active");
  const [createOpen, setCreateOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const list = await window.dearday.circles.list("all");
      setCircles(list || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [dataRevision]);

  const activeList = circles.filter((c) => c.status === "active");
  const closedList = circles.filter((c) => c.status === "closed");
  const shown = tab === "active" ? activeList : closedList;
  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div className="mx-auto max-w-[860px] space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
            画个圈圈
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            记起来、串联起来、慢慢看清，哪天想通了就让它翻篇
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
          style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>画一个新圈圈</span>
        </button>
      </header>

      <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-3 text-xs">
        <button
          type="button"
          onClick={() => setTab("active")}
          className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-colors"
          style={{
            backgroundColor:
              tab === "active" ? "var(--accent-amber-soft)" : "transparent",
            color:
              tab === "active"
                ? "var(--accent-amber)"
                : "var(--text-secondary)",
          }}
        >
          <CircleDashed className="h-3.5 w-3.5" />
          <span>记着呢 ({activeList.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("closed")}
          className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-colors"
          style={{
            backgroundColor:
              tab === "closed" ? "var(--accent-amber-soft)" : "transparent",
            color:
              tab === "closed"
                ? "var(--accent-amber)"
                : "var(--text-secondary)",
          }}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>翻篇了 ({closedList.length})</span>
        </button>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="journal-paper h-40 animate-pulse rounded-2xl"
            />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="journal-paper rounded-2xl px-8 py-16 text-center">
          <CircleDashed className="mx-auto h-7 w-7 text-[var(--accent-amber)]/70" />
          <p className="font-journal mt-3 text-base text-[var(--text-primary)]">
            {tab === "active"
              ? "目前没有记着的小疙瘩，挺好的"
              : "还没有翻篇的圈圈"}
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            {tab === "active"
              ? "遇到在意或糟心的事，随时在日记里选中一段点「画个圈圈」，或者去「日记工坊」翻找旧日记"
              : "事情解决或气消了以后，点一下「翻篇了」就能留在这里"}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {shown.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => navigate({ view: "circle", circleId: c.id })}
              className="journal-paper group flex flex-col justify-between gap-3 rounded-2xl p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent-amber)]/45"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-editorial text-lg text-[var(--text-primary)] group-hover:text-[var(--accent-amber)]">
                    {c.title}
                  </h2>
                  {c.tag && (
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px]"
                      style={{
                        backgroundColor: "var(--accent-plum-soft)",
                        color: "var(--accent-plum)",
                      }}
                    >
                      {c.tag}
                    </span>
                  )}
                </div>

                <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {c.status === "closed" && c.closedNote
                    ? `收尾：${c.closedNote}`
                    : c.latestExcerpt || "等待记下第一条经过…"}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11px] text-[var(--text-muted)]">
                <span>
                  {c.spanDays > 0 ? `跨了 ${c.spanDays} 天 · ` : ""}
                  {c.itemCount} 条经过
                  {c.imageCount > 0 ? ` · ${c.imageCount} 张图` : ""}
                </span>

                {c.people.length > 0 && (
                  <div className="flex -space-x-1.5">
                    {c.people.slice(0, 4).map((p) => (
                      <span
                        key={p.id}
                        title={p.canonicalName}
                        className="flex h-5 w-5 items-center justify-center rounded-full border border-[var(--bg-paper)] text-[10px] font-medium text-[#151311]"
                        style={{ backgroundColor: p.avatarColor }}
                      >
                        {p.canonicalName.slice(0, 1)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      <AddToCircleModal
        open={createOpen}
        happenedDate={todayStr}
        initialExcerpt=""
        onClose={() => setCreateOpen(false)}
        onDone={(detail) => {
          void load();
          navigate({ view: "circle", circleId: detail.circle.id });
        }}
      />
    </div>
  );
}
