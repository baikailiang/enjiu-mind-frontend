"use client";

/**
 * 工作流编辑器状态（独立 Zustand 命名空间，与项目其他模块零耦合）。
 *
 * 设计：
 * - 单一数据源是 ReactFlow 的 nodes/edges（node.data = { nodeType, title, data }）；
 * - 历史（撤销/重做）用快照栈，commit 由离散动作触发；
 * - 运行态（nodeStates）由 SSE 事件写入，仅服务调试高亮，不进历史。
 */
import { create } from "zustand";
import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import type {
  GraphDSL,
  RunNodeState,
  WorkflowDetail,
  WorkflowNodeType,
} from "@/types/workflow";
import { detectCycle, edgeToKey, genEdgeId, genNodeId } from "@/components/workflow/dsl";
import { NODE_TYPE_MAP } from "@/components/workflow/constants";

export interface EditorNodeData extends Record<string, unknown> {
  nodeType: WorkflowNodeType;
  title: string;
  data: Record<string, unknown>;
}

export type EditorNode = Node<EditorNodeData>;
export type EditorEdge = Edge;

interface Snapshot {
  nodes: EditorNode[];
  edges: EditorEdge[];
}

export type SaveState = "saved" | "saving" | "dirty" | "error";
export type RunStatus = "idle" | "running" | "done" | "error";

export interface RunInfo {
  runId?: number;
  status?: string;
  elapsedTime?: number;
  totalTokens?: number;
  outputs?: Record<string, unknown> | null;
  error?: string | null;
  errorNodeId?: string | null;
  errorCode?: string | null;
}

export interface WorkflowEditorState {
  // 元信息
  workflowId: number | null;
  wfName: string;
  wfDescription: string;
  wfIcon: string;
  version: number;
  isPublished: boolean;

  // 画布
  nodes: EditorNode[];
  edges: EditorEdge[];
  past: Snapshot[];
  future: Snapshot[];

  // UI
  selectedNodeId: string | null;
  drawerOpen: boolean;
  debugOpen: boolean;
  historyOpen: boolean;
  saveState: SaveState;
  saveError: string | null;

  // 运行态
  runStatus: RunStatus;
  runInfo: RunInfo;
  nodeStates: Record<string, RunNodeState>;
  /** 实时日志控制台（node.log 事件缓冲后批量写入，避免高频 setState） */
  liveLogs: { node_id: string; node_title: string; ts: number; level: string; message: string }[];
  selectedLogNodeId: string | null;
  /** 直接回复节点流式拼装的回答文本（answer 事件） */
  answerText: string;

  // ---- actions ----
  init: (wf: WorkflowDetail) => void;
  setMeta: (patch: { name?: string; description?: string; icon?: string; version?: number; isPublished?: boolean }) => void;
  setSaveState: (s: SaveState, error?: string | null) => void;

  onNodesChange: (changes: NodeChange<EditorNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<EditorEdge>[]) => void;
  connect: (conn: Connection) => boolean;
  addNode: (type: WorkflowNodeType, position: { x: number; y: number }) => string;
  updateNodeData: (id: string, data: Record<string, unknown>) => void;
  renameNode: (id: string, title: string) => void;
  duplicateNode: (id: string) => void;
  deleteNodes: (ids: string[]) => void;
  copySelection: () => void;
  pasteClipboard: (offset?: { x: number; y: number }) => void;
  replaceGraph: (graph: GraphDSL) => void;

  commit: () => void;
  undo: () => void;
  redo: () => void;

  select: (nodeId: string | null, openDrawer?: boolean) => void;
  setDrawerOpen: (open: boolean) => void;
  setDebugOpen: (open: boolean) => void;
  setHistoryOpen: (open: boolean) => void;

  startRun: () => void;
  setNodeState: (nodeId: string, patch: Partial<RunNodeState>) => void;
  finishRun: (info: RunInfo) => void;
  resetRun: () => void;
  appendLiveLogs: (entries: { node_id: string; node_title: string; ts: number; level: string; message: string }[]) => void;
  setSelectedLogNode: (nodeId: string | null) => void;
  appendAnswer: (chunk: string) => void;

  toGraph: () => GraphDSL;
}

const MAX_HISTORY = 100;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function nodesFromGraph(wf: WorkflowDetail): { nodes: EditorNode[]; edges: EditorEdge[] } {
  const graph = wf.graph_dsl || { version: "1.0", nodes: [], edges: [], features: {} };
  const nodes: EditorNode[] = graph.nodes.map((n) => ({
    id: n.id,
    type: "wf",
    position: { x: n.position.x, y: n.position.y },
    data: { nodeType: n.type, title: n.title, data: (n.data || {}) as Record<string, unknown> },
    dragHandle: ".wf-node-drag-handle",
  }));
  const edges: EditorEdge[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? undefined,
    type: "wf",
  }));
  return { nodes, edges };
}

