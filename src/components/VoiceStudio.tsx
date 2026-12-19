"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
} from "lucide-react";
import type { MentionSentiment, MoodCategory } from "@/lib/types";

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

export function VoiceStudio({ logicalDate, onResult }: VoiceStudioProps) {
  const [state, setState] = useState<StudioState>("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [modelChoice, setModelChoice] = useState<"flash" | "pro">("flash");
  const [bars, setBars] = useState<number[]>(() => Array(24).fill(0.12));
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [pendingAudioPath, setPendingAudioPath] = useState<string | null>(null);
  const [pendingDuration, setPendingDuration] = useState<number | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    return () => cleanupAudioResources();
  }, [cleanupAudioResources]);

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
    setPendingAudioPath(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setWarning(
        "当前浏览器环境不支持麦克风录音，你也可以点击右侧「导入录音文件」上传语音备忘录。"
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Setup live waveform analyser
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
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
          : MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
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
          ? "未获得麦克风权限，请在浏览器地址栏允许麦克风访问。"
          : "无法启动麦克风，请检查系统音频输入设备。"
      );
    }
  }, [cleanupAudioResources, startVisualizer]);

  // Listen for global Cmd+Shift+R trigger
  useEffect(() => {
    const handler = () => {
      if (state === "idle") {
        startRecording();
      }
    };
    window.addEventListener("dearday:trigger-voice", handler);
    return () => window.removeEventListener("dearday:trigger-voice", handler);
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

  const uploadAndTranscribe = async (
    blob: Blob,
    durationSec: number | null,
    filename = "tonight.webm"
  ) => {
    setState("processing");
    setWarning(null);
    setStatusNote("正在保存原声，并按你的个人文风落笔成稿…");

    try {
      const fd = new FormData();
      fd.append("audio", blob, filename);
      fd.append("logicalDate", logicalDate);
      fd.append(
        "timezone",
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"
      );
      if (durationSec != null) fd.append("durationSec", String(durationSec));
      fd.append("model", modelChoice);

      const res = await fetch("/api/voice", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "语音处理失败");

      if (data.generated) {
        setPendingAudioPath(null);
        setStatusNote("成稿完成，已放入下方纸页，随时可自由微调");
        onResult({
          audioRelPath: data.audioRelPath,
          audioDurationSec: data.audioDurationSec ?? durationSec,
          diaryContent: data.generated.diaryContent,
          rawTranscript: data.generated.rawTranscript,
          moodLabel: data.generated.moodLabel,
          moodCategory: data.generated.moodCategory,
          mentionedPeople: data.generated.mentionedPeople,
        });
        setTimeout(() => setStatusNote(null), 4000);
      } else {
        // Audio saved locally, transcription skipped or failed
        setPendingAudioPath(data.audioRelPath);
        setPendingDuration(data.audioDurationSec ?? durationSec);
        setWarning(
          data.warning || "录音已安全保存在本地，稍后可重试成稿。"
        );
        onResult({
          audioRelPath: data.audioRelPath,
          audioDurationSec: data.audioDurationSec ?? durationSec,
        });
      }
    } catch (e) {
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

    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mimeType });
      chunksRef.current = [];
      cleanupAudioResources();
      if (blob.size < 100) {
        setWarning("录音内容过短，请重新倾诉几秒钟");
        setState("idle");
        return;
      }
      const ext = mimeType.includes("mp4") ? "m4a" : "webm";
      uploadAndTranscribe(blob, finalDuration, `tonight.${ext}`);
    };

    rec.stop();
  };

  const retryPendingTranscribe = async () => {
    if (!pendingAudioPath) return;
    setState("processing");
    setWarning(null);
    setStatusNote("正在重新唤醒 Gemini 按你的文风成稿…");
    try {
      const res = await fetch("/api/voice/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioRelPath: pendingAudioPath,
          logicalDate,
          timezone:
            Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai",
          model: modelChoice,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "成稿失败");

      onResult({
        audioRelPath: pendingAudioPath,
        audioDurationSec: pendingDuration,
        diaryContent: data.generated.diaryContent,
        rawTranscript: data.generated.rawTranscript,
        moodLabel: data.generated.moodLabel,
        moodCategory: data.generated.moodCategory,
        mentionedPeople: data.generated.mentionedPeople,
      });
      setPendingAudioPath(null);
      setStatusNote("成稿完成，已写入下方日记纸页");
      setTimeout(() => setStatusNote(null), 4000);
    } catch (e) {
      setWarning(e instanceof Error ? e.message : "成稿失败");
    } finally {
      setState("idle");
    }
  };

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(
      sec % 60
    ).padStart(2, "0")}`;

  return (
    <section className="journal-paper mx-auto mb-6 max-w-[760px] rounded-2xl px-6 py-5 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* Left: Breathing Microphone Orb + Prompt */}
        <div className="flex items-center gap-4">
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
                if (state === "idle") startRecording();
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
              className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full border transition-all duration-300 hover:scale-105 disabled:opacity-50"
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

          <div>
            <div className="flex items-center gap-2">
              <span className="font-editorial text-base text-[var(--text-primary)]">
                {state === "idle"
                  ? "深夜语音倾诉舱"
                  : state === "recording"
                    ? "正在安静倾听你的声音…"
                    : state === "paused"
                      ? "已暂停，慢慢想一会儿再继续"
                      : "正在将口述沉淀为你的笔触…"}
              </span>
              {(state === "recording" || state === "paused") && (
                <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs tabular-nums text-[var(--accent-amber)]">
                  {formatTimer(elapsedSec)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {state === "idle"
                ? "不用打腹稿，支持随时「暂停思考」再「继续补充」，忠实模仿你的亲笔文风，拒绝 AI 腔"
                : state === "recording"
                  ? "点左侧按钮暂停思考，说完后点右侧「完成成稿」"
                  : state === "paused"
                    ? "点击播放键继续补充下一段，或直接完成成稿"
                    : statusNote || "原声会自动留存在本地 audios 目录"}
            </p>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {state === "idle" && (
            <>
              <select
                value={modelChoice}
                onChange={(e) =>
                  setModelChoice(e.target.value as "flash" | "pro")
                }
                title="选择语音成稿模型"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] outline-none"
              >
                <option value="flash">Gemini 2.5 Flash · 极速</option>
                <option value="pro">Gemini 2.5 Pro · 细腻</option>
              </select>

              <input
                ref={fileUploadRef}
                type="file"
                accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    uploadAndTranscribe(file, null, file.name);
                  }
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileUploadRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                title="上传手机语音备忘录或本地音频文件"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>导入音频</span>
              </button>
            </>
          )}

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

      {/* Organic Live Amber Waveform when recording or paused */}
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

      {/* Gentle Status / Warning Feedback */}
      {statusNote && state === "idle" && (
        <div className="mt-3 flex items-center gap-1.5 text-xs text-[var(--accent-amber)]">
          <Check className="h-3.5 w-3.5" />
          <span>{statusNote}</span>
        </div>
      )}

      {warning && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C28274]/35 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
          <span>{warning}</span>
          {pendingAudioPath && (
            <button
              type="button"
              onClick={retryPendingTranscribe}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-paper)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)]"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试成稿</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
