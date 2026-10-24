"use client";

/**
 * ReactFlow 画布封装：节点面板（左）、画布（中）、快捷键、拖放建节点。
 * 通过 props 接收保存/运行动作（由 WorkflowEditor 提供）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Keyboard, X } from "lucide-react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import { BezierEdge, SmoothStepEdge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toast } from "sonner";

import NodeWrapper from "@/components/workflow/nodes";
import { NODE_TYPE_LIST } from "@/components/workflow/constants";
import { useWorkflowStore } from "@/components/workflow/store";
import type { WorkflowNodeType } from "@/types/workflow";

const nodeTypes: NodeTypes = { wf: NodeWrapper };

/**
 * 连线样式。两种画法都注册在同一个 edge type（"wf"）下，切换只换这张映射表，
 * 不动边的任何数据 —— 边上的 type 始终是 "wf"，DSL 导出/保存/后端校验完全不受影响，
 * 纯粹是画布上的呈现方式。
 *
 * 两份常量放在模块级而不是组件里 new：ReactFlow 会按引用比较 edgeTypes，
 * 每次渲染新建对象会让它每次都重建内部映射并告警。
 */
const EDGE_TYPES_STEP: EdgeTypes = { wf: SmoothStepEdge as EdgeTypes["wf"] };
const EDGE_TYPES_BEZIER: EdgeTypes = { wf: BezierEdge as EdgeTypes["wf"] };

type EdgeStyle = "step" | "bezier";

const PALETTE_DND_TYPE = "application/enjiu-wf-node";

/**
 * 面板底部的快捷键提示内容。与最初的提示文案一一对应，只是展示方式从
 * 「挤在 224px 窄栏里的 10px 小字」换成了点开弹层、用正常字号铺开。
 */
const CANVAS_SHORTCUTS: { key: string; label: string }[] = [
  { key: "Ctrl+Z", label: "撤销" },
  { key: "Ctrl+Shift+Z", label: "重做" },
  { key: "Ctrl+C / V", label: "复制粘贴" },
  { key: "Ctrl+S", label: "保存" },
  { key: "Ctrl+Enter", label: "试运行" },
  { key: "Delete / Backspace", label: "删除选中的节点与连线" },
];