export const useWorkflowStore = create<WorkflowEditorState>((set, get) => ({
  workflowId: null,
  wfName: "",
  wfDescription: "",
  wfIcon: "",
  version: 0,
  isPublished: false,
  nodes: [],
  edges: [],
  past: [],
  future: [],
  selectedNodeId: null,
  drawerOpen: false,
  debugOpen: false,
  historyOpen: false,
  saveState: "saved",
  saveError: null,
  runStatus: "idle",
  runInfo: {},
  nodeStates: {},
  liveLogs: [],
  selectedLogNodeId: null,
  answerText: "",

  init: (wf) =>
    set({
      workflowId: wf.id,
      wfName: wf.name,
      wfDescription: wf.description,
      wfIcon: wf.icon,
      version: wf.version,
      isPublished: wf.is_published,
      ...nodesFromGraph(wf),
      past: [],
      future: [],
      selectedNodeId: null,
      drawerOpen: false,
      debugOpen: false,
      historyOpen: false,
      saveState: "saved",
      saveError: null,
      runStatus: "idle",
      runInfo: {},
      nodeStates: {},
      liveLogs: [],
      selectedLogNodeId: null,
      answerText: "",
    }),

  setMeta: (patch) => {
    set((s) => ({
      wfName: patch.name ?? s.wfName,
      wfDescription: patch.description ?? s.wfDescription,
      wfIcon: patch.icon ?? s.wfIcon,
      version: patch.version ?? s.version,
      isPublished: patch.isPublished ?? s.isPublished,
      // 只有编辑器内可改的元信息变更才标脏（版本/发布状态由后端同步，不影响草稿）
      saveState: patch.name !== undefined || patch.description !== undefined || patch.icon !== undefined ? "dirty" : s.saveState,
    }));
  },

  setSaveState: (s, error = null) => set({ saveState: s, saveError: error }),

  onNodesChange: (changes) => set((s) => ({ nodes: applyNodeChanges(changes, s.nodes) })),
  onEdgesChange: (changes) => set((s) => ({ edges: applyEdgeChanges(changes, s.edges) })),

  connect: (conn) => {
    const { nodes, edges } = get();
    const source = nodes.find((n) => n.id === conn.source);
    const target = nodes.find((n) => n.id === conn.target);
    if (!source || !target) return false;
    if (source.data.nodeType === "end") return false; // 结束节点不能作为源
    if (target.data.nodeType === "start") return false; // 开始节点不能作为目标
    if (conn.source === conn.target) return false; // 自环
    const key = edgeToKey({ source: conn.source, target: conn.target, sourceHandle: conn.sourceHandle ?? null });
    if (edges.some((e) => edgeToKey(e) === key)) return false; // 重复连线
    if (
      detectCycle(
        toGraphPure(nodes, edges, {
          id: "tmp", source: conn.source, target: conn.target, sourceHandle: conn.sourceHandle ?? null,
        }),
      )
    )
      return false;

    const id = genEdgeId(conn.source, conn.target, conn.sourceHandle ?? null, new Set(edges.map((e) => e.id)));
    const edge: EditorEdge = {
      id,
      source: conn.source,
      target: conn.target,
      sourceHandle: conn.sourceHandle ?? undefined,
      type: "wf",
    };
    set((s) => ({
      edges: [...s.edges, edge],
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      saveState: "dirty",
    }));
    return true;
  },

  addNode: (type, position) => {
    const nodes = get().nodes;
    const meta = NODE_TYPE_MAP[type];
    const id = genNodeId(type, new Set(nodes.map((n) => n.id)));
    const node: EditorNode = {
      id,
      type: "wf",
      position,
      data: { nodeType: type, title: meta?.label || type, data: meta ? meta.defaultData() : {} },
      dragHandle: ".wf-node-drag-handle",
    };
    set((s) => ({
      nodes: [...s.nodes, node],
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      selectedNodeId: id,
      drawerOpen: true,
      saveState: "dirty",
    }));
    return id;
  },

  updateNodeData: (id, data) =>
    set((s) => ({
      nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, data: { ...n.data.data, ...data } } } : n)),
      saveState: "dirty",
    })),

  renameNode: (id, title) =>
    set((s) => ({
      nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, title } } : n)),
      saveState: "dirty",
    })),

  duplicateNode: (id) => {
    const { nodes, edges } = get();
    const src = nodes.find((n) => n.id === id);
    if (!src) return;
    const newId = genNodeId(src.data.nodeType, new Set(nodes.map((n) => n.id)));
    const copy: EditorNode = {
      ...clone(src),
      id: newId,
      position: { x: src.position.x + 60, y: src.position.y + 60 },
      data: { ...clone(src.data), title: `${src.data.title} 副本` },
      selected: false,
    };
    const dupEdges = edges
      .filter((e) => e.source === id)
      .map((e) => ({
        ...e,
        id: genEdgeId(newId, e.target, e.sourceHandle ?? null, new Set(edges.map((x) => x.id))),
        source: newId,
      }));
    set((s) => ({
      nodes: [...s.nodes, copy],
      edges: [...s.edges, ...dupEdges],
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      selectedNodeId: newId,
      saveState: "dirty",
    }));
  },

  deleteNodes: (ids) => {
    const { nodes, edges } = get();
    if (!ids.length) return;
    // 不允许删除开始节点（工作流必须恰有一个）
    const deletable = ids.filter((id) => nodes.find((n) => n.id === id)?.data.nodeType !== "start");
    if (!deletable.length) return;
    const delSet = new Set(deletable);
    const kept = nodes.filter((n) => !delSet.has(n.id));
    const keptEdges = edges.filter((e) => !delSet.has(e.source) && !delSet.has(e.target));
    set((s) => ({
      nodes: kept,
      edges: keptEdges,
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(nodes), edges: clone(edges) }],
      future: [],
      selectedNodeId: s.selectedNodeId && delSet.has(s.selectedNodeId) ? null : s.selectedNodeId,
      drawerOpen: s.selectedNodeId && delSet.has(s.selectedNodeId) ? false : s.drawerOpen,
      saveState: "dirty",
    }));
  },

  copySelection: () => {
    const { nodes, selectedNodeId } = get();
    const node = nodes.find((n) => n.id === selectedNodeId);
    if (node) {
      (window as unknown as { __wfClipboard?: EditorNode }).__wfClipboard = clone(node);
    }
  },

  pasteClipboard: (offset = { x: 40, y: 40 }) => {
    const clipboard = (window as unknown as { __wfClipboard?: EditorNode }).__wfClipboard;
    if (!clipboard) return;
    const nodes = get().nodes;
    const newId = genNodeId(clipboard.data.nodeType, new Set(nodes.map((n) => n.id)));
    const node: EditorNode = {
      ...clone(clipboard),
      id: newId,
      position: { x: clipboard.position.x + offset.x, y: clipboard.position.y + offset.y },
      data: { ...clone(clipboard.data), title: `${clipboard.data.title} 副本` },
    };
    set((s) => ({
      nodes: [...s.nodes, node],
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      selectedNodeId: newId,
      drawerOpen: true,
      saveState: "dirty",
    }));
  },

  replaceGraph: (graph) =>
    set((s) => ({
      ...nodesFromGraph({ ...(s as unknown as WorkflowDetail), graph_dsl: graph }),
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      selectedNodeId: null,
      drawerOpen: false,
      nodeStates: {},
      runStatus: "idle",
      saveState: "dirty",
    })),

  commit: () =>
    set((s) => ({
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      saveState: "dirty",
    })),

  undo: () => {
    const { past, nodes, edges, future } = get();
    if (!past.length) return;
    const prev = past[past.length - 1];
    set({
      nodes: prev.nodes,
      edges: prev.edges,
      past: past.slice(0, -1),
      future: [...future.slice(-MAX_HISTORY), { nodes: clone(nodes), edges: clone(edges) }],
      saveState: "dirty",
    });
  },

  redo: () => {
    const { future, nodes, edges, past } = get();
    if (!future.length) return;
    const next = future[future.length - 1];
    set({
      nodes: next.nodes,
      edges: next.edges,
      future: future.slice(0, -1),
      past: [...past.slice(-MAX_HISTORY), { nodes: clone(nodes), edges: clone(edges) }],
      saveState: "dirty",
    });
  },

  select: (nodeId, openDrawer = true) => set({ selectedNodeId: nodeId, drawerOpen: openDrawer && nodeId !== null }),
  setDrawerOpen: (open) => set({ drawerOpen: open }),
  setDebugOpen: (open) => set({ debugOpen: open }),
  setHistoryOpen: (open) => set({ historyOpen: open }),

  startRun: () =>
    set({
      runStatus: "running",
      runInfo: {},
      liveLogs: [],
      selectedLogNodeId: null,
      answerText: "",
      nodeStates: Object.fromEntries(get().nodes.map((n) => [n.id, { status: "pending" as const }])),
    }),

  setNodeState: (nodeId, patch) =>
    set((s) => ({
      nodeStates: { ...s.nodeStates, [nodeId]: { ...(s.nodeStates[nodeId] || { status: "pending" }), ...patch } },
    })),

  finishRun: (info) => set({ runStatus: "done", runInfo: info }),

  resetRun: () => set({ runStatus: "idle", runInfo: {}, nodeStates: {}, liveLogs: [], answerText: "" }),

  appendLiveLogs: (entries) =>
    set((s) => ({ liveLogs: [...s.liveLogs, ...entries].slice(-1000) })),

  setSelectedLogNode: (nodeId) => set({ selectedLogNodeId: nodeId }),

  appendAnswer: (chunk) => set((s) => ({ answerText: s.answerText + chunk })),

  toGraph: () => {
    const { nodes, edges } = get();
    return toGraphPure(nodes, edges);
  },
}));

/** nodes/edges -> DSL（可选注入一条待预检的边） */
function toGraphPure(
  nodes: EditorNode[],
  edges: EditorEdge[],
  extraEdge?: { id: string; source: string; target: string; sourceHandle: string | null },
): GraphDSL {
  const allEdges = extraEdge ? [...edges, extraEdge as EditorEdge] : edges;
  const graph: GraphDSL = {
    version: "1.0",
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.data.nodeType,
      title: n.data.title,
      position: { x: n.position.x, y: n.position.y },
      data: n.data.data,
    })),
    edges: allEdges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
    })),
    features: {},
  };
  return graph;
}
