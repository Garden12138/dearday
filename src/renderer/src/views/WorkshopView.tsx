import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  CircleDashed,
  Feather,
  FileArchive,
  Scissors,
  Sparkles,
} from "lucide-react";
import type {
  BackupStorageInfo,
  BatchQueueStatus,
  StyleProfileState,
} from "@shared/types";
import { BatchAiPanel } from "../components/BatchAiPanel";
import { CircleScanPanel } from "../components/CircleScanPanel";
import { DayOneImportPanel } from "../components/DayOneImportPanel";
import { MultiDayScanPanel } from "../components/MultiDayScanPanel";
import { StyleProfilePanel } from "../components/StyleProfilePanel";
import { useDesktop, type WorkshopPanel } from "../context/DesktopContext";

function formatShortDate(ts: number | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function WorkshopView({
  initialPanel,
}: {
  initialPanel?: WorkshopPanel;
}) {
  const { settings, flaggedCount, dataRevision, navigate } = useDesktop();
  const [activePanel, setActivePanel] = useState<WorkshopPanel | null>(
    initialPanel ?? null
  );
  const [storageInfo, setStorageInfo] = useState<BackupStorageInfo | null>(null);
  const [styleState, setStyleState] = useState<StyleProfileState | null>(null);
  const [batchStatus, setBatchStatus] = useState<BatchQueueStatus | null>(null);
  const [circleSuggestionCount, setCircleSuggestionCount] = useState(0);

  useEffect(() => {
    setActivePanel(initialPanel ?? null);
  }, [initialPanel]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      window.dearday.backup.getInfo().catch(() => null),
      window.dearday.styleProfile.get().catch(() => null),
      window.dearday.batch.getStatus().catch(() => null),
      window.dearday.circles.listSuggestions().catch(() => []),
    ]).then(([info, style, batch, cSugs]) => {
      if (cancelled) return;
      if (info) setStorageInfo(info);
      if (style) setStyleState(style);
      if (batch) setBatchStatus(batch);
      if (cSugs) setCircleSuggestionCount(cSugs.length);
    });
    return () => {
      cancelled = true;
    };
  }, [dataRevision, activePanel]);

  const hasAiConfigured = Boolean(settings?.ai.hasAnyConfiguredProvider);

  const cards: Array<{
    id: WorkshopPanel;
    title: string;
    desc: string;
    statusText: string;
    icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
    accent: "amber" | "plum";
    needsAi: boolean;
    cta: string;
  }> = [
    {
      id: "import",
      title: "导入旧日记",
      desc: "从 Day One 搬入过往日记",
      statusText:
        storageInfo && storageInfo.dayOneImportedCount > 0
          ? `已导入 ${storageInfo.dayOneImportedCount} 篇${
              storageInfo.lastDayOneImportAt
                ? ` · 上次 ${formatShortDate(storageInfo.lastDayOneImportAt)}`
                : ""
            }`
          : "尚未导入过旧日记",
      icon: FileArchive,
      accent: "amber",
      needsAi: false,
      cta: "导入日记",
    },
    {
      id: "multiday",
      title: "整理多天合写",
      desc: "找出把几天写在一起的日记",
      statusText:
        flaggedCount > 0
          ? `还有 ${flaggedCount} 篇待你决定`
          : "目前没有待整理的合写日记",
      icon: Scissors,
      accent: "plum",
      needsAi: false,
      cta: flaggedCount > 0 ? "去处理" : "开始筛选",
    },
    {
      id: "style",
      title: "我的写作风格",
      desc: "让 AI 学会你平时说话的语气",
      statusText:
        styleState && styleState.anchorEntries.length > 0
          ? `已挑选 ${styleState.anchorEntries.length} 篇代表作${
              styleState.styleGuide ? " · 已生成文风" : ""
            }`
          : "还没挑选参考日记",
      icon: Feather,
      accent: "amber",
      needsAi: true,
      cta: styleState?.styleGuide ? "查看与微调" : "去学习文风",
    },
    {
      id: "memory",
      title: "整理过往记忆",
      desc: "识别人物与心情，开启回响",
      statusText: batchStatus
        ? `已整理 ${batchStatus.completed} / ${batchStatus.total} 篇`
        : "加载中…",
      icon: Sparkles,
      accent: "amber",
      needsAi: true,
      cta:
        batchStatus && batchStatus.pending > 0 ? "开始整理" : "查看进度",
    },
    {
      id: "circles",
      title: "翻找值得画圈的事",
      desc: "悄悄从旧日记里找出受委屈或还在扯皮的事",
      statusText:
        circleSuggestionCount > 0
          ? `还有 ${circleSuggestionCount} 篇待你决定`
          : "不影响日常写日记，随时来翻找",
      icon: CircleDashed,
      accent: "plum",
      needsAi: false,
      cta: circleSuggestionCount > 0 ? "去看看" : "开始翻找",
    },
  ];

  const handleOpenCard = (card: (typeof cards)[number]) => {
    if (card.needsAi && !hasAiConfigured) {
      navigate({ view: "settings", tab: "ai" });
      return;
    }
    setActivePanel(card.id);
    navigate({ view: "workshop", panel: card.id });
  };

  const activeTitle =
    cards.find((c) => c.id === activePanel)?.title || "日记工坊";

  return (
    <div className="mx-auto max-w-[820px] space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          {activePanel ? (
            <button
              type="button"
              onClick={() => {
                setActivePanel(null);
                navigate({ view: "workshop" });
              }}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-amber)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回日记工坊</span>
            </button>
          ) : null}
          <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
            {activePanel ? activeTitle : "日记工坊"}
          </h1>
        </div>
      </header>

      <AnimatePresence mode="wait">
        {!activePanel ? (
          <motion.div
            key="overview"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="grid gap-4 sm:grid-cols-2"
          >
            {cards.map((card) => {
              const Icon = card.icon;
              const blockedByAi = card.needsAi && !hasAiConfigured;
              const accentColor =
                card.accent === "plum"
                  ? "var(--accent-plum)"
                  : "var(--accent-amber)";
              const accentSoft =
                card.accent === "plum"
                  ? "var(--accent-plum-soft)"
                  : "var(--accent-amber-soft)";

              return (
                <div
                  key={card.id}
                  onClick={() => handleOpenCard(card)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleOpenCard(card);
                    }
                  }}
                  className="journal-paper group flex cursor-pointer flex-col justify-between gap-5 rounded-2xl p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent-amber)]/45"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div
                        className="flex h-10 w-10 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: accentSoft,
                          color: accentColor,
                        }}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {card.statusText}
                      </span>
                    </div>

                    <div>
                      <h2 className="font-editorial text-lg font-medium text-[var(--text-primary)]">
                        {card.title}
                      </h2>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {card.desc}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-end">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-opacity group-hover:opacity-90"
                      style={{
                        backgroundColor: blockedByAi
                          ? "var(--accent-amber-soft)"
                          : accentSoft,
                        color: blockedByAi ? "var(--accent-amber)" : accentColor,
                      }}
                    >
                      <span>
                        {blockedByAi ? "先连接 AI 模型" : card.cta}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </motion.div>
        ) : (
          <motion.div
            key={activePanel}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="space-y-5"
          >
            {activePanel === "import" && <DayOneImportPanel />}
            {activePanel === "multiday" && <MultiDayScanPanel />}
            {activePanel === "style" && <StyleProfilePanel />}
            {activePanel === "memory" && <BatchAiPanel />}
            {activePanel === "circles" && <CircleScanPanel />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
