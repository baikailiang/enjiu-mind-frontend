"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  FileAudio,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";

import {
  apiUrl,
  fetchMediaToken,
  getMediaTokenWithCache,
} from "@/lib/api";

/**
 * 详情页音视频预览：走 /chat/media 的 Range 流式播放，不把原文件整体读进内存。
 *
 * token 过期/播放失败时换发一次新 token；仍然失败则提示下载原文件。
 */
export function MediaPreview({
  taskId,
  filename,
  kind,
}: {
  taskId: string;
  filename: string;
  kind: "audio" | "video";
}) {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    let alive = true;
    setToken(null);
    setError(null);
    setRetried(false);
    getMediaTokenWithCache()
      .then((next) => {
        if (alive) setToken(next);
      })
      .catch(() => {
        if (alive) setError("获取播放凭证失败，请下载原文件查看");
      });
    return () => {
      alive = false;
    };
  }, [taskId]);

  const handleError = useCallback(() => {
    if (retried) {
      setError("该音视频暂时无法播放，请下载原文件查看");
      return;
    }
    setRetried(true);
    fetchMediaToken()
      .then(({ token: next }) => setToken(next))
      .catch(() => setError("播放凭证已过期且换发失败，请下载原文件查看"));
  }, [retried]);

  if (!token && !error) {
    return (
      <div className="flex h-full items-center justify-center gap-2 py-16 text-sm text-slate-500 dark:text-stone-400">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        正在准备音视频…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-16 text-center text-sm text-slate-400 dark:text-stone-500">
        <AlertCircle className="h-8 w-8 text-amber-500/70" aria-hidden />
        {error}
      </div>
    );
  }

  const src = `${apiUrl(`/chat/media/${encodeURIComponent(taskId)}`)}?token=${encodeURIComponent(
    token ?? "",
  )}`;

  if (kind === "video") {
    return (
      <div className="flex h-full min-h-[420px] w-full items-center justify-center bg-black p-3">
        <video
          key={src}
          src={src}
          controls
          playsInline
          preload="metadata"
          onError={handleError}
          title={filename}
          className="max-h-[78vh] w-full max-w-7xl rounded-lg bg-black object-contain"
        />
      </div>
    );
  }

  return <AudioPlayer key={src} src={src} filename={filename} onError={handleError} />;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/** 大尺寸音频播放器：播放按钮、进度、倍速、±15 秒、音量 */
function AudioPlayer({
  src,
  filename,
  onError,
}: {
  src: string;
  filename: string;
  onError: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = rate;
    audio.volume = volume;
    audio.muted = muted;
  }, [rate, volume, muted]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, []);

  const seekTo = useCallback((next: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(next, audio.duration || next));
    setCurrent(audio.currentTime);
  }, []);

  const skip = useCallback(
    (delta: number) => {
      const audio = audioRef.current;
      if (audio) seekTo(audio.currentTime + delta);
    },
    [seekTo],
  );

  const cycleRate = useCallback(() => {
    const rates = [1, 1.25, 1.5, 2, 0.75];
    setRate((currentRate) => {
      const index = rates.indexOf(currentRate);
      return rates[(index + 1) % rates.length];
    });
  }, []);

  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="w-full max-w-5xl rounded-3xl border border-brand-100/70 bg-white/70 p-6 shadow-[0_18px_50px_-30px_rgba(20,30,50,0.35)] dark:border-white/10 dark:bg-white/5">
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={(event) => {
            const value = event.currentTarget.duration;
            setDuration(Number.isFinite(value) ? value : 0);
          }}
          onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={onError}
          className="hidden"
        />

        <div className="flex items-center gap-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-100 to-brand-50 text-brand-600 dark:from-brand-500/25 dark:to-brand-500/10 dark:text-brand-300">
            <FileAudio className="h-9 w-9" aria-hidden />
          </div>
          <div className="min-w-0">
            <p
              className="truncate text-base font-semibold text-slate-800 dark:text-stone-100"
              title={filename}
            >
              {filename}
            </p>
            <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
              音频文件 · 支持拖动进度和倍速播放
            </p>
          </div>
        </div>

        <div className="mt-8 flex items-center gap-3">
          <span className="w-12 shrink-0 text-right text-xs tabular-nums text-slate-400 dark:text-stone-500">
            {formatTime(current)}
          </span>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(current, duration || 0)}
            onChange={(event) => seekTo(Number(event.target.value))}
            aria-label="播放进度"
            className="h-1.5 flex-1 cursor-pointer accent-brand-500"
          />
          <span className="w-12 shrink-0 text-xs tabular-nums text-slate-400 dark:text-stone-500">
            {formatTime(duration)}
          </span>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-5">
          <button
            type="button"
            onClick={cycleRate}
            className="min-w-12 rounded-lg px-2 py-1 text-sm font-medium tabular-nums text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
            title="切换播放速度"
          >
            {rate.toFixed(1)}x
          </button>
          <button
            type="button"
            onClick={() => skip(-15)}
            aria-label="后退 15 秒"
            title="后退 15 秒"
            className="rounded-full p-2 text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
          >
            <RotateCcw className="h-5 w-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "暂停" : "播放"}
            title={playing ? "暂停" : "播放"}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg shadow-brand-600/25 transition-transform hover:scale-105 hover:bg-brand-700 dark:bg-brand-500 dark:hover:bg-brand-400"
          >
            {playing ? (
              <Pause className="h-6 w-6" aria-hidden />
            ) : (
              <Play className="ml-0.5 h-6 w-6" aria-hidden />
            )}
          </button>
          <button
            type="button"
            onClick={() => skip(15)}
            aria-label="前进 15 秒"
            title="前进 15 秒"
            className="rounded-full p-2 text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
          >
            <RotateCw className="h-5 w-5" aria-hidden />
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMuted((currentMuted) => !currentMuted)}
              aria-label={muted ? "取消静音" : "静音"}
              title={muted ? "取消静音" : "静音"}
              className="rounded-full p-2 text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
            >
              {muted ? (
                <VolumeX className="h-5 w-5" aria-hidden />
              ) : (
                <Volume2 className="h-5 w-5" aria-hidden />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(event) => {
                const next = Number(event.target.value);
                setVolume(next);
                setMuted(next === 0);
              }}
              aria-label="音量"
              className="h-1.5 w-20 cursor-pointer accent-brand-500"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
