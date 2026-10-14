"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ClipboardCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ApiError,
  getPendingAlignments,
  type PendingAlignmentCandidate,
} from "@/lib/api";

/**
 * 对齐待复核队列（本知识库）。
 *
 * 知识点与标准概念做向量对齐时，低于阈值的候选以前**直接丢弃** —— 于是
 * 「差一点就能对上」的知识点永远没人看得到，图谱的 `aligned` 计数也长期偏低。
 * 现在它们落库成有状态的队列（`kg_alignment_candidates`），这个弹窗把它读出来。
 *
 * ⚠️ **复核动作（确认对标 / 驳回）只预留了按钮，没有实现**：确认一条候选意味着
 * 往图里补一条 `RESOLVED_TO`，而「多个候选时算哪个、确认后要不要重算差距分析」
 * 是产品口径问题，后期待开发。
 */

/** 一页拉多少条：队列是给人看的，翻页比一次拉几百条实用 */
const PAGE_SIZE = 20;

export function AlignmentReviewDialog({
  kbId,
  kbName,
  open,
  onOpenChange,
}: {
  kbId: number;
  kbName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [items, setItems] = useState<PendingAlignmentCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    (nextOffset: number) => {
      let alive = true;
      setLoading(true);
      setError(null);
      getPendingAlignments({
        kbId,
        status: "pending",
        limit: PAGE_SIZE,
        offset: nextOffset,
      })
        .then((res) => {
          if (!alive) return;
          setItems(res.items);
          setTotal(res.total);
          setOffset(nextOffset);
        })
        .catch((err) => {
          if (alive) {
            setError(err instanceof ApiError ? err.message : "加载待复核队列失败");
          }
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
      return () => {
        alive = false;
      };
    },
    [kbId]
  );

  useEffect(() => {
    if (!open) {
      setItems([]);
      setTotal(0);
      setOffset(0);
      setError(null);
      return;
    }
    return load(0);
  }, [open, load]);

  const pageEnd = Math.min(offset + PAGE_SIZE, total);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[80vh] max-h-[780px] max-w-3xl flex-col overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-slate-100 px-6 pb-3 pt-5 dark:border-white/10">
          <DialogTitle className="flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden />
            对齐待复核
          </DialogTitle>
          <DialogDescription asChild>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className="max-w-[280px] truncate text-sm font-medium text-slate-700 dark:text-stone-200"
                title={kbName}
              >
                {kbName ?? `知识库 ${kbId}`}
              </span>
              {!error && (
                <span className="text-xs text-slate-400 dark:text-stone-500">
                  共 {total} 条待复核
                  {total > 0 ? ` · 当前第 ${offset + 1}–${pageEnd} 条` : ""}
                </span>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        {/* 复核动作还没做：常驻说明，而不是只藏在按钮的 title 里 */}
        <div className="mx-6 mt-3 flex shrink-0 items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden />
          <p className="text-[12px] leading-relaxed text-amber-800 dark:text-amber-200">
            这里只做查询：把没对齐到标准概念、但拿到了候选的知识点列出来，
            免得它们被悄悄丢掉。复核动作（确认对标 / 驳回）后期待开发 ——
            确认一条候选要往图里补对标关系，涉及「多个候选算哪个、要不要重算技能差距」，
            需要先把产品口径定下来。
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
          {loading && (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500 dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在加载待复核队列…
            </p>
          )}
          {error && !loading && (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
              <p className="text-sm text-slate-600 dark:text-stone-300">{error}</p>
            </div>
          )}
          {!loading && !error && items.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
              <ClipboardCheck className="h-6 w-6 text-slate-300 dark:text-stone-600" aria-hidden />
              <p className="text-sm text-slate-500 dark:text-stone-400">
                这个知识库没有待复核的知识点
              </p>
              <p className="text-xs text-slate-400 dark:text-stone-500">
                导入资料时勾选「知识图谱」，抽取出的知识点对齐不上标准概念时才会进这里
              </p>
            </div>
          )}
          {!loading && !error && items.length > 0 && (
            <ul className="space-y-2">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-slate-200/80 bg-white/70 p-3 dark:border-white/10 dark:bg-white/5"
                >
                  <p className="text-sm font-medium text-slate-800 dark:text-stone-100">
                    {item.text}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {item.candidates.map((candidate) => (
                      <span
                        key={candidate.concept_id}
                        className="inline-flex items-baseline gap-1 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2 py-0.5 text-[11px] text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200"
                      >
                        {candidate.concept_name}
                        <span className="tabular-nums opacity-60">
                          {candidate.similarity.toFixed(2)}
                        </span>
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 dark:text-stone-500">
                      {item.created_at ? `${item.created_at.slice(0, 16).replace("T", " ")} · ` : ""}
                      来源任务 {item.task_id}
                    </span>
                    {/* 预留入口：按钮在，但明确禁用并说明原因，避免用户以为点了没反应 */}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled
                      title="复核动作后期待开发"
                    >
                      复核（后期待开发）
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {total > PAGE_SIZE && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 px-6 py-3 dark:border-white/10">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || offset === 0}
              onClick={() => load(Math.max(0, offset - PAGE_SIZE))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || pageEnd >= total}
              onClick={() => load(offset + PAGE_SIZE)}
            >
              下一页
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
