"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  ClipboardCheck,
  Clock,
  Loader2,
  MessageCircleQuestion,
  RefreshCw,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  listSecurityApprovals,
  submitAgentTaskInput,
  type SecurityApproval,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Chip, EmptyState, type ChipTone } from "@/components/settings/section-ui";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";

const RISK_TONE: Record<string, ChipTone> = {
  high: "rose",
  高: "rose",
  高风险: "rose",
  medium: "amber",
  中: "amber",
  中风险: "amber",
  low: "green",
  低: "green",
  低风险: "green",
};

function riskTone(risk: string): ChipTone {
  return RISK_TONE[(risk || "").trim()] ?? "gray";
}

export function ApprovalInbox() {
  const [items, setItems] = useState<SecurityApproval[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ item: SecurityApproval; approved: boolean } | null>(
    null,
  );

  const load = useCallback(async () => {
    try {
      const res = await listSecurityApprovals();
      setItems(res.items);
      setError(null);
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err.message : "待审批加载失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function respond() {
    if (!confirm) return;
    setBusy(true);
    try {
      await submitAgentTaskInput(confirm.item.task_id, {
        approved: confirm.approved,
        comment: "",
      });
      setItems((prev) => (prev ?? []).filter((item) => item.task_id !== confirm.item.task_id));
      toast.success(confirm.approved ? "已批准，任务将继续执行" : "已拒绝，任务将改走替代方案");
      setConfirm(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "提交失败，请刷新后重试");
    } finally {
      setBusy(false);
    }
  }

  if (items === null) {
    return (
      <div className="glass-panel flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        加载中
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-800 dark:text-stone-100">待审批与确认</h2>
          <p className="mt-0.5 text-[12px] text-slate-500 dark:text-stone-400">
            审批只对运行中挂起的任务生效；超时按拒绝处理。
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden />
          刷新
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="glass-panel p-4">
          <EmptyState
            icon={<ClipboardCheck className="h-5 w-5" aria-hidden />}
            title="没有待审批事项"
            description="智能体需要高影响操作时会在这里出现。"
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((item) => {
            const isApproval = item.kind === "approval";
            const title = item.title || (isApproval ? "请求审批" : "需要你的回答");
            return (
              <div
                key={item.task_id}
                className="glass-panel flex flex-col gap-3 p-4"
              >
                <div className="flex flex-wrap items-start gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
                    {isApproval ? (
                      <ShieldAlert className="h-4 w-4" aria-hidden />
                    ) : (
                      <MessageCircleQuestion className="h-4 w-4" aria-hidden />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-slate-800 dark:text-stone-100">
                        {title}
                      </span>
                      <Chip tone={isApproval ? "amber" : "sky"}>
                        {isApproval ? "审批" : "确认"}
                      </Chip>
                      {item.risk ? <Chip tone={riskTone(item.risk)}>{item.risk}</Chip> : null}
                      {item.is_team ? (
                        <Chip tone="violet">
                          <Users className="h-3 w-3" aria-hidden />
                          团队
                        </Chip>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[12.5px] text-slate-600 dark:text-stone-300">
                      {item.summary || item.action || "等待你的确认"}
                    </p>
                    <p className="mt-1 text-[11.5px] text-slate-400 dark:text-stone-500">
                      任务 #{item.task_id} · {item.task_title} · 用户 #{item.user_id}
                      {item.scope ? ` · 范围 ${item.scope}` : ""}
                      {item.timeout_s ? ` · 超时 ${item.timeout_s}s 拒绝` : ""}
                    </p>
                  </div>
                  <Link
                    href={`/tasks?task=${item.task_id}`}
                    className="text-[12px] font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
                  >
                    查看任务
                  </Link>
                </div>

                {item.command ? (
                  <pre className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 text-[12px] text-slate-100">
                    {item.command}
                  </pre>
                ) : null}

                {item.rollback ? (
                  <p className="text-[12px] text-slate-500 dark:text-stone-400">
                    回滚方式：{item.rollback}
                  </p>
                ) : null}

                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11.5px] text-slate-400 dark:text-stone-500">
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    {item.updated_at
                      ? new Date(item.updated_at).toLocaleString("zh-CN", { hour12: false })
                      : "—"}
                  </span>
                  {isApproval ? (
                    item.can_respond ? (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirm({ item, approved: false })}
                        >
                          <X className="mr-1 h-3.5 w-3.5" aria-hidden />
                          拒绝
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setConfirm({ item, approved: true })}
                        >
                          <Check className="mr-1 h-3.5 w-3.5" aria-hidden />
                          批准并继续
                        </Button>
                      </div>
                    ) : (
                      <Chip tone="gray">由发起人处理</Chip>
                    )
                  ) : (
                    <span className="text-[12px] text-slate-400 dark:text-stone-500">
                      请在任务中心回答该问题
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm?.approved ? "批准这次操作？" : "拒绝这次操作？"}
        description={
          confirm
            ? `${confirm.item.summary || confirm.item.title}。${
                confirm.approved ? "批准后任务将立即继续。" : "拒绝后智能体会尝试替代方案。"
              }`
            : undefined
        }
        confirmText={confirm?.approved ? "确认批准" : "确认拒绝"}
        destructive={!confirm?.approved}
        busy={busy}
        onConfirm={() => void respond()}
      />
    </div>
  );
}