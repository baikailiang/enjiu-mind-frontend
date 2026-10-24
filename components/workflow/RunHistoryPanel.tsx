"use client";

/**
 * 运行历史面板（DebugPanel 的第三个 Tab）。
 *
 * 后端一直提供 `GET /workflows/{id}/runs` 与 `GET /workflows/{id}/runs/{run_id}`
 * （含节点执行明细），lib/api.ts 里也早有 listWorkflowRuns / getWorkflowRun，
 * 但此前没有任何界面消费它们 —— 用户只能在调试面板里看「当前这一次」的实时状态，
 * 关掉面板或刷新页面后这次运行就再也找不回来了，也没法用同样的输入重跑一次。
 *
 * 这里把这条生命周期补齐：列表 -> 展开某次的节点明细 -> 用同样的输入重跑。
 *
 * 字号与 DebugPanel 保持同一套（列表主文字 16px / 次要信息 14px），
 * 别再写 `text-[10px]` / `text-[11px]` / `text-xs`。
 */
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2, LockKeyhole, RefreshCw, RotateCcw, SkipForward, XCircle } from "lucide-react";
import { ApiError, getRunLogs, getWorkflowRun, listWorkflowRuns } from "@/lib/api";
import { errorCodeLabel } from "@/components/workflow/error-message";
import { useWorkflowStore } from "@/components/workflow/store";
import type { NodeExecutionLog, WorkflowRun } from "@/types/workflow";

