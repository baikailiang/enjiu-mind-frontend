"use client";

/**
 * 深度调试与日志面板（可观测性核心 UI）：
 * - 执行时间轴：按 sequence 展示节点状态（绿/红/灰/琥珀）
 * - 实时日志：node.log 事件流式控制台（批量缓冲渲染，高压不卡顿）
 * - 运行历史：历次运行列表 + 节点明细 + 同输入重跑（补齐「执行 → 查看历史 → 重跑」闭环）
 * - 节点详情抽屉：【输入参数】【输出结果】【排错诊断】三 Tab（失败自动定位诊断）
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileWarning,
  Lightbulb,
  Loader2,
  Reply,
  SkipForward,
  X,
  Zap,
} from "lucide-react";
import { useWorkflowStore } from "@/components/workflow/store";
import { nodeMeta } from "@/components/workflow/constants";
import RunHistoryPanel from "@/components/workflow/RunHistoryPanel";
import type { RunNodeState } from "@/types/workflow";

// ---------------- JSON 树 ----------------
function JsonTree({ value, depth = 0, name }: { value: unknown; depth?: number; name?: string }) {
  const [open, setOpen] = useState(depth < 2);
  const indent = { paddingLeft: depth * 14 };

  if (value === null) return <div style={indent}><span className="text-slate-400 dark:text-stone-500">{name ? `${name}: ` : ""}null</span></div>;
  if (typeof value === "string") {
    const long = value.length > 300;
    return (
      <div style={indent} className="break-all">
        {name && <span className="text-sky-600 dark:text-sky-400">{name}: </span>}
        <span className="text-emerald-700 dark:text-emerald-400">{"\u201c"}{long ? value.slice(0, 300) + "…" : value}{"\u201d"}</span>
      </div>
    );
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return (
      <div style={indent}>
        {name && <span className="text-sky-600 dark:text-sky-400">{name}: </span>}
        <span className={typeof value === "number" ? "text-violet-700 dark:text-violet-400" : "text-amber-700 dark:text-amber-300"}>{String(value)}</span>
      </div>
    );
  }
  const isArr = Array.isArray(value);
  const entries = isArr
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    return <div style={indent}><span className="text-slate-400 dark:text-stone-500">{name ? `${name}: ` : ""}{isArr ? "[]" : "{}"}</span></div>;
  }
  return (
    <div style={indent}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-left text-slate-600 dark:text-stone-300 hover:text-brand-600 dark:hover:text-brand-300">
        <span className="inline-block w-3">{open ? "▾" : "▸"}</span>
        {name && <span className="text-sky-600 dark:text-sky-400">{name}: </span>}
        <span className="text-slate-400 dark:text-stone-500">{isArr ? `Array(${entries.length})` : `{${entries.length}}`}</span>
      </button>
      {open && (
        <div className="border-l border-slate-100 dark:border-white/10 pl-1">
          {entries.map(([k, v]) => (
            <JsonTree key={k} name={k} value={v} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function PrettyJson({ data }: { data: unknown }) {
  return (
    <div className="max-h-56 overflow-y-auto rounded-lg bg-slate-50 dark:bg-white/5 p-2 font-mono text-[10px] leading-4">
      <JsonTree value={data} />
    </div>
  );
}

// ---------------- 时间轴行 ----------------
function statusIcon(status: string) {
  if (status === "running") return <Loader2 className="h-3 w-3 animate-spin text-amber-500 dark:text-amber-400" />;
  if (status === "succeeded") return <CheckCircle2 className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />;
  if (status === "failed") return <AlertTriangle className="h-3 w-3 text-red-500 dark:text-red-400" />;
  if (status === "skipped") return <SkipForward className="h-3 w-3 text-slate-300 dark:text-stone-600" />;
  return <span className="h-2 w-2 rounded-full bg-slate-200 dark:bg-white/10 inline-block" />;
}

function TimelineRow({ nodeId, onOpen }: { nodeId: string; onOpen: (id: string) => void }) {
  const node = useWorkflowStore((s) => s.nodes.find((n) => n.id === nodeId));
  const state = useWorkflowStore((s) => s.nodeStates[nodeId]);
  if (!node) return null;
  const meta = nodeMeta(node.data.nodeType);
  return (
    <button
      type="button"
      onClick={() => onOpen(nodeId)}
      className="flex w-full items-center gap-2 rounded-xl border border-slate-100 dark:border-white/10 px-2.5 py-1.5 text-left transition hover:border-brand-300 dark:hover:border-brand-400/50 hover:bg-brand-50/60 dark:hover:bg-brand-500/15"
    >
      {statusIcon(state?.status || "pending")}
      <span className={`flex h-4.5 w-4.5 items-center justify-center rounded ${meta.iconClass}`} style={{ height: 18, width: 18 }}>
        <meta.icon className="h-2.5 w-2.5" />
      </span>
      <span className="flex-1 truncate text-xs text-slate-700 dark:text-stone-200">{node.data.title}</span>
      {state && state.retry_count ? <span className="text-[10px] text-amber-600 dark:text-amber-300">重试{state.retry_count}</span> : null}
      {state?.error_code ? <span className="rounded bg-red-50 dark:bg-red-500/15 px-1 text-[10px] text-red-600 dark:text-red-300">{state.error_code}</span> : null}
      {state?.elapsed_time !== undefined && state.status !== "pending" && (
        <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 dark:text-stone-500">
          <Clock className="h-2.5 w-2.5" />
          {(state.elapsed_time * 1000).toFixed(0)}ms
        </span>
      )}
    </button>
  );
}

// ---------------- 节点详情抽屉 ----------------
function DetailDrawer({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const node = useWorkflowStore((s) => s.nodes.find((n) => n.id === nodeId));
  const state = useWorkflowStore((s) => s.nodeStates[nodeId]);
  const [tab, setTab] = useState<"inputs" | "outputs" | "diagnosis">("inputs");

  useEffect(() => {
    // 失败节点自动定位到排错诊断 Tab
    if (state?.status === "failed") setTab("diagnosis");
  }, [state?.status, nodeId]);

  if (!node) return null;
  const meta = nodeMeta(node.data.nodeType);

  const tabs = [
    { key: "inputs" as const, label: "输入参数" },
    { key: "outputs" as const, label: "输出结果" },
    { key: "diagnosis" as const, label: "排错诊断" },
  ];

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 px-3 py-2">
        <span className={`flex h-5 w-5 items-center justify-center rounded ${meta.iconClass}`}>
          <meta.icon className="h-3 w-3" />
        </span>
        <span className="text-xs font-semibold text-slate-700 dark:text-stone-200">{node.data.title}</span>
        {state?.retry_count ? <span className="rounded bg-amber-50 dark:bg-amber-500/15 px-1 text-[10px] text-amber-600 dark:text-amber-300">重试 {state.retry_count} 次</span> : null}
        <div className="flex-1" />
        <button type="button" onClick={onClose} className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          <X className="h-3.5 w-3.5" />
        </button>
      </header>
      <div className="flex gap-1 border-b border-slate-100 dark:border-white/10 px-3 py-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
              tab === t.key ? "bg-brand-600 dark:bg-brand-700 text-white" : t.key === "diagnosis" && state?.status === "failed" ? "bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-300" : "text-slate-500 dark:text-stone-400 hover:bg-slate-100 dark:hover:bg-white/10"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-[11px]">
        {tab === "inputs" && (
          state?.inputs && Object.keys(state.inputs).length > 0 ? (
            <PrettyJson data={state.inputs} />
          ) : (
            <p className="py-4 text-center text-slate-400 dark:text-stone-500">暂无输入快照（节点尚未执行或无上游变量）</p>
          )
        )}
        {tab === "outputs" && (
          state?.outputs && Object.keys(state.outputs).length > 0 ? (
            <PrettyJson data={state.outputs} />
          ) : (
            <p className="py-4 text-center text-slate-400 dark:text-stone-500">暂无输出（节点尚未完成）</p>
          )
        )}
        {tab === "diagnosis" && (
          <DiagnosisView state={state} />
        )}
      </div>
    </div>
  );
}

function DiagnosisView({ state }: { state: RunNodeState | undefined }) {
  if (!state || state.status === "pending") {
    return <p className="py-4 text-center text-slate-400 dark:text-stone-500">节点尚未执行</p>;
  }
  if (state.status !== "failed") {
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" /> 执行成功，无异常
        </p>
        {state.step_logs && state.step_logs.length > 0 && <StepLogList logs={state.step_logs} />}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/15 p-2.5">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
          <FileWarning className="h-4 w-4" />
          {state.error_code || "UNKNOWN_ERROR"}
        </p>
        <p className="mt-1 whitespace-pre-wrap text-[11px] leading-4 text-red-600 dark:text-red-300">{state.error}</p>
      </div>
      {state.error_suggestion && (
        <div className="rounded-xl border border-sky-100 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/15 p-2.5">
          <p className="flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400">
            <Lightbulb className="h-3.5 w-3.5" /> 排错建议
          </p>
          <p className="mt-1 whitespace-pre-wrap text-[11px] leading-4 text-sky-700 dark:text-sky-400">{state.error_suggestion}</p>
        </div>
      )}
      {state.error_detail && Object.keys(state.error_detail).length > 0 && (
        <div>
          <p className="mb-1 text-[10px] font-medium text-slate-400 dark:text-stone-500">错误上下文</p>
          <PrettyJson data={state.error_detail} />
        </div>
      )}
      {state.step_logs && state.step_logs.length > 0 && <StepLogList logs={state.step_logs} />}
      {state.stack_trace && (
        <details className="rounded-xl border border-slate-200 dark:border-white/10">
          <summary className="cursor-pointer px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-stone-300">原始堆栈（点击展开）</summary>
          <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap border-t border-slate-100 dark:border-white/10 bg-slate-900 p-2 font-mono text-[10px] leading-4 text-slate-100">
            {state.stack_trace}
          </pre>
        </details>
      )}
    </div>
  );
}

function StepLogList({ logs }: { logs: { ts: number; level: string; message: string }[] }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-white/10">
      <p className="border-b border-slate-100 dark:border-white/10 px-2.5 py-1 text-[10px] font-medium text-slate-400 dark:text-stone-500">节点内打点</p>
      <div className="max-h-40 overflow-y-auto p-1.5">
        {logs.map((l, i) => (
          <div key={i} className="flex gap-1.5 px-1 py-0.5 font-mono text-[10px]">
            <span className="shrink-0 text-slate-300 dark:text-stone-600">{new Date(l.ts * 1000).toLocaleTimeString("zh-CN", { hour12: false })}</span>
            <span className={`shrink-0 ${l.level === "error" ? "text-red-500 dark:text-red-400" : l.level === "warn" ? "text-amber-500 dark:text-amber-400" : "text-emerald-500 dark:text-emerald-400"}`}>
              {l.level.toUpperCase()}
            </span>
            <span className="text-slate-600 dark:text-stone-300">{l.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------- 主面板 ----------------
export interface DebugPanelProps {
  /** 用某次运行的输入重跑（运行历史 Tab 用；不传则不显示「重跑」按钮） */
  onRerun?: (inputs: Record<string, unknown>) => void;
}

