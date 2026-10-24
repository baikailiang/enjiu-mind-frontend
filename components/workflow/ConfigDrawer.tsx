"use client";

/**
 * 右侧节点参数面板。
 *
 * 用 Radix Dialog 的**非模态**模式（`modal={false}` + 不渲染 Overlay + 不 Portal）：
 * 它不再是一层带全屏遮罩的弹窗，而是**页面右侧的一块常驻面板** —— 画布不被遮住、
 * 随时可点可拖，面板本身用右上角的 × 或 Esc 关掉。
 *
 * 之所以从「模态弹窗」改过来：带遮罩时单击节点会糊住整个画布，
 * 想复制粘贴（Ctrl+C/V）或接着点别的节点都被打断。
 */
import * as Dialog from "@radix-ui/react-dialog";
import { CircleAlert, CircleCheck, FlaskConical, Loader2, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { GLOBAL_VAR_NAMESPACE, globalVariablesOf, useWorkflowStore } from "@/components/workflow/store";
import { isNodeConfigured, nodeMeta, START_TRIGGER_OPTIONS, startTriggerOf } from "@/components/workflow/constants";
import { HINT_FONT, HINT_TONE } from "@/components/workflow/controls";
import { nodeOutputVariables } from "@/components/workflow/dsl-vars";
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

/** 试跑结果区的高度上下限（px）。默认值等于原来的 max-h-32（8rem）。 */
const RESULT_MIN_HEIGHT = 96;
const RESULT_DEFAULT_HEIGHT = 128;

/** 计算某节点的全部上游变量（沿边反推 + 输出 schema） */
export function useUpstreamSources(nodeId: string | null): UpstreamVarSource[] {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  // 全局变量也存在 `features.global_variables` 里，必须一起订阅 —— 声明改动后
  // 选择器要立刻能看到（订阅 features 而不是派生结果：派生结果每次都是新数组，
  // zustand v5 比引用会判定「一直在变」，见 panels.tsx 里那段踩坑说明）
  const features = useWorkflowStore((s) => s.features);
  return useMemo(() => {
    // 全局变量与连线无关（任何节点都能读），单独作为一组放在**最前面**。
    // 放首位还有个实际好处：选择器默认展开第一组，点开就能直接看到它。
    const globals = globalVariablesOf(features);
    const globalSource: UpstreamVarSource[] = globals.length
      ? [{
          node_id: GLOBAL_VAR_NAMESPACE,
          title: "全局变量",
          variables: globals.map((v) => ({
            name: v.name,
            type: v.type,
            description: v.description,
          })),
          is_global: true,
        }]
      : [];

    if (!nodeId) return globalSource;
    const ancestors = new Set<string>();
    const stack = edges.filter((e) => e.target === nodeId).map((e) => e.source);
    while (stack.length) {
      const cur = stack.pop()!;
      if (ancestors.has(cur) || cur === nodeId) continue;
      ancestors.add(cur);
      for (const e of edges) if (e.target === cur) stack.push(e.source);
    }
    const upstream = [...ancestors]
      .map((id) => nodes.find((n) => n.id === id))
      .filter((n): n is NonNullable<typeof n> => Boolean(n))
      .map((n) => ({
        node_id: n.id,
        title: n.data.title,
        type: n.data.nodeType,
        variables: nodeOutputVariables(n.data.nodeType, n.data.data),
      }));
    return [...globalSource, ...upstream];
  }, [nodes, edges, features, nodeId]);
}

export default function ConfigDrawer() {
  const open = useWorkflowStore((s) => s.drawerOpen);
  const setOpen = useWorkflowStore((s) => s.setDrawerOpen);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  const nodes = useWorkflowStore((s) => s.nodes);
  const updateNodeData = useWorkflowStore((s) => s.updateNodeData);
  const renameNode = useWorkflowStore((s) => s.renameNode);
  // 试跑要带上图级配置（全局变量声明），否则赋值节点 / 引用全局变量的节点试跑必失败
  const features = useWorkflowStore((s) => s.features);
  const sources = useUpstreamSources(selectedNodeId);

  const node = nodes.find((n) => n.id === selectedNodeId);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<NodeTestResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  // 试跑结果区的高度：默认沿用原来的 max-h-32（128px），可拖上边缘往上拉。
  // 结果里可能是整段 MCP 文本或技能输出，固定 128px 只能看到三五行，滚动得很费劲。
  const [resultHeight, setResultHeight] = useState(RESULT_DEFAULT_HEIGHT);
  const drawerRef = useRef<HTMLElement>(null);
  const resizeRef = useRef<{ startY: number; startH: number } | null>(null);

  /** 结果区最多能长到多少：给头部、状态行和参数表单各留一块，不能把表单挤没 */
  const maxResultHeight = () => {
    const h = drawerRef.current?.clientHeight ?? 0;
    return Math.max(RESULT_MIN_HEIGHT, (h || 720) - 270);
  };

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    resizeRef.current = { startY: e.clientY, startH: resultHeight };
  };

  const moveResize = (e: React.PointerEvent) => {
    const g = resizeRef.current;
    if (!g) return;
    // 向上拖 → clientY 变小 → 高度变大
    const next = g.startH + (g.startY - e.clientY);
    setResultHeight(Math.min(Math.max(RESULT_MIN_HEIGHT, next), maxResultHeight()));
  };

  const endResize = (e: React.PointerEvent) => {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  const nudgeResize = (delta: number) => {
    setResultHeight((h) =>
      Math.min(Math.max(RESULT_MIN_HEIGHT, h + delta), maxResultHeight()),
    );
  };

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
        // 把图级配置一起带上：试跑是后端临时造的单节点图，不带声明的话
        // 「变量赋值」节点必失败（目标变量未声明），引用 {{#_global.x#}} 的节点
        // 也会报变量不存在 —— 而这两件事在整图运行里都正常。
        features,
      });
      setTestResult(result);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "试跑失败");
    } finally {
      setTesting(false);
    }
  };

  // 关掉时整块不渲染：它是页面右侧的一个 flex 兄弟节点，不占位就不会留空隙
  if (!open) return null;

  if (!node) {
    return (
      <Dialog.Root open={open} onOpenChange={setOpen} modal={false}>
        <Dialog.Content asChild>
          <aside className="absolute inset-y-0 right-0 z-40 flex h-full w-full flex-col border-l border-slate-200 bg-white sm:static sm:w-[420px] sm:shrink-0 dark:border-white/10 dark:bg-[#131c28]">
            <Dialog.Title className="sr-only">节点参数</Dialog.Title>
            <div className={`flex flex-1 items-center justify-center ${HINT_FONT} ${HINT_TONE.hint}`}>
              未选中节点
            </div>
          </aside>
        </Dialog.Content>
      </Dialog.Root>
    );
  }

  const meta = nodeMeta(node.data.nodeType);
  const Icon = meta.icon;
  const configured = isNodeConfigured(node.data.nodeType, node.data.data);
  const hasResult = Boolean(runError || testResult);
  const resultOk = testResult?.status === "succeeded";
  const closeResult = () => {
    setTestResult(null);
    setRunError(null);
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen} modal={false}>
      <Dialog.Content
        asChild
        onOpenAutoFocus={(e) => e.preventDefault()}
        /* 切到别的应用再切回浏览器时，焦点会先离开抽屉、回来时再落到抽屉里，
           而 Radix 的 DismissableLayer 把「focusin 时焦点不在层内」当成用户点了外面，
           直接 onOpenChange(false) 把面板关掉 —— 于是每次切窗口回来都得重新点节点。
           这里只拦「焦点跑到层外」这一种关闭路径：鼠标点画布/工具栏照旧能关
           （指针那一路走 onInteractOutside，未受影响），× 和 Esc 也照旧。 */
        onFocusOutside={(e) => e.preventDefault()}
      >
        <aside ref={drawerRef} className="absolute inset-y-0 right-0 z-40 flex h-full w-full flex-col border-l border-slate-200 bg-white sm:static sm:w-[420px] sm:shrink-0 dark:border-white/10 dark:bg-[#131c28]">
          <Dialog.Title className="sr-only">节点参数：{node.data.title}</Dialog.Title>
          {/* 头部 = 节点身份 + 主操作。
              节点名就地可改：原先名字是正文里一个单独的「节点名称」输入框，头部只剩一个
              类型标签，看半天不知道自己在改哪个节点；现在名字回到头部当标题用。
              「试跑」做成头部右侧的按钮 —— 头部不滚动，任何时候都点得到，
              不再是一个占满整行、看起来像状态条的横条。 */}
          <header className="border-b border-slate-100 px-5 py-4 dark:border-white/10">
            <div className="flex items-center gap-2">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconClass}`}>
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <input
                className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-base font-semibold text-slate-800 outline-none transition hover:border-slate-200 focus:border-brand-400 focus:bg-white dark:text-stone-100 dark:hover:border-white/10 dark:focus:border-brand-400 dark:focus:bg-white/5"
                autoComplete="off"
                data-form-type="other"
                value={node.data.title}
                onChange={(e) => renameNode(node.id, e.target.value)}
                placeholder="节点名称"
                aria-label="节点名称"
              />
              <button
                type="button"
                onClick={runSingleNode}
                disabled={testing}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-2 text-[13px] font-medium text-brand-700 shadow-sm transition hover:bg-brand-100 disabled:opacity-60 dark:border-brand-400/30 dark:bg-brand-500/15 dark:text-brand-300 dark:hover:bg-brand-500/25"
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
                {testing ? "试跑中" : "试跑"}
              </button>
              <Dialog.Close className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300">
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>
            {/* 类型 + 配置状态：和节点卡片上的「未配置」徽标同一判据（isNodeConfigured） */}
            <div className="mt-1.5 flex items-center gap-1.5 pl-10">
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500 dark:bg-white/5 dark:text-stone-400">
                {meta.label}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  configured
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                }`}
              >
                {configured ? "已配置" : "待配置"}
              </span>
            </div>
          </header>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
            {Panel ? (
              <Panel
                data={node.data.data}
                onChange={(patch) => {
                  updateNodeData(node.id, patch);
                  // 开始节点选定触发方式的瞬间（trigger 从「未选」变为具体值）：节点名若还是
                  // 默认的「开始」，同步改成触发方式名（用户输入 等）—— 画布卡片页眉标题、
                  // 这里的节点名输入框、变量引用列表三处保持一致，画布上不再出现「开始」。
                  // 节点名已被用户改过时不覆盖；之后仍可像其它节点一样在输入框里随意改名。
                  if (
                    node.data.nodeType === "start" &&
                    startTriggerOf(node.data.data) === null &&
                    typeof patch.trigger === "string" &&
                    node.data.title === nodeMeta("start").label
                  ) {
                    renameNode(node.id, START_TRIGGER_OPTIONS.find((o) => o.id === patch.trigger)?.label || node.data.title);
                  }
                }}
                sources={sources}
              />
            ) : null}
          </div>

          {/* 底部只在有试跑结果时出现：空着的时候不留一条没有内容的横线。
              结果做成「状态徽标 + 耗时 + 关闭」一行，比原来一整行小字更好扫读。 */}
          {hasResult && (
            <footer className="relative shrink-0 border-t border-slate-100 px-5 py-4 dark:border-white/10">
              {/* 上边缘可拖动：结果长的时候往上拉，正文区让出高度。
                  做成贴着分隔线的一条细把手，不占版面；键盘也能调（↑/↓）。 */}
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="拖动调整试跑结果高度"
                aria-valuemin={RESULT_MIN_HEIGHT}
                aria-valuemax={Math.round(maxResultHeight())}
                aria-valuenow={Math.round(resultHeight)}
                tabIndex={0}
                title="拖动调整高度"
                onPointerDown={startResize}
                onPointerMove={moveResize}
                onPointerUp={endResize}
                onPointerCancel={endResize}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    nudgeResize(16);
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    nudgeResize(-16);
                  }
                }}
                className="group absolute inset-x-0 -top-1.5 z-10 flex h-3 cursor-ns-resize touch-none items-center justify-center outline-none"
              >
                <span className="h-1 w-9 rounded-full bg-slate-200 transition group-hover:bg-brand-400 group-focus-visible:bg-brand-500 dark:bg-white/15 dark:group-hover:bg-brand-400" />
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                    resultOk
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300"
                  }`}
                >
                  {resultOk ? <CircleCheck className="h-3 w-3" /> : <CircleAlert className="h-3 w-3" />}
                  {runError ? "试跑失败" : resultOk ? "试跑成功" : "试跑失败"}
                </span>
                {resultOk && testResult && (
                  <span className={`${HINT_FONT} ${HINT_TONE.meta}`}>
                    {(testResult.elapsed_time * 1000).toFixed(0)}ms
                    {testResult.total_tokens > 0 ? ` · ${testResult.total_tokens} tokens` : ""}
                  </span>
                )}
                <div className="flex-1" />
                <button
                  type="button"
                  aria-label="关闭试跑结果"
                  onClick={closeResult}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <pre
                style={{ height: resultHeight }}
                className={`mt-2.5 overflow-y-auto whitespace-pre-wrap rounded-lg p-2.5 font-mono text-xs leading-5 ${
                  resultOk
                    ? "bg-slate-50 text-slate-700 dark:bg-white/5 dark:text-stone-200"
                    : "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300"
                }`}
              >
                {resultOk ? JSON.stringify(testResult?.outputs, null, 2) : runError || testResult?.error}
              </pre>
            </footer>
          )}
        </aside>
      </Dialog.Content>
    </Dialog.Root>
  );
}
