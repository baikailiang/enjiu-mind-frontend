"use client";

/**
 * 右侧节点配置抽屉（Radix Dialog 实现 Sheet 效果）。
 * 头部：节点改名 + 类型徽标；底部：单节点试跑。
 */
import * as Dialog from "@radix-ui/react-dialog";
import { FlaskConical, Loader2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkflowStore } from "@/components/workflow/store";
import { nodeMeta } from "@/components/workflow/constants";
import { nodeOutputVariables } from "@/components/workflow/dsl-vars";
import { Label, TextInput } from "@/components/workflow/controls";
import {
  AggregatorPanel,
  AnswerPanel,
  AssignerPanel,
  ClassifierPanel,
  CodePanel,
  DocumentPanel,
  EndPanel,
  ExtractorPanel,
  HttpPanel,
  IfElsePanel,
  IterationPanel,
  KnowledgePanel,
  ListPanel,
  LlmPanel,
  StartPanel,
  TemplatePanel,
  ToolPanel,
} from "@/components/workflow/panels";
import { testWorkflowNode } from "@/lib/api";
import type { NodeTestResult, UpstreamVarSource, WorkflowNodeType } from "@/types/workflow";

const PANEL_MAP: Partial<Record<WorkflowNodeType, React.ComponentType<import("@/components/workflow/controls").PanelProps>>> = {
  start: StartPanel,
  end: EndPanel,
  llm: LlmPanel,
  code: CodePanel,
  http_request: HttpPanel,
  if_else: IfElsePanel,
  variable_aggregator: AggregatorPanel,
  template: TemplatePanel,
  knowledge_retrieval: KnowledgePanel,
  iteration: IterationPanel,
  variable_assigner: AssignerPanel,
  question_classifier: ClassifierPanel,
  parameter_extractor: ExtractorPanel,
  document_extractor: DocumentPanel,
  list_operator: ListPanel,
  tool_call: ToolPanel,
  answer: AnswerPanel,
};

/** 计算某节点的全部上游变量（沿边反推 + 输出 schema） */
export function useUpstreamSources(nodeId: string | null): UpstreamVarSource[] {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  return useMemo(() => {
    if (!nodeId) return [];
    const ancestors = new Set<string>();
    const stack = edges.filter((e) => e.target === nodeId).map((e) => e.source);
    while (stack.length) {
      const cur = stack.pop()!;
      if (ancestors.has(cur) || cur === nodeId) continue;
      ancestors.add(cur);
      for (const e of edges) if (e.target === cur) stack.push(e.source);
    }
    return [...ancestors]
      .map((id) => nodes.find((n) => n.id === id))
      .filter((n): n is NonNullable<typeof n> => Boolean(n))
      .map((n) => ({
        node_id: n.id,
        title: n.data.title,
        type: n.data.nodeType,
        variables: nodeOutputVariables(n.data.nodeType, n.data.data),
      }));
  }, [nodes, edges, nodeId]);
}

export default function ConfigDrawer() {
  const open = useWorkflowStore((s) => s.drawerOpen);
  const setOpen = useWorkflowStore((s) => s.setDrawerOpen);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const nodes = useWorkflowStore((s) => s.nodes);
  const updateNodeData = useWorkflowStore((s) => s.updateNodeData);
  const renameNode = useWorkflowStore((s) => s.renameNode);
  const sources = useUpstreamSources(selectedNodeId);

  const node = nodes.find((n) => n.id === selectedNodeId);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<NodeTestResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const Panel = node ? PANEL_MAP[node.data.nodeType] : undefined;

  const runSingleNode = async () => {
    if (!node) return;
    setTesting(true);
    setTestResult(null);
    setRunError(null);
    try {
      const lastStates = useWorkflowStore.getState().nodeStates;
      // 上游节点的最近一次运行输出作为变量池上下文（若有）
      const pool: Record<string, Record<string, unknown>> = {};
      for (const s of sources) {
        const st = lastStates[s.node_id];
        if (st?.outputs && typeof st.outputs === "object") pool[s.node_id] = st.outputs;
      }
      const result = await testWorkflowNode({
        node_type: node.data.nodeType,
        data: node.data.data,
        inputs: Object.keys(pool).length ? { pool } : {},
      });
      setTestResult(result);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "试跑失败");
    } finally {
      setTesting(false);
    }
  };

  if (!node) {
    return (
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-sm dark:bg-black/60" />
          <Dialog.Content className="fixed right-0 top-0 z-50 h-full w-[400px] bg-white shadow-2xl outline-none dark:bg-stone-800">
            <div className="flex h-full items-center justify-center text-sm text-slate-400 dark:text-stone-500">未选中节点</div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  const meta = nodeMeta(node.data.nodeType);
  const Icon = meta.icon;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-900/20 dark:bg-black/60 backdrop-blur-sm" />
        <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-[400px] flex-col bg-white shadow-2xl outline-none dark:bg-stone-800">
          <header className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 px-4 py-3">
            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${meta.iconClass}`}>
              <Icon className="h-4 w-4" />
            </span>
            <span className="text-xs text-slate-400 dark:text-stone-500">{meta.label}</span>
            <div className="flex-1" />
            <Dialog.Close className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            <div>
              <Label>节点名称</Label>
              <TextInput value={node.data.title} onChange={(title) => renameNode(node.id, title)} />
            </div>
            {Panel ? <Panel data={node.data.data} onChange={(patch) => updateNodeData(node.id, patch)} sources={sources} /> : null}
          </div>

          <footer className="border-t border-slate-100 dark:border-white/10 px-4 py-3">
            <button
              type="button"
              onClick={runSingleNode}
              disabled={testing}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 dark:bg-brand-700 py-2 text-xs font-medium text-white transition hover:bg-brand-700 dark:hover:bg-brand-600 disabled:opacity-60"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
              单节点试跑
            </button>
            {runError && <p className="mt-2 rounded-lg bg-red-50 dark:bg-red-500/15 px-2 py-1.5 text-[11px] text-red-600 dark:text-red-300">{runError}</p>}
            {testResult && (
              <div className="mt-2 space-y-1">
                <p className={`text-[11px] font-medium ${testResult.status === "succeeded" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-300"}`}>
                  {testResult.status === "succeeded" ? "试跑成功" : "试跑失败"}
                  {testResult.status === "succeeded" && ` · ${(testResult.elapsed_time * 1000).toFixed(0)}ms`}
                  {testResult.total_tokens > 0 && ` · ${testResult.total_tokens} tokens`}
                </p>
                {testResult.status === "succeeded" ? (
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 dark:bg-white/5 p-2 font-mono text-[10px] text-slate-700 dark:text-stone-200">
                    {JSON.stringify(testResult.outputs, null, 2)}
                  </pre>
                ) : (
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-red-50 dark:bg-red-500/15 p-2 font-mono text-[10px] text-red-600 dark:text-red-300">
                    {testResult.error}
                  </pre>
                )}
              </div>
            )}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
