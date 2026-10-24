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
  CopilotGraphEdge,
  CopilotGraphNode,
  CopilotStatus,
  GlobalVariableDecl,
  GraphDSL,
  RunNodeState,
  WorkflowDetail,
  WorkflowNodeType,
} from "@/types/workflow";
import { detectCycle, edgeToKey, genEdgeId, genNodeId } from "@/components/workflow/dsl";
import { NODE_TYPE_MAP } from "@/components/workflow/constants";

/**
 * 运行调试面板当前显示哪个 Tab。
 *
 * 放在 store 而不是 DebugPanel 内部：顶栏的「运行记录」按钮要能**直接把它打开到
 * 「运行历史」**，组件内部 state 没法从外面设置。
 */
export type DebugPanelView = "timeline" | "logs" | "history";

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

interface CopilotBase extends Snapshot {
  features: Record<string, unknown>;
  wfName: string;
  wfDescription: string;
  wfIcon: string;
}

/**
 * 连线结果。失败时带一句面向用户的原因 —— 画布会把它直接弹出来。
 *
 * 之前只返回 boolean，被拒的连线表现为「拖过去松手，什么也没发生」：用户不知道
 * 是没对准端点、还是这条线不允许连，只能反复试。画布上的每条拒绝规则都对应一条
 * 后端 DSL 校验（成环、分支端点、重复连线），把原因说清楚才算闭环。
 */
export type ConnectResult = { ok: true } | { ok: false; reason: string };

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
  /**
   * 草稿修订号（来自服务端）。保存时回传，后端发现对不上就 409 —— 用来拦住
   * 「另一个标签页拿着过期快照整份覆盖别人改动」。
   */
  revision: number;
  isPublished: boolean;

  // 画布
  nodes: EditorNode[];
  edges: EditorEdge[];
  /**
   * 图级配置（DSL 的 features 段）。当前承载 `features.global_variables` ——
   * 变量赋值节点的目标全局变量在这里声明，引擎启动时会把它灌进 `_global` 命名空间。
   *
   * 必须随编辑器状态一起保存。早先 `toGraph()` 里写死 `features: {}`，于是只要在
   * 编辑器里点过一次保存，导入或存量 DSL 中声明的全局变量就被清空，变量赋值节点
   * 从此永远报「目标变量未在图的全局变量中声明」—— 这是静默数据丢失，不是显示问题。
   */
  features: Record<string, unknown>;
  past: Snapshot[];
  future: Snapshot[];

  // UI
  selectedNodeId: string | null;
  drawerOpen: boolean;
  debugOpen: boolean;
  /** 运行调试面板的当前 Tab（时间轴 / 实时日志 / 运行历史） */
  debugView: DebugPanelView;
  historyOpen: boolean;
  /** 全局变量编辑对话框 */
  globalVarsOpen: boolean;
  saveState: SaveState;
  saveError: string | null;
  /**
   * 「立刻落库」请求的时间戳（0 = 没有请求）。编辑器监听它，变化就立即保存一次。
   *
   * 为什么需要：自动保存有 800ms 防抖，而弹窗里点「保存」是用户的明确意图 ——
   * 那段时间内重开弹窗/关页面，改动还没落库，看起来就像「删掉了其实没删」。
   */
  saveRequestedAt: number;

  // 运行态
  runStatus: RunStatus;
  runInfo: RunInfo;
  nodeStates: Record<string, RunNodeState>;
  /** 实时日志控制台（node.log 事件缓冲后批量写入，避免高频 setState） */
  liveLogs: { node_id: string; node_title: string; ts: number; level: string; message: string }[];
  selectedLogNodeId: string | null;
  /** 直接回复节点流式拼装的回答文本（answer 事件） */
  answerText: string;

  // AI 编排（自然语言生成草稿）
  copilotSessionId: number | null;
  copilotActive: boolean;
  copilotStatus: CopilotStatus;
  copilotMessage: string;
  copilotEvents: string[];
  copilotError: string | null;
  copilotBase: CopilotBase | null;

  // ---- actions ----
  init: (wf: WorkflowDetail) => void;
  setMeta: (patch: { name?: string; description?: string; icon?: string; version?: number; isPublished?: boolean }) => void;
  /** 同步服务端的草稿修订号（保存成功 / 重新拉详情后调用） */
  setRevision: (revision: number) => void;
  /** 要求「立刻落库一次」，不要等自动保存的防抖（全局变量弹窗点保存时用） */
  requestSave: () => void;
  setSaveState: (s: SaveState, error?: string | null) => void;

  onNodesChange: (changes: NodeChange<EditorNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<EditorEdge>[]) => void;
  connect: (conn: Connection) => ConnectResult;
  addNode: (type: WorkflowNodeType, position: { x: number; y: number }) => string;
  updateNodeData: (id: string, data: Record<string, unknown>) => void;
  renameNode: (id: string, title: string) => void;
  /** 返回 null 表示成功；返回字符串表示被拒绝的原因 */
  duplicateNode: (id: string) => string | null;
  deleteNodes: (ids: string[]) => void;
  /** 删除当前选中的节点与连线（Backspace / Delete 共用同一条路径） */
  deleteSelection: () => void;
  copyNode: () => void;
  /** 返回 null 表示粘贴成功；返回字符串表示被拒绝的原因（界面据此提示用户） */
  pasteClipboard: (offset?: { x: number; y: number }) => string | null;
  replaceGraph: (graph: GraphDSL) => void;

  commit: () => void;
  undo: () => void;
  redo: () => void;

  select: (nodeId: string | null, openDrawer?: boolean) => void;
  setDrawerOpen: (open: boolean) => void;
  setDebugOpen: (open: boolean) => void;
  setDebugView: (view: DebugPanelView) => void;
  setHistoryOpen: (open: boolean) => void;
  setGlobalVarsOpen: (open: boolean) => void;
  /** 覆写 features.global_variables（变量赋值节点的目标必须在这里声明） */
  setGlobalVariables: (vars: GlobalVariableDecl[]) => void;

  startRun: () => void;
  setNodeState: (nodeId: string, patch: Partial<RunNodeState>) => void;
  finishRun: (info: RunInfo) => void;
  resetRun: () => void;
  appendLiveLogs: (entries: { node_id: string; node_title: string; ts: number; level: string; message: string }[]) => void;
  setSelectedLogNode: (nodeId: string | null) => void;
  appendAnswer: (chunk: string) => void;

  beginCopilot: (sessionId: number) => void;
  setCopilotState: (status: CopilotStatus, message?: string) => void;
  pushCopilotEvent: (message: string) => void;
  applyCopilotMeta: (meta: { name?: string; description?: string; icon?: string }) => void;
  applyCopilotNode: (node: CopilotGraphNode) => void;
  applyCopilotEdge: (edge: CopilotGraphEdge) => void;
  applyCopilotOp: (op: Record<string, unknown>) => void;
  previewCopilot: (graph: GraphDSL, summary?: string) => void;
  commitCopilot: (revision: number) => void;
  finishCopilot: (graph: GraphDSL, revision: number) => void;
  pauseCopilot: (message: string) => void;
  failCopilot: (message: string, status?: "error" | "cancelled") => void;
  resetCopilot: () => void;

  toGraph: () => GraphDSL;
}

