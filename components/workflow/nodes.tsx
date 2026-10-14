"use client";

/**
 * 画布节点组件库：全部节点类型的统一外壳 + 差异化内容。
 * 状态高亮由 nodeStates（SSE 驱动）决定。
 */
import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  Loader2,
  MoreHorizontal,
  MousePointerClick,
  Settings2,
  SkipForward,
} from "lucide-react";
import type { EditorNodeData } from "@/components/workflow/store";
import { isNodeConfigured, nodeMeta, RUN_STATUS_STYLE, startTriggerOf } from "@/components/workflow/constants";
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

/** 「开始」节点卡片上的固定说明文案（对应 Dify 卡片里的「工作流开始」） */
const START_NODE_CARD_TITLE = "工作流开始";

/**
 * 「开始」节点**引导态**（还没选触发方式）的卡片外观：仿 Dify。
 *
 * 选定触发方式之后不再走这里 —— NodeWrapper 改用通用 NodeShell 渲染，与其它节点
 * 同版式；节点名（页眉标题）也在选定瞬间同步成触发方式名（用户输入等，见 ConfigDrawer）。
 *
 * 版式与其它节点不同，是**有意为之** —— 引导态要单独拎出来更好认。
 * 结构 = 卡片上方一条独立标题栏（节点名 + ···）＋ 卡片内「图标磁贴 / 粗体标题 / 灰色内容框」。
 *
 * 拖拽把手是**整个节点本体**（见 return 里根元素的 wf-node-drag-handle）：早先只有标题栏
 * 带这个 class，必须把光标精确移到「开始」标题上才能拖动节点，很难找到；现在按下卡片
 * 任意位置即可拖（交互元素用 nodrag 排除，见下）。
 */
function StartNodeShell({ id, selected, children, extraHandles }: ShellProps) {
  const title = useWorkflowStore((s) => s.nodes.find((n) => n.id === id)?.data.title || "");
  const nodeData = useWorkflowStore((s) => s.nodes.find((n) => n.id === id)?.data.data);
  const runState = useRunState(id);
  const select = useWorkflowStore((s) => s.select);
  const meta = nodeMeta("start");
  const Icon = meta.icon;
  const ring = runState ? RUN_STATUS_STYLE[runState.status]?.ring || "" : "";
  const dimmed = runState?.status === "skipped";
  const unconfigured = !isNodeConfigured("start", nodeData || {});

  // 根元素即拖拽把手：ReactFlow 判定「能否拖动」时会从鼠标按下处沿 DOM 向上找
  // .wf-node-drag-handle（store 里所有节点的 dragHandle 配置），命中即拖。放在根上 =
  // 整个节点本体可拖；··· 按钮 / 引导按钮有 nodrag、连线端点 Handle 自带 nodrag，
  // 点击与连线不受影响。
  return (
    <div className={`wf-node-drag-handle w-64 cursor-grab ${dimmed ? "opacity-50" : ""}`}>
      {/* 标题栏 = 节点名 + 更多（整个节点本体均可拖拽，这里不再是指定把手） */}
      <div className="wf-node-drag-handle flex cursor-grab items-center gap-1 rounded-lg bg-slate-100/80 px-2.5 py-1.5 dark:bg-white/5">
        <span className="flex-1 truncate text-xs font-medium text-slate-500 dark:text-stone-400">{title}</span>
        <button
          type="button"
          // nodrag：按钮位于 drag handle 内部，不加这个 class 会被 ReactFlow 当成拖拽起点
          className="nodrag flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-slate-200 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
          title="打开参数配置"
          onClick={(e) => {
            e.stopPropagation();
            select(id, true);
          }}
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 卡片本体 */}
      <div
        className={`mt-1.5 rounded-xl border bg-white shadow-warm transition-all dark:bg-[#29221e] ${ring} ${
          selected ? "border-brand-500 shadow-warm-lg" : "border-slate-200 dark:border-white/10"
        }`}
      >
        {/* 开始节点是入口，**不渲染 target handle**：后端 validate_graph 明确禁止
            「开始节点作为连线目标」，留一个能连上去的入口，等于给了一个永远存不下的连接点。 */}
        <div className="flex items-center gap-2.5 px-3 pb-2 pt-2.5">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${meta.iconClass}`}>
            <Icon className="h-4 w-4" />
          </span>
          <span className="flex-1 truncate text-sm font-semibold text-slate-800 dark:text-stone-100">
            {START_NODE_CARD_TITLE}
          </span>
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
        <div className="px-2.5 pb-2.5">
          <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-600 dark:bg-white/5 dark:text-stone-300">
            {children}
          </div>
        </div>
        <Handle type="source" position={Position.Right} className="!h-3 !w-3 !border-2 !border-white !bg-brand-400" />
        {extraHandles}
      </div>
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
  const select = useWorkflowStore((s) => s.select);
  const children = (() => {
    switch (nodeType) {
      case "start": {
        // 还没选触发方式（新建工作流的初始态，语义见 startTriggerOf 的注释）：
        // 卡片不放参数列表，而是放一条引导 —— 文案提示去右侧面板选开始节点，
        // 点击即打开右侧面板的选择器（完整交互见「选择开始节点」面板）。
        if (startTriggerOf(payload) === null) {
          return (
            <button
              type="button"
              // nodrag：卡片本体在开始节点上虽不是 drag handle，但保险起见
              // 不给 ReactFlow 留任何把点击当拖拽起点的机会
              className="nodrag flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-2 py-2 text-[11px] font-medium text-slate-500 transition hover:border-brand-400 hover:bg-brand-50 hover:text-brand-600 dark:border-white/15 dark:text-stone-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
              onClick={(e) => {
                e.stopPropagation();
                select(id, true);
              }}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              从右侧面板选择开始节点
            </button>
          );
        }
        const vars = (payload.variables as { name: string; type: string; required?: boolean }[]) || [];
        return vars.length ? (
          <div className="space-y-0.5">
            {vars.map((v) => (
              <Field key={v.name} label="·" value={`${v.name}${v.required ? " *" : ""}（${v.type}）`} mono />
            ))}
          </div>
        ) : (
          <span className="text-slate-400 dark:text-stone-500">从右侧面板添加输入参数</span>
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

  // 「开始」节点分两态：还没选触发方式（引导态）走仿 Dify 的独立版式；选定之后与其它
  // 节点**完全同版式**（NodeShell）—— 原来的「开始」独立标题栏、「工作流开始」固定文案
  // 都不再渲染，页眉标题就是节点名（选定触发方式的瞬间节点名会同步改成「用户输入」等
  // 触发方式名，见 ConfigDrawer 的 onChange）。
  const isStart = nodeType === "start";
  const Shell = isStart && startTriggerOf(payload) === null ? StartNodeShell : NodeShell;

  return (
    // 分支节点不渲染默认 source handle：它的出边必须挂在 case-xxx / else 上
    // （后端 validate_graph 只认这些 handle）。默认 handle 拖出来的边 sourceHandle
    // 是 null，保存/发布时必然被 DSL 校验打回，等于给了一个永远存不下的连接点。
    // 开始节点不渲染 target handle：后端 validate_graph 禁止「开始节点作为连线目标」；
    // 且整个节点本体保持可拖拽（wf-node-drag-handle 追加在根元素上，与引导态手感一致）。
    <Shell
      id={id}
      selected={selected}
      showSource={nodeType !== "if_else" && nodeType !== "question_classifier"}
      showTarget={!isStart}
      className={isStart ? "wf-node-drag-handle cursor-grab" : undefined}
      extraHandles={extraHandles}
    >
      {children}
    </Shell>
  );
});

export default NodeWrapper;
