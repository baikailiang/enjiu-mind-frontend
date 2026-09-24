"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, FileText, Film, Headphones, Play } from "lucide-react";
import type { RagSource } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * 参考溯源面板：平铺展示本轮回答依据的全部素材。
 * 音视频卡片带播放按钮（一键唤起播放器并跳转时间点），文本卡片可展开
 * 查看完整切片原文、页码/段落与相似度。
 */

function SourceOrigin({ source }: { source: RagSource }) {
  if (source.doc_type === "audio" || source.doc_type === "video") {
    return (
      <span className="text-violet-600 dark:text-violet-300">
        {source.formatted_time ?? "无时间戳"}
      </span>
    );
  }
  if (source.page_number) return <span>第 {source.page_number} 页</span>;
  if (source.section) return <span className="truncate">{source.section}</span>;
  if (typeof source.paragraph_index === "number") {
    return <span>第 {source.paragraph_index + 1} 段</span>;
  }
  return <span>文档</span>;
}

function SourceCard({
  index,
  source,
  onPlay,
}: {
  index: number;
  source: RagSource;
  onPlay: (source: RagSource) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isMedia = source.doc_type === "audio" || source.doc_type === "video";

  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-2.5 transition-colors",
        isMedia
          ? "border-violet-200/80 bg-violet-50/40 dark:border-violet-500/25 dark:bg-violet-500/10"
          : "border-brand-100 dark:border-brand-500/25 bg-brand-50/40 dark:bg-brand-500/10"
      )}
    >
      <div className="flex items-start gap-2">
        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/80 text-xs font-semibold text-slate-500 shadow-sm dark:bg-white/10 dark:text-stone-300">
          {index}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {source.doc_type === "video" ? (
              <Film className="h-3.5 w-3.5 shrink-0 text-violet-500" aria-hidden />
            ) : source.doc_type === "audio" ? (
              <Headphones className="h-3.5 w-3.5 shrink-0 text-violet-500" aria-hidden />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden />
            )}
            <span
              className="truncate text-sm font-medium text-slate-700 dark:text-stone-200"
              title={source.doc_name}
            >
              {source.doc_name}
            </span>
            <span className="ml-auto shrink-0 text-xs tabular-nums text-slate-400 dark:text-stone-500">
              {(source.score * 100).toFixed(0)}%
            </span>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-stone-400">
            <SourceOrigin source={source} />
            {source.speakers && <span className="truncate">· {source.speakers}</span>}
          </p>
          <p
            className={cn(
              "mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-stone-400",
              !expanded && "line-clamp-2"
            )}
          >
            {source.snippet}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {isMedia && (
            <button
              type="button"
              onClick={() => onPlay(source)}
              className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2 py-1 text-xs font-medium text-white transition-colors hover:bg-violet-700 dark:bg-violet-500 dark:hover:bg-violet-400"
            >
              <Play className="h-3 w-3" aria-hidden />
              播放
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-xs text-slate-400 transition-colors hover:text-brand-600 dark:text-stone-500 dark:hover:text-brand-300"
          >
            {expanded ? (
              <>
                收起 <ChevronUp className="h-3 w-3" aria-hidden />
              </>
            ) : (
              <>
                原文 <ChevronDown className="h-3 w-3" aria-hidden />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SourcesPanel({
  sources,
  onPlay,
}: {
  sources: RagSource[];
  onPlay: (source: RagSource) => void;
}) {
  if (sources.length === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs font-medium text-slate-400 dark:text-stone-500">
        参考溯源 · {sources.length} 条
      </p>
      <div className="grid gap-2">
        {sources.map((source, index) => (
          <SourceCard key={`${source.chunk_id}-${index}`} index={index + 1} source={source} onPlay={onPlay} />
        ))}
      </div>
    </div>
  );
}