const MAX_HISTORY = 100;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** 开始节点（工作流必须恰好有 1 个） */
const isStart = (n: EditorNode) => n.data.nodeType === "start";

/**
 * 这个节点现在能不能删。
 *
 * 开始节点受保护的前提是「工作流必须恰好有 1 个开始节点」—— 所以**只有它是唯一一个**
 * 时才不能删。一旦出现第 2 个（例如误粘贴了一个），多出来的那个不但可以删，而且**必须删**：
 * 否则保存会被后端一直拒绝（「工作流必须恰好有 1 个开始节点，当前 2 个」），
 * 而用户又发现「开始节点删不掉」，直接卡死在这个非法状态里。
 */
function canDelete(node: EditorNode, nodes: EditorNode[]): boolean {
  if (!isStart(node)) return true;
  return nodes.filter(isStart).length > 1;
}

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

/**
 * 清掉「分支已经不存在」的连线。
 *
 * if_else / question_classifier 的出边必须挂在 `case-<分支id>` 或 `else` 上
 * （后端 `dsl.py` 的 validate_graph 只认这些 handle）。用户在配置面板里删掉一个分支后，
 * 挂在它上面的边就成了孤儿：后端直接拒绝保存，而画布上那个 handle 已不再渲染，
 * 连线既点不中也删不掉 —— 表现为「怎么改都保存不了」，且自动保存会持续失败。
 *
 * 放在 store 里而不是删除按钮旁边：任何改动分支的路径（面板删除、撤销/重做、
 * 导入、回滚）都会经过 updateNodeData，收口在这里才不会漏。
 *
 * 只在**确实有分支节点**时才做过滤；没有孤儿时返回原数组引用，避免无谓重渲染。
 */
