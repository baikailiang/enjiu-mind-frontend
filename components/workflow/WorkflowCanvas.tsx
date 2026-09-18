"use client";

/**
 * ReactFlow 画布封装：节点面板（左）、画布（中）、快捷键、拖放建节点。
 * 通过 props 接收保存/运行动作（由 WorkflowEditor 提供）。
 */
import { useCallback, useEffect, useRef } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import { SmoothStepEdge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import NodeWrapper from "@/components/workflow/nodes";
import { NODE_TYPE_LIST } from "@/components/workflow/constants";
import { useWorkflowStore } from "@/components/workflow/store";
import type { WorkflowNodeType } from "@/types/workflow";

const nodeTypes: NodeTypes = { wf: NodeWrapper };
const edgeTypes: EdgeTypes = { wf: SmoothStepEdge as EdgeTypes["wf"] };

const PALETTE_DND_TYPE = "application/enjiu-wf-node";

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
      className="flex cursor-grab items-center gap-2 rounded-xl border border-slate-100 bg-white px-2.5 py-2 text-xs text-slate-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 active:cursor-grabbing dark:border-white/10 dark:bg-white/10 dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
      title={`拖到画布添加 ${label}`}
    >
      <span className={`flex h-6 w-6 items-center justify-center rounded-lg ${iconClass}`}>
        <Icon className="h-3.5 w-3.5" />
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
  const copySelection = useWorkflowStore((s) => s.copySelection);
  const pasteClipboard = useWorkflowStore((s) => s.pasteClipboard);
  const deleteNodes = useWorkflowStore((s) => s.deleteNodes);
  const select = useWorkflowStore((s) => s.select);
  const { screenToFlowPosition } = useReactFlow();

  const wrapperRef = useRef<HTMLDivElement>(null);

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
        copySelection();
      } else if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        pasteClipboard();
      } else if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        onSave();
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        onRun();
      } else if (e.key === "Delete" && !mod) {
        // ReactFlow 自带 Backspace 删除选中元素；Delete 由这里补充
        const selected = useWorkflowStore.getState().nodes.filter((n) => n.selected);
        if (selected.length) {
          e.preventDefault();
          deleteNodes(selected.map((n) => n.id));
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, redo, copySelection, pasteClipboard, onSave, onRun, deleteNodes]);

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
      connect(conn);
    },
    [connect],
  );

  const hasStart = nodes.some((n) => n.data.nodeType === "start");

  return (
    <div className="flex h-full" ref={wrapperRef}>
      {/* 左侧节点面板 */}
      <aside className="z-10 flex w-44 shrink-0 flex-col gap-1 overflow-y-auto border-r border-slate-100 bg-white/80 p-2 backdrop-blur dark:border-white/10 dark:bg-white/10">
        <p className="px-1 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-stone-500">节点面板</p>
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
        <div className="mt-2 rounded-xl bg-slate-50 p-2 text-[10px] leading-4 text-slate-400 dark:bg-white/5 dark:text-stone-500">
          拖拽或点击节点添加到画布；Ctrl+Z 撤销 / Ctrl+Shift+Z 重做；Ctrl+C/V 复制粘贴；Ctrl+S 保存；Ctrl+Enter 试运行
        </div>
      </aside>

      <div className="relative h-full flex-1" onDrop={onDrop} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onNodeDragStop={commit}
          onNodeDoubleClick={(_, node) => select(node.id, true)}
          onNodeClick={(_, node) => select(node.id, true)}
          onPaneClick={() => select(null, false)}
          deleteKeyCode={["Backspace"]}
          multiSelectionKeyCode={["Shift"]}
          snapToGrid
          snapGrid={[16, 16]}
          fitView
          minZoom={0.2}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="#cbd5e1" />
          <Controls showInteractive={false} position="bottom-right" />
          <MiniMap
            position="top-right"
            pannable
            zoomable
            className="!rounded-xl !border !border-slate-200"
            nodeColor={(n) => (n.type === "wf" ? "#c4674a" : "#94a3b8")}
          />
        </ReactFlow>
      </div>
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
