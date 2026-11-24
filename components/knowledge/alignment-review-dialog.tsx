"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import {
  ApiError,
  approveAlignment,
  getPendingAlignments,
  promoteAlignment,
  rejectAlignment,
  type PendingAlignmentCandidate,
} from "@/lib/api";

/**
 * 对齐待复核队列（本知识库）。
 *
 * 知识点与标准概念做向量对齐时，低于阈值的候选以前**直接丢弃** —— 于是
 * 「差一点就能对上」的知识点永远没人看得到，图谱的 `aligned` 计数也长期偏低；
 * 连候选都没有的知识点更是完全静默。现在它们落库成有状态的队列
 * （`kg_alignment_candidates`），这个弹窗负责把闭环走完：
 *
 * - **通过**：把知识点关联到选中的标准概念（补 `RESOLVED_TO`，只影响本租户）；
 * - **驳回**：只改队列状态，不动图谱；
 * - **晋升**：新建（或同名复用）全局标准概念再关联 —— 静态概念层全平台共享，
 *   所以只有平台超级管理员能看到这个入口。
 */

/** 一页拉多少条：队列是给人看的，翻页比一次拉几百条实用 */
const PAGE_SIZE = 20;

type BusyKind = "approve" | "reject" | "promote";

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
  const [notice, setNotice] = useState<string | null>(null);
  const [canReview, setCanReview] = useState(false);
  const [isSuperuser, setIsSuperuser] = useState(false);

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
    let alive = true;
    if (!open) {
      setItems([]);
      setTotal(0);
      setOffset(0);
      setError(null);
      setNotice(null);
      return;
    }

    const applyRole = (ctx: ReturnType<typeof cachedOrgContext>) => {
      if (!alive || !ctx) return;
      // 复核动作限组织管理员 / 平台超管（与后端 OrgAdminDep 一致）；
      // 队列本身所有可见知识库的成员都能看，只是不给会 403 的按钮
      const isSuper = Boolean(ctx.is_superuser);
      setIsSuperuser(isSuper);
      setCanReview(Boolean(
        isSuper || ctx.tenant_role === "owner" || ctx.tenant_role === "admin"
      ));
    };
    const cached = cachedOrgContext();
    applyRole(cached);
    if (!cached) {
      void loadOrgContext().then(applyRole);
    }
    const cleanup = load(0);
    return () => {
      alive = false;
      cleanup();
    };
  }, [open, load]);

  const handleReviewed = useCallback(
    (message: string) => {
      setNotice(message);
      // 复核掉的是当前页最后一条时回退一页，避免停在空页
      const nextOffset =
        items.length === 1 && offset > 0
          ? Math.max(0, offset - PAGE_SIZE)
          : offset;
      load(nextOffset);
    },
    [items.length, offset, load]
  );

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

        <div className="mx-6 mt-3 flex shrink-0 items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden />
          <p className="text-[12px] leading-relaxed text-amber-800 dark:text-amber-200">
            「通过」会给知识点补一条对标关系（只影响本知识库）；「驳回」只移出队列；
            「晋升」会写入全平台共享的标准概念库，仅平台超级管理员可操作。
          </p>
        </div>

        {notice && (
          <div className="mx-6 mt-2 flex shrink-0 items-start gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" aria-hidden />
            <p className="text-[12px] leading-relaxed text-emerald-800 dark:text-emerald-200">
              {notice}
            </p>
          </div>
        )}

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
                <ReviewItem
                  key={item.id}
                  item={item}
                  canReview={canReview}
                  isSuperuser={isSuperuser}
                  onReviewed={handleReviewed}
                />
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

