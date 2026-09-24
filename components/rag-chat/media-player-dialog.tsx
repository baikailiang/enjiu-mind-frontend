"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buildMediaUrl, fetchMediaToken, getMediaTokenWithCache, type RagSource } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * 音视频引用播放器：加载后自动 Seek 到切片起始时间并播放。
 *
 * - 鉴权：src 里带短时效媒体 token；token 过期（401）自动换发并重载一次
 * - 文稿：卡片展示该切片的转写文本，播放进度落在片段区间内时高亮
 * - 缺时间戳的存量数据从 00:00 开始播放（后端已把 start_time 置 null）
 */
export function MediaPlayerDialog({
  source,
  onOpenChange,
}: {
  source: RagSource | null;
  onOpenChange: (open: boolean) => void;
}) {
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const [mediaToken, setMediaToken] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [retry, setRetry] = useState(false);
  const [inSegment, setInSegment] = useState(false);

  const isVideo = source?.doc_type === "video";
  const start = source?.start_time ?? 0;
  const end = source?.end_time ?? null;

  // 打开时换发媒体 token（带缓存，避免每次播放都请求）
  useEffect(() => {
    if (!source?.media_url) return;
    let alive = true;
    setTokenError(null);
    setRetry(false);
    setMediaToken(null);
    getMediaTokenWithCache()
      .then((token) => {
        if (alive) setMediaToken(token);
      })
      .catch(() => {
        if (alive) setTokenError("获取播放凭证失败，请重新打开");
      });
    return () => {
      alive = false;
    };
  }, [source]);

  // 元数据就绪即 Seek 到片段起点并播放
  const handleLoadedMetadata = useCallback(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.currentTime = start;
    void el.play().catch(() => {
      // 自动播放被浏览器策略拦下（极少见，video 带静音例外少）：不打断弹窗，
      // 用户手动点播放即可，进度已停在片段起点
    });
  }, [start]);

  // 播放进度用于文稿卡片高亮：落在 [start, end] 区间内视为「正在播这段」
  const handleTimeUpdate = useCallback(() => {
    const el = mediaRef.current;
    if (!el) return;
    const at = el.currentTime;
    setInSegment(end === null ? at >= start - 0.5 : at >= start - 0.5 && at <= end + 0.5);
  }, [start, end]);

  // token 过期（media 返回 401 -> error 事件）：绕过缓存强换一个新 token；
  // 新 src 字符串不同，React 重渲染即触发重载，仍停在片段起点
  const handleMediaError = useCallback(() => {
    if (retry) return;
    setRetry(true);
    fetchMediaToken()
      .then(({ token }) => setMediaToken(`${token}&r=${Date.now()}`))
      .catch(() => setTokenError("播放凭证已过期且换发失败，请重新打开"));
  }, [retry]);

  const open = source !== null && Boolean(source.media_url);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-slate-100 dark:border-white/10 px-6 pb-3 pt-5">
          <DialogTitle className="flex items-center gap-2 text-base">
            {isVideo ? "视频片段" : "音频片段"}
            <span className="max-w-[320px] truncate font-normal text-slate-500 dark:text-stone-400" title={source?.doc_name}>
              {source?.doc_name}
            </span>
            {source?.formatted_time && (
              <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                {source.formatted_time}
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="mt-1">
            播放器已定位到片段起点
            {source && !source.start_time ? "（该片段无时间戳，从 00:00 播放）" : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
          {tokenError ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/15 p-3 text-sm text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              {tokenError}
            </div>
          ) : !mediaToken || !source?.media_url ? (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400 dark:text-stone-500">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在获取播放凭证…
            </p>
          ) : (
            isVideo ? (
              <video
                ref={mediaRef}
                src={buildMediaUrl(source.media_url!, mediaToken)}
                controls
                autoPlay
                playsInline
                preload="metadata"
                className="max-h-[52vh] w-full rounded-xl bg-black"
                onLoadedMetadata={handleLoadedMetadata}
                onTimeUpdate={handleTimeUpdate}
                onError={handleMediaError}
              />
            ) : (
              <audio
                ref={mediaRef}
                src={buildMediaUrl(source.media_url!, mediaToken)}
                controls
                autoPlay
                preload="metadata"
                className="w-full"
                onLoadedMetadata={handleLoadedMetadata}
                onTimeUpdate={handleTimeUpdate}
                onError={handleMediaError}
              />
            )
          )}

          {/* 转写文稿卡片：播放进行到该片段时高亮 */}
          <div
            className={cn(
              "rounded-xl border px-3 py-2.5 transition-colors",
              inSegment
                ? "border-violet-300 bg-violet-50/70 dark:border-violet-500/40 dark:bg-violet-500/10"
                : "border-slate-100 bg-slate-50/70 dark:border-white/10 dark:bg-white/5"
            )}
          >
            <p className="mb-1 text-xs font-medium text-slate-500 dark:text-stone-400">
              该片段转写文稿
              {source?.speakers ? ` · ${source.speakers}` : ""}
            </p>
            <p className="max-h-40 overflow-y-auto text-sm leading-relaxed text-slate-700 dark:text-stone-200">
              {source?.snippet || "（无转写内容）"}
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