function PaletteItem({ type, label, Icon, iconClass, onDone }: {
  type: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  iconClass: string;
  onDone?: () => void;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(PALETTE_DND_TYPE, type);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={onDone}
      className="flex cursor-grab items-center gap-2.5 rounded-xl border border-slate-100 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 active:cursor-grabbing dark:border-white/10 dark:bg-white/10 dark:text-stone-200 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
      title={`拖到画布添加 ${label}`}
    >
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconClass}`}>
        <Icon className="h-4 w-4" />
      </span>
      {label}
      <span data-node-type={type} className="hidden" />
    </div>
  );
}

function CanvasInner({ onSave, onRun }: { onSave: () => void; onRun: () => void }) {
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const onNodesChange = useWorkflowStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkflowStore((s) => s.onEdgesChange);
  const connect = useWorkflowStore((s) => s.connect);
  const addNode = useWorkflowStore((s) => s.addNode);
  const commit = useWorkflowStore((s) => s.commit);
  const undo = useWorkflowStore((s) => s.undo);
  const redo = useWorkflowStore((s) => s.redo);
  const copyNode = useWorkflowStore((s) => s.copyNode);
  const pasteClipboard = useWorkflowStore((s) => s.pasteClipboard);
  const deleteSelection = useWorkflowStore((s) => s.deleteSelection);
  const select = useWorkflowStore((s) => s.select);
  const copilotActive = useWorkflowStore((s) => s.copilotActive);
  const { screenToFlowPosition, fitView } = useReactFlow();

  // AI 逐条落节点时自动把新节点收进视口；只影响编排过程，普通编辑完全不变。
  useEffect(() => {
    if (!copilotActive) return;
    const timer = setTimeout(() => {
      void fitView({ padding: 0.25, duration: 250 });
    }, 100);
    return () => clearTimeout(timer);
  }, [copilotActive, nodes.length, fitView]);

  const wrapperRef = useRef<HTMLDivElement>(null);

  // 连线画法：直线（直角折线）还是曲线（贝塞尔）。只影响渲染，不进 store、不进 DSL
  const [edgeStyle, setEdgeStyle] = useState<EdgeStyle>("step");
  // 快捷键与操作说明弹层
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  /** 点击面板节点：添加到画布可视区中心（比拖拽更易用的补充交互） */
  const addNodeAtCenter = useCallback(
    (type: string) => {
      const el = wrapperRef.current;
      let position = { x: 0, y: 0 };
      if (el) {
        const rect = el.getBoundingClientRect();
        const flow = screenToFlowPosition({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 3 });
        position = { x: flow.x - 128, y: flow.y - 24 };
      }
      commit();
      addNode(type as WorkflowNodeType, position);
    },
    [screenToFlowPosition, addNode, commit],
  );

  // 快捷键
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName) || target?.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((mod && e.key.toLowerCase() === "z" && e.shiftKey) || (mod && e.key.toLowerCase() === "y")) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "c") {
        copyNode();
      } else if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        // 被拒绝时（例如画布上已经有开始节点了）给出原因，否则用户只会觉得「粘贴坏了」
        const reason = pasteClipboard();
        if (reason) toast.error(reason);
      } else if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        onSave();
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        onRun();
      } else if ((e.key === "Delete" || e.key === "Backspace") && !mod) {
        // 两个键都删「选中的节点 + 选中的连线」。
        // 不用 ReactFlow 的 deleteKeyCode：它只吃一个键，而且它走的是
        // onNodesChange/onEdgesChange，删完不压历史栈（撤销不回来）。这里统一交给
        // store 的 deleteSelection，并把 deleteKeyCode 关掉，避免同一次删除被处理两遍。
        e.preventDefault();
        deleteSelection();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, redo, copyNode, pasteClipboard, onSave, onRun, deleteSelection]);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData(PALETTE_DND_TYPE);
      if (!type) return;
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      commit(); // 拖放前的状态入历史
      addNode(type as WorkflowNodeType, { x: position.x - 128, y: position.y - 24 });
    },
    [screenToFlowPosition, addNode, commit],
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      const result = connect(conn);
      // 被拒的连线要说明原因：否则「拖过去松手，什么也没发生」，
      // 用户分不清是没对准端点还是这条线本来就不允许连。
      if (!result.ok) toast.error(result.reason);
    },
    [connect],
  );

  const hasStart = nodes.some((n) => n.data.nodeType === "start");

  return (
    <div className="flex h-full" ref={wrapperRef}>
      {/* 左侧节点面板 */}
      <aside className="z-10 flex w-56 shrink-0 flex-col gap-1.5 overflow-y-auto border-r border-slate-100 bg-white/80 p-2.5 pb-0 backdrop-blur dark:border-white/10 dark:bg-white/10">
        {/* 小标题用 slate-500 / stone-400：原先的 slate-400 / stone-500 在这块底色上
            只有 2.52:1 与 3.00:1，都低于 WCAG AA 的 4.5:1；各提一档后是 4.68:1 与
            5.72:1。再深就会和节点名称（slate-700 / stone-200）抢层级，所以只提一档。 */}
        <p className="px-1 pb-1.5 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-stone-400">节点面板</p>
        {NODE_TYPE_LIST.filter((m) => m.type !== "start" || !hasStart).map((m) => (
          <PaletteItem
            key={m.type}
            type={m.type}
            label={m.label}
            Icon={m.icon}
            iconClass={m.iconClass}
            onDone={() => addNodeAtCenter(m.type)}
          />
        ))}
        {/* 快捷键与操作说明的入口。原先这 6 条快捷键直接铺在面板里，224px 的窄栏
            塞不下，只能压到 10px 小字，仍然难读；改成点开弹层后，正文可以用正常
            字号铺开。按钮 sticky 在面板底部，节点多到需要滚动时也始终点得到。

            两个细节：aside 用 pb-0 把底部内边距去掉，否则按钮贴在 bottom:0 时，
            内边距那一条还会露出滚过去的节点条目；按钮背景用不透明色而不是半透明，
            同理 —— 半透明会让底下的条目透出来。 */}
        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          className="sticky bottom-0 mt-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left text-xs font-medium text-slate-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-white/10 dark:bg-[#151e2a] dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400">
            <Keyboard className="h-3.5 w-3.5" />
          </span>
          <span className="truncate">快捷键与操作说明</span>
        </button>
      </aside>

      <div className="relative h-full flex-1" onDrop={onDrop} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeStyle === "bezier" ? EDGE_TYPES_BEZIER : EDGE_TYPES_STEP}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onNodeDragStop={commit}
          // 单击节点即打开右侧参数面板。
          // 早先之所以改成「双击才开」，是因为面板当时是带全屏遮罩的模态弹窗 ——
          // 单击弹出会糊住整个画布、打断 Ctrl+C/V。现在面板换成了非模态的右侧常驻面板
          // （无遮罩、不挡画布、可随时关掉），单击直接打开就是最顺手的做法。
          onNodeClick={(_, node) => select(node.id, true)}
          onPaneClick={() => select(null, false)}
          deleteKeyCode={null}
          multiSelectionKeyCode={["Shift"]}
          // 松手时离目标端点多远算「接上」。默认 20（流坐标，随缩放一起缩），
          // 缩得小一点就很难对准；放宽到 32，配合放大后的端点命中区，
          // 拖连线不必像素级对齐也能接上。
          connectionRadius={32}
          snapToGrid
          snapGrid={[16, 16]}
          fitView
          minZoom={0.2}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        >
          {/* 连线画法切换（直线 / 曲线）。纯渲染选项：不改边的数据、不进 DSL、
              不落库，因此保存、导出、发布、后端校验的行为都不受影响。 */}
          <Panel position="top-left">
            <div className="flex overflow-hidden rounded-lg border border-slate-200 bg-white/90 shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/10">
              {([
                { value: "step", label: "直线" },
                { value: "bezier", label: "曲线" },
              ] as { value: EdgeStyle; label: string }[]).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setEdgeStyle(opt.value)}
                  className={`px-2.5 py-1 text-[11px] transition ${
                    edgeStyle === opt.value
                      ? "bg-brand-600 text-white dark:bg-brand-700"
                      : "text-slate-600 hover:bg-slate-100 dark:text-stone-300 dark:hover:bg-white/10"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Panel>
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="#cbd5e1" />
          <Controls showInteractive={false} position="bottom-right" />
          <MiniMap
            position="top-right"
            pannable
            zoomable
            className="!rounded-xl !border !border-slate-200"
            nodeColor={(n) => (n.type === "wf" ? "#2853a2" : "#94a3b8")}
          />
        </ReactFlow>
      </div>

      {/* 快捷键与操作说明弹层。内容与原先面板里那段提示完全一致，
          只是换到有足够宽度的弹层里，用正常字号、对齐的键帽列铺开。 */}
      <Dialog.Root open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[460px] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl outline-none dark:border-white/10 dark:bg-[#131c28]">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                <Keyboard className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <Dialog.Title className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                  快捷键与操作说明
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-[13px] leading-5 text-slate-500 dark:text-stone-400">
                  拖拽或点击左侧「节点面板」里的节点，即可添加到画布；单击画布上的节点，在右侧打开它的参数面板。
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="关闭"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            <p className="mt-5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-stone-500">
              快捷键
            </p>
            {/* 键帽固定宽度成一列，右侧说明左对齐 —— 比行内混排更好扫读。
                键帽下边加深一档，做出实体按键的厚度感。 */}
            <ul className="mt-2 space-y-1">
              {CANVAS_SHORTCUTS.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <kbd className="w-44 shrink-0 rounded-md border border-slate-200 border-b-slate-300 bg-slate-50 px-2 py-1 text-center font-sans text-xs font-medium text-slate-700 shadow-sm dark:border-white/15 dark:border-b-white/25 dark:bg-white/10 dark:text-stone-200">
                    {item.key}
                  </kbd>
                  <span className="text-[13px] text-slate-600 dark:text-stone-300">{item.label}</span>
                </li>
              ))}
            </ul>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

export default function WorkflowCanvas(props: { onSave: () => void; onRun: () => void }) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}
