import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  FolderOpen,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import type { MentionSentiment, MoodCategory } from "@shared/types";
import { useDesktop } from "../context/DesktopContext";
import { formatAcceleratorForMac } from "../utils/shortcuts";
import { encodeBlobToWav16k } from "../utils/wavEncoder";

export interface VoiceStudioOutput {
  audioRelPath: string;
  audioDurationSec: number | null;
  diaryContent?: string;
  rawTranscript?: string;
  moodLabel?: string;
  moodCategory?: MoodCategory;
  mentionedPeople?: Array<{
    name: string;
    contextSnippet: string;
    sentiment: MentionSentiment;
  }>;
}

interface VoiceStudioProps {
  logicalDate: string;
  onResult: (output: VoiceStudioOutput) => void;
}

type StudioState = "idle" | "recording" | "paused" | "processing";

const PENDING_VOICE_STORAGE_KEY = "dearday_pending_voice_v1";
const PENDING_VOICE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface PendingVoiceRecord {
  audioRelPath: string;
  durationSec: number | null;
  logicalDate: string;
  savedAt: number;
  lastWarning?: string;
}

function readPendingVoice(): PendingVoiceRecord | null {
  try {
    const raw = window.localStorage.getItem(PENDING_VOICE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingVoiceRecord>;
    if (
      !parsed ||
      typeof parsed.audioRelPath !== "string" ||
      !parsed.audioRelPath.trim() ||
      typeof parsed.savedAt !== "number"
    ) {
      window.localStorage.removeItem(PENDING_VOICE_STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > PENDING_VOICE_MAX_AGE_MS) {
      window.localStorage.removeItem(PENDING_VOICE_STORAGE_KEY);
      return null;
    }
    return {
      audioRelPath: parsed.audioRelPath,
      durationSec:
        typeof parsed.durationSec === "number" ? parsed.durationSec : null,
      logicalDate:
        typeof parsed.logicalDate === "string" ? parsed.logicalDate : "",
      savedAt: parsed.savedAt,
      ...(typeof parsed.lastWarning === "string" && parsed.lastWarning.trim()
        ? { lastWarning: parsed.lastWarning.trim() }
        : {}),
    };
  } catch {
    return null;
  }
}

function writePendingVoice(record: PendingVoiceRecord): void {
  try {
    window.localStorage.setItem(
      PENDING_VOICE_STORAGE_KEY,
      JSON.stringify(record)
    );
  } catch {
    // Ignore storage quota / access errors
  }
}

function clearPendingVoiceStorage(): void {
  try {
    window.localStorage.removeItem(PENDING_VOICE_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function VoiceStudio({ logicalDate, onResult }: VoiceStudioProps) {
  const { settings, navigate } = useDesktop();
  const [state, setState] = useState<StudioState>("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array(24).fill(0.12));
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [pendingVoice, setPendingVoice] = useState<PendingVoiceRecord | null>(
    () => readPendingVoice()
  );

  const persistPendingVoice = useCallback((record: PendingVoiceRecord) => {
    writePendingVoice(record);
    setPendingVoice(record);
  }, []);

  const clearPendingVoice = useCallback(() => {
    clearPendingVoiceStorage();
    setPendingVoice(null);
  }, []);

  const dismissPendingVoice = useCallback(() => {
    clearPendingVoice();
    setWarning(null);
  }, [clearPendingVoice]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const hasAiConfigured = Boolean(settings?.ai.hasAnyConfiguredProvider);
  const voiceSlot = settings?.ai.resolvedSlots.voice || null;
  const hasVoiceReady = Boolean(
    hasAiConfigured &&
      voiceSlot?.model &&
      settings?.ai.providers[voiceSlot.providerId]?.apiKeyConfigured
  );

  const cleanupAudioResources = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setBars(Array(24).fill(0.12));
  }, []);

  useEffect(() => () => cleanupAudioResources(), [cleanupAudioResources]);

  const startVisualizer = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getByteFrequencyData(data);
      const nextBars: number[] = [];
      const step = Math.max(1, Math.floor(data.length / 24));
      for (let i = 0; i < 24; i++) {
        const val = data[i * step] / 255;
        nextBars.push(Math.max(0.12, Math.min(1, val * 1.35)));
      }
      setBars(nextBars);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const startRecording = useCallback(async () => {
    setWarning(null);
    setStatusNote(null);

    try {
      const perm = await window.dearday.voice.checkMicPermission();
      if (!perm.granted) {
        setWarning(
          "尚未获得麦克风权限，请前往系统设置中的「隐私与安全性 → 麦克风」允许 DearDay 访问。"
        );
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
      }

      const preferredMime = MediaRecorder.isTypeSupported(
        "audio/webm;codecs=opus"
      )
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setElapsedSec(0);
      setState("recording");

      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
      startVisualizer();
    } catch (err) {
      cleanupAudioResources();
      setWarning(
        err instanceof Error && err.name === "NotAllowedError"
          ? "未获得麦克风访问权限，请检查系统麦克风隐私设置。"
          : "无法启动麦克风，请检查音频输入设备。"
      );
    }
  }, [cleanupAudioResources, startVisualizer]);

  useEffect(() => {
    return window.dearday.onTriggerVoice(() => {
      if (state === "idle") {
        void startRecording();
      }
    });
  }, [state, startRecording]);

  const pauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state !== "recording") return;
    rec.pause();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setBars(Array(24).fill(0.16));
    setState("paused");
  };

  const resumeRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state !== "paused") return;
    rec.resume();
    timerRef.current = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    startVisualizer();
    setState("recording");
  };

  const discardRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.onstop = null;
      rec.stop();
    }
    chunksRef.current = [];
    cleanupAudioResources();
    setElapsedSec(0);
    setState("idle");
  };

  const processAudioBytes = async (
    audioBytes: Uint8Array,
    mimeType: string,
    durationSec: number | null
  ) => {
    setState("processing");
    setWarning(null);
    setStatusNote("正在保存当晚原声，并按你的个人文风整理成稿…");

    try {
      const res = await window.dearday.voice.saveAndTranscribe({
        audioBytes,
        mimeType,
        durationSec,
        logicalDate,
        timezone:
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai",
      });

      if (res.generated) {
        clearPendingVoice();
        const modelTag = res.generated.usedModelLabel
          ? `（${res.generated.usedModelLabel}）`
          : "";
        setStatusNote(`成稿完成${modelTag}，已放入下方纸页，随时可自由微调`);
        onResult({
          audioRelPath: res.audioRelPath,
          audioDurationSec: res.audioDurationSec ?? durationSec,
          diaryContent: res.generated.diaryContent,
          rawTranscript: res.generated.rawTranscript,
          moodLabel: res.generated.moodLabel,
          moodCategory: res.generated.moodCategory,
          mentionedPeople: res.generated.mentionedPeople,
        });
        setTimeout(() => setStatusNote(null), 4500);
      } else {
        setStatusNote(null);
        const nextWarning =
          res.warning || "当晚原声已保存，稍后可重试整理成稿。";
        persistPendingVoice({
          audioRelPath: res.audioRelPath,
          durationSec: res.audioDurationSec ?? durationSec,
          logicalDate,
          savedAt: Date.now(),
          lastWarning: nextWarning,
        });
        onResult({
          audioRelPath: res.audioRelPath,
          audioDurationSec: res.audioDurationSec ?? durationSec,
        });
      }
    } catch (e) {
      setStatusNote(null);
      setWarning(e instanceof Error ? e.message : "语音处理失败");
    } finally {
      setState("idle");
      setElapsedSec(0);
    }
  };

  const finishRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === "inactive") return;
    const finalDuration = Math.max(1, elapsedSec);
    const mimeType = rec.mimeType || "audio/webm";

    rec.onstop = async () => {
      const blob = new Blob(chunksRef.current, { type: mimeType });
      chunksRef.current = [];
      cleanupAudioResources();
      if (blob.size < 100) {
        setWarning("录音内容过短，请重新倾诉几秒钟");
        setState("idle");
        return;
      }

      setState("processing");
      setStatusNote("正在准备原声录音…");
      try {
        // Unified 16kHz mono WAV encoding for universal cross-provider compatibility (Bailian / Gemini / OpenAI)
        const encoded = await encodeBlobToWav16k(blob);
        await processAudioBytes(encoded.bytes, encoded.mimeType, finalDuration);
      } catch {
        const rawBytes = new Uint8Array(await blob.arrayBuffer());
        await processAudioBytes(rawBytes, mimeType, finalDuration);
      }
    };

    rec.stop();
  };

  const transcribeExistingAudio = async (
    record: PendingVoiceRecord,
    opts?: { attachOnFailure?: boolean; processingNote?: string }
  ) => {
    setState("processing");
    setWarning(null);
    setStatusNote(opts?.processingNote || "正在重新按你的文风整理成稿…");
    try {
      const targetLogicalDate = record.logicalDate || logicalDate;
      const generated = await window.dearday.voice.transcribeSaved({
        audioRelPath: record.audioRelPath,
        logicalDate: targetLogicalDate,
        timezone:
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai",
      });

      onResult({
        audioRelPath: record.audioRelPath,
        audioDurationSec: record.durationSec,
        diaryContent: generated.diaryContent,
        rawTranscript: generated.rawTranscript,
        moodLabel: generated.moodLabel,
        moodCategory: generated.moodCategory,
        mentionedPeople: generated.mentionedPeople,
      });
      clearPendingVoice();
      const modelTag = generated.usedModelLabel
        ? `（${generated.usedModelLabel}）`
        : "";
      setStatusNote(`成稿完成${modelTag}，已写入下方日记纸页`);
      setTimeout(() => setStatusNote(null), 4000);
    } catch (e) {
      setStatusNote(null);
      const msg = e instanceof Error ? e.message : "成稿失败";
      if (msg.includes("未找到本地录音文件")) {
        clearPendingVoice();
        setWarning("未找到本地录音文件，已自动清除这条失效的待重试记录。");
      } else {
        persistPendingVoice({
          ...record,
          lastWarning: msg,
        });
        if (opts?.attachOnFailure) {
          onResult({
            audioRelPath: record.audioRelPath,
            audioDurationSec: record.durationSec,
          });
        }
      }
    } finally {
      setState("idle");
    }
  };

  const pickLocalAudio = async () => {
    const picked = await window.dearday.voice.pickLocalAudioFile();
    if (picked.canceled) return;
    if (picked.existingAudioRelPath) {
      const record: PendingVoiceRecord = {
        audioRelPath: picked.existingAudioRelPath,
        durationSec: null,
        logicalDate,
        savedAt: Date.now(),
      };
      await transcribeExistingAudio(record, {
        attachOnFailure: true,
        processingNote: "正在直接复用原声并按你的文风整理成稿…",
      });
      return;
    }
    if (!picked.audioBytes) return;
    const mime = picked.mimeType || "audio/mp4";
    // Convert non-wav/mp3 files to 16kHz wav when browser supports decoding them
    if (mime !== "audio/wav" && mime !== "audio/mpeg") {
      try {
        setState("processing");
        setStatusNote("正在整理音频格式…");
        const blob = new Blob([new Uint8Array(picked.audioBytes)], {
          type: mime,
        });
        const encoded = await encodeBlobToWav16k(blob);
        await processAudioBytes(encoded.bytes, encoded.mimeType, null);
        return;
      } catch {
        // Fall back to original bytes
      }
    }
    await processAudioBytes(picked.audioBytes, mime, null);
  };

  const retryPendingTranscribe = async () => {
    if (!pendingVoice) return;
    await transcribeExistingAudio(pendingVoice);
  };

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(
      sec % 60
    ).padStart(2, "0")}`;

  const voiceShortcutDisplay = formatAcceleratorForMac(
    settings?.voiceShortcut || "CommandOrControl+Shift+R",
    true
  );

  return (
    <section className="journal-paper group mx-auto mb-6 max-w-[760px] rounded-2xl px-6 py-5 sm:px-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <div className="relative flex items-center justify-center">
            {state === "recording" && (
              <span
                className="animate-amber-breath absolute -inset-2 rounded-full"
                style={{ backgroundColor: "rgba(212, 163, 115, 0.22)" }}
              />
            )}
            <button
              type="button"
              disabled={state === "processing"}
              onClick={() => {
                if (state === "idle") void startRecording();
                else if (state === "recording") pauseRecording();
                else if (state === "paused") resumeRecording();
              }}
              aria-label={
                state === "idle"
                  ? "开始今晚语音倾诉"
                  : state === "recording"
                    ? "暂停思考"
                    : "继续补充"
              }
              className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full border transition-all duration-300 hover:scale-105 disabled:opacity-55"
              style={{
                backgroundColor:
                  state === "recording"
                    ? "var(--accent-amber)"
                    : "var(--accent-amber-soft)",
                borderColor: "rgba(212, 163, 115, 0.45)",
                color:
                  state === "recording" ? "#151311" : "var(--accent-amber)",
              }}
            >
              {state === "processing" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : state === "recording" ? (
                <Pause className="h-5 w-5" />
              ) : state === "paused" ? (
                <Play className="h-5 w-5 translate-x-0.5" />
              ) : (
                <Mic className="h-5 w-5" />
              )}
            </button>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-editorial text-base text-[var(--text-primary)]">
                {state === "idle"
                  ? "深夜语音倾诉"
                  : state === "recording"
                    ? "正在安静倾听你的声音…"
                    : state === "paused"
                      ? "已暂停，慢慢想一会儿再继续"
                      : "正在将口述沉淀为你的笔触…"}
              </span>
              {(state === "recording" || state === "paused") && (
                <span className="shrink-0 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs tabular-nums text-[var(--accent-amber)]">
                  {formatTimer(elapsedSec)}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
              {state === "idle"
                ? `随时按 ${voiceShortcutDisplay} 开口倾诉，支持「暂停思考 / 继续补充」`
                : state === "recording"
                  ? "点左侧按钮暂停思考，说完后点右侧「完成成稿」"
                  : state === "paused"
                    ? "点击继续补充下一段，或直接完成成稿"
                    : statusNote || "当晚原声会自动保存在本机"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {state === "idle" &&
            (hasVoiceReady ? (
              <button
                type="button"
                onClick={() => void pickLocalAudio()}
                className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs text-[var(--text-muted)] opacity-75 transition-all hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] hover:opacity-100 group-hover:opacity-100"
                title="选择本地语音备忘录或音频文件"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>导入录音</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate({ view: "settings", tab: "ai" })}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--accent-amber)]/40 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent-amber)] transition-colors hover:bg-[var(--accent-amber)] hover:text-[#151311]"
              >
                <span>配置语音模型</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ))}

          {(state === "recording" || state === "paused") && (
            <>
              <button
                type="button"
                onClick={
                  state === "recording" ? pauseRecording : resumeRecording
                }
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {state === "recording" ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>暂停思考</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>继续补充</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={finishRecording}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>完成成稿</span>
              </button>

              <button
                type="button"
                onClick={discardRecording}
                title="放弃本次录音"
                className="rounded-xl p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[#C28274]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {(state === "recording" || state === "paused") && (
        <div className="mt-4 flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-surface)]/65 px-4">
          {bars.map((v, i) => (
            <div
              key={i}
              className="w-1 rounded-full transition-all duration-100"
              style={{
                height: `${Math.round(v * 28)}px`,
                backgroundColor:
                  state === "recording"
                    ? "var(--accent-amber)"
                    : "var(--text-muted)",
                opacity: state === "recording" ? 0.55 + v * 0.45 : 0.4,
              }}
            />
          ))}
        </div>
      )}

      {statusNote && state === "idle" && (
        <div className="mt-3 flex items-center gap-1.5 text-xs text-[var(--accent-amber)]">
          <Check className="h-3.5 w-3.5" />
          <span>{statusNote}</span>
        </div>
      )}

      {pendingVoice && state === "idle" && (
        <div className="mt-3 flex flex-col gap-2.5 rounded-xl border border-[var(--accent-amber)]/30 bg-[var(--accent-amber-soft)]/55 px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[var(--text-primary)]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
              <span className="truncate">
                有一段刚才保存的原声尚未成稿
                {pendingVoice.durationSec && pendingVoice.durationSec > 0
                  ? `（${formatTimer(pendingVoice.durationSec)}）`
                  : ""}
              </span>
            </div>
            {pendingVoice.lastWarning && (
              <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {pendingVoice.lastWarning}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!hasAiConfigured}
              onClick={() => void retryPendingTranscribe()}
              title={
                hasAiConfigured
                  ? "使用当前「设置 → AI 模型」最新配置重新转写"
                  : "请先前往设置配置 AI 模型"
              }
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "#151311",
              }}
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试成稿</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: "settings", tab: "ai" })}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/45 hover:text-[var(--accent-amber)]"
            >
              <span>去切换模型</span>
            </button>

            <button
              type="button"
              onClick={dismissPendingVoice}
              title="忽略提示（不会删除磁盘上的原声文件）"
              className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-paper)]/70 hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
              <span>忽略</span>
            </button>
          </div>
        </div>
      )}

      {warning && (
        <div className="mt-3 rounded-xl border border-[#C28274]/35 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
          {warning}
        </div>
      )}
    </section>
  );
}
