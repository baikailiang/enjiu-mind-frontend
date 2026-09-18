"use client";

import { useState } from "react";
import { ArrowUpRight, CalendarDays, Clock, FileText, FolderOpen } from "lucide-react";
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
    d.getDate()
  ).padStart(2, "0")}`;
}

/* ── 迷你趋势图 ─────────────────────────────────────────────────────────────── */

/**
 * 近 14 天导入量。最后一根（今天）用蓝色强调，其余为去强调灰。
 * 悬停只是补充细节：总数和今日新增文档数在卡片上都有直接标注，不依赖 tooltip 才能读到。
 */
function Sparkline({ points }: { points: DocTrendPoint[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.count));
  const active = hovered === null ? null : points[hovered];
  const total = points.reduce((sum, p) => sum + p.count, 0);

  return (
    <div>
      <div
        className="flex h-12 items-end gap-[2px]"
        role="img"
        aria-label={`近 ${points.length} 天共新增 ${total} 个文档`}
        onMouseLeave={() => setHovered(null)}
      >
        {points.map((p, i) => {
          const isToday = i === points.length - 1;
          return (
            <div
              key={p.date}
              onMouseEnter={() => setHovered(i)}
              className="flex h-full flex-1 cursor-default items-end"
            >
              <span
                className={cn(
                  "w-full rounded-t transition-colors",
                  isToday
                    ? "bg-brand-600 dark:bg-brand-500"
                    : hovered === i
                      ? "bg-brand-300 dark:bg-brand-500/25"
                      : "bg-brand-200/70 dark:bg-brand-500/25"
                )}
                style={{ height: `${Math.max(p.count === 0 ? 3 : 10, (p.count / max) * 100)}%` }}
              />
            </div>
          );
        })}
      </div>

      {/* 高度固定，悬停时只换文字，避免卡片跳动 */}
      <p className="mt-2 h-4 text-xs text-slate-400 dark:text-stone-500" aria-hidden>
        {active ? `${active.date.slice(5)} · 新增 ${active.count} 个文档` : `近 ${points.length} 天导入趋势`}
      </p>
    </div>
  );
}

/* ── 瓦片 ───────────────────────────────────────────────────────────────────── */

interface TileProps {
  icon: React.ReactNode;
  label: string;
  /** 窄屏时独占一整行，避免栅格里留空洞 */
  wideOnSmall?: boolean;
  children: React.ReactNode;
}

function Tile({ icon, label, wideOnSmall = false, children }: TileProps) {
  return (
    <div
      className={cn(
        "glass-panel flex flex-col justify-center gap-2 p-4",
        wideOnSmall && "sm:col-span-2 lg:col-span-1"
      )}
    >
      <div className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-stone-400">
        <span className="text-slate-400 dark:text-stone-500">{icon}</span>
        {label}
      </div>
      <div>{children}</div>
    </div>
  );
}

/* ── 概览区 ─────────────────────────────────────────────────────────────────── */

interface KbStatsProps {
  stats: KnowledgeBaseStats | null;
  /** 重新拉取时保留上一次的渲染并降透明度，不闪骨架屏 */
  refreshing?: boolean;
}

export function KbStats({ stats, refreshing = false }: KbStatsProps) {
  if (!stats) return <KbStatsSkeleton />;

  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-5",
        refreshing && "opacity-60"
      )}
    >
      {/* 主指标：比其它瓦片多一层品牌色渐变，把视线先带到这个数字上 */}
      <div className="glass-panel bg-gradient-to-br from-brand-100/70 via-white/80 to-white/70 dark:from-brand-500/15 dark:via-white/5 dark:to-white/5 p-5 sm:col-span-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-slate-500 dark:text-stone-400">
          <FileText className="h-3.5 w-3.5 text-brand-600 dark:text-brand-300" />
          文档总数
        </div>
        <p className="mt-1 text-[2.25rem] font-semibold leading-tight tracking-tight text-brand-800 dark:text-brand-200">
          {formatCompact(stats.doc_total)}
        </p>
        <div className="mt-3">
          <Sparkline points={stats.doc_trend} />
        </div>
      </div>

      <Tile icon={<FolderOpen className="h-3.5 w-3.5" />} label="知识库">
        <p className="text-2xl font-semibold text-brand-800 dark:text-brand-200">{formatCompact(stats.kb_total)}</p>
      </Tile>

      <Tile icon={<CalendarDays className="h-3.5 w-3.5" />} label="今日新增文档数">
        {stats.doc_today > 0 ? (
          <p className="flex items-center gap-0.5 text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
            <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
            {formatCompact(stats.doc_today)}
          </p>
        ) : (
          <p className="text-2xl font-semibold text-slate-400 dark:text-stone-500">0</p>
        )}
      </Tile>

      <Tile icon={<Clock className="h-3.5 w-3.5" />} label="最近更新" wideOnSmall>
        <p className="truncate text-lg font-semibold text-brand-800 dark:text-brand-200">
          {formatRelative(stats.last_updated_at)}
        </p>
      </Tile>
    </div>
  );
}

export function KbStatsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <div className="skeleton-block h-[164px] sm:col-span-2" />
      {Array.from({ length: 3 }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "skeleton-block h-[164px]",
            i === 2 && "sm:col-span-2 lg:col-span-1"
          )}
        />
      ))}
    </div>
  );
}
