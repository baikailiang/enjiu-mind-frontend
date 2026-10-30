"use client";

/**
 * 画布节点组件库：全部节点类型的统一外壳 + 差异化内容。
 * 状态高亮由 nodeStates（SSE 驱动）决定。
 */
import { memo, useMemo } from "react";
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
import { aggregatorFeederWarnings } from "@/components/workflow/dsl";
import { globalVariablesOf, useWorkflowStore } from "@/components/workflow/store";
import type { GraphDSL, RunNodeState, VarDecl } from "@/types/workflow";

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
    //
    // 根元素即拖拽把手（wf-node-drag-handle）：所有节点的 dragHandle 都是这个 class
    // （见 store 的 nodesFromGraph / addNode），ReactFlow 判定「能否拖动」时从鼠标按下的
    // 元素沿 DOM 向上找它，命中才起拖。早先只有页眉那一行带这个 class，卡片正文
    // （参数摘要区，占卡片大半）按下去毫无反应 —— 用户以为「这个节点不能拖」，
    // 偶尔按到页眉又拖得动，成了「有时能拖、有时不能拖」。放在根上 = 整个节点本体可拖。
    // 卡片内的交互元素（连线端点 Handle 自带 nodrag、流式输出滚动框、引导按钮）用
    // nodrag 排除，点击、滚动、拉线都不受影响。
    <div
      className={`wf-node-drag-handle w-64 cursor-grab active:cursor-grabbing rounded-2xl border bg-white dark:bg-[#1a2431] shadow-warm transition-all ${ring} ${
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
      <div className={`flex items-center gap-2 rounded-t-2xl border-b px-3 py-2 ${meta.headerClass}`}>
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
 * 任意位置即可拖（交互元素用 nodrag 排除，见下）。通用卡片 NodeShell 后来也统一成
 * 「整个节点本体可拖」，两种版式的拖拽手感现在完全一致。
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
      {/* 标题栏 = 节点名 + 更多。整块卡片都是拖拽把手（见根元素），
          这里不再重复挂 wf-node-drag-handle —— 一个节点只留一个把手元素，
          既省得两处 class 各自漂移，也让「把手 == 卡片根元素」这条不变量可被测试断言。 */}
      <div className="flex cursor-grab items-center gap-1 rounded-lg bg-slate-100/80 px-2.5 py-1.5 dark:bg-white/5">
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
        className={`mt-1.5 rounded-xl border bg-white shadow-warm transition-all dark:bg-[#1a2431] ${ring} ${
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

const SUMMARY_LIMIT = 3;

/** 全局变量类型的展示名（与「全局变量」弹窗里的类型选项同一套说法） */
const GLOBAL_TYPE_LABEL: Record<string, string> = {
  string: "文本",
  number: "数字",
  boolean: "布尔",
  object: "对象",
  array: "数组",
};

/**
 * 变量赋值节点的「动作」说明。
 *
 * 卡片上原先直接印后端枚举（`overwrite → counter`）：用户不知道谁赋给谁，
 * 更不知道 append 到底是「加」还是「拼」（它按变量类型有三种语义）。
 * 这里按**声明的类型**把它说成人话。
 */
function assignActionText(action: string, declaredType?: string): string {
  const typeLabel = declaredType ? GLOBAL_TYPE_LABEL[declaredType] || declaredType : "";
  if (action === "clear") return "清空（置为空值）";
  if (action === "overwrite") return typeLabel ? `覆盖为新的${typeLabel}` : "覆盖为新值";
  if (action === "append") {
    if (declaredType === "number") return "在原数字上相加";
    if (declaredType === "string") return "拼接到原文本末尾";
    if (declaredType === "object" || declaredType === "array") return "在末尾追加一项";
    return "追加到原值";
  }
  return action;
}

function SummarySection({ label, count, emptyText, children }: {
  label: string;
  count: number;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label} className="min-w-0 space-y-1.5">
      {/* 标题只留 label：右侧原先那枚「N 项」是冗余信息 ——
          下面最多列 3 行，条数一眼能数出来；为 0 时紧跟着就是空态文案。
          真正有用的「还有几项没显示」在下一条（仅 count > 3 时出现），保留。 */}
      <div className="text-[10px] text-slate-500 dark:text-stone-400">{label}</div>
      {count ? children : <p className="text-[11px] text-slate-500 dark:text-stone-400">{emptyText}</p>}
      {count > SUMMARY_LIMIT && (
        <p className="text-[10px] text-slate-500 dark:text-stone-400">另有 {count - SUMMARY_LIMIT} 项，点击节点查看</p>
      )}
    </section>
  );
}

function literalSummary(value: unknown): string {
  if (value === "") return '""（空字符串）';
  return JSON.stringify(value) ?? "未设置";
}

function DeclarationSummary({ label, variables, input = false }: { label: string; variables: VarDecl[]; input?: boolean }) {
  return (
    <SummarySection label={label} count={variables.length} emptyText={input ? "无需输入参数" : "未声明输出，以代码返回值为准"}>
      <div className="space-y-1">
        {variables.slice(0, SUMMARY_LIMIT).map((variable, index) => (
          <div key={index} className="min-w-0 rounded-md bg-slate-50 px-2 py-1.5 dark:bg-white/5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-medium text-slate-700 dark:text-stone-200" title={variable.name || "未命名"}>
                {variable.name || "未命名"}
              </span>
              {input && variable.required && <span className="shrink-0 text-[10px] text-rose-500 dark:text-rose-400">必填</span>}
              <span className="max-w-[72px] shrink-0 truncate rounded bg-slate-200/60 px-1 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-white/10 dark:text-stone-400" title={variable.type || "string"}>
                {variable.type || "string"}
              </span>
            </div>
            {variable.description && <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-stone-400" title={variable.description}>{variable.description}</p>}
            {input && variable.default != null && (
              <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-stone-400" title={`默认值：${literalSummary(variable.default)}`}>
                默认值：{literalSummary(variable.default)}
              </p>
            )}
          </div>
        ))}
      </div>
    </SummarySection>
  );
}

function BindingValue({ value }: { value: unknown }) {
  const hasReference = typeof value === "string" && /\{\{#([^#{}]+)#\}\}/.test(value);
  const label = hasReference ? (/^\s*\{\{#([^#{}]+)#\}\}\s*$/.test(value as string) ? "引用" : "模板") : "固定值";
  const display = useWorkflowStore((s) => {
    if (!hasReference) return literalSummary(value);
    return (value as string).replace(/\{\{#([^#{}]+)#\}\}/g, (token, reference: string) => {
      const [nodeId, ...path] = reference.trim().split(".");
      const source = s.nodes.find((node) => node.id === nodeId);
      return source && path.length ? `${source.data.title || nodeId} · ${path.join(".")}` : token;
    });
  });
  return (
    <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[10px]">
      <span className="shrink-0 text-slate-500 dark:text-stone-400">{value === undefined ? "值" : label}</span>
      <span className={`min-w-0 flex-1 truncate font-mono ${hasReference ? "text-sky-600 dark:text-sky-300" : "text-slate-500 dark:text-stone-400"}`} title={hasReference ? `${display}\n${value}` : display}>
        {display}
      </span>
    </div>
  );
}

function BindingSummary({ label, items, emptyText }: { label: string; items: { name: string; value?: unknown }[]; emptyText: string }) {
  return (
    <SummarySection label={label} count={items.length} emptyText={emptyText}>
      <div className="space-y-1">
        {items.slice(0, SUMMARY_LIMIT).map((item, index) => (
          <div key={index} className="min-w-0 rounded-md bg-slate-50 px-2 py-1.5 dark:bg-white/5">
            <div className="truncate font-mono text-[11px] font-medium text-slate-700 dark:text-stone-200" title={item.name || "未命名"}>{item.name || "未命名"}</div>
            <BindingValue value={item.value} />
          </div>
        ))}
      </div>
    </SummarySection>
  );
}

function StreamingText({ nodeId }: { nodeId: string }) {
  const text = useWorkflowStore((s) => s.nodeStates[nodeId]?.stream_text);
  if (!text) return null;
  return (
    // nodrag：这块是 max-h-24 的可滚动区，而整个节点卡片现在是拖拽把手。
    // 不加 nodrag 的话，想在框里滚动看完整流式输出会变成拖走节点。
    <div className="nodrag mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 dark:bg-white/5 px-2 py-1 font-mono text-[10px] text-slate-700 dark:text-stone-200">
      {text}
      <span className="animate-pulse text-brand-500 dark:text-brand-400">▌</span>
    </div>
  );
}

/**
 * 「变量聚合」卡片上的供线体检提示（常驻）。
 *
 * 检查的是**连线拓扑**：聚合节点的输入是否全部来自条件分支、且没有一条必然执行的
 * 输入线 —— 这是 isNodeConfigured 看不到的（它只看节点自身数据）。算法与文案在
 * dsl.ts 的 aggregatorFeederWarnings。只挂在聚合节点卡片里，store 订阅范围不波及其它节点。
 */
function AggregatorFeederHint({ nodeId }: { nodeId: string }) {
  const nodesAll = useWorkflowStore((s) => s.nodes);
  const edgesAll = useWorkflowStore((s) => s.edges);
  const warning = useMemo(() => {
    const graph = {
      version: "1.0",
      nodes: nodesAll.map((n) => ({
        id: n.id,
        type: n.data.nodeType,
        title: n.data.title ?? "",
        position: n.position,
        data: n.data.data ?? {},
      })),
      edges: edgesAll,
      features: {},
    } as GraphDSL;
    return aggregatorFeederWarnings(graph).find((w) => w.nodeId === nodeId);
  }, [nodesAll, edgesAll, nodeId]);
  if (!warning) return null;
  return (
    <p
      className="nodrag mt-1 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] leading-4 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
      title={warning.message}
    >
      用户输入不满足任何条件时，这里会拿不到内容，最终回复为空。建议：给条件分支连一条「否则」线到这里。
    </p>
  );
}

const NodeWrapper = memo(function WfNodeCard({ id, data, selected }: NodeProps) {
  const nodeType = (data as unknown as EditorNodeData).nodeType;
  const payload = (data as unknown as EditorNodeData).data || {};
  const select = useWorkflowStore((s) => s.select);
  // 全局变量声明（供赋值节点卡片显示「这个变量是什么类型 / 有没有声明过」）。
  // 订阅 features（引用稳定）再用 useMemo 派生列表，避免 useSyncExternalStore 拿到新数组死循环。
  const features = useWorkflowStore((s) => s.features);
  const globalVars = useMemo(() => globalVariablesOf(features), [features]);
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
        return <DeclarationSummary label="输入参数" variables={(payload.variables as VarDecl[]) || []} input />;
      }
      case "end": {
        return <BindingSummary label="输出变量" items={(payload.outputs as { name: string; value?: unknown }[]) || []} emptyText="未配置输出，返回空对象" />;
      }
      case "llm": {
        return (
          <div>
            <Field label="模型" value={String(payload.model || "-")} mono />
            {payload.is_result ? (
              <span className="mt-1 inline-flex rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                最终结果
              </span>
            ) : null}
            {payload.prompt ? <Field label="提示词" value={String(payload.prompt).slice(0, 60)} /> : null}
            <StreamingText nodeId={id} />
          </div>
        );
      }
      case "code": {
        const variables = (payload.variables || []) as { name: string; value?: unknown }[] | Record<string, unknown>;
        const inputs = Array.isArray(variables) ? variables : Object.entries(variables).map(([name, value]) => ({ name, value }));
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-500 dark:text-stone-400">运行语言</span>
              <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                {payload.language === "javascript" ? "JavaScript" : "Python 3"}
              </span>
            </div>
            {!String(payload.code || "").trim() && <p className="text-[11px] text-amber-600 dark:text-amber-400">尚未编写代码</p>}
            <BindingSummary label="输入变量" items={inputs} emptyText="未配置输入变量" />
            <DeclarationSummary label="输出变量" variables={(payload.outputs as VarDecl[]) || []} />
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
        // 并发默认就是 1：没设过就别在卡片上挂一个「并发 1」——和「N 项」一样是没信息量的默认值展示
        const concurrency = Number(payload.concurrency ?? 1);
        return (
          <div>
            <Field label="输入" value={String(payload.items || "").slice(0, 34) || "-"} mono />
            <Field
              label="子图"
              value={`${(sub.nodes || []).length} 节点${concurrency !== 1 ? ` · 并发 ${concurrency}` : ""}`}
            />
          </div>
        );
      }
      case "variable_assigner": {
        // 说清三件事：赋值给谁、做什么动作、用什么值。
        // （原先只有一行 `overwrite → counter`，英文枚举 + 箭头方向都不直观，用户看不懂。）
        const target = String(payload.target || "").trim();
        const action = String(payload.action || "overwrite");
        if (!target) {
          return <p className="text-[11px] text-amber-600 dark:text-amber-400">尚未选择要赋值的全局变量</p>;
        }
        const declared = globalVars.find((v) => v.name === target);
        const valueText = String(payload.value ?? "").trim();
        return (
          <div className="space-y-0.5">
            <div className="flex items-start gap-1 leading-5">
              <span className="shrink-0 text-slate-400 dark:text-stone-500">变量</span>
              <span className="truncate font-mono text-[11px]">{target}</span>
              {!declared && (
                <span
                  className="shrink-0 rounded bg-amber-50 px-1 text-[10px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                  title="这个变量没有在图级「全局变量」里声明，运行时会报「目标变量未声明」"
                >
                  未声明
                </span>
              )}
            </div>
            <Field label="动作" value={assignActionText(action, declared?.type)} />
            {action !== "clear" && <Field label="值" value={valueText || "（空值）"} mono />}
          </div>
        );
      }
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
            {fields.length > 3 && (
              <span className="text-slate-400 dark:text-stone-500">另有 {fields.length - 3} 个字段，点击节点查看</span>
            )}
          </div>
        );
      }
      case "document_extractor":
        return <Field label="文档" value={String(payload.url || "").slice(0, 40) || "-"} mono />;
      case "list_operator":
        return <Field label="输入" value={String(payload.input || "").slice(0, 40) || "-"} mono />;
      case "tool_call": {
        const source = String(payload.source || "");
        if (source === "mcp") {
          return (
            <div>
              <Field label="MCP" value={String(payload.server_name || (payload.server_id ? `#${payload.server_id}` : "-"))} />
              <Field label="工具" value={String(payload.tool_name || (payload.tool_id ? `#${payload.tool_id}` : "未选择"))} mono />
            </div>
          );
        }
        if (source === "skill") {
          if (String(payload.execution_mode || "") === "script") {
            return (
              <div>
                <Field label="技能" value={String(payload.skill_name || (payload.skill_id ? `#${payload.skill_id}` : "未选择"))} />
                <Field label="脚本" value={String(payload.script_path || "未选择脚本").slice(0, 40)} mono />
              </div>
            );
          }
          return (
            <div>
              <Field label="技能" value={String(payload.skill_name || (payload.skill_id ? `#${payload.skill_id}` : "未选择"))} />
              {payload.model ? <Field label="模型" value={String(payload.model)} mono /> : null}
            </div>
          );
        }
        return <Field label="调用" value={`${payload.method || "GET"} ${String(payload.url || "").slice(0, 30)}`} mono />;
      }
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
        return (
          <div className="space-y-0.5">
            {refs.length ? (
              <>
                {refs.slice(0, 3).map((r, i) => (
                  <Field key={`${r}-${i}`} label={`${i + 1}.`} value={r.replace(/[{}#]/g, "")} mono />
                ))}
                {refs.length > 3 && (
                  <span className="text-slate-400 dark:text-stone-500">另有 {refs.length - 3} 项，点击节点查看</span>
                )}
              </>
            ) : (
              <span className="text-slate-400 dark:text-stone-500">未配置聚合变量</span>
            )}
            <AggregatorFeederHint nodeId={id} />
          </div>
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
    // 开始节点不渲染 target handle：后端 validate_graph 禁止「开始节点作为连线目标」。
    //
    // 两种版式的根元素**都**带 wf-node-drag-handle（NodeShell 的根、StartNodeShell 的根），
    // 所以「整个节点本体可拖」对所有节点类型一致，不区分开始节点和其它节点 ——
    // 原先只有开始节点享受这个待遇，其它节点仍要靠页眉那一条窄栏才拖得动。
    <Shell
      id={id}
      selected={selected}
      showSource={nodeType !== "if_else" && nodeType !== "question_classifier"}
      showTarget={!isStart}
      extraHandles={extraHandles}
    >
      {children}
    </Shell>
  );
});

export default NodeWrapper;
