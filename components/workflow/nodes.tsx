"use client";

/**
 * 画布节点组件库：8 种节点的统一外壳 + 差异化内容。
 * 状态高亮由 nodeStates（SSE 驱动）决定。
 */
import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  Loader2,
  Settings2,
  SkipForward,
} from "lucide-react";
import type { EditorNodeData } from "@/components/workflow/store";
import { isNodeConfigured, nodeMeta, RUN_STATUS_STYLE } from "@/components/workflow/constants";
import { useWorkflowStore } from "@/components/workflow/store";
import type { RunNodeState } from "@/types/workflow";

function useRunState(nodeId: string): RunNodeState | undefined {
  return useWorkflowStore((s) => s.nodeStates[nodeId]);
}

function StatusBadge({ state }: { state: RunNodeState | undefined }) {
  if (!state || state.status === "pending") return null;
  const style = RUN_STATUS_STYLE[state.status];
  if (!style) return null;
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${style.className}`}>
      {state.status === "running" && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
      {state.status === "failed" && <AlertTriangle className="h-2.5 w-2.5" />}
      {state.status === "skipped" && <SkipForward className="h-2.5 w-2.5" />}
      {style.label}
      {state.elapsed_time !== undefined && state.status !== "running" && (
        <span className="inline-flex items-center gap-0.5 opacity-70">
          <Clock className="h-2.5 w-2.5" />
          {(state.elapsed_time * 1000).toFixed(0)}ms
        </span>
      )}
    </span>
  );
}

interface ShellProps {
  id: string;
  selected?: boolean;
  children: React.ReactNode;
  showSource?: boolean;
  showTarget?: boolean;
  className?: string;
  extraHandles?: React.ReactNode;
}

function NodeShell({ id, selected, children, showSource = true, showTarget = true, className, extraHandles }: ShellProps) {
  const nodeType = useWorkflowStore((s) => s.nodes.find((n) => n.id === id)?.data.nodeType);
  const nodeData = useWorkflowStore((s) => s.nodes.find((n) => n.id === id)?.data.data);
  const title = useWorkflowStore((s) => s.nodes.find((n) => n.id === id)?.data.title || "");
  const runState = useRunState(id);
  const meta = nodeMeta(nodeType || "code");
  const Icon = meta.icon;
  const ring = runState ? RUN_STATUS_STYLE[runState.status]?.ring || "" : "";
  const dimmed = runState?.status === "skipped";
  const unconfigured = !isNodeConfigured(nodeType || "code", nodeData || {});

  return (
    // 卡片本体：浅色下是实心白卡片，暗色下也应该是实心面而不是 10% 白——
    // 半透明会让节点和画布糊在一起，节点边界读不出来。
    <div
      className={`w-64 rounded-2xl border bg-white dark:bg-[#29221e] shadow-warm transition-all ${ring} ${
        selected ? "border-brand-500 shadow-warm-lg" : unconfigured ? "border-amber-300 dark:border-amber-500/30" : "border-slate-200 dark:border-white/10"
      } ${dimmed ? "opacity-50" : ""} ${className || ""}`}
    >
      {showTarget && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-3 !w-3 !border-2 !border-white !bg-brand-400"
        />
      )}
      <div className={`wf-node-drag-handle flex cursor-grab items-center gap-2 rounded-t-2xl border-b px-3 py-2 ${meta.headerClass}`}>
        <span className={`flex h-6 w-6 items-center justify-center rounded-lg ${meta.iconClass}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="flex-1 truncate text-xs font-semibold">{title}</span>
        {unconfigured && runState?.status === undefined && (
          <span
            className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
            title="该节点尚未完成必要配置"
          >
            <Settings2 className="h-2.5 w-2.5" />
            未配置
          </span>
        )}
        <StatusBadge state={runState} />
      </div>
      <div className="px-3 py-2 text-xs text-slate-600 dark:text-stone-300">{children}</div>
      {showSource && (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-3 !w-3 !border-2 !border-white !bg-brand-400"
        />
      )}
      {extraHandles}
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-1 leading-5">
      <span className="shrink-0 text-slate-400 dark:text-stone-500">{label}</span>
      <span className={`truncate ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span>
    </div>
  );
}

function StreamingText({ nodeId }: { nodeId: string }) {
  const text = useWorkflowStore((s) => s.nodeStates[nodeId]?.stream_text);
  if (!text) return null;
  return (
    <div className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 dark:bg-white/5 px-2 py-1 font-mono text-[10px] text-slate-700 dark:text-stone-200">
      {text}
      <span className="animate-pulse text-brand-500 dark:text-brand-400">▌</span>
    </div>
  );
}

const NodeWrapper = memo(function WfNodeCard({ id, data, selected }: NodeProps) {
  const nodeType = (data as unknown as EditorNodeData).nodeType;
  const payload = (data as unknown as EditorNodeData).data || {};
  const children = (() => {
    switch (nodeType) {
      case "start": {
        const vars = (payload.variables as { name: string; type: string; required?: boolean }[]) || [];
        return vars.length ? (
          <div className="space-y-0.5">
            {vars.map((v) => (
              <Field key={v.name} label="·" value={`${v.name}${v.required ? " *" : ""}（${v.type}）`} mono />
            ))}
          </div>
        ) : (
          <span className="text-slate-400 dark:text-stone-500">未定义输入参数</span>
        );
      }
      case "end": {
        const outs = (payload.outputs as { name: string }[]) || [];
        return outs.length ? (
          <div className="space-y-0.5">
            {outs.map((o) => (
              <Field key={o.name} label="→" value={o.name} mono />
            ))}
          </div>
        ) : (
          <span className="text-slate-400 dark:text-stone-500">未定义输出</span>
        );
      }
      case "llm": {
        return (
          <div>
            <Field label="模型" value={String(payload.model || "-")} mono />
            {payload.prompt ? <Field label="提示词" value={String(payload.prompt).slice(0, 60)} /> : null}
            <StreamingText nodeId={id} />
          </div>
        );
      }
      case "code": {
        const code = String(payload.code || "").split("\n")[0] || "";
        return (
          <div>
            <Field label="语言" value={payload.language === "javascript" ? "JavaScript" : "Python"} />
            <Field label="代码" value={code.slice(0, 40) || "-"} mono />
          </div>
        );
      }
      case "http_request": {
        return (
          <div>
            <Field label="请求" value={`${payload.method} ${String(payload.url || "").slice(0, 34)}`} mono />
          </div>
        );
      }
      case "knowledge_retrieval": {
        return (
          <div>
            <Field label="知识库" value={`#${String(payload.kb_id ?? "-")}`} mono />
            <Field label="检索" value={String(payload.query || "").slice(0, 40) || "-"} mono />
          </div>
        );
      }
      case "iteration": {
        const sub = (payload.subgraph as { nodes?: unknown[] }) || { nodes: [] };
        return (
          <div>
            <Field label="输入" value={String(payload.items || "").slice(0, 34) || "-"} mono />
            <Field label="子图" value={`${(sub.nodes || []).length} 节点 · 并发 ${payload.concurrency ?? 1}`} />
          </div>
        );
      }
      case "variable_assigner":
        return <Field label="赋值" value={`${payload.action || "overwrite"} → ${payload.target || "-"}`} mono />;
      case "question_classifier": {
        const classes = (payload.classes as { id: string; name: string }[]) || [];
        return (
          <div className="space-y-0.5">
            {classes.map((c) => (
              <div key={c.id} className="flex items-center gap-1 text-[11px]">
                <ChevronRight className="h-3 w-3 text-fuchsia-400" />
                <span>{c.name}</span>
              </div>
            ))}
            <div className="flex items-center gap-1 text-[11px] text-slate-400 dark:text-stone-500">
              <ChevronRight className="h-3 w-3" />
              <span>否则</span>
            </div>
          </div>
        );
      }
      case "parameter_extractor": {
        const fields = (payload.fields as { name: string; type?: string }[]) || [];
        return (
          <div className="space-y-0.5">
            {fields.slice(0, 3).map((f) => (
              <Field key={f.name} label="·" value={`${f.name}（${f.type || "string"}）`} mono />
            ))}
            {fields.length > 3 && <span className="text-slate-400 dark:text-stone-500">…共 {fields.length} 个字段</span>}
          </div>
        );
      }
      case "document_extractor":
        return <Field label="文档" value={String(payload.url || "").slice(0, 40) || "-"} mono />;
      case "list_operator":
        return <Field label="输入" value={String(payload.input || "").slice(0, 40) || "-"} mono />;
      case "tool_call":
        return <Field label="调用" value={`${payload.method} ${String(payload.url || "").slice(0, 30)}`} mono />;
      case "answer":
        return (
          <div>
            <Field label="回复" value={String(payload.answer || "").slice(0, 50) || "-"} />
            <StreamingText nodeId={id} />
          </div>
        );
      case "if_else": {
        const cases = (payload.cases as { id: string; title?: string }[]) || [];
        return (
          <div className="space-y-0.5">
            {cases.map((c) => (
              <div key={c.id} className="flex items-center gap-1 text-[11px]">
                <ChevronRight className="h-3 w-3 text-rose-400" />
                <span>{c.title || c.id}</span>
              </div>
            ))}
            <div className="flex items-center gap-1 text-[11px] text-slate-400 dark:text-stone-500">
              <ChevronRight className="h-3 w-3" />
              <span>否则</span>
            </div>
          </div>
        );
      }
      case "variable_aggregator": {
        const refs = (payload.variables as string[]) || [];
        return refs.length ? (
          <div className="space-y-0.5">
            {refs.slice(0, 3).map((r, i) => (
              <Field key={`${r}-${i}`} label={`${i + 1}.`} value={r.replace(/[{}#]/g, "")} mono />
            ))}
            {refs.length > 3 && <span className="text-slate-400 dark:text-stone-500">…共 {refs.length} 个</span>}
          </div>
        ) : (
          <span className="text-slate-400 dark:text-stone-500">未配置聚合变量</span>
        );
      }
      case "template": {
        return <Field label="模板" value={String(payload.template || "").slice(0, 50) || "-"} mono />;
      }
      default:
        return null;
    }
  })();

  // 条件分支 / 问题分类节点：为每个分支 + else 渲染独立的 source handle
  const branchList: { id: string }[] =
    nodeType === "if_else"
      ? (payload.cases as { id: string }[]) || []
      : nodeType === "question_classifier"
        ? (payload.classes as { id: string }[]) || []
        : [];
  const extraHandles =
    nodeType === "if_else" || nodeType === "question_classifier" ? (
      <>
        {branchList.map((c, i) => (
          <Handle
            key={c.id}
            id={`case-${c.id}`}
            type="source"
            position={Position.Right}
            style={{ top: `${((i + 1) / (branchList.length + 2)) * 100}%` }}
            className={`!h-3 !w-3 !rounded-full !border-2 !border-white ${nodeType === "if_else" ? "!bg-rose-400" : "!bg-fuchsia-400"}`}
          />
        ))}
        <Handle
          id="else"
          type="source"
          position={Position.Right}
          style={{ top: `${((branchList.length + 1) / (branchList.length + 2)) * 100}%` }}
          className="!h-3 !w-3 !rounded-full !border-2 !border-white !bg-slate-400"
        />
      </>
    ) : undefined;

  return (
    <NodeShell id={id} selected={selected} extraHandles={extraHandles}>
      {children}
    </NodeShell>
  );
});

export default NodeWrapper;