function pruneOrphanBranchEdges(edges: EditorEdge[], nodes: EditorNode[]): EditorEdge[] {
  const branchHandles = new Map<string, Set<string>>();
  for (const node of nodes) {
    const nodeType = node.data?.nodeType;
    if (nodeType !== "if_else" && nodeType !== "question_classifier") continue;
    const payload = (node.data?.data ?? {}) as Record<string, unknown>;
    const raw = payload[nodeType === "if_else" ? "cases" : "classes"];
    const handles = new Set<string>(["else"]);
    if (Array.isArray(raw)) {
      for (const item of raw) {
        const branchId = (item as { id?: unknown } | null)?.id;
        if (branchId != null) handles.add(`case-${String(branchId)}`);
      }
    }
    branchHandles.set(node.id, handles);
  }
  if (branchHandles.size === 0) return edges;

  const kept = edges.filter((edge) => {
    const handles = branchHandles.get(edge.source);
    // 源节点不是分支节点 → 不动它
    if (!handles) return true;
    // 没有 sourceHandle 说明不是分支出边（分支节点理论上不该有），保守放过
    if (edge.sourceHandle == null) return true;
    return handles.has(edge.sourceHandle);
  });
  return kept.length === edges.length ? edges : kept;
}

export const useWorkflowStore = create<WorkflowEditorState>((set, get) => ({
  workflowId: null,
  wfName: "",
  wfDescription: "",
  wfIcon: "",
  version: 0,
  revision: 0,
  isPublished: false,
  nodes: [],
  edges: [],
  features: {},
  past: [],
  future: [],
  selectedNodeId: null,
  drawerOpen: false,
  debugOpen: false,
  debugView: "timeline",
  historyOpen: false,
  globalVarsOpen: false,
  saveState: "saved",
  saveError: null,
  saveRequestedAt: 0,
  runStatus: "idle",
  runInfo: {},
  nodeStates: {},
  liveLogs: [],
  selectedLogNodeId: null,
  answerText: "",
  copilotSessionId: null,
  copilotActive: false,
  copilotStatus: "idle",
  copilotMessage: "",
  copilotEvents: [],
  copilotError: null,
  copilotBase: null,

  init: (wf) =>
    set({
      workflowId: wf.id,
      wfName: wf.name,
      wfDescription: wf.description,
      wfIcon: wf.icon,
      version: wf.version,
      revision: wf.revision ?? 0,
      isPublished: wf.is_published,
      ...nodesFromGraph(wf),
      // features 不参与画布渲染，但必须留着：保存时原样写回（见 toGraph）
      features: (wf.graph_dsl?.features ?? {}) as Record<string, unknown>,
      past: [],
      future: [],
      selectedNodeId: null,
      drawerOpen: false,
      debugOpen: false,
      debugView: "timeline",
      historyOpen: false,
      globalVarsOpen: false,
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
  setRevision: (revision) => set({ revision }),
  requestSave: () => set({ saveRequestedAt: Date.now() }),

  onNodesChange: (changes) => set((s) => ({ nodes: applyNodeChanges(changes, s.nodes) })),
  onEdgesChange: (changes) => set((s) => ({ edges: applyEdgeChanges(changes, s.edges) })),

  connect: (conn) => {
    const { nodes, edges } = get();
    const source = nodes.find((n) => n.id === conn.source);
    const target = nodes.find((n) => n.id === conn.target);
    if (!source || !target) return { ok: false, reason: "连线两端必须都是画布上的节点" };
    if (source.data.nodeType === "end") return { ok: false, reason: "结束节点不能作为连线起点" };
    if (target.data.nodeType === "start") return { ok: false, reason: "开始节点不能作为连线终点" };
    if (conn.source === conn.target) return { ok: false, reason: "不能把节点连到它自己" };
    // 分支连线口径必须与后端 validate_graph 一致：
    // - if_else / question_classifier 的出边必须带 case-xxx / else，否则后端报
    //   「连线分支 None 不存在」；
    // - 其余节点的出边必须不带 handle。
    // 这里挡在前面，用户拖不出来不合法的边，而不是等保存时才收到 DSL 报错。
    const isBranch = source.data.nodeType === "if_else" || source.data.nodeType === "question_classifier";
    const handle = conn.sourceHandle ?? null;
    if (isBranch && !handle) {
      return { ok: false, reason: "条件分支 / 问题分类节点请从具体的分支端点（case-xxx 或 else）拉线" };
    }
    if (!isBranch && handle) {
      return { ok: false, reason: "该节点只有右侧主端点可以拉线" };
    }
    const key = edgeToKey({ source: conn.source, target: conn.target, sourceHandle: handle });
    if (edges.some((e) => edgeToKey(e) === key)) {
      return { ok: false, reason: "这两个端点之间已经有一条连线了" };
    }
    if (
      detectCycle(
        toGraphPure(nodes, edges, {
          id: "tmp", source: conn.source, target: conn.target, sourceHandle: handle,
        }),
      )
    ) {
      return { ok: false, reason: "这条连线会形成循环依赖，工作流不允许成环" };
    }

    const id = genEdgeId(conn.source, conn.target, handle, new Set(edges.map((e) => e.id)));
    const edge: EditorEdge = {
      id,
      source: conn.source,
      target: conn.target,
      sourceHandle: handle ?? undefined,
      type: "wf",
    };
    set((s) => ({
      edges: [...s.edges, edge],
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      saveState: "dirty",
    }));
    return { ok: true };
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
    set((s) => {
      const nodes = s.nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, data: { ...n.data.data, ...data } } } : n,
      );
      return {
        nodes,
        // 分支被删掉时，挂在它 handle 上的连线必须一起清掉。
        // 残留边的 sourceHandle 指向一个已不存在的分支 → 后端 validate_graph 直接拒绝
        // 保存（「连线分支 'case-xxx' 不存在」），而画布上那个 handle 已经不再渲染，
        // 连线既选不中也删不掉 —— 用户会卡在「怎么改都保存不了」，且自动保存会一直失败。
        edges: pruneOrphanBranchEdges(s.edges, nodes),
        saveState: "dirty",
      };
    }),

  renameNode: (id, title) =>
    set((s) => ({
      nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, title } } : n)),
      saveState: "dirty",
    })),

  duplicateNode: (id) => {
    const { nodes, edges } = get();
    const src = nodes.find((n) => n.id === id);
    if (!src) return null;
    // 同 pasteClipboard：开始节点只能有一个，复制出第二个会让图直接不合法
    if (isStart(src) && nodes.some(isStart)) {
      return "开始节点只能有一个，无法再复制一个";
    }
    const newId = genNodeId(src.data.nodeType, new Set(nodes.map((n) => n.id)));
    const copy: EditorNode = {
      // 与 pasteClipboard 同口径：只挑配置字段重建，不要 `...clone(src)` 整个展开 ——
      // src 上带着 ReactFlow 的运行时字段（measured / width / height / dragging），
      // 展开进来会把上一轮的测量值一起带进副本，交给 ReactFlow 重新测更稳。
      id: newId,
      type: src.type,
      dragHandle: src.dragHandle,
      position: { x: src.position.x + 60, y: src.position.y + 60 },
      data: { ...clone(src.data), title: `${src.data.title} 副本` },
      // 不预先选中，原因同 pasteClipboard：已选中的节点按下鼠标时 ReactFlow
      // 不会重置选中集，拖拽会连带旧选中集一起动。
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
      nodes: [
        // 与 pasteClipboard 同口径：清掉原有选中态。
        // 否则原节点还高亮着、副本却没选中，用户会误以为高亮的那个是副本；
        // 而且残留的选中集会被 ReactFlow 的拖拽规则（所有 selected 为真的节点）带走。
        ...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
        copy,
      ],
      edges: [...s.edges, ...dupEdges],
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      selectedNodeId: newId,
      saveState: "dirty",
    }));
    return null;
  },

  deleteNodes: (ids) => {
    const { nodes, edges } = get();
    if (!ids.length) return;
    // 开始节点只在「它是唯一一个」时受保护，见 canDelete 的说明
    const deletable = ids.filter((id) => {
      const node = nodes.find((n) => n.id === id);
      return node ? canDelete(node, nodes) : false;
    });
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

  /**
   * 删除当前选中的节点与连线。
   *
   * 与 deleteNodes 的区别是**把选中的连线也一起删掉**。此前 Backspace 由 ReactFlow
   * 的 deleteKeyCode 处理、Delete 由画布上的自定义分支处理，而那个分支只看
   * `nodes.filter(selected)` —— 选中一条连线按 Delete 完全没有反应，用户会以为
   * 「连线删不掉」，只能改用 Backspace。
   *
   * 两条键现在都走这里，顺带解决另一个问题：ReactFlow 自带的删除走
   * onNodesChange/onEdgesChange，不压历史栈，删完撤销不回来；这里一次删除只压
   * 一条快照，撤销一次就回到删除前。
   */
  deleteSelection: () => {
    const { nodes, edges, selectedNodeId } = get();
    // 开始节点只在「它是唯一一个」时受保护，见 canDelete 的说明
    const delNodes = new Set(nodes.filter((n) => n.selected && canDelete(n, nodes)).map((n) => n.id));
    const delEdges = new Set(edges.filter((e) => e.selected).map((e) => e.id));
    // 兜底：没有任何节点/连线带选中标记时，删「当前节点」。
    // 粘贴后我们刻意不预选副本（见 pasteClipboard 的说明），此时 selected 全是 false，
    // 但用户按 Delete 显然是想删掉刚粘出来的那个 —— 否则只会觉得「Delete 键坏了」。
    if (!delNodes.size && !delEdges.size && selectedNodeId) {
      const current = nodes.find((n) => n.id === selectedNodeId);
      if (current && canDelete(current, nodes)) delNodes.add(current.id);
    }
    if (!delNodes.size && !delEdges.size) return;

    const keptNodes = nodes.filter((n) => !delNodes.has(n.id));
    // 连线的删除有两个来源：用户直接选中了它，或它挂在了被删掉的节点上。
    // 后者必须一并清掉，否则留下悬空边，保存/发布时后端 DSL 校验会直接报错。
    const keptEdges = edges.filter(
      (e) => !delEdges.has(e.id) && !delNodes.has(e.source) && !delNodes.has(e.target),
    );

    set((s) => ({
      nodes: keptNodes,
      edges: keptEdges,
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(nodes), edges: clone(edges) }],
      future: [],
      selectedNodeId: s.selectedNodeId && delNodes.has(s.selectedNodeId) ? null : s.selectedNodeId,
      drawerOpen: s.selectedNodeId && delNodes.has(s.selectedNodeId) ? false : s.drawerOpen,
      saveState: "dirty",
    }));
  },

  copyNode: () => {
    const { nodes, selectedNodeId } = get();
    const node = nodes.find((n) => n.id === selectedNodeId);
    if (node) {
      (window as unknown as { __wfClipboard?: EditorNode }).__wfClipboard = clone(node);
    }
  },

  pasteClipboard: (offset = { x: 40, y: 40 }) => {
    const clipboard = (window as unknown as { __wfClipboard?: EditorNode }).__wfClipboard;
    if (!clipboard) return null;
    const nodes = get().nodes;
    // 开始节点只能有一个：再粘一个会让整张图直接不合法（保存被后端拒绝），
    // 而这个非法状态用户很难自己收拾，所以在源头拦住并给出原因。
    if (isStart(clipboard) && nodes.some(isStart)) {
      return "开始节点只能有一个，无法再粘贴一个";
    }
    const newId = genNodeId(clipboard.data.nodeType, new Set(nodes.map((n) => n.id)));
    // 只挑「配置」字段重建节点，不要 `...clone(clipboard)` 整个展开。
    // clipboard 是原节点的深拷贝，里面带着 selected / dragging / measured / width /
    // height 这些运行时字段：
    // - selected: true 是原节点被选中时留下的，跟着复制进来会让原节点和副本**同时**
    //   处于选中态，ReactFlow 按多选拖拽处理 —— 拖副本会把原节点一起拖走；
    // - measured / width / height 是上一轮布局的测量值，交给 ReactFlow 重新测量更稳。
    const node: EditorNode = {
      id: newId,
      type: clipboard.type,
      dragHandle: clipboard.dragHandle,
      position: { x: clipboard.position.x + offset.x, y: clipboard.position.y + offset.y },
      data: { ...clone(clipboard.data), title: `${clipboard.data.title} 副本` },
      /**
       * 副本**不预先选中**，这是有意为之，不是漏写。
       *
       * ReactFlow 的 mousedown 处理（handleNodeClick）是这样的：
       *   if (!node.selected) addSelectedNodes([id]);      // 未选中 → 把选中集重置为它自己
       *   else if (multiSelectionActive) unselect...       // 已选中 → 什么都不做
       *
       * 也就是说：**节点已经是选中态时，按下鼠标不会重置选中集**，拖拽会按
       * getDragItems 里「所有 node.selected 为真」的规则把旧选中集一起拖走 ——
       * 这正是「拖副本却把原节点一起拖动」的成因，也是为什么用户发现
       * 「先点一下别的节点再拖就正常了」（那一次点击走了 addSelectedNodes 重置路径）。
       *
       * 让副本保持未选中，用户一按下鼠标就会走 addSelectedNodes([副本])，
       * 选中集被干净地重置为副本一个 —— 不依赖我们把 selected 改到 nodes 数组后
       * ReactFlow 内部 lookup 是否同步（那一步有引用相等的复用优化，不可靠）。
       */
      selected: false,
    };
    set((s) => ({
      nodes: [
        // 先清掉原有节点的选中态：新节点要是唯一被选中的那个
        ...s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
        node,
      ],
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      // 粘贴只选中新节点，不打开配置抽屉。
      // 粘贴往往是「连着摆好几个节点」的动作，每粘一个就弹一层带全屏遮罩的配置面板
      // 会打断连续操作 —— 与单击只选中同一口径（双击才开配置）。
      // 这里不写 drawerOpen，保持抽屉原有状态：本来是关的就还是关着，
      // 万一用户正开着配置面板按了 Ctrl+V，也不会被突然关掉。
      selectedNodeId: newId,
      saveState: "dirty",
    }));
    return null;
  },

  replaceGraph: (graph) =>
    set((s) => ({
      ...nodesFromGraph({ ...(s as unknown as WorkflowDetail), graph_dsl: graph }),
      // 导入 / 回滚 / 历史回放换的是整张图，features 一并跟着换
      features: (graph.features ?? {}) as Record<string, unknown>,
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
  setDebugView: (view) => set({ debugView: view }),
  setHistoryOpen: (open) => set({ historyOpen: open }),
  setGlobalVarsOpen: (open) => set({ globalVarsOpen: open }),

  setGlobalVariables: (vars) =>
    set((s) => ({
      features: { ...s.features, global_variables: vars },
      past: [...s.past.slice(-MAX_HISTORY + 1), { nodes: clone(s.nodes), edges: clone(s.edges) }],
      future: [],
      saveState: "dirty",
    })),

  beginCopilot: (sessionId) =>
    set((s) => ({
      copilotSessionId: sessionId,
      copilotActive: true,
      copilotStatus: "preparing",
      copilotMessage: "正在连接 AI 编排服务…",
      copilotEvents: [],
      copilotError: null,
      copilotBase: {
        nodes: clone(s.nodes),
        edges: clone(s.edges),
        features: clone(s.features),
        wfName: s.wfName,
        wfDescription: s.wfDescription,
        wfIcon: s.wfIcon,
      },
      selectedNodeId: null,
      drawerOpen: false,
      debugOpen: false,
      saveError: null,
    })),

  setCopilotState: (status, message = "") =>
    set((s) => ({
      copilotStatus: status,
      copilotMessage: message || s.copilotMessage,
    })),

  pushCopilotEvent: (message) =>
    set((s) => ({
      copilotEvents: [...s.copilotEvents.slice(-29), message],
    })),

  applyCopilotMeta: (meta) =>
    set((s) => ({
      wfName: meta.name ?? s.wfName,
      wfDescription: meta.description ?? s.wfDescription,
      wfIcon: meta.icon ?? s.wfIcon,
    })),

  applyCopilotNode: (node) =>
    set((s) => {
      const next: EditorNode = {
        id: node.id,
        type: "wf",
        position: {
          x: Number(node.position?.x ?? 0),
          y: Number(node.position?.y ?? 0),
        },
        data: {
          nodeType: node.type,
          title: node.title || node.type,
          data: (node.data || {}) as Record<string, unknown>,
        },
        dragHandle: ".wf-node-drag-handle",
      };
      const exists = s.nodes.some((item) => item.id === node.id);
      return {
        nodes: exists
          ? s.nodes.map((item) => (item.id === node.id ? next : item))
          : [...s.nodes, next],
        copilotStatus: "applying",
        copilotMessage: "正在把节点落到画布",
      };
    }),

  applyCopilotEdge: (edge) =>
    set((s) => {
      if (s.edges.some((item) => item.id === edge.id)) return s;
      return {
        edges: [
          ...s.edges,
          {
            id: edge.id,
            source: edge.source,
            target: edge.target,
            sourceHandle: edge.sourceHandle ?? undefined,
            type: "wf",
          },
        ],
        copilotStatus: "applying",
      };
    }),

  applyCopilotOp: (op) =>
    set((s) => {
      const kind = String(op.op || "");
      if (kind === "add_node" && op.node) {
        const node = op.node as CopilotGraphNode;
        const exists = s.nodes.some((item) => item.id === node.id);
        return {
          nodes: exists
            ? s.nodes.map((item) =>
                item.id === node.id
                  ? { ...item, position: node.position, data: { nodeType: node.type, title: node.title, data: node.data } }
                  : item,
              )
            : [
                ...s.nodes,
                {
                  id: node.id,
                  type: "wf",
                  position: node.position,
                  data: { nodeType: node.type, title: node.title, data: node.data },
                  dragHandle: ".wf-node-drag-handle",
                },
              ],
          copilotStatus: "applying",
        };
      }
      if (kind === "update_node" && op.node) {
        const node = op.node as CopilotGraphNode;
        return {
          nodes: s.nodes.map((item) =>
            item.id === node.id
              ? { ...item, position: node.position || item.position, data: { nodeType: node.type, title: node.title, data: node.data } }
              : item,
          ),
          copilotStatus: "applying",
        };
      }
      if (kind === "delete_node") {
        const nodeId = String(op.node_id || "");
        return {
          nodes: s.nodes.filter((item) => item.id !== nodeId),
          edges: s.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
          copilotStatus: "applying",
        };
      }
      if (kind === "remove_edge") {
        const edgeId = String(op.edge_id || "");
        return {
          edges: s.edges.filter((edge) => edge.id !== edgeId),
          copilotStatus: "applying",
        };
      }
      if (kind === "add_edge" && op.edge) {
        const edge = op.edge as CopilotGraphEdge;
        if (s.edges.some((item) => item.id === edge.id)) return s;
        return {
          edges: [
            ...s.edges,
            {
              id: edge.id,
              source: edge.source,
              target: edge.target,
              sourceHandle: edge.sourceHandle ?? undefined,
              type: "wf",
            },
          ],
          copilotStatus: "applying",
        };
      }
      if (kind === "set_meta" && op.patch && typeof op.patch === "object") {
        const patch = op.patch as Record<string, unknown>;
        return {
          wfName: patch.name != null ? String(patch.name) : s.wfName,
          wfDescription: patch.description != null ? String(patch.description) : s.wfDescription,
          wfIcon: patch.icon != null ? String(patch.icon) : s.wfIcon,
          copilotStatus: "applying",
        };
      }
      if (kind === "set_features" && op.features && typeof op.features === "object") {
        return {
          features: op.features as Record<string, unknown>,
          copilotStatus: "applying",
        };
      }
      return s;
    }),

  previewCopilot: (graph, summary = "") =>
    set((s) => {
      const view = nodesFromGraph({
        ...(s as unknown as WorkflowDetail),
        graph_dsl: graph,
      });
      return {
        nodes: view.nodes,
        edges: view.edges,
        features: (graph.features ?? {}) as Record<string, unknown>,
        copilotActive: true,
        copilotStatus: "preview",
        copilotMessage: summary || "修改已生成，确认后应用",
        copilotError: null,
        selectedNodeId: null,
        drawerOpen: false,
        saveState: "saved",
      };
    }),

  commitCopilot: (revision) =>
    set((s) => {
      const base = s.copilotBase;
      return {
        copilotActive: false,
        copilotStatus: "done",
        copilotMessage: "修改已应用，草稿已保存",
        copilotBase: null,
        revision,
        saveState: "saved",
        saveError: null,
        past: base
          ? [...s.past.slice(-(MAX_HISTORY - 1)), { nodes: base.nodes, edges: base.edges }]
          : s.past,
        future: [],
      };
    }),

  finishCopilot: (graph, revision) =>
    set((s) => {
      const view = nodesFromGraph({
        ...(s as unknown as WorkflowDetail),
        graph_dsl: graph,
      });
      const base = s.copilotBase;
      return {
        nodes: view.nodes,
        edges: view.edges,
        features: (graph.features ?? {}) as Record<string, unknown>,
        revision,
        copilotActive: false,
        copilotStatus: "done",
        copilotMessage: `已生成 ${view.nodes.length} 个节点、${view.edges.length} 条连线，草稿已保存`,
        copilotError: null,
        copilotBase: null,
        selectedNodeId: null,
        drawerOpen: false,
        saveState: "saved",
        saveError: null,
        // 整个 AI 生成只占一个撤销点：一次撤销回到生成前
        past: base
          ? [
              ...s.past.slice(-(MAX_HISTORY - 1)),
              { nodes: base.nodes, edges: base.edges },
            ]
          : s.past,
        future: [],
      };
    }),

  pauseCopilot: (message) =>
    set((s) => {
      const base = s.copilotBase;
      return {
        nodes: base ? base.nodes : s.nodes,
        edges: base ? base.edges : s.edges,
        features: base ? base.features : s.features,
        wfName: base ? base.wfName : s.wfName,
        wfDescription: base ? base.wfDescription : s.wfDescription,
        wfIcon: base ? base.wfIcon : s.wfIcon,
        copilotActive: false,
        copilotStatus: "done",
        copilotMessage: message,
        copilotError: null,
        copilotBase: null,
        saveState: "saved",
        saveError: null,
        selectedNodeId: null,
        drawerOpen: false,
      };
    }),

  failCopilot: (message, status = "error") =>
    set((s) => {
      const base = s.copilotBase;
      // `copilotMessage` 是状态行文本、`copilotError` 是详情文本，两个字段过去
      // 写的是同一句话，面板上下各渲染一次就成了重复。这里把职责分开：
      // - 主动取消：不算错误，完整文案留给状态行，`copilotError` 置空；
      // - 真正失败：详情只进 `copilotError`（面板里唯一一处完整展示），
      //   状态行只留一句短语，避免同一句话出现两次。
      const cancelled = status === "cancelled";
      return {
        nodes: base ? base.nodes : s.nodes,
        edges: base ? base.edges : s.edges,
        features: base ? base.features : s.features,
        wfName: base ? base.wfName : s.wfName,
        wfDescription: base ? base.wfDescription : s.wfDescription,
        wfIcon: base ? base.wfIcon : s.wfIcon,
        copilotActive: false,
        copilotStatus: status,
        copilotMessage: cancelled ? message : "生成失败",
        copilotError: cancelled ? null : message,
        copilotBase: null,
        saveState: "saved",
        saveError: null,
        selectedNodeId: null,
        drawerOpen: false,
      };
    }),

  resetCopilot: () =>
    set({
      copilotSessionId: null,
      copilotActive: false,
      copilotStatus: "idle",
      copilotMessage: "",
      copilotEvents: [],
      copilotError: null,
      copilotBase: null,
    }),

  startRun: () =>
    set({      runStatus: "running",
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
    const { nodes, edges, features } = get();
    return toGraphPure(nodes, edges, undefined, features);
  },
}));

/** nodes/edges -> DSL（可选注入一条待预检的边；features 原样带上，不丢图级配置） */
function toGraphPure(
  nodes: EditorNode[],
  edges: EditorEdge[],
  extraEdge?: { id: string; source: string; target: string; sourceHandle: string | null },
  features: Record<string, unknown> = {},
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
    features,
  };
  return graph;
}