const STATUS_META: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  succeeded: {
    label: "成功",
    className: "text-emerald-700 bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300",
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  failed: {
    label: "失败",
    className: "text-red-700 bg-red-50 dark:bg-red-500/15 dark:text-red-300",
    icon: <XCircle className="h-3.5 w-3.5" />,
  },
  stopped: {
    label: "已停止",
    className: "text-slate-600 bg-slate-100 dark:bg-white/10 dark:text-stone-300",
    icon: <SkipForward className="h-3.5 w-3.5" />,
  },
  running: {
    label: "运行中",
    className: "text-amber-700 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-300",
    icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
  },
};

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? {
    label: status || "未知",
    className: "text-slate-600 bg-slate-100 dark:bg-white/10 dark:text-stone-300",
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
  };
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-sm font-medium ${meta.className}`}>
      {meta.icon}
      {meta.label}
    </span>
  );
}

function fmtTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("zh-CN");
}

export default function RunHistoryPanel({
  workflowId,
  onRerun,
}: {
  workflowId: number | null;
  /** 用某次运行的输入重跑（由编辑器注入，走的是同一条 SSE 调试链路） */
  onRerun?: (inputs: Record<string, unknown>) => void;
}) {
  const [runs, setRuns] = useState<WorkflowRun[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<WorkflowRun | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [logs, setLogs] = useState<NodeExecutionLog[] | null>(null);
  /**
   * 当前是否有运行在进行。
   *
   * 「重跑」走的是和顶栏「试运行」完全同一条 SSE 链路，而这条链路一次只能有
   * 一条流。原先按钮不做任何保护：运行中再点一次重跑，就会并发起第二条流
   * （编辑器只是把 abortRef.current 换成新的 controller，旧那条再也停不下来），
   * 两条流交替往同一份 nodeStates 里写，节点状态在「运行中/成功」之间来回跳。
   */
  const running = useWorkflowStore((s) => s.runStatus === "running");

  const load = useCallback(async () => {
    if (!workflowId) return;
    setLoading(true);
    try {
      const res = await listWorkflowRuns(workflowId, 1, 20);
      setRuns(res.items);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载运行历史失败");
    } finally {
      setLoading(false);
    }
  }, [workflowId]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (runId: number) => {
    if (expandedId === runId) {
      setExpandedId(null);
      setDetail(null);
      setLogs(null);
      return;
    }
    setExpandedId(runId);
    setDetail(null);
    setLogs(null);
    if (!workflowId) return;
    setDetailLoading(true);
    try {
      const runDetail = await getWorkflowRun(workflowId, runId);
      setDetail(runDetail);
      // 正文不可见时后端会对 logs 返回 403；直接跳过，别把整块详情一起打失败。
      if (runDetail.payload_visible !== false) {
        try {
          setLogs(await getRunLogs(workflowId, runId));
        } catch (err) {
          setError(err instanceof ApiError ? err.message : "加载节点日志失败");
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载运行明细失败");
    } finally {
      setDetailLoading(false);
    }
  };

  const logByNodeId = new Map((logs ?? []).map((log) => [log.node_id, log]));

  if (!workflowId) {
    return <p className="py-6 text-center text-base text-slate-400 dark:text-stone-500">请先保存工作流，再查看运行历史</p>;
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <span className="text-sm text-slate-400 dark:text-stone-500">最近 20 次运行</span>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> 刷新
        </button>
      </div>

      {error && <p className="text-sm text-red-500 dark:text-red-400">{error}</p>}
      {runs === null && !error && (
        <p className="py-6 text-center text-base text-slate-400 dark:text-stone-500">加载中…</p>
      )}
      {runs?.length === 0 && (
        <p className="py-6 text-center text-base text-slate-400 dark:text-stone-500">还没有运行记录</p>
      )}

      {runs?.map((run) => (
        <div key={run.id} className="rounded-xl border border-slate-100 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <button
              type="button"
              onClick={() => void toggle(run.id)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <span className="shrink-0 font-mono text-sm text-slate-500 dark:text-stone-400">#{run.id}</span>
              <StatusBadge status={run.status} />
              <span className="shrink-0 text-sm text-slate-400 dark:text-stone-500">{run.trigger}</span>
              <span className="shrink-0 text-sm text-slate-400 dark:text-stone-500">
                触发人 #{run.created_by ?? "—"}
              </span>
              <span className="shrink-0 text-sm text-slate-400 dark:text-stone-500">
                {run.source === "published" ? "已发布" : "草稿"}
              </span>
              {run.workflow_version_id ? (
                <span
                  title="这次运行使用的发布版本快照 ID"
                  className="shrink-0 text-sm text-slate-400 dark:text-stone-500"
                >
                  快照 #{run.workflow_version_id}
                </span>
              ) : null}
              <span className="inline-flex shrink-0 items-center gap-1 text-sm text-slate-400 dark:text-stone-500">
                <Clock className="h-4 w-4" />
                {(run.elapsed_time * 1000).toFixed(0)}ms
              </span>
              {run.total_tokens > 0 && (
                <span className="shrink-0 text-sm text-slate-400 dark:text-stone-500">{run.total_tokens} tokens</span>
              )}
              <span className="truncate text-sm text-slate-400 dark:text-stone-500">{fmtTime(run.created_at)}</span>
            </button>
            {onRerun && (
              <button
                type="button"
                disabled={running || run.payload_visible === false}
                title={
                  run.payload_visible === false
                    ? "这次运行的正文受数据权限限制，不能使用其输入重跑"
                    : running
                      ? "当前有运行在进行，请先停止或等它结束再重跑"
                      : "用同样的输入重跑"
                }
                onClick={() => onRerun((run.inputs ?? {}) as Record<string, unknown>)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-sm text-slate-600 hover:border-brand-300 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-slate-200 disabled:hover:bg-transparent dark:border-white/10 dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:disabled:hover:border-white/10 dark:disabled:hover:bg-transparent"
              >
                <RotateCcw className="h-3.5 w-3.5" /> 重跑
              </button>
            )}
          </div>

          {(run.error_message || run.error_code) && (
            <p className="border-t border-slate-100 px-3 py-2 text-sm text-red-500 dark:border-white/10 dark:text-red-400">
              {run.error_code && (
                <span
                  title="内部错误码（供排查参考）"
                  className="mr-1.5 rounded bg-slate-100 px-1 font-mono text-xs text-slate-400 dark:bg-white/10 dark:text-stone-500"
                >
                  {run.error_code}
                </span>
              )}
              {run.error_message}
            </p>
          )}

          {expandedId === run.id && (
            <div className="border-t border-slate-100 px-3 py-2.5 dark:border-white/10">
              {detailLoading && <p className="py-2 text-center text-sm text-slate-400 dark:text-stone-500">加载明细…</p>}
              {detail?.payload_visible === false && (
                <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm leading-6 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200">
                  <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    这次运行涉及当前账号无权查看的知识库或文件，输入、输出和节点正文已隐藏；
                    状态、错误码、耗时和触发人仍可查看。
                  </p>
                </div>
              )}
              {detail && detail.node_executions && detail.node_executions.length > 0 ? (
                <div className="space-y-1.5">
                  {detail.node_executions.map((ne) => (
                    <div key={ne.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50/70 px-2.5 py-1.5 dark:bg-white/5">
                      <span className="font-mono text-sm text-slate-400 dark:text-stone-500">{ne.sequence}</span>
                      <span className="text-base text-slate-700 dark:text-stone-200">{ne.title || ne.node_id}</span>
                      <span className="text-sm text-slate-400 dark:text-stone-500">{ne.node_type}</span>
                      <StatusBadge status={ne.status} />
                      <span className="text-sm text-slate-400 dark:text-stone-500">{(ne.elapsed_time * 1000).toFixed(0)}ms</span>
                      {ne.total_tokens > 0 && (
                        <span className="text-sm text-slate-400 dark:text-stone-500">{ne.total_tokens} tokens</span>
                      )}
                      {ne.error_code && (
                        <span
                          title="内部错误码（供排查参考）"
                          className="rounded bg-slate-100 px-1 font-mono text-xs text-slate-400 dark:bg-white/10 dark:text-stone-500"
                        >
                          {ne.error_code}
                        </span>
                      )}
                      {ne.error_message && (
                        <span className="w-full truncate text-sm text-red-500 dark:text-red-400">{ne.error_message}</span>
                      )}
                      {(() => {
                        const log = logByNodeId.get(ne.node_id);
                        // 后端已把 error_code/error_suggestion/error_detail 合并进节点执行记录，
                        // 正常情况下这里不需要再等 /runs/{id}/logs 那次请求；
                        // 日志接口只作为兜底（历史上失败的运行没有这三列）与堆栈来源。
                        const code = ne.error_code || log?.error_type || null;
                        const suggestion = ne.error_suggestion || log?.error_suggestion || null;
                        const detail = ne.error_detail || log?.error_detail || null;
                        // 节点执行记录里的 message 可能为空（老运行 / 只写进诊断表），
                        // 这时用日志里的那条，别让用户看到一块只有标题没有原因的红色区域。
                        const message = ne.error_message || log?.error_message || null;
                        const failed = ne.status === "failed" || log?.status === "failed";
                        if (!failed) return null;
                        if (!code && !suggestion && !detail && !message && !log?.stack_trace) return null;
                        return (
                          <div className="mt-1.5 w-full rounded-lg border border-red-100 bg-red-50/70 p-2.5 dark:border-red-500/20 dark:bg-red-500/10">
                            <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-red-700 dark:text-red-300">
                              <span>{errorCodeLabel(code) || code || "未知错误"}</span>
                              {code && (
                                <span className="rounded bg-red-100 px-1 font-mono text-xs font-normal text-red-500 dark:bg-red-500/20 dark:text-red-300">
                                  {code}
                                </span>
                              )}
                            </p>
                            {message && (
                              <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-red-600 dark:text-red-300">
                                {message}
                              </p>
                            )}
                            {suggestion && (
                              <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-6 text-sky-700 dark:text-sky-300">
                                建议：{suggestion}
                              </p>
                            )}
                            {detail && Object.keys(detail).length > 0 && (
                              <details className="mt-1.5">
                                <summary className="cursor-pointer text-sm text-slate-500 dark:text-stone-400">查看结构化细节</summary>
                                <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-slate-900 p-2 font-mono text-sm leading-6 text-slate-100">
                                  {JSON.stringify(detail, null, 2)}
                                </pre>
                              </details>
                            )}
                            {log?.stack_trace && (
                              <details className="mt-1.5">
                                <summary className="cursor-pointer text-sm text-slate-500 dark:text-stone-400">查看原始堆栈</summary>
                                <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-slate-900 p-2 font-mono text-sm leading-6 text-slate-100">
                                  {log.stack_trace}
                                </pre>
                              </details>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              ) : (
                !detailLoading && <p className="py-2 text-center text-sm text-slate-400 dark:text-stone-500">没有节点执行记录</p>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
