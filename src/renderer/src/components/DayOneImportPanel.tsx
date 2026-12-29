import React, { useState } from "react";
import {
  CheckCircle2,
  FileArchive,
  FolderOpen,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import type { DayOneCutoffMode, DayOneImportResult } from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

export function DayOneImportPanel({
  onImported,
}: {
  onImported?: (result: DayOneImportResult) => void;
} = {}) {
  const { refreshMeta } = useDesktop();
  const [dragging, setDragging] = useState(false);
  const [cutoffMode, setCutoffMode] =
    useState<DayOneCutoffMode>("smart_cutoff");
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<DayOneImportResult | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const handleNativePick = async () => {
    setImporting(true);
    setError(null);
    try {
      const res = await window.dearday.importDayOne.pickAndImport(cutoffMode);
      if (!res.canceled && res.result) {
        setImportSummary(res.result);
        onImported?.(res.result);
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
    try {
      const diskPath = window.dearday.getPathForFile(file);
      if (!diskPath) {
        throw new Error("请点击上方区域选择文件");
      }
      const result = await window.dearday.importDayOne.importFromFilePath(
        diskPath,
        cutoffMode
      );
      setImportSummary(result);
      onImported?.(result);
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
    try {
      const result =
        await window.dearday.importDayOne.importSampleFixture(cutoffMode);
      setImportSummary(result);
      onImported?.(result);
      await refreshMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "载入示例失败");
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="journal-paper space-y-5 rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FileArchive className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base font-medium">
              导入旧日记
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            从 Day One 导出的 .zip 或 .json 文件原样搬入，原文一字不改
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
          原文零改动
        </span>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">熬夜日记日期归属</span>
          <select
            value={cutoffMode}
            onChange={(e) => setCutoffMode(e.target.value as DayOneCutoffMode)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none"
          >
            <option value="smart_cutoff">智能判断（凌晨补记自动归前一天）</option>
            <option value="always_cutoff">全部按熬夜归属规则处理</option>
            <option value="calendar_day">严格保持原记录日期</option>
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
          className="cursor-pointer rounded-2xl border border-dashed p-8 text-center transition-all"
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
              <span>正在原样搬入你的旧日记…</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <FolderOpen className="h-6 w-6 text-[var(--accent-amber)]/85" />
              <div className="text-sm text-[var(--text-primary)]">
                点击选择或拖入 .zip / .json 备份文件
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                原始文件会自动留存一份，拆分后也随时可以还原
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-4 py-3 text-xs text-[#C28274]">
          {error}
        </div>
      )}

      {importSummary && (
        <div className="rounded-xl border border-[var(--accent-amber)]/30 bg-[var(--accent-amber-soft)]/60 p-4 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--accent-amber)]">
            <CheckCircle2 className="h-4 w-4" />
            <span>导入完成</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[var(--text-primary)] sm:grid-cols-4">
            <div>文件总篇数：{importSummary.totalInFile}</div>
            <div>本次新导入：{importSummary.importedCount} 篇</div>
            <div>跳过重复：{importSummary.skippedDuplicates} 篇</div>
            <div>前序空缺：{importSummary.calendarGapCount} 篇</div>
          </div>
        </div>
      )}

      <div className="flex justify-center border-t border-[var(--border-hairline)] pt-3">
        <button
          type="button"
          disabled={importing}
          onClick={() => void runImportSampleFixture()}
          className="text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--accent-amber)] disabled:opacity-50"
        >
          没有备份文件？载入几篇示例日记体验
        </button>
      </div>
    </section>
  );
}
