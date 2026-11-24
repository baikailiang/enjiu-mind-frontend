"use client";

import { useId, useState } from "react";
import { Clock, FileText, FolderOpen, HardDrive } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatFileSize } from "@/components/knowledge/add-data-wizard/utils";
import type { DocTrendPoint, KnowledgeBaseStats } from "@/types/knowledge";

/** 大数字按中文习惯收敛到「万」，一万以内保留千分位 */
export function formatCompact(n: number): string {
  if (n < 10000) return n.toLocaleString("zh-CN");
  const wan = n / 10000;
  return `${wan >= 100 ? Math.round(wan) : wan.toFixed(1).replace(/\.0$/, "")}万`;
}

/** 相对时间；超过一周退回具体日期 */
export function formatRelative(iso: string | null): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const minutes = Math.floor((Date.now() - then) / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  const d = new Date(then);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

/* ── 趋势面积图 ─────────────────────────────────────────────────────────────── */

/** viewBox 只是坐标基准，实际尺寸交给外层容器（等比拉伸，线宽用 non-scaling-stroke 兜住） */
const CHART_W = 240;
const CHART_H = 64;
/** 上下留白，避免峰值贴到容器边缘被裁 */
const PAD_Y = 6;

/**
 * 近 14 天导入量面积图。
 *
 * 用面积图而不是柱状图：柱子在高 40px 的窄条里只能靠「谁高谁矮」传递信息，
 * 而面积图的斜率本身就能读出趋势，主指标这一块才立得住。
 * 今天的点单独标出来——它是这张图里唯一「还没定型」的数据，值得一个锚点。
 */
function TrendChart({
  points,
  hovered,
  onHover,
  compact = false,
}: {
  points: DocTrendPoint[];
  hovered: number | null;
  onHover: (i: number | null) => void;
  /** 嵌在指标格里时用迷你高度；独立展示时保留完整高度 */
  compact?: boolean;
}) {
  // useId 会带冒号，直接拼进 url(#…) 在某些浏览器里解析不出来，去掉
  const gradientId = `kb-trend-${useId().replace(/:/g, "")}`;
  const n = points.length;
  if (n === 0) return null;

  const max = Math.max(1, ...points.map((p) => p.count));
  const usable = CHART_H - PAD_Y * 2;
  const coords = points.map((p, i) => ({
    x: n === 1 ? CHART_W / 2 : (i / (n - 1)) * CHART_W,
    y: CHART_H - PAD_Y - (p.count / max) * usable,
  }));
  const line = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");
  const area = `${line} L${CHART_W} ${CHART_H} L0 ${CHART_H} Z`;
  const today = coords[n - 1];

  return (
    <div className={compact ? "relative h-7 w-full" : "relative h-16 w-full"}>
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full text-brand-500 dark:text-brand-400"
        aria-hidden
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.45" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gradientId})`} />
        <path
          d={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {/* 悬停竖向指示线。用 HTML 元素而不是 SVG：svg 被非等比拉伸过，
          画在里面的圆和线会被压扁、拉粗 */}
      {hovered !== null && (
        <span
          className="pointer-events-none absolute inset-y-0 w-px bg-brand-400/50 dark:bg-brand-400/40"
          style={{ left: `${(coords[hovered].x / CHART_W) * 100}%` }}
        />
      )}

      {/* 今天：唯一一个「还会变」的数据点，给个锚点 */}
      <span
        className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-500 ring-4 ring-brand-500/15 dark:bg-brand-400 dark:ring-brand-400/20"
        style={{
          left: `${(today.x / CHART_W) * 100}%`,
          top: `${(today.y / CHART_H) * 100}%`,
        }}
      />

      {/* 命中层：逐格均分，省去鼠标坐标换算（容器被拉伸过，算不准） */}
      <div className="absolute inset-0 flex" onMouseLeave={() => onHover(null)}>
        {points.map((p, i) => (
          <div key={p.date} className="flex-1" onMouseEnter={() => onHover(i)} />
        ))}
      </div>
    </div>
  );
}

/* ── 概览区 ─────────────────────────────────────────────────────────────────── */

interface KbStatsProps {
  stats: KnowledgeBaseStats | null;
  /** 重新拉取时保留上一次的渲染并降透明度，不闪骨架屏 */
  refreshing?: boolean;
  /** 嵌在整页工作台里：去掉自己的卡片边框，只保留与上下区块的分隔线 */
  embedded?: boolean;
  /** 分类数量：只用于「知识库」格下方的说明文案 */
  categoryCount?: number;
}

/**
 * 概览区：四格指标条（知识库 / 文档总数 / 存储占用 / 最近更新）。
 *
 * 四格用 1px 间隙露出底色当分隔线：换行时也不会出现「这一行第一格多一条左边框」
 * 这种接缝问题。文档总数占宽一些，趋势图缩到数字右侧，不再独占一块高度。
 */
export function KbStats({ stats, refreshing = false, embedded = false, categoryCount }: KbStatsProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (!stats) return <KbStatsSkeleton embedded={embedded} />;

  const active = hovered === null ? null : stats.doc_trend[hovered];
  const cell = "flex min-w-0 flex-col justify-center gap-1.5 bg-[#fffdfa]/95 px-4 py-3.5 dark:bg-[#131c28]/95 sm:px-5 sm:py-4";
  const label = "flex items-center gap-1.5 text-[11.5px] text-slate-500 dark:text-stone-400";
  const note = "text-[11.5px] text-slate-400 dark:text-stone-500";
  const num = "text-[25px] font-semibold leading-none tracking-tight text-brand-800 tabular-nums dark:text-brand-200";

  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden transition-opacity lg:grid-cols-[1.15fr_1fr_1fr_1fr]",
        embedded
          ? "border-b border-brand-100/70 bg-brand-100/60 dark:border-white/10 dark:bg-white/10"
          : "rounded-2xl border border-brand-100/70 bg-brand-100/60 shadow-[0_1px_2px_rgba(20,30,50,0.04),0_10px_28px_-18px_rgba(20,30,50,0.25)] dark:border-white/10 dark:bg-white/10",
        refreshing && "opacity-60",
      )}
    >
      <div className={cell}>
        <span className={label}>
          <FolderOpen className="h-3.5 w-3.5 text-brand-500 dark:text-brand-400" aria-hidden />
          知识库
        </span>
        <p className={num}>{formatCompact(stats.kb_total)}</p>
        <span className={note}>
          {categoryCount && categoryCount > 0 ? `覆盖 ${categoryCount} 个分类` : "全部分类"}
        </span>
      </div>

      <div className={cell}>
        <div className="flex items-baseline justify-between gap-3">
          <span className={label}>
            <FileText className="h-3.5 w-3.5 text-brand-500 dark:text-brand-400" aria-hidden />
            文档总数
          </span>
          {/* 高度固定：悬停时只换文字，整块不跳 */}
          <span className="h-4 truncate text-[11px] leading-4 text-slate-400 dark:text-stone-500">
            {active
              ? `${active.date.slice(5)} · 新增 ${active.count} 个`
              : `近 ${stats.doc_trend.length} 天趋势`}
          </span>
        </div>
        <div className="flex items-end gap-3">
          <p className={num}>{formatCompact(stats.doc_total)}</p>
          <div className="ml-auto w-24">
            <TrendChart compact points={stats.doc_trend} hovered={hovered} onHover={setHovered} />
          </div>
        </div>
        <span className={note}>
          今日新增{" "}
          <b className="font-semibold text-emerald-600 dark:text-emerald-400">
            +{formatCompact(stats.doc_today)}
          </b>
        </span>
      </div>

      <div className={cell}>
        <span className={label}>
          <HardDrive className="h-3.5 w-3.5 text-violet-500 dark:text-violet-400" aria-hidden />
          存储占用
        </span>
        <p className={num}>{formatFileSize(stats.total_size)}</p>
        <span className={note}>原文与解析产物</span>
      </div>

      <div className={cell}>
        <span className={label}>
          <Clock className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" aria-hidden />
          最近更新
        </span>
        <p className="text-[21px] font-semibold leading-tight tracking-tight text-brand-800 dark:text-brand-200">
          {formatRelative(stats.last_updated_at)}
        </p>
        <span className={note}>最近一次变更</span>
      </div>
    </div>
  );
}

export function KbStatsSkeleton({ embedded = false }: { embedded?: boolean }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden lg:grid-cols-[1.15fr_1fr_1fr_1fr]",
        embedded
          ? "border-b border-brand-100/70 bg-brand-100/60 dark:border-white/10 dark:bg-white/10"
          : "rounded-2xl border border-brand-100/70 bg-brand-100/60 dark:border-white/10 dark:bg-white/10"
      )}
    >
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="flex flex-col justify-center gap-2 bg-[#fffdfa]/95 px-5 py-4 dark:bg-[#131c28]/95"
        >
          <div className="skeleton-block h-3.5 w-20 rounded" />
          <div className="skeleton-block h-6 w-24 rounded" />
          <div className="skeleton-block h-3 w-28 rounded" />
        </div>
      ))}
    </div>
  );
}