/** 全局变量声明支持的类型（与后端 ai_model/assigner 的宽松转换口径一致） */
const GLOBAL_VAR_TYPES: GlobalVariableDecl["type"][] = ["string", "number", "boolean", "object", "array"];

/**
 * 全局变量在运行期变量池里的命名空间。
 *
 * 它**不是画布上的节点**，而是引擎启动时按 `features.global_variables` 灌进变量池的
 * 一个虚拟节点 ID（后端 `RESERVED_NODE_IDS` 里也钉了 `_global`，禁止真有节点叫这名）。
 * 引用写法：`{{#_global.变量名#}}`。
 *
 * ⚠️ 必须与后端 `app/core/workflow_engine/executors/assigner.py` 的 `GLOBAL_NS` 一致，
 * 改一边就得改另一边 —— 变量选择器靠这个常量拼插入的引用文本。
 */
export const GLOBAL_VAR_NAMESPACE = "_global";

/**
 * 从 features 里取出全局变量声明。
 *
 * 存量 / 手工编辑过的 DSL 里这一段的形状不一定规整，读路径只做「认不出来的当没有」，
 * 不抛异常——否则一个手滑的 YAML 会让整个编辑器打不开。
 */
export function globalVariablesOf(
  features: Record<string, unknown> | undefined,
): GlobalVariableDecl[] {
  const raw = features?.global_variables;
  if (!Array.isArray(raw)) return [];
  const out: GlobalVariableDecl[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    if (!name) continue;
    const rawType = typeof rec.type === "string" ? (rec.type as GlobalVariableDecl["type"]) : "string";
    out.push({
      name,
      type: GLOBAL_VAR_TYPES.includes(rawType) ? rawType : "string",
      value: rec.value,
      description: typeof rec.description === "string" ? rec.description : undefined,
    });
  }
  return out;
}
