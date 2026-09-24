"use client";

import { useId, useState } from "react";
import { ArrowUpRight, Clock, FileText, FolderOpen } from "lucide-react";
import { cn } from "@/lib/utils";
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
}: {
  points: DocTrendPoint[];
  hovered: number | null;
  onHover: (i: number | null) => void;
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
    <div className="relative h-16 w-full">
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

/* ── 次级指标行 ─────────────────────────────────────────────────────────────── */

function MetricRow({
  icon,
  tone,
  label,
  children,
}: {
  icon: React.ReactNode;
  /** 图标色块的配色，跟着指标语义走 */
  tone: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 px-5 py-2.5">
      <span
        className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", tone)}
        aria-hidden
      >
        {icon}
      </span>
      <span className="shrink-0 text-xs text-slate-500 dark:text-stone-400">{label}</span>
      <span className="ml-auto min-w-0 truncate text-right">{children}</span>
    </div>
  );
}

/* ── 概览区 ─────────────────────────────────────────────────────────────────── */

interface KbStatsProps {
  stats: KnowledgeBaseStats | null;
  /** 重新拉取时保留上一次的渲染并降透明度，不闪骨架屏 */
  refreshing?: boolean;
}

/**
 * 概览区：左侧主指标（文档总数 + 近 14 天面积图），右侧三条次级指标。
 *
 * 刻意不做成 N 张等宽等高的卡片——「文档总数」和「最近更新」的信息量本来就不对等，
 * 摊平成一样大的方块，读的人得先把四块都扫一遍才知道哪个是重点。
 * 一主三从 + 细分隔线，视线进去先落在最大的那个数字上。
 */
export function KbStats({ stats, refreshing = false }: KbStatsProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (!stats) return <KbStatsSkeleton />;

  const active = hovered === null ? null : stats.doc_trend[hovered];

  return (
    <div
      className={cn(
        "glass-panel flex flex-col overflow-hidden transition-opacity lg:flex-row lg:items-stretch",
        refreshing && "opacity-60",
      )}
    >
      {/* 主指标 */}
      <div className="relative flex min-w-0 flex-1 flex-col justify-center gap-2.5 px-5 py-4">
        {/* 极淡的品牌色光晕，给主数字一点纵深；再重就会在暖底上发脏 */}
        <div
          className="pointer-events-none absolute -left-8 -top-12 h-32 w-44 rounded-full bg-brand-400/10 blur-3xl dark:bg-brand-500/10"
          aria-hidden
        />
        <div className="relative flex items-baseline justify-between gap-3">
          <span className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-stone-400">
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
        <p className="relative text-[2rem] font-semibold leading-none tracking-tight text-brand-800 tabular-nums dark:text-brand-200">
          {formatCompact(stats.doc_total)}
        </p>
        <TrendChart points={stats.doc_trend} hovered={hovered} onHover={setHovered} />
      </div>

      {/* 次级指标：宽屏（lg）是右栏竖排，中屏（sm）并排三格，窄屏堆叠。
          中屏不竖排是因为那一档卡片还是整宽的，竖排会变成「标签贴左、数值贴右」的
          超长空行，读起来得横跨半个屏幕 */}
      <div className="grid grid-cols-1 divide-y divide-brand-100/70 border-t border-brand-100/70 dark:divide-brand-500/20 dark:border-brand-500/20 sm:grid-cols-3 sm:divide-x sm:divide-y-0 lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:justify-center lg:divide-x-0 lg:divide-y lg:border-l lg:border-t-0">
        <MetricRow
          icon={<FolderOpen className="h-3.5 w-3.5" />}
          tone="bg-brand-100 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"
          label="知识库"
        >
          <span className="text-lg font-semibold tracking-tight text-brand-800 tabular-nums dark:text-brand-200">
            {formatCompact(stats.kb_total)}
          </span>
        </MetricRow>

        <MetricRow
          icon={<ArrowUpRight className="h-3.5 w-3.5" />}
          tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
          label="今日新增"
        >
          {stats.doc_today > 0 ? (
            <span className="text-lg font-semibold tracking-tight text-emerald-600 tabular-nums dark:text-emerald-400">
              +{formatCompact(stats.doc_today)}
            </span>
          ) : (
            /* 0 也照常显示，只是压暗——留白会让人怀疑是没数据还是没加载。
               压到 slate-400 为止：再淡一档就和背景糊在一起，看着像渲染坏了 */
            <span className="text-lg font-semibold tracking-tight text-slate-400 tabular-nums dark:text-stone-500">
              0
            </span>
          )}
        </MetricRow>

        <MetricRow
          icon={<Clock className="h-3.5 w-3.5" />}
          tone="bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400"
          label="最近更新"
        >
          <span className="text-sm font-medium text-brand-800 dark:text-brand-200">
            {formatRelative(stats.last_updated_at)}
          </span>
        </MetricRow>
      </div>
    </div>
  );
}

export function KbStatsSkeleton() {
  return (
    <div className="glass-panel flex flex-col overflow-hidden lg:flex-row">
      <div className="flex flex-1 flex-col gap-2.5 px-5 py-4">
        <div className="skeleton-block h-4 w-24" />
        <div className="skeleton-block h-8 w-32" />
        <div className="skeleton-block h-16 w-full" />
      </div>
      <div className="grid grid-cols-1 gap-2 border-t border-brand-100/70 px-5 py-3 dark:border-brand-500/20 sm:grid-cols-3 lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:justify-center lg:border-l lg:border-t-0">
        <div className="skeleton-block h-7 w-full" />
        <div className="skeleton-block h-7 w-full" />
        <div className="skeleton-block h-7 w-full" />
      </div>
    </div>
  );
}
