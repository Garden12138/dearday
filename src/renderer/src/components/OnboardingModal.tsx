import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  FolderOpen,
  Loader2,
  MapPin,
  Moon,
  Shield,
  Sparkles,
} from "lucide-react";
import { AI_PROVIDER_ORDER, AI_PROVIDER_PRESETS } from "@shared/ai-presets";
import type {
  AiProviderId,
  DayOneImportResult,
  LocationInfo,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";
import { CityPicker } from "./CityPicker";
import { ModelCombobox } from "./ModelCombobox";

export function OnboardingModal() {
  const {
    onboardingOpen,
    closeOnboarding,
    settings,
    updateLocalSettings,
    refreshMeta,
  } = useDesktop();

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: AI Provider
  const [providerId, setProviderId] = useState<AiProviderId>("bailian");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(
    AI_PROVIDER_PRESETS.bailian.defaultBaseUrl
  );
  const [showBaseUrl, setShowBaseUrl] = useState(false);
  const [selectedModel, setSelectedModel] = useState(
    AI_PROVIDER_PRESETS.bailian.defaultPrimaryModel
  );
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [connectSuccess, setConnectSuccess] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  // Step 2: Day One Import
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<DayOneImportResult | null>(
    null
  );
  const [importError, setImportError] = useState<string | null>(null);

  // Step 3: City
  const [selectedLocation, setSelectedLocation] = useState<LocationInfo>(
    settings?.defaultLocation || {
      locality: "上海",
      country: "中国",
      lat: 31.2304,
      lng: 121.4737,
    }
  );
  const [finishing, setFinishing] = useState(false);

  // Sync defaults whenever the modal opens
  useEffect(() => {
    if (!onboardingOpen || !settings) return;
    setStep(1);
    const activeId = settings.ai.routing.activeProviderId || "bailian";
    const p = settings.ai.providers[activeId];
    const preset = AI_PROVIDER_PRESETS[activeId];
    setProviderId(activeId);
    setBaseUrl(p?.baseUrl || preset.defaultBaseUrl);
    setShowBaseUrl(activeId === "custom");
    setSelectedModel(
      settings.ai.routing.primaryModel || preset.defaultPrimaryModel
    );
    setFetchedModels(p?.cachedModels || []);
    setApiKey("");
    setConnectError(null);
    setConnectSuccess(
      p?.apiKeyConfigured ? `已连接 ${p.label}` : null
    );
    setImportResult(null);
    setImportError(null);
    if (settings.defaultLocation) {
      setSelectedLocation(settings.defaultLocation);
    }
  }, [onboardingOpen, settings?.ai.routing.activeProviderId]);

  if (!onboardingOpen) return null;

  const currentPreset = AI_PROVIDER_PRESETS[providerId];
  const currentProviderCfg = settings?.ai.providers[providerId];

  const handleSelectProvider = (nextId: AiProviderId) => {
    setProviderId(nextId);
    const preset = AI_PROVIDER_PRESETS[nextId];
    const saved = settings?.ai.providers[nextId];
    setBaseUrl(saved?.baseUrl || preset.defaultBaseUrl);
    setShowBaseUrl(nextId === "custom");
    setFetchedModels(saved?.cachedModels || []);
    setSelectedModel(
      preset.defaultPrimaryModel || saved?.cachedModels?.[0] || ""
    );
    setApiKey("");
    setConnectError(null);
    setConnectSuccess(
      saved?.apiKeyConfigured ? `已连接 ${saved.label}` : null
    );
  };

  const handleConnectAndFetch = async () => {
    setConnecting(true);
    setConnectError(null);
    setConnectSuccess(null);
    try {
      const override = {
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
      };
      const res = await window.dearday.ai.fetchModels(providerId, override);
      setFetchedModels(res.models);
      const nextModel =
        selectedModel.trim() ||
        currentPreset.defaultPrimaryModel ||
        res.models[0] ||
        "";
      if (nextModel) {
        setSelectedModel(nextModel);
        await window.dearday.ai.saveRouting({
          activeProviderId: providerId,
          primaryModel: nextModel,
        });
      }
      setApiKey("");
      setConnectSuccess(
        res.models.length > 0
          ? `连接成功，已获取 ${res.models.length} 个可用模型`
          : "连接成功"
      );
      await refreshMeta();
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : "连接失败，请检查密钥与网络"
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleStep1Next = async () => {
    setConnectError(null);
    try {
      if (apiKey.trim()) {
        await window.dearday.ai.saveProvider(providerId, {
          apiKey: apiKey.trim(),
          baseUrl: baseUrl.trim(),
        });
      }
      const nextModel =
        selectedModel.trim() || currentPreset.defaultPrimaryModel;
      if (nextModel) {
        await window.dearday.ai.saveRouting({
          activeProviderId: providerId,
          primaryModel: nextModel,
        });
      }
      await refreshMeta();
    } catch {
      // Allow proceeding smoothly even if saving optional settings fails
    }
    setStep(2);
  };

  const handlePickDayOne = async () => {
    setImporting(true);
    setImportError(null);
    try {
      const res = await window.dearday.importDayOne.pickAndImport("smart_cutoff");
      if (!res.canceled && res.result) {
        setImportResult(res.result);
        await refreshMeta();
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "导入失败");
    } finally {
      setImporting(false);
    }
  };

  const handleDropDayOne = async (file: File) => {
    setImporting(true);
    setImportError(null);
    try {
      const diskPath = window.dearday.getPathForFile(file);
      if (!diskPath) {
        throw new Error("请点击上方区域选择文件");
      }
      const result = await window.dearday.importDayOne.importFromFilePath(
        diskPath,
        "smart_cutoff"
      );
      setImportResult(result);
      await refreshMeta();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "导入失败");
    } finally {
      setImporting(false);
    }
  };

  const handleFinish = async (saveCity: boolean) => {
    setFinishing(true);
    try {
      const updated = await window.dearday.settings.patch({
        onboardingCompleted: true,
        ...(saveCity ? { defaultLocation: selectedLocation } : {}),
      });
      updateLocalSettings(updated);
      await refreshMeta();
    } catch {
      // ignore
    } finally {
      setFinishing(false);
      closeOnboarding();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      {/* Warm Dimmed Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
        aria-hidden="true"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.24, ease: "easeOut" }}
        className="journal-paper relative z-10 flex max-h-[88vh] w-full max-w-[600px] flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] shadow-2xl"
      >
        {/* Top Bar: Step Indicator & Skip */}
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{
                backgroundColor: "var(--accent-amber-soft)",
                color: "var(--accent-amber)",
              }}
            >
              <Moon className="h-3.5 w-3.5" />
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              {([1, 2, 3] as const).map((s) => (
                <React.Fragment key={s}>
                  <button
                    type="button"
                    onClick={() => setStep(s)}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition-colors"
                    style={{
                      backgroundColor:
                        step === s
                          ? "var(--accent-amber-soft)"
                          : "transparent",
                      color:
                        step === s
                          ? "var(--accent-amber)"
                          : step > s
                            ? "var(--text-primary)"
                            : "var(--text-muted)",
                    }}
                  >
                    <span>{s}.</span>
                    <span>
                      {s === 1 ? "连接 AI" : s === 2 ? "搬入旧日记" : "所在城市"}
                    </span>
                  </button>
                  {s < 3 && (
                    <span className="text-[var(--text-muted)]/40">/</span>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={finishing}
            onClick={() => void handleFinish(false)}
            className="text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            先随便看看
          </button>
        </div>

        {/* Body */}
        <div className="scroll-pane flex-1 overflow-y-auto px-6 py-6 sm:px-8">
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.16 }}
                className="space-y-5"
              >
                <div>
                  <h2 className="font-editorial text-xl font-normal text-[var(--text-primary)]">
                    连接你的 AI 助手
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    用于将晚间语音整理成你的真实笔触，并串联跨时空记忆回响。也可跳过，直接纯手写。
                  </p>
                </div>

                {/* Provider Cards */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {AI_PROVIDER_ORDER.map((id) => {
                    const preset = AI_PROVIDER_PRESETS[id];
                    const active = providerId === id;
                    const configured = settings?.ai.providers[id]?.apiKeyConfigured;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelectProvider(id)}
                        className="flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-all"
                        style={{
                          borderColor: active
                            ? "var(--accent-amber)"
                            : "var(--border-subtle)",
                          backgroundColor: active
                            ? "var(--accent-amber-soft)"
                            : "var(--bg-surface)",
                        }}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span
                            className="text-xs font-medium"
                            style={{
                              color: active
                                ? "var(--accent-amber)"
                                : "var(--text-primary)",
                            }}
                          >
                            {preset.shortLabel}
                          </span>
                          {configured && (
                            <Check className="h-3 w-3 text-[#8FA89B]" />
                          )}
                        </div>
                        <span className="mt-0.5 line-clamp-1 text-[10px] text-[var(--text-muted)]">
                          {id === "bailian"
                            ? "通义千问 · 推荐"
                            : id === "gemini"
                              ? "原生多模态"
                              : id === "openai"
                                ? "GPT 系列"
                                : id === "anthropic"
                                  ? "细腻中文"
                                  : id === "deepseek"
                                    ? "高性价比"
                                    : "兼容中转 / 本地"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* API Key Input */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">
                      {currentPreset.label} API Key
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#8FA89B]">
                      <Shield className="h-3 w-3" />
                      密钥仅加密保存在本机
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={
                        currentProviderCfg?.apiKeyConfigured
                          ? `已保存 (${currentProviderCfg.apiKeyMasked})，留空沿用或输入新密钥`
                          : currentPreset.apiKeyPlaceholder
                      }
                      className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]"
                    />
                    <button
                      type="button"
                      disabled={
                        connecting ||
                        (!apiKey.trim() &&
                          !currentProviderCfg?.apiKeyConfigured &&
                          providerId !== "custom")
                      }
                      onClick={() => void handleConnectAndFetch()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--accent-amber)",
                        color: "#151311",
                      }}
                    >
                      {connecting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>连接并获取模型</span>
                    </button>
                  </div>

                  {/* Optional Base URL */}
                  {showBaseUrl ? (
                    <div className="space-y-1 pt-1">
                      <label className="text-[11px] text-[var(--text-muted)]">
                        接口地址（{currentPreset.baseUrlHint}）
                      </label>
                      <input
                        type="text"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        placeholder={currentPreset.defaultBaseUrl || "https://..."}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowBaseUrl(true)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-amber)]"
                    >
                      需要自定义接口地址或专属空间？展开填写
                    </button>
                  )}

                  {connectSuccess && (
                    <div className="flex items-center gap-1.5 text-xs text-[#8FA89B]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{connectSuccess}</span>
                    </div>
                  )}
                  {connectError && (
                    <div className="rounded-xl border border-[#C28274]/35 bg-[#C28274]/10 px-3 py-2 text-xs text-[#C28274]">
                      {connectError}
                    </div>
                  )}
                </div>

                {/* Primary Model Combobox */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">
                      主力写作模型
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      可点选，也可直接输入任意最新模型名
                    </span>
                  </div>
                  <ModelCombobox
                    value={selectedModel}
                    onChange={setSelectedModel}
                    fetchedModels={fetchedModels}
                    recommendedModels={currentPreset.recommendedWritingModels}
                  />
                </div>
              </motion.div>
            )}

            {step === 2 && (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.16 }}
                className="space-y-5"
              >
                <div>
                  <h2 className="font-editorial text-xl font-normal text-[var(--text-primary)]">
                    搬入你的过往日记
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    如果你曾在 Day One 记日记，现在就可以把它们原样带进来，所有原文一字不改。
                  </p>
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
                    if (file) void handleDropDayOne(file);
                  }}
                  onClick={() => void handlePickDayOne()}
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
                      <span>正在原样搬入你的日记…</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2.5">
                      <FolderOpen className="h-7 w-7 text-[var(--accent-amber)]/85" />
                      <div className="text-sm text-[var(--text-primary)]">
                        点击选择或拖入 Day One 导出的 .zip / .json 文件
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        原文 100% 原样保留，随时可在「设置 → 数据与备份」继续导入
                      </div>
                    </div>
                  )}
                </div>

                {importResult && (
                  <div className="rounded-xl border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/50 px-4 py-3 text-xs text-[var(--text-primary)]">
                    <div className="flex items-center gap-1.5 font-medium text-[var(--accent-amber)]">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>
                        已原样搬入 {importResult.importedCount} 篇日记
                        {importResult.skippedDuplicates > 0
                          ? `（跳过 ${importResult.skippedDuplicates} 篇重复）`
                          : ""}
                      </span>
                    </div>
                  </div>
                )}

                {importError && (
                  <div className="rounded-xl border border-[#C28274]/35 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
                    {importError}
                  </div>
                )}
              </motion.div>
            )}

            {step === 3 && (
              <motion.div
                key="step-3"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.16 }}
                className="space-y-5"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[var(--accent-amber)]" />
                    <h2 className="font-editorial text-xl font-normal text-[var(--text-primary)]">
                      选择你的常驻城市
                    </h2>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    每晚提笔时，自动为你记录此刻窗外的天气与温度。
                  </p>
                </div>

                <CityPicker
                  value={selectedLocation}
                  onSelect={(loc) => setSelectedLocation(loc)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] px-6 py-4">
          {step === 1 && (
            <>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                暂不配置，先纯手写
              </button>
              <button
                type="button"
                onClick={() => void handleStep1Next()}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                <span>下一步</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          {step === 2 && (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>上一步</span>
              </button>
              <div className="flex items-center gap-3">
                {!importResult && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    没有旧日记，从今晚开始第一篇
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  <span>下一步</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>上一步</span>
              </button>
              <button
                type="button"
                disabled={finishing}
                onClick={() => void handleFinish(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-medium disabled:opacity-55"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                {finishing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BookOpen className="h-3.5 w-3.5" />
                )}
                <span>推开日记本</span>
              </button>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}
