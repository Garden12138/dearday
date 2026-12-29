import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Sparkles } from "lucide-react";

interface ModelComboboxProps {
  value: string;
  onChange: (nextModel: string) => void;
  fetchedModels?: string[];
  recommendedModels?: string[];
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
}

export function ModelCombobox({
  value,
  onChange,
  fetchedModels = [],
  recommendedModels = [],
  placeholder = "选择或直接输入模型名称…",
  disabled = false,
  compact = false,
}: ModelComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        const trimmed = query.trim();
        if (trimmed && trimmed !== value) {
          onChange(trimmed);
        } else if (!trimmed) {
          setQuery(value);
        }
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [onChange, query, value]);

  const trimmedQuery = query.trim();
  const isSearching = open && trimmedQuery !== value;

  const filteredRecommended = useMemo(() => {
    const base = Array.from(new Set(recommendedModels.filter(Boolean)));
    if (!isSearching || !trimmedQuery) return base;
    const q = trimmedQuery.toLowerCase();
    return base.filter((m) => m.toLowerCase().includes(q));
  }, [recommendedModels, isSearching, trimmedQuery]);

  const filteredFetched = useMemo(() => {
    const recSet = new Set(recommendedModels);
    const rest = Array.from(new Set(fetchedModels.filter((m) => m && !recSet.has(m))));
    if (!isSearching || !trimmedQuery) return rest.slice(0, 60);
    const q = trimmedQuery.toLowerCase();
    return rest.filter((m) => m.toLowerCase().includes(q)).slice(0, 60);
  }, [fetchedModels, recommendedModels, isSearching, trimmedQuery]);

  const exactMatchExists =
    filteredRecommended.includes(trimmedQuery) ||
    filteredFetched.includes(trimmedQuery);

  const commitModel = (model: string) => {
    const clean = model.trim();
    if (!clean) return;
    setQuery(clean);
    onChange(clean);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <input
          type="text"
          disabled={disabled}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (trimmedQuery) commitModel(trimmedQuery);
            } else if (e.key === "Escape") {
              setOpen(false);
              setQuery(value);
            }
          }}
          placeholder={placeholder}
          className={`w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] pr-8 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent-amber)] disabled:opacity-55 ${
            compact ? "px-3 py-1.5 text-xs" : "px-3.5 py-2 text-xs"
          }`}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          aria-label="展开模型列表"
          className="absolute right-2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>

      {open && !disabled && (
        <div
          className="scroll-pane absolute left-0 right-0 top-full z-40 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-[var(--border-subtle)] p-1.5 shadow-xl"
          style={{ backgroundColor: "var(--bg-paper)" }}
        >
          {trimmedQuery && !exactMatchExists && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commitModel(trimmedQuery)}
              className="mb-1 flex w-full items-center justify-between rounded-lg border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)] px-2.5 py-2 text-left text-xs text-[var(--accent-amber)]"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">使用自定义模型：{trimmedQuery}</span>
              </span>
              <span className="shrink-0 text-[10px]">回车确认</span>
            </button>
          )}

          {filteredRecommended.length > 0 && (
            <div className="mb-1">
              <div className="px-2.5 py-1 text-[10px] tracking-wider text-[var(--text-muted)]">
                推荐模型
              </div>
              {filteredRecommended.map((m) => {
                const selected = m === value;
                return (
                  <button
                    key={`rec-${m}`}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitModel(m)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-surface)]"
                    style={{
                      color: selected
                        ? "var(--accent-amber)"
                        : "var(--text-primary)",
                    }}
                  >
                    <span className="truncate">{m}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          {filteredFetched.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10px] tracking-wider text-[var(--text-muted)]">
                账号可用模型（{filteredFetched.length}）
              </div>
              {filteredFetched.map((m) => {
                const selected = m === value;
                return (
                  <button
                    key={`fetched-${m}`}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitModel(m)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-surface)]"
                    style={{
                      color: selected
                        ? "var(--accent-amber)"
                        : "var(--text-secondary)",
                    }}
                  >
                    <span className="truncate">{m}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          {filteredRecommended.length === 0 &&
            filteredFetched.length === 0 &&
            !trimmedQuery && (
              <div className="px-2.5 py-3 text-center text-xs text-[var(--text-muted)]">
                可点击「连接并获取模型」，或直接在此输入任意最新模型名
              </div>
            )}
        </div>
      )}
    </div>
  );
}
