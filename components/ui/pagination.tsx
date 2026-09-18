"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** 页码列表里的省略号占位 */
type Gap = { gap: true; key: string };
type Slot = number | Gap;

/**
 * 生成页码槽位：首末页恒显示，当前页两侧各留一个，中间用省略号收起。
 * 总页数不多时全部铺开，避免出现「1 … 2」这种没意义的折叠。
 */
export function pageSlots(page: number, totalPages: number): Slot[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const shown = new Set<number>([1, totalPages]);
  for (let p = page - 1; p <= page + 1; p++) {
    if (p >= 1 && p <= totalPages) shown.add(p);
  }
  // 靠边时把窗口补满，让控件宽度保持稳定
  if (page <= 3) [2, 3, 4].forEach((p) => shown.add(p));
  if (page >= totalPages - 2) {
    [totalPages - 3, totalPages - 2, totalPages - 1].forEach((p) => shown.add(p));
  }

  const sorted = [...shown].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const slots: Slot[] = [];
  sorted.forEach((p, i) => {
    const prev = sorted[i - 1];
    if (prev !== undefined && p - prev > 1) {
      slots.push({ gap: true, key: `gap-${prev}-${p}` });
    }
    slots.push(p);
  });
  return slots;
}

interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** 右侧的汇总文案，例如「共 42 个知识库」 */
  summary?: React.ReactNode;
  className?: string;
}

const arrowClass =
  "flex h-8 w-8 items-center justify-center rounded-lg border border-brand-200/70 dark:border-brand-500/30 bg-white/70 dark:bg-white/5 text-slate-500 dark:text-stone-400 transition-colors hover:border-brand-300 dark:hover:border-brand-400/50 hover:bg-white dark:hover:bg-white/15 hover:text-brand-700 dark:hover:text-brand-300 disabled:cursor-not-allowed disabled:border-brand-100 dark:disabled:border-brand-500/30 disabled:text-slate-300 dark:disabled:text-stone-600 disabled:hover:border-brand-100 dark:disabled:hover:border-brand-500/30 disabled:hover:bg-white/70 dark:disabled:hover:bg-white/5";

export function Pagination({
  page,
  totalPages,
  onPageChange,
  summary,
  className,
}: PaginationProps) {
  if (totalPages <= 1) {
    return summary ? (
      <div className={cn("flex items-center justify-end", className)}>
        <span className="text-xs text-slate-400 dark:text-stone-500">{summary}</span>
      </div>
    ) : null;
  }

  return (
    <nav
      aria-label="知识库分页"
      className={cn("flex flex-wrap items-center justify-between gap-3", className)}
    >
      <span className="text-xs text-slate-400 dark:text-stone-500">{summary}</span>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={arrowClass}
          disabled={page <= 1}
          aria-label="上一页"
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {pageSlots(page, totalPages).map((slot) =>
          typeof slot === "number" ? (
            <button
              key={slot}
              type="button"
              aria-label={`第 ${slot} 页`}
              aria-current={slot === page ? "page" : undefined}
              onClick={() => onPageChange(slot)}
              className={cn(
                "h-8 min-w-8 rounded-lg px-2 text-sm transition-colors",
                slot === page
                  ? "bg-brand-600 font-semibold text-white shadow-sm dark:bg-brand-700"
                  : "border border-brand-200/70 dark:border-brand-500/30 bg-white/70 dark:bg-white/5 text-slate-600 dark:text-stone-300 hover:border-brand-300 dark:hover:border-brand-400/50 hover:bg-white dark:hover:bg-white/15 hover:text-brand-700 dark:hover:text-brand-300"
              )}
            >
              {slot}
            </button>
          ) : (
            <span key={slot.key} className="px-1 text-slate-300 dark:text-stone-600" aria-hidden>
              …
            </span>
          )
        )}

        <button
          type="button"
          className={arrowClass}
          disabled={page >= totalPages}
          aria-label="下一页"
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </nav>
  );
}
