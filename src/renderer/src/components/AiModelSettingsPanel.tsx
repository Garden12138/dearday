import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { AI_PROVIDER_ORDER, AI_PROVIDER_PRESETS } from "@shared/ai-presets";
import type {
  AiModelSlot,
  AiProviderId,
  AiProvidersStateDTO,
  AiTaskKind,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";
import { ModelCombobox } from "./ModelCombobox";

interface AiModelSettingsPanelProps {
  onToast?: (message: string) => void;
}

const TASK_ROWS: Array<{
  key: AiTaskKind;
  label: string;
  hint: string;
  defaultTag: string;
}> = [
  {
    key: "writing",
    label: "日记成稿与深度写作",
    hint: "语音润色成稿、个人文风提炼、年度总结与年度来信",
    defaultTag: "跟随主力",
  },
  {
    key: "voice",
    label: "语音识别与理解",
    hint: "深夜语音倾诉与导入录音转写，纯文本主力模型会自动接力润色",
    defaultTag: "自动匹配",
  },
  {
    key: "fast",
    label: "日常快速整理",
    hint: "人物与心境提取、跨时空回响导语、多天合写扫描、年度月度摘要",
    defaultTag: "跟随主力",
  },
  {
    key: "embedding",
    label: "记忆回响向量",
    hint: "跨时空同频回响匹配、语义混合搜索与 MCP 记忆检索（如百炼 text-embedding-v4）",
    defaultTag: "自动匹配",
  },
  {
    key: "image",
    label: "年度视觉插画",
    hint: "根据年度日记意象生成封面与章节插画，未配置时自动使用程序化光影背景",
    defaultTag: "自动匹配",
  },
  {
    key: "music",
    label: "年度主题音乐",
    hint: "根据全年日记生成年度回望专属主题曲（如 Gemini lyria-4 / lyria-3.5）",
    defaultTag: "自动匹配",
  },
  {
    key: "video",
    label: "年度主题短片",
    hint: "在年度回望最后一页生成人物年度主题视频（如 Gemini gemini-omni-1.2-flash）",
    defaultTag: "自动匹配",
  },
];

export function AiModelSettingsPanel({ onToast }: AiModelSettingsPanelProps) {
  const { settings, refreshMeta } = useDesktop();
  const [aiState, setAiState] = useState<AiProvidersStateDTO | null>(
    settings?.ai || null
  );
  const [editingProviderId, setEditingProviderId] = useState<AiProviderId>(
    settings?.ai.routing.activeProviderId || "bailian"
  );
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [baseUrlInput, setBaseUrlInput] = useState("");
  const [customNameInput, setCustomNameInput] = useState("");
  const [showBaseUrl, setShowBaseUrl] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectNote, setConnectNote] = useState<string | null>(null);

  useEffect(() => {
    window.dearday.ai
      .getState()
      .then((st) => {
        setAiState(st);
        setEditingProviderId(st.routing.activeProviderId);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (settings?.ai) {
      setAiState(settings.ai);
    }
  }, [settings?.ai]);

  useEffect(() => {
    if (!aiState) return;
    const cfg = aiState.providers[editingProviderId];
    const preset = AI_PROVIDER_PRESETS[editingProviderId];
    setBaseUrlInput(cfg?.baseUrl || preset.defaultBaseUrl);
    setCustomNameInput(cfg?.customName || "");
    setApiKeyInput("");
    setError(null);
    setConnectNote(null);
    setShowBaseUrl(
      editingProviderId === "bailian" ||
        editingProviderId === "custom" ||
        Boolean(cfg?.baseUrl && cfg.baseUrl !== preset.defaultBaseUrl)
    );
  }, [editingProviderId, aiState?.providers[editingProviderId]?.baseUrl]);

  const notify = (msg: string) => {
    onToast?.(msg);
  };

  if (!aiState) {
    return (
      <section className="journal-paper h-48 animate-pulse rounded-2xl p-6" />
    );
  }

  const editingPreset = AI_PROVIDER_PRESETS[editingProviderId];
  const editingCfg = aiState.providers[editingProviderId];
  const activeProviderId = aiState.routing.activeProviderId;
  const activeCfg = aiState.providers[activeProviderId];
  const activePreset = AI_PROVIDER_PRESETS[activeProviderId];
  const isEditingActive = editingProviderId === activeProviderId;

  const handleSaveProvider = async (activateIfEmpty = false) => {
    setSaving(true);
    setError(null);
    try {
      const next = await window.dearday.ai.saveProvider(editingProviderId, {
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        baseUrl: baseUrlInput.trim(),
        ...(editingProviderId === "custom"
          ? { customName: customNameInput.trim() }
          : {}),
      });
      setAiState(next);
      setApiKeyInput("");
      if (activateIfEmpty && !aiState.activeConfigured) {
        const routed = await window.dearday.ai.saveRouting({
          activeProviderId: editingProviderId,
          primaryModel:
            editingPreset.defaultPrimaryModel ||
            next.providers[editingProviderId].cachedModels[0] ||
            "",
        });
        setAiState(routed);
      }
      await refreshMeta();
      notify(`${editingPreset.label} 配置已保存`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleConnectAndFetch = async () => {
    setConnecting(true);
    setError(null);
    setConnectNote(null);
    try {
      const override = {
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        baseUrl: baseUrlInput.trim(),
      };
      if (editingProviderId === "custom" && customNameInput.trim()) {
        await window.dearday.ai.saveProvider("custom", {
          customName: customNameInput.trim(),
          baseUrl: baseUrlInput.trim(),
        });
      }
      const res = await window.dearday.ai.fetchModels(
        editingProviderId,
        override
      );
      let nextState = res.state;
      // If no active provider was configured yet, automatically switch active provider here
      if (!aiState.activeConfigured) {
        const defaultM =
          editingPreset.defaultPrimaryModel || res.models[0] || "";
        nextState = await window.dearday.ai.saveRouting({
          activeProviderId: editingProviderId,
          primaryModel: defaultM,
        });
      }
      setAiState(nextState);
      setApiKeyInput("");
      setConnectNote(
        res.models.length > 0
          ? `连接成功，已获取 ${res.models.length} 个可用模型`
          : "连接成功"
      );
      await refreshMeta();
      notify(`已连接 ${editingPreset.label}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "连接失败，请检查密钥或网络");
    } finally {
      setConnecting(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setError(null);
    try {
      const next = await window.dearday.ai.saveProvider(editingProviderId, {
        clearApiKey: true,
      });
      setAiState(next);
      setApiKeyInput("");
      setConnectNote(null);
      await refreshMeta();
      notify(`已清除 ${editingPreset.label} 密钥`);
    } finally {
      setSaving(false);
    }
  };

  const handleSetAsActiveProvider = async (targetId: AiProviderId) => {
    setSaving(true);
    setError(null);
    try {
      const preset = AI_PROVIDER_PRESETS[targetId];
      const cached = aiState.providers[targetId]?.cachedModels || [];
      const next = await window.dearday.ai.saveRouting({
        activeProviderId: targetId,
        primaryModel: preset.defaultPrimaryModel || cached[0] || "",
      });
      setAiState(next);
      await refreshMeta();
      notify(`主力服务商已切换为 ${next.activeProviderLabel}`);
    } finally {
      setSaving(false);
    }
  };

  const handlePrimaryModelChange = async (nextModel: string) => {
    const clean = nextModel.trim();
    if (!clean) return;
    const next = await window.dearday.ai.saveRouting({
      activeProviderId,
      primaryModel: clean,
    });
    setAiState(next);
    await refreshMeta();
    notify(`主力模型已切换为 ${clean}`);
  };

  const handleTaskSlotChange = async (
    taskKey: AiTaskKind,
    slot: AiModelSlot | null
  ) => {
    const nextTasks = {
      ...aiState.routing.tasks,
      [taskKey]: slot,
    };
    const hasAnyCustom = Boolean(
      nextTasks.writing?.model ||
        nextTasks.voice?.model ||
        nextTasks.fast?.model ||
        nextTasks.embedding?.model ||
        nextTasks.image?.model ||
        nextTasks.music?.model ||
        nextTasks.video?.model
    );
    const next = await window.dearday.ai.saveRouting({
      useCustomPerTask: hasAnyCustom,
      tasks: nextTasks,
    });
    setAiState(next);
    await refreshMeta();
    notify(slot ? "模型分配已更新" : "已恢复默认分配");
  };

  const handleResetPerTask = async () => {
    const next = await window.dearday.ai.saveRouting({
      useCustomPerTask: false,
      tasks: {
        writing: null,
        voice: null,
        fast: null,
        embedding: null,
        image: null,
        music: null,
        video: null,
      },
    });
    setAiState(next);
    await refreshMeta();
    notify("已全部恢复默认");
  };

  const isSlotCustom = (taskKey: AiTaskKind): boolean =>
    Boolean(
      aiState.routing.useCustomPerTask && aiState.routing.tasks[taskKey]?.model
    );

  const customSlotCount = TASK_ROWS.filter((row) => isSlotCustom(row.key)).length;
  const customPrimaryDependentLabels = TASK_ROWS.filter(
    (row) => (row.key === "writing" || row.key === "fast") && isSlotCustom(row.key)
  ).map((row) => row.label);

  const getRecommendedForTask = (
    pid: AiProviderId,
    taskKey: AiTaskKind
  ): string[] => {
    const p = AI_PROVIDER_PRESETS[pid];
    if (taskKey === "voice") return p.recommendedVoiceModels;
    if (taskKey === "fast") return p.recommendedFastModels;
    if (taskKey === "embedding") return p.recommendedEmbeddingModels;
    if (taskKey === "image") return p.recommendedImageModels;
    if (taskKey === "music") return p.recommendedMusicModels;
    if (taskKey === "video") return p.recommendedVideoModels;
    return p.recommendedWritingModels;
  };

  return (
    <section className="journal-paper space-y-6 rounded-2xl p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
          <h2 className="font-editorial text-base font-medium">
            AI 服务商与模型
          </h2>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[#8FA89B]">
          <Shield className="h-3 w-3" />
          密钥仅加密保存在本机
        </span>
      </div>

      {/* Provider Pills */}
      <div className="flex flex-wrap gap-2">
        {AI_PROVIDER_ORDER.map((id) => {
          const preset = AI_PROVIDER_PRESETS[id];
          const cfg = aiState.providers[id];
          const selected = editingProviderId === id;
          const isPrimary = activeProviderId === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setEditingProviderId(id)}
              className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs transition-all"
              style={{
                borderColor: selected
                  ? "var(--accent-amber)"
                  : "var(--border-subtle)",
                backgroundColor: selected
                  ? "var(--accent-amber-soft)"
                  : "var(--bg-surface)",
                color: selected
                  ? "var(--accent-amber)"
                  : "var(--text-secondary)",
              }}
            >
              <span>{cfg?.label || preset.shortLabel}</span>
              {cfg?.apiKeyConfigured && (
                <span
                  title="已连接"
                  className="h-1.5 w-1.5 rounded-full bg-[#8FA89B]"
                />
              )}
              {isPrimary && (
                <span className="rounded bg-[var(--bg-paper)]/80 px-1 py-0.2 text-[10px] text-[var(--accent-amber)]">
                  主力
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Provider Configuration Card */}
      <div className="space-y-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/45 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <span>{editingCfg.label}</span>
              {editingCfg.apiKeyConfigured ? (
                <span className="rounded-full bg-[#8FA89B]/15 px-2 py-0.5 text-[10px] font-normal text-[#8FA89B]">
                  已配置 {editingCfg.apiKeyMasked || ""}
                </span>
              ) : (
                <span className="rounded-full bg-[var(--bg-paper)] px-2 py-0.5 text-[10px] font-normal text-[var(--text-muted)]">
                  未配置
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {editingPreset.tagline}
            </p>
          </div>

          {!isEditingActive && editingCfg.apiKeyConfigured && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSetAsActiveProvider(editingProviderId)}
              className="rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-amber)] transition-colors hover:bg-[var(--accent-amber)] hover:text-[#151311]"
            >
              切换为主力服务商
            </button>
          )}
        </div>

        {/* Custom Display Name */}
        {editingProviderId === "custom" && (
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-secondary)]">
              服务名称（可选）
            </label>
            <input
              type="text"
              value={customNameInput}
              onChange={(e) => setCustomNameInput(e.target.value)}
              placeholder="例如：OpenRouter、硅基流动、本地 Ollama"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]"
            />
          </div>
        )}

        {/* API Key Row */}
        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={
              editingCfg.apiKeyConfigured
                ? `已保存 (${editingCfg.apiKeyMasked})，输入新密钥可覆盖`
                : editingPreset.apiKeyPlaceholder
            }
            className="min-w-[220px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]"
          />

          <button
            type="button"
            disabled={
              connecting ||
              (!apiKeyInput.trim() &&
                !editingCfg.apiKeyConfigured &&
                editingProviderId !== "custom")
            }
            onClick={() => void handleConnectAndFetch()}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            {connecting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>连接并获取模型</span>
          </button>

          {apiKeyInput.trim() && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveProvider(true)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              仅保存
            </button>
          )}

          {(editingCfg.apiKeySource === "keychain" ||
            editingCfg.apiKeySource === "settings") && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleClearKey()}
              className="rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-muted)] hover:text-[#C28274]"
            >
              清除
            </button>
          )}
        </div>

        {/* Base URL (Always open for Bailian & Custom; toggleable for others) */}
        {showBaseUrl ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>接口地址（{editingPreset.baseUrlHint}）</span>
              {baseUrlInput.trim() !== (editingCfg.baseUrl || "") && (
                <button
                  type="button"
                  onClick={() => void handleSaveProvider(false)}
                  className="text-[var(--accent-amber)] hover:underline"
                >
                  保存地址
                </button>
              )}
            </div>
            <input
              type="text"
              value={baseUrlInput}
              onChange={(e) => setBaseUrlInput(e.target.value)}
              placeholder={
                editingPreset.defaultBaseUrl || "留空使用官方默认地址"
              }
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowBaseUrl(true)}
            className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-amber)]"
          >
            自定义接口地址…
          </button>
        )}

        {connectNote && (
          <div className="flex items-center gap-1.5 text-xs text-[#8FA89B]">
            <Check className="h-3.5 w-3.5" />
            <span>{connectNote}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[#C28274]/35 bg-[#C28274]/10 px-3 py-2 text-xs text-[#C28274]">
            {error}
          </div>
        )}
      </div>

      {/* Global Primary Writing Model */}
      <div className="space-y-2 border-t border-[var(--border-hairline)] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm text-[var(--text-primary)]">
              主力写作模型
              <span className="ml-2 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-normal text-[var(--accent-amber)]">
                {activeCfg.label}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              默认全局生效，可从列表挑选或直接手输任意最新模型名称
            </p>
          </div>
        </div>

        <ModelCombobox
          value={aiState.routing.primaryModel}
          onChange={(m) => void handlePrimaryModelChange(m)}
          fetchedModels={activeCfg.cachedModels}
          recommendedModels={activePreset.recommendedWritingModels}
          placeholder="选择或输入主力模型，例如 qwen-max-latest、qwen3-max…"
        />

        {customPrimaryDependentLabels.length > 0 && (
          <p className="text-[11px] leading-relaxed text-[var(--accent-amber)]/90">
            「{customPrimaryDependentLabels.join("」「")}」已单独指定模型，不会随主力模型变动；如需跟随主力模型，可在下方恢复默认。
          </p>
        )}
      </div>

      {/* Collapsible Per-Task Advanced Routing */}
      <div className="border-t border-[var(--border-hairline)] pt-4">
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            <span>按功能分别指定模型</span>
            {customSlotCount > 0 && (
              <span className="rounded-full bg-[var(--accent-amber-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-amber)]">
                已自定义 {customSlotCount} 项
              </span>
            )}
          </span>
          {advancedOpen ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
          )}
        </button>

        {advancedOpen && (
          <div className="mt-3 space-y-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/45 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>
                支持跨已配置的不同服务商混搭（例如用百炼听音 + Claude 写作）
              </span>
              {customSlotCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleResetPerTask()}
                  className="text-[var(--accent-amber)] hover:underline"
                >
                  全部恢复默认
                </button>
              )}
            </div>

            {TASK_ROWS.map((row) => {
              const explicit = aiState.routing.tasks[row.key];
              const resolved = aiState.resolvedSlots[row.key];
              const customized = isSlotCustom(row.key);
              const slotProviderId: AiProviderId =
                explicit?.providerId ||
                resolved?.providerId ||
                activeProviderId;
              const slotModel = explicit?.model || resolved?.model || "";
              const providerCfg = aiState.providers[slotProviderId];
              const recommended = getRecommendedForTask(
                slotProviderId,
                row.key
              );

              return (
                <div
                  key={row.key}
                  className="space-y-1.5 border-t border-[var(--border-hairline)] pt-3 first:border-t-0 first:pt-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-[var(--text-primary)]">
                        {row.label}
                      </span>
                      {customized ? (
                        <span className="rounded-full bg-[var(--accent-amber-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-amber)]">
                          已单独指定
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--bg-paper)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                          {row.defaultTag}
                        </span>
                      )}
                    </div>
                    {customized && (
                      <button
                        type="button"
                        onClick={() => void handleTaskSlotChange(row.key, null)}
                        className="text-[11px] text-[var(--accent-amber)] hover:underline"
                      >
                        恢复默认
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {row.hint}
                  </p>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[150px_1fr]">
                    <select
                      value={slotProviderId}
                      onChange={(e) => {
                        const nextPid = e.target.value as AiProviderId;
                        const recs = getRecommendedForTask(nextPid, row.key);
                        const fallbackM =
                          recs[0] ||
                          AI_PROVIDER_PRESETS[nextPid].defaultPrimaryModel ||
                          aiState.providers[nextPid]?.cachedModels?.[0] ||
                          "";
                        void handleTaskSlotChange(row.key, {
                          providerId: nextPid,
                          model: fallbackM,
                        });
                      }}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                    >
                      {AI_PROVIDER_ORDER.map((pid) => {
                        const p = aiState.providers[pid];
                        return (
                          <option key={pid} value={pid}>
                            {p.label}
                            {p.apiKeyConfigured ? "" : "（未配密钥）"}
                          </option>
                        );
                      })}
                    </select>

                    <ModelCombobox
                      compact
                      value={slotModel}
                      onChange={(m) =>
                        void handleTaskSlotChange(row.key, {
                          providerId: slotProviderId,
                          model: m,
                        })
                      }
                      fetchedModels={providerCfg?.cachedModels || []}
                      recommendedModels={recommended}
                      placeholder="选择或输入模型名…"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