function ReviewItem({
  item,
  canReview,
  isSuperuser,
  onReviewed,
}: {
  item: PendingAlignmentCandidate;
  canReview: boolean;
  isSuperuser: boolean;
  onReviewed: (message: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState(item.candidates[0]?.concept_id ?? "");
  const [remark, setRemark] = useState("");
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promoteName, setPromoteName] = useState(item.text);
  const [promoteCategory, setPromoteCategory] = useState("通用");
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: BusyKind, action: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "复核失败，请稍后重试");
      return false;
    } finally {
      setBusy(null);
    }
    return true;
  };

  const handleApprove = async () => {
    if (!selected) {
      setError("请先选择一个标准概念");
      return;
    }
    if (await run("approve", () =>
      approveAlignment(item.id, { conceptId: selected, remark }))) {
      onReviewed(`已通过：「${item.text}」已关联到标准概念`);
    }
  };

  const handleReject = async () => {
    if (await run("reject", () => rejectAlignment(item.id, remark))) {
      onReviewed(`已驳回：「${item.text}」`);
    }
  };

  const handlePromote = async () => {
    const name = promoteName.trim();
    if (!name) {
      setError("概念名称不能为空");
      return;
    }
    if (await run("promote", () =>
      promoteAlignment(item.id, {
        name,
        category: promoteCategory.trim() || "通用",
        remark,
      }))) {
      onReviewed(`已晋升：「${name}」已写入标准概念库并建立关联`);
    }
  };

  return (
    <li className="rounded-xl border border-slate-200/80 bg-white/70 p-3 dark:border-white/10 dark:bg-white/5">
      <p className="text-sm font-medium text-slate-800 dark:text-stone-100">
        {item.text}
      </p>
      {item.degrade_reason && (
        <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
          未对齐原因：{item.degrade_reason}
        </p>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {item.candidates.length > 0 ? (
          item.candidates.map((candidate) => {
            const active = selected === candidate.concept_id;
            return (
              <button
                key={candidate.concept_id}
                type="button"
                aria-pressed={active}
                disabled={busy !== null || !canReview}
                onClick={() => {
                  if (!canReview) return;
                  setSelected(candidate.concept_id);
                  setExpanded(true);
                  setPromoteOpen(false);
                }}
                className={
                  active
                    ? "inline-flex items-baseline gap-1 rounded-full border border-emerald-500 bg-emerald-500 px-2 py-0.5 text-[11px] text-white dark:border-emerald-400 dark:bg-emerald-500"
                    : "inline-flex items-baseline gap-1 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2 py-0.5 text-[11px] text-emerald-800 transition hover:border-emerald-400 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200"
                }
              >
                {candidate.concept_name}
                <span className="tabular-nums opacity-70">
                  {candidate.similarity.toFixed(2)}
                </span>
              </button>
            );
          })
        ) : (
          <span className="text-[11px] text-slate-400 dark:text-stone-500">
            标准概念库里没有近似概念
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400 dark:text-stone-500">
          {item.created_at ? `${item.created_at.slice(0, 16).replace("T", " ")} · ` : ""}
          来源任务 {item.task_id}
        </span>
        {!expanded && canReview && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setExpanded(true)}
          >
            复核
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </Button>
        )}
        {!expanded && !canReview && (
          <span className="text-[11px] text-slate-400 dark:text-stone-500">
            仅组织管理员可复核
          </span>
        )}
      </div>

      {expanded && (
        <div className="mt-2.5 space-y-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-white/10 dark:bg-white/5">
          {promoteOpen ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-stone-300">
                  新概念名称
                </span>
                <Input
                  aria-label="新概念名称"
                  value={promoteName}
                  maxLength={80}
                  disabled={busy !== null}
                  onChange={(event) => setPromoteName(event.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-stone-300">
                  分类
                </span>
                <Input
                  aria-label="分类"
                  value={promoteCategory}
                  maxLength={64}
                  disabled={busy !== null}
                  onChange={(event) => setPromoteCategory(event.target.value)}
                />
              </label>
            </div>
          ) : (
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-stone-400">
              {item.candidates.length > 0
                ? "选择一个候选概念后点「通过并关联」；都不合适可驳回或晋升为新概念。"
                : "没有可关联的候选：可以驳回，或晋升为新概念补进标准库。"}
            </p>
          )}

          <Input
            value={remark}
            maxLength={255}
            placeholder="复核备注（可选）"
            disabled={busy !== null}
            onChange={(event) => setRemark(event.target.value)}
          />

          {error && (
            <p className="flex items-start gap-1.5 text-[11px] text-rose-600 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={() => {
                setExpanded(false);
                setPromoteOpen(false);
                setError(null);
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={handleReject}
            >
              {busy === "reject" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <X className="h-3.5 w-3.5" aria-hidden />
              )}
              驳回
            </Button>
            {isSuperuser && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => {
                  if (promoteOpen) {
                    void handlePromote();
                  } else {
                    setPromoteOpen(true);
                  }
                }}
              >
                {busy === "promote" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                )}
                {promoteOpen ? "确认晋升" : "晋升为新概念"}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={busy !== null || !selected}
              onClick={handleApprove}
            >
              {busy === "approve" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden />
              )}
              通过并关联
            </Button>
          </div>
          {!isSuperuser && (
            <p className="text-right text-[10px] text-slate-400 dark:text-stone-500">
              晋升会写入全平台共享的标准概念库，仅平台超级管理员可操作
            </p>
          )}
        </div>
      )}
    </li>
  );
}