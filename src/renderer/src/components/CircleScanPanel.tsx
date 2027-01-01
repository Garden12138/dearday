import React, { useEffect, useState } from "react";
import { CircleDashed, Loader2, Search, X } from "lucide-react";
import type { CircleScanCandidateDTO } from "@shared/types";
import { useDesktop } from "../context/DesktopContext";
import { AddToCircleModal } from "./AddToCircleModal";

export function CircleScanPanel() {
  const { navigate } = useDesktop();
  const [candidates, setCandidates] = useState<CircleScanCandidateDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [summaryNote, setSummaryNote] = useState<string | null>(null);
  const [activeCandidate, setActiveCandidate] =
    useState<CircleScanCandidateDTO | null>(null);

  const loadSuggestions = async () => {
    setLoading(true);
    try {
      const list = await window.dearday.circles.listSuggestions();
      setCandidates(list || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSuggestions();
  }, []);

  const handleScan = async (scope: "recent30" | "all") => {
    setScanning(true);
    setSummaryNote(null);
    try {
      const res = await window.dearday.circles.scanEntries({ scope });
      setCandidates(res.candidates || []);
      setSummaryNote(
        `已翻阅 ${res.scannedCount} 篇日记，找到 ${res.candidates.length} 篇可能值得画圈的事`
      );
    } catch (e) {
      setSummaryNote(e instanceof Error ? e.message : "翻找失败");
    } finally {
      setScanning(false);
    }
  };

  const handleDismiss = async (entryId: string) => {
    await window.dearday.circles.dismissSuggestion(entryId);
    setCandidates((prev) => prev.filter((c) => c.entryId !== entryId));
  };

  return (
    <div className="space-y-5">
      <div className="journal-paper space-y-4 rounded-2xl p-6">
        <div className="space-y-1">
          <h2 className="font-editorial text-lg text-[var(--text-primary)]">
            翻找值得画圈的事
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            悄悄帮你翻阅旧日记，挑出受委屈、被冒犯或还在扯皮的事。绝不改动或拦截你的任何日记，由你决定「画个圈圈」还是「算了」。
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScan("recent30")}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            {scanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            <span>翻找最近 30 天</span>
          </button>

          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScan("all")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-amber)]/45 disabled:opacity-55"
          >
            <span>翻找全部未扫描日记</span>
          </button>
        </div>

        {summaryNote && (
          <p className="text-xs text-[var(--accent-amber)]">{summaryNote}</p>
        )}
      </div>

      {loading ? (
        <div className="journal-paper h-32 animate-pulse rounded-2xl" />
      ) : candidates.length === 0 ? (
        <div className="journal-paper rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
          目前没有待你决定的推荐日记
        </div>
      ) : (
        <div className="space-y-3">
          {candidates.map((cand) => (
            <div
              key={cand.entryId}
              className="journal-paper space-y-3 rounded-2xl p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-editorial text-sm text-[var(--accent-amber)]">
                      {cand.logicalDate}
                    </span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {cand.hint.suggestedTitle}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10.5px]"
                      style={{
                        backgroundColor: "var(--accent-plum-soft)",
                        color: "var(--accent-plum)",
                      }}
                    >
                      {cand.hint.suggestedTag}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {cand.hint.reason}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveCandidate(cand)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-amber)]"
                  >
                    <CircleDashed className="h-3.5 w-3.5" />
                    <span>画个圈圈</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDismiss(cand.entryId)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>算了</span>
                  </button>
                </div>
              </div>

              <p className="journal-prose text-sm text-[var(--text-secondary)]">
                {cand.hint.excerpt || cand.snippet}
              </p>
            </div>
          ))}
        </div>
      )}

      {activeCandidate && (
        <AddToCircleModal
          open={Boolean(activeCandidate)}
          entryId={activeCandidate.entryId}
          happenedDate={activeCandidate.logicalDate}
          initialExcerpt={activeCandidate.hint.excerpt || activeCandidate.snippet}
          initialTitle={activeCandidate.hint.suggestedTitle}
          initialTag={activeCandidate.hint.suggestedTag}
          initialMatchedCircleId={activeCandidate.hint.matchedCircleId}
          entryAttachments={activeCandidate.attachments}
          onClose={() => setActiveCandidate(null)}
          onDone={(detail) => {
            setCandidates((prev) =>
              prev.filter((c) => c.entryId !== activeCandidate.entryId)
            );
            setActiveCandidate(null);
            navigate({ view: "circle", circleId: detail.circle.id });
          }}
        />
      )}
    </div>
  );
}