export default function DebugPanel({ onRerun }: DebugPanelProps = {}) {
  const debugOpen = useWorkflowStore((s) => s.debugOpen);
  const setDebugOpen = useWorkflowStore((s) => s.setDebugOpen);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const runStatus = useWorkflowStore((s) => s.runStatus);
  const runInfo = useWorkflowStore((s) => s.runInfo);
  const nodeStates = useWorkflowStore((s) => s.nodeStates);
  const nodes = useWorkflowStore((s) => s.nodes);
  const liveLogs = useWorkflowStore((s) => s.liveLogs);
  const answerText = useWorkflowStore((s) => s.answerText);
  const selectedLogNodeId = useWorkflowStore((s) => s.selectedLogNodeId);
  const setSelectedLogNode = useWorkflowStore((s) => s.setSelectedLogNode);
  const [view, setView] = useState<"timeline" | "logs" | "history">("timeline");
  const [expanded, setExpanded] = useState(true);
  const logBoxRef = useRef<HTMLDivElement>(null);

  const executedNodeIds = useMemo(
    () =>
      nodes
        .map((n) => n.id)
        .filter((id) => nodeStates[id] && nodeStates[id].status !== "pending")
        .sort((a, b) => (nodeStates[a]?.sequence || 0) - (nodeStates[b]?.sequence || 0)),
    [nodes, nodeStates],
  );

  // 日志自动滚动
  useEffect(() => {
    if (view === "logs" && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [liveLogs, view]);

  if (!debugOpen) return null;

  return (
    <div className="pointer-events-auto absolute bottom-4 left-4 right-4 z-30 flex max-h-[52%] flex-col rounded-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-white/10 shadow-warm-lg backdrop-blur">
      <header className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 px-4 py-2">
        <Zap className={`h-3.5 w-3.5 ${runStatus === "running" ? "animate-pulse text-amber-500 dark:text-amber-400" : "text-brand-500 dark:text-brand-400"}`} />
        <span className="text-xs font-semibold text-slate-700 dark:text-stone-200">运行调试</span>
        {runStatus === "running" && <Loader2 className="h-3 w-3 animate-spin text-amber-500 dark:text-amber-400" />}
        {runStatus === "done" && (
          <span className="inline-flex items-center gap-2 text-[11px] text-slate-500 dark:text-stone-400">
            {runInfo.status === "succeeded" && (
              <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3 w-3" /> 成功
              </span>
            )}
            {runInfo.status === "failed" && (
              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-300">
                <AlertTriangle className="h-3 w-3" /> 失败
                {runInfo.errorCode && (
                  <span className="rounded bg-red-50 dark:bg-red-500/15 px-1 font-mono text-[10px]">{runInfo.errorCode}</span>
                )}
              </span>
            )}
            {runInfo.status === "stopped" && <span className="text-slate-400 dark:text-stone-500">已停止</span>}
            {runInfo.elapsedTime !== undefined && `${(runInfo.elapsedTime * 1000).toFixed(0)}ms`}
            {runInfo.totalTokens ? `· ${runInfo.totalTokens} tokens` : ""}
          </span>
        )}
        {runInfo.error && <span className="truncate text-[11px] text-red-500 dark:text-red-400">{runInfo.error}</span>}
        <div className="flex-1" />
        {runInfo.outputs && Object.keys(runInfo.outputs).length > 0 && (
          <pre className="hidden max-w-md overflow-x-auto whitespace-pre-wrap rounded-lg bg-emerald-50 dark:bg-emerald-500/15 px-2 py-1 font-mono text-[10px] text-emerald-700 dark:text-emerald-400 md:block">
            {JSON.stringify(runInfo.outputs)}
          </pre>
        )}
        <div className="flex overflow-hidden rounded-lg border border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setView("timeline")}
            className={`px-2 py-0.5 text-[10px] ${view === "timeline" ? "bg-brand-600 dark:bg-brand-700 text-white" : "text-slate-500 dark:text-stone-400"}`}
          >
            时间轴
          </button>
          <button
            type="button"
            onClick={() => setView("logs")}
            className={`px-2 py-0.5 text-[10px] ${view === "logs" ? "bg-brand-600 dark:bg-brand-700 text-white" : "text-slate-500 dark:text-stone-400"}`}
          >
            实时日志
          </button>
          <button
            type="button"
            onClick={() => setView("history")}
            className={`px-2 py-0.5 text-[10px] ${view === "history" ? "bg-brand-600 dark:bg-brand-700 text-white" : "text-slate-500 dark:text-stone-400"}`}
          >
            运行历史
          </button>
        </div>
        <button type="button" onClick={() => setExpanded((v) => !v)} className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
        <button type="button" onClick={() => setDebugOpen(false)} className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          <X className="h-3.5 w-3.5" />
        </button>
      </header>

      {expanded && (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {answerText && (
            <div className="mb-2 rounded-xl border border-brand-200 dark:border-brand-500/30 bg-brand-50/70 dark:bg-brand-500/15 p-2.5">
              <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-brand-600 dark:text-brand-300">
                <Reply className="h-3 w-3" /> 直接回复（流式）
              </p>
              <p className="whitespace-pre-wrap text-xs leading-5 text-slate-800 dark:text-stone-200">{answerText}</p>
            </div>
          )}
          {view === "timeline" ? (
            <div className="grid gap-2 lg:grid-cols-2">
              {runStatus === "idle" && <p className="col-span-full py-4 text-center text-xs text-slate-400 dark:text-stone-500">点击顶部「试运行」开始整图调试；点击节点行查看输入/输出/排错诊断</p>}              {executedNodeIds.length === 0 && runStatus === "done" && (
                <p className="col-span-full py-4 text-center text-xs text-slate-400 dark:text-stone-500">没有节点执行记录</p>
              )}
              {executedNodeIds.map((id) => (
                <TimelineRow key={id} nodeId={id} onOpen={(nid) => setSelectedLogNode(nid)} />
              ))}
            </div>
          ) : view === "logs" ? (
            <div ref={logBoxRef} className="h-full max-h-56 overflow-y-auto rounded-xl bg-slate-900 p-2 font-mono text-[10px] leading-4">
              {liveLogs.length === 0 && <p className="py-4 text-center text-slate-500 dark:text-stone-400">暂无日志（试运行时实时输出每一步打点）</p>}
              {liveLogs.map((l, i) => (
                <div key={i} className="flex gap-1.5">
                  <span className="shrink-0 text-slate-500 dark:text-stone-400">{new Date(l.ts * 1000).toLocaleTimeString("zh-CN", { hour12: false })}</span>
                  <span className="shrink-0 text-sky-400">[{l.node_title}]</span>
                  <span className={`shrink-0 ${l.level === "error" ? "text-red-400" : l.level === "warn" ? "text-amber-400" : "text-emerald-400"}`}>
                    {l.level.toUpperCase()}
                  </span>
                  <span className="text-slate-200">{l.message}</span>
                </div>
              ))}
            </div>
          ) : (
            <RunHistoryPanel workflowId={workflowId} onRerun={onRerun} />
          )}
        </div>
      )}

      {/* 节点详情抽屉 */}
      <Dialog.Root open={selectedLogNodeId !== null} onOpenChange={(o) => !o && setSelectedLogNode(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/20 dark:bg-black/60" />
          <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-full flex-col bg-white sm:w-[420px] dark:bg-[#1e1815] shadow-2xl outline-none">
            <Dialog.Title className="sr-only">节点执行详情</Dialog.Title>
            {selectedLogNodeId && <DetailDrawer nodeId={selectedLogNodeId} onClose={() => setSelectedLogNode(null)} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
