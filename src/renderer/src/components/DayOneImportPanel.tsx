import React, { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  FileArchive,
  FileJson,
  FolderOpen,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  DayOneCutoffMode,
  DayOneImportResult,
  ScanMultiDayResult,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

export function DayOneImportPanel({
  onGoToAiTab,
}: {
  onGoToAiTab?: () => void;
} = {}) {
  const { settings, navigate, refreshMeta } = useDesktop();
  const [dragging, setDragging] = useState(false);
  const [cutoffMode, setCutoffMode] =
    useState<DayOneCutoffMode>("smart_cutoff");
  const [importing, setImporting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanAll, setScanAll] = useState(false);
  const [importSummary, setImportSummary] = useState<DayOneImportResult | null>(
    null
  );
  const [scanSummary, setScanSummary] = useState<ScanMultiDayResult | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const handleNativePick = async () => {
    setImporting(true);
    setError(null);
    setScanSummary(null);
    try {
      const res = await window.dearday.importDayOne.pickAndImport(cutoffMode);
      if (!res.canceled && res.result) {
        setImportSummary(res.result);
        await refreshMeta();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
    }
  };

  const handleDropFile = async (file: File) => {
    setImporting(true);
    setError(null);
    setScanSummary(null);
    try {
      const diskPath = window.dearday.getPathForFile(file);
      if (!diskPath) {
        throw new Error("无法读取拖入文件的本地路径，请点击上方使用原生文件选择面板。");
      }
      const result = await window.dearday.importDayOne.importFromFilePath(
        diskPath,
        cutoffMode
      );
      setImportSummary(result);
      await refreshMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
    }
  };

  const runImportSampleFixture = async () => {
    setImporting(true);
    setError(null);
    setScanSummary(null);
    try {
      const result =
        await window.dearday.importDayOne.importSampleFixture(cutoffMode);
      setImportSummary(result);
      await refreshMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "载入测试样本失败");
    } finally {
      setImporting(false);
    }
  };

  const runMultiDayScan = async (allowHeuristicFallback: boolean) => {
    setScanning(true);
    setError(null);
    try {
      const result = await window.dearday.importDayOne.scanMultiDay({
        scanAll,
        allowHeuristicFallback,
      });
      setScanSummary(result);
      await refreshMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "识别扫描失败");
    } finally {
      setScanning(false);
    }
  };

  const hasApiKey = Boolean(settings?.geminiApiKeyConfigured);

  return (
    <section className="journal-paper space-y-6 rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FileArchive className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base font-medium">
              Day One 原生直读无损导入与「多日合一」筛选
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            通过 macOS 原生文件选择或直接拖拽高速读取本地文件，遵循「先 100% 原样完整入库 → AI 仅识别打标、绝不篡改原文 → 你自己主动手动拆分」机制。
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
          原文零篡改保障
        </span>
      </div>

      {/* Step 1: Native Picker & Drag-and-Drop */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">
            第一步：选择或拖入 Day One 导出的{" "}
            <code className="font-mono">Journal.json</code> 或{" "}
            <code className="font-mono">.zip</code>
          </span>
          <select
            value={cutoffMode}
            onChange={(e) => setCutoffMode(e.target.value as DayOneCutoffMode)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none"
          >
            <option value="smart_cutoff">智能深夜切日（凌晨前空缺归昨夜）</option>
            <option value="always_cutoff">全部启用凌晨切日线</option>
            <option value="calendar_day">严格保持 Day One 原日历日</option>
          </select>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleDropFile(file);
          }}
          onClick={() => void handleNativePick()}
          className="cursor-pointer rounded-2xl border border-dashed p-7 text-center transition-all"
          style={{
            borderColor: dragging
              ? "var(--accent-amber)"
              : "var(--border-subtle)",
            backgroundColor: dragging
              ? "var(--accent-amber-soft)"
              : "var(--bg-surface)",
          }}
        >
          {importing ? (
            <div className="flex flex-col items-center gap-2 text-xs text-[var(--accent-amber)]">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span>主进程正在高速直读并 100% 无损写入本地数据库…</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <FolderOpen className="h-6 w-6 text-[var(--accent-amber)]/85" />
              <div className="text-sm text-[var(--text-primary)]">
                点击唤起 macOS 原生文件选择面板，或直接拖入 .json / .zip
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                直接读取本地磁盘无体积与超时限制，自动清理 Day One 反斜杠转义并永久保留 raw_imports 备份
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/50 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
            <FileJson className="h-4 w-4 text-[var(--accent-amber)]" />
            <span>
              想先演练体验？一键载入内置样本{" "}
              <code className="font-mono text-[var(--text-primary)]">
                fixtures/sample-dayone.json
              </code>
              （含 7 篇单日与 3 篇多日合一日记）
            </span>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={() => void runImportSampleFixture()}
            className="shrink-0 rounded-lg border border-[var(--accent-amber)]/40 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-amber)] transition-colors hover:bg-[var(--accent-amber)] hover:text-[#151311] disabled:opacity-55"
          >
            载入测试样本
          </button>
        </div>
      </div>

      {importSummary && (
        <div className="rounded-xl border border-[var(--accent-amber)]/30 bg-[var(--accent-amber-soft)]/60 p-4 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--accent-amber)]">
            <CheckCircle2 className="h-4 w-4" />
            <span>无损入库完成</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[var(--text-primary)] sm:grid-cols-4">
            <div>文件总篇数：{importSummary.totalInFile}</div>
            <div>本次新入库：{importSummary.importedCount} 篇</div>
            <div>已跳过重复：{importSummary.skippedDuplicates} 篇</div>
            <div>存在前序空缺：{importSummary.calendarGapCount} 篇</div>
          </div>
          <div className="mt-2 truncate font-mono text-[11px] text-[var(--text-secondary)]">
            原始备份已存档：{importSummary.backupFilePath}
          </div>
        </div>
      )}

      {/* Step 2: AI Multi-Day Detection Scan */}
      <div className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-[var(--text-primary)]">
              第二步：扫描筛选「疑似多日合一」日记（仅打标提示，绝不自动切分）
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              结合前 7 天日历空缺图谱与正文时间跨度线索，调用 Gemini 2.5 Flash 精准筛选。
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={scanAll}
              onChange={(e) => setScanAll(e.target.checked)}
              className="accent-[#D4A373]"
            />
            全量深度扫描（跳过关键词预筛）
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={scanning || !hasApiKey}
            onClick={() => void runMultiDayScan(false)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-opacity disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-plum)", color: "#151311" }}
          >
            {scanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>用 Gemini Flash 识别多日合一</span>
          </button>

          {!hasApiKey && (
            <>
              <button
                type="button"
                disabled={scanning}
                onClick={() => void runMultiDayScan(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-plum)]/40 bg-[var(--accent-plum-soft)] px-4 py-2 text-xs text-[var(--accent-plum)] transition-colors hover:bg-[var(--accent-plum)]/25 disabled:opacity-55"
              >
                {scanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>未配 Key？用本地规则预筛演练</span>
              </button>
              {onGoToAiTab && (
                <button
                  type="button"
                  onClick={onGoToAiTab}
                  className="text-xs text-[var(--accent-amber)] hover:underline"
                >
                  去「AI 与文风」填 Key →
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => navigate({ view: "timeline", flaggedOnly: true })}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span>查看待整理列表</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-4 py-3 text-xs text-[#C28274]">
          {error}
        </div>
      )}

      {scanSummary && (
        <div className="space-y-3 rounded-xl border border-[var(--accent-plum)]/30 bg-[var(--accent-plum-soft)]/60 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[var(--accent-plum)]">
              ✦ 扫描完成（
              {scanSummary.detector === "gemini"
                ? "Gemini 2.5 Flash"
                : "本地规则预筛"}
              ）：检查 {scanSummary.scannedCount} 篇候选，发现{" "}
              {scanSummary.flaggedCount} 篇疑似多日合一
            </span>
            {scanSummary.flaggedCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  navigate({ view: "timeline", flaggedOnly: true })
                }
                className="inline-flex items-center gap-1 font-medium text-[var(--accent-amber)] hover:underline"
              >
                前往时间轴逐篇手动拆分 →
              </button>
            )}
          </div>

          {scanSummary.flaggedEntries.length > 0 && (
            <div className="space-y-2 pt-1">
              {scanSummary.flaggedEntries.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate({ view: "entry", entryId: item.id })}
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-paper)]/80 px-3 py-2 text-left transition-colors hover:border-[var(--accent-plum)]"
                >
                  <div>
                    <span className="font-mono text-[var(--text-primary)]">
                      {item.logicalDate}
                    </span>
                    <span className="mx-2 text-[var(--text-muted)]">·</span>
                    <span className="text-[var(--text-secondary)]">
                      {item.hint.reason}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--accent-amber)]">
                    打开去拆分 →
                  </span>
                </button>
              ))}
            </div>
          )}

          {scanSummary.errors.length > 0 && (
            <div className="text-[11px] text-[#C28274]">
              部分条目识别出现异常：{scanSummary.errors.slice(0, 3).join("；")}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
