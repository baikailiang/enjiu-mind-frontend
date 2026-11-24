"use client";

/**
 * 工作流编辑器主组件：全屏工作台（顶栏 + 画布 + 配置抽屉 + 调试面板）。
 * 职责：自动保存、整图试运行（SSE）、发布、导入导出、版本回滚。
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  ArrowLeft,
  Braces,
  ChevronDown,
  Crosshair,
  Download,
  FileText,
  History,
  Image as ImageIcon,
  Lightbulb,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Upload,
  X,
} from "lucide-react";

import { useWorkflowStore } from "@/components/workflow/store";
import { aggregatorFeederWarnings, parseDslText, validateGraph } from "@/components/workflow/dsl";
import { describeWorkflowError } from "@/components/workflow/error-message";
import ConfigDrawer from "@/components/workflow/ConfigDrawer";
import DebugPanel from "@/components/workflow/DebugPanel";
import GlobalVariablesDialog from "@/components/workflow/GlobalVariablesDialog";
import WorkflowCanvas from "@/components/workflow/WorkflowCanvas";
import { streamSSE } from "@/components/workflow/sse";
import { Label, TextArea } from "@/components/workflow/controls";
import VersionHistoryDialog from "@/components/workflow/VersionHistoryDialog";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import {
  ApiError,
  applyCopilotSession,
  copilotStreamUrl,
  createCopilotSession,
  exportWorkflowDSLText,
  getCopilotSession,
  postCopilotMessage,
  publishWorkflow,
  rejectCopilotSession,
  rollbackWorkflow,
  undoCopilotTurn,
  updateWorkflow,
  uploadWorkflowInput,
  workflowRunStreamUrl,
} from "@/lib/api";
import type {
  CopilotGraphEdge,
  CopilotGraphNode,
  CopilotMessage,
  CopilotSession,
  GraphDSL,
} from "@/types/workflow";

const SAVE_DEBOUNCE_MS = 1200;

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/**
 * 文档签名：只包含**会进 DSL 的东西**。
 *
 * 自动保存不能按 `nodes` / `edges` 的数组引用来判断「有没有改动」——
 * 这两个数组会因为与文档无关的原因而换新：ReactFlow 挂载时派发节点测量
 * （dimensions）变更就会换新 `nodes`。按引用判断的后果是「打开一张工作流
 * 立刻标脏并往后端写一次」，既污染 updated_at，也可能覆盖别人的并发编辑。
 *
 * 位置与 data 都进签名（它们确实会写进 DSL），但**不含 selected / dragging /
 * measured / 运行态**这些纯界面字段。
 */
function documentSignature(st: {
  nodes: { id: string; position: { x: number; y: number }; data: unknown }[];
  edges: { id: string; source: string; target: string; sourceHandle?: string | null }[];
  wfName: string;
  wfDescription: string;
  wfIcon: string;
  /** 图级配置（`features.global_variables`）。**必须进签名** —— 见下面的说明 */
  features: Record<string, unknown>;
}): string {
  return JSON.stringify({
    n: st.nodes.map((n) => [n.id, n.position.x, n.position.y, n.data]),
    e: st.edges.map((e) => [e.id, e.source, e.target, e.sourceHandle ?? null]),
    m: [st.wfName, st.wfDescription, st.wfIcon],
    f: st.features,
  });
}

export default function WorkflowEditor({
  initialWorkflow,
  copilotSession,
}: {
  initialWorkflow: import("@/types/workflow").WorkflowDetail;
  copilotSession?: CopilotSession | null;
}) {
  const init = useWorkflowStore((s) => s.init);
  const wfName = useWorkflowStore((s) => s.wfName);
  const version = useWorkflowStore((s) => s.version);
  const isPublished = useWorkflowStore((s) => s.isPublished);
  const saveState = useWorkflowStore((s) => s.saveState);
  // 订阅而不是 getState()：原先顶栏用 useWorkflowStore.getState().saveError 读值，
  // 不订阅就不会因它变化而重渲染（只是恰好被 saveState 的变化顺带刷新，很脆）。
  const saveError = useWorkflowStore((s) => s.saveError);
  const setMeta = useWorkflowStore((s) => s.setMeta);
  const runStatus = useWorkflowStore((s) => s.runStatus);
  const startRun = useWorkflowStore((s) => s.startRun);
  const setNodeState = useWorkflowStore((s) => s.setNodeState);
  const finishRun = useWorkflowStore((s) => s.finishRun);
  const appendLiveLogs = useWorkflowStore((s) => s.appendLiveLogs);
  const appendAnswer = useWorkflowStore((s) => s.appendAnswer);
  const setDebugOpen = useWorkflowStore((s) => s.setDebugOpen);
  const setDebugView = useWorkflowStore((s) => s.setDebugView);
  const debugOpen = useWorkflowStore((s) => s.debugOpen);
  const setHistoryOpen = useWorkflowStore((s) => s.setHistoryOpen);
  const setGlobalVarsOpen = useWorkflowStore((s) => s.setGlobalVarsOpen);
  // 并发冲突：这份草稿在别处被改过（后端 409）。拦住自动保存，等用户刷新或明确覆盖
  const [conflict, setConflict] = useState(false);
  // 保存失败时用「定位到该节点」把出问题的节点选中并打开配置面板
  const select = useWorkflowStore((s) => s.select);

  const [menuOpen, setMenuOpen] = useState(false);
  // 发布是高影响操作，只有组织管理员/平台超管可以执行；后端同样会 403。
  const [canPublish, setCanPublish] = useState(() => {
    const ctx = cachedOrgContext();
    return Boolean(ctx && (ctx.tenant_role === "owner" || ctx.tenant_role === "admin"));
  });
  const [publishing, setPublishing] = useState(false);
  const publishingRef = useRef(false);

  // 发布后应用由后端自动上线；编辑器里不再维护应用摘要
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((ctx) => {
      if (!alive) return;
      setCanPublish(Boolean(ctx && (ctx.tenant_role === "owner" || ctx.tenant_role === "admin")));
    });
    return () => {
      alive = false;
    };
  }, []);
  /**
   * DSL 下拉菜单的视口坐标。
   *
   * 菜单**不能**用 `absolute`：顶栏带 `overflow-x-auto`，而 CSS 规定横竖两个方向只要
   * 有一个不是 `visible`，另一个的 `visible` 会被强制算成 `auto` —— 顶栏因此变成裁剪
   * 容器，把挂在按钮下方（top ≈ 按钮底 + 6px）的菜单整个裁掉，看起来像「点了没反应」。
   * 所以改成 `fixed` + 点开时按按钮的 `getBoundingClientRect()` 现算坐标。
   */
  const [menuPos, setMenuPos] = useState<{ right: number; top: number } | null>(null);
  const dslBtnRef = useRef<HTMLButtonElement>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "err" | "warn"; text: string; title?: string } | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);  /**
   * 上一次「已保存/已加载」的基线：{ 属于哪份工作流, 文档签名 }。
   * 自动保存只在这之后签名真的变了才触发。见下面 effect 的说明。
   */
  const savedRef = useRef<{ id: number | null; sig: string } | null>(null);
  const copilotStartedRef = useRef(false);
  const copilotAbortRef = useRef<AbortController | null>(null);
  const skipNextAutoSaveRef = useRef(false);
  const [copilotPanelOpen, setCopilotPanelOpen] = useState(false);
  /**
   * AI 编排面板的位置（视口坐标）。`null` = 还没拖过，继续用原来的默认位置（右上角 top-20）。
   *
   * 原来面板写死 `fixed right-4 top-20`，正好压在右侧宽 420px 的节点配置抽屉上：
   * 面板一出来就看不见节点配置，也不能挪开，只能先把面板关掉再配节点。
   * 改成可拖动后，用户能把面板拖到画布空白处，配节点和看编排结果互不遮挡。
   * 位置保存在 state 里，关掉再打开仍停在用户放的地方（不做持久化，刷新回默认位）。
   */
  const [copilotPanelPos, setCopilotPanelPos] = useState<{ x: number; y: number } | null>(null);
  const copilotPanelRef = useRef<HTMLDivElement>(null);
  const copilotDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    /** 拖动开始时面板左上角的视口坐标（也是 clamp 的基准，避免逐帧累计误差） */
    originX: number;
    originY: number;
    width: number;
    height: number;
  } | null>(null);
  const [currentCopilot, setCurrentCopilot] = useState<CopilotSession | null>(copilotSession ?? null);
  const [copilotMessages, setCopilotMessages] = useState<CopilotMessage[]>(copilotSession?.messages ?? []);
  const [aiEditOpen, setAiEditOpen] = useState(false);
  const [aiEditPrompt, setAiEditPrompt] = useState("");
  const [aiEditBusy, setAiEditBusy] = useState(false);
  const [aiEditError, setAiEditError] = useState("");
  const [aiEditOnlyNode, setAiEditOnlyNode] = useState(true);
  const [followupPrompt, setFollowupPrompt] = useState("");
  const [followupBusy, setFollowupBusy] = useState(false);
  const [copilotActionBusy, setCopilotActionBusy] = useState(false);
  const [copilotClarification, setCopilotClarification] = useState<{
    question: string;
    options: string[];
  } | null>(null);
  const selectedNodeId = useWorkflowStore((s) => s.selectedNodeId);
  /** 被用户主动关掉过的错误文本；同一条不再自动弹出 */
  const dismissedErrorRef = useRef<string | null>(null);

  // 菜单用的是 fixed 坐标，窗口尺寸一变算好的位置就偏了 —— 直接关掉最省事。
  // （编辑器根节点是 fixed inset-0，页面本身不滚动，所以不用监听 scroll。）
  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener("resize", close);
    return () => window.removeEventListener("resize", close);
  }, [menuOpen]);

  useEffect(() => {
    init(initialWorkflow);
  }, [init, initialWorkflow]);

  const flash = useCallback(
    (kind: "ok" | "err" | "warn", text: string, title?: string, opts?: { force?: boolean }) => {
      if (kind !== "ok") {
        // 用户主动关掉过的同一条错误/提醒，不再自动弹出；只有内容变了才重新提示。
        // 顶部工具栏始终留着入口，信息不会丢。
        //
        // `force` 是给「查看原因」这类主动入口用的：用户点了就必须显示。
        // 否则关过一次提示之后 dismissedErrorRef 会一直记着这段文本，
        // 按钮点下去被这里直接 return —— 表现就是「点了完全没反应」。
        if (!opts?.force && dismissedErrorRef.current === text) return;
        setToast({ kind, text, title });
        return;
      }
      dismissedErrorRef.current = null;
      setToast({ kind, text, title });
      // 成功提示自动消失；失败/提醒不自动消失 —— 校验类内容要留出阅读和照做的时间
      setTimeout(() => setToast(null), 2600);
    },
    [],
  );

  const closeToast = useCallback(() => {
    setToast((cur) => {
      if (cur?.kind !== "ok") dismissedErrorRef.current = cur?.text ?? null;
      return null;
    });
  }, []);

  // 拖过的面板在窗口变窄/变矮后可能整块跑到视口外，重新贴回可视区内。
  // 依赖用「是否拖过」的布尔值：否则每次 pointermove 改位置都会重挂一次监听。
  const copilotPanelMoved = copilotPanelPos !== null;
  useEffect(() => {
    if (!copilotPanelMoved) return;
    const clampIntoView = () => {
      const rect = copilotPanelRef.current?.getBoundingClientRect();
      const width = rect?.width ?? 400;
      const height = rect?.height ?? 320;
      setCopilotPanelPos((cur) =>
        cur === null
          ? cur
          : {
              x: Math.min(cur.x, Math.max(8, window.innerWidth - width - 8)),
              y: Math.min(cur.y, Math.max(8, window.innerHeight - height - 8)),
            },
      );
    };
    window.addEventListener("resize", clampIntoView);
    return () => window.removeEventListener("resize", clampIntoView);
  }, [copilotPanelMoved]);

  // ---------- AI 编排面板拖动 ----------
  const onCopilotPanelDragStart = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    // 标题栏里的关闭按钮是「点」不是「拖」，别被拖动逻辑吃掉
    if ((e.target as HTMLElement).closest("button")) return;
    const el = copilotPanelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    copilotDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
    };
    // 第一次按下就把「靠右对齐」换算成绝对坐标，之后只改 left/top ——
    // 否则 left/top 和 right/top 两套定位同时在生效，面板会跳一下。
    setCopilotPanelPos((cur) => cur ?? { x: rect.left, y: rect.top });
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const onCopilotPanelDragMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = copilotDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const maxX = Math.max(8, window.innerWidth - drag.width - 8);
    const maxY = Math.max(8, window.innerHeight - drag.height - 8);
    setCopilotPanelPos({
      x: Math.min(Math.max(8, drag.originX + e.clientX - drag.startX), maxX),
      y: Math.min(Math.max(8, drag.originY + e.clientY - drag.startY), maxY),
    });
  }, []);

  const onCopilotPanelDragEnd = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = copilotDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    copilotDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  // ---------- AI 编排 ----------
  const stopCopilot = useCallback(() => {
    const session = currentCopilot;
    useWorkflowStore.getState().failCopilot("已停止生成", "cancelled");
    skipNextAutoSaveRef.current = true;
    copilotAbortRef.current?.abort();
    if (session?.id) {
      void import("@/lib/api").then((api) => api.stopCopilotSession(session.id)).catch(() => {});
    }
    setCopilotPanelOpen(true);
  }, [currentCopilot]);

  const startCopilot = useCallback(
    (session: CopilotSession, afterSeq = 0) => {
      setCurrentCopilot(session);
      setCopilotPanelOpen(true);
      setCopilotClarification(session.clarification ?? null);
      // 把会话 id 挂在地址栏上（不触发导航）：编辑页刷新后能按会话恢复
      // 生成中/预览/已应用状态，而不是丢回一个普通草稿页。
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (url.searchParams.get("copilot") !== String(session.id)) {
          url.searchParams.set("copilot", String(session.id));
          window.history.replaceState(null, "", url.toString());
        }
      }
      if (session.messages) setCopilotMessages(session.messages);
      if (!session.messages) {
        void getCopilotSession(session.id)
          .then((detail) => {
            setCurrentCopilot(detail);
            setCopilotMessages(detail.messages || []);
          })
          .catch(() => {});
      }
      copilotStartedRef.current = true;
      const store = useWorkflowStore.getState();
      store.beginCopilot(session.id);

      if (session.status === "preview" && session.working_graph) {
        store.previewCopilot(session.working_graph, session.error_message || "修改已生成，确认后应用");
        return;
      }
      if (!["pending", "running"].includes(session.status)) {
        return;
      }

      const controller = new AbortController();
      copilotAbortRef.current = controller;
      const token =
        typeof window !== "undefined" ? window.localStorage.getItem("enjiu_token") : null;

      const fail = (message: string) => {
        const st = useWorkflowStore.getState();
        if (!st.copilotActive) return;
        skipNextAutoSaveRef.current = true;
        st.failCopilot(message);
        setCopilotPanelOpen(true);
        flash("err", message, "AI 编排失败");
      };
      const refreshMessages = () => {
        void getCopilotSession(session.id)
          .then((detail) => {
            setCurrentCopilot(detail);
            setCopilotMessages(detail.messages || []);
            setCopilotClarification(detail.clarification ?? null);
          })
          .catch(() => {});
      };
      // 澄清会让会话停在 active 但本轮没有预览图；onDone 不能按普通 active 会话刷新页面。
      let clarificationSeen = false;

      void streamSSE(
        copilotStreamUrl(session.id, afterSeq),
        {
          method: "POST",
          token,
          signal: controller.signal,
          terminal: ["session.done", "session.failed", "session.cancelled", "session.preview"],
        },
        {
          onEvent: (event, data) => {
            const st = useWorkflowStore.getState();
            switch (event) {
              case "session.started":
                st.pushCopilotEvent("AI 编排服务已连接");
                break;
              case "copilot.status": {
                const phase = String(data.phase || "planning");
                const message = String(data.message || "");
                st.setCopilotState(phase === "applying" ? "applying" : "planning", message);
                if (message) st.pushCopilotEvent(message);
                break;
              }
              case "copilot.plan":
                st.pushCopilotEvent(
                  data.summary
                    ? String(data.summary)
                    : `已规划 ${Number(data.node_count || 0)} 个节点、${Number(data.edge_count || 0)} 条连线`
                );
                break;
              case "graph.meta":
                st.applyCopilotMeta({
                  name: data.name as string | undefined,
                  description: data.description as string | undefined,
                  icon: data.icon as string | undefined,
                });
                break;
              case "graph.node": {
                const node = data.node as CopilotGraphNode | undefined;
                if (node) {
                  st.applyCopilotNode(node);
                  st.pushCopilotEvent(`添加节点：${node.title || node.type}`);
                }
                break;
              }
              case "graph.edge": {
                const edge = data.edge as CopilotGraphEdge | undefined;
                if (edge) st.applyCopilotEdge(edge);
                break;
              }
              case "graph.op": {
                const op = data.op as Record<string, unknown> | undefined;
                if (op) st.applyCopilotOp(op);
                break;
              }
              case "graph.validated":
                st.setCopilotState("applying", "结构校验通过，正在保存草稿");
                st.pushCopilotEvent("结构校验通过，正在保存草稿");
                break;
              case "graph.preview": {
                const graph = data.graph as GraphDSL | undefined;
                if (graph) {
                  st.previewCopilot(graph, String(data.summary || "修改已生成，确认后应用"));
                  setCurrentCopilot((prev) =>
                    prev ? { ...prev, status: "preview", working_graph: graph } : prev
                  );
                  refreshMessages();
                }
                break;
              }
              case "graph.committed": {
                const graph = data.graph as GraphDSL | undefined;
                if (graph) {
                  skipNextAutoSaveRef.current = true;
                  st.finishCopilot(graph, Number(data.revision || 0));
                  setCurrentCopilot((prev) =>
                    prev ? { ...prev, status: "committed" } : prev
                  );
                  refreshMessages();
                  flash("ok", "AI 已生成工作流草稿，可继续修改或试运行");
                }
                break;
              }
              case "session.preview":
                setCopilotPanelOpen(true);
                refreshMessages();
                break;
              case "copilot.clarification": {
                const question = String(data.question || "");
                const options = Array.isArray(data.options)
                  ? data.options.map((item) => String(item)).filter(Boolean)
                  : [];
                clarificationSeen = true;
                setCopilotClarification({ question, options });
                st.pauseCopilot("AI 需要补充信息后才能继续");
                if (question) st.pushCopilotEvent(`AI 提问：${question}`);
                setCopilotPanelOpen(true);
                break;
              }
              case "session.failed":
                fail(
                  String(data.message || "AI 生成失败") +
                    (data.suggestion ? `：${String(data.suggestion)}` : "")
                );
                break;
              case "session.cancelled":
                if (useWorkflowStore.getState().copilotActive) {
                  skipNextAutoSaveRef.current = true;
                  useWorkflowStore.getState().failCopilot("生成已取消", "cancelled");
                }
                break;
              case "session.done":
                if (useWorkflowStore.getState().copilotStatus !== "done") {
                  useWorkflowStore.getState().setCopilotState("done", "生成完成");
                }
                break;
              default:
                break;
            }
          },
          onError: (err) => fail(err.message || "AI 编排连接失败"),
          onDone: () => {
            if (clarificationSeen) {
              refreshMessages();
              return;
            }
            if (!useWorkflowStore.getState().copilotActive) return;
            void getCopilotSession(session.id)
              .then((detail) => {
                setCurrentCopilot(detail);
                setCopilotMessages(detail.messages || []);
                if (detail.status === "preview") {
                  if (detail.working_graph) {
                    useWorkflowStore
                      .getState()
                      .previewCopilot(detail.working_graph, detail.error_message || "修改已生成，确认后应用");
                  }
                  return;
                }
                if (detail.status === "committed" || detail.status === "active") {
                  window.location.reload();
                  return;
                }
                fail("AI 编排连接已结束，请刷新页面后重试");
              })
              .catch(() => fail("AI 编排连接已结束，请刷新页面后重试"));
          },
        },
      ).finally(() => {
        if (copilotAbortRef.current === controller) copilotAbortRef.current = null;
      });

      return () => controller.abort();
    },
    [flash]
  );

  useEffect(() => {
    if (!copilotSession || copilotStartedRef.current) return;
    if (copilotSession.status === "failed") {
      flash("err", copilotSession.error_message || "AI 生成失败，请重试", "AI 生成失败");
      return;
    }
    if (copilotSession.status === "active" && copilotSession.mode === "edit") {
      setCurrentCopilot(copilotSession);
      setCopilotMessages(copilotSession.messages || []);
      setCopilotPanelOpen(true);
      if (copilotSession.clarification) {
        setCopilotClarification(copilotSession.clarification);
        useWorkflowStore.getState().setCopilotState("done", "AI 需要补充信息后才能继续");
      } else {
        setCopilotClarification(null);
        const hasAppliedTurn = (copilotSession.turns || []).some(
          (turn) => turn.status === "applied",
        );
        useWorkflowStore
          .getState()
          .setCopilotState(
            "done",
            hasAppliedTurn ? "上一轮修改已应用，可继续修改" : "可继续修改工作流",
          );
      }
      return;
    }
    if (!["pending", "running", "preview"].includes(copilotSession.status)) return;
    setCurrentCopilot(copilotSession);
    setCopilotMessages(copilotSession.messages || []);
    return startCopilot(copilotSession, 0);
  }, [copilotSession, startCopilot, flash]);

  const openAiEdit = () => {
    setAiEditError("");
    setAiEditPrompt("");
    setAiEditOnlyNode(Boolean(selectedNodeId));
    setAiEditOpen(true);
  };

  const submitAiEdit = async () => {
    const prompt = aiEditPrompt.trim();
    const workflowId = useWorkflowStore.getState().workflowId;
    if (!prompt || !workflowId || aiEditBusy) return;
    setAiEditBusy(true);
    setAiEditError("");
    try {
      const clientId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const session = await createCopilotSession(prompt, clientId, {
        workflowId,
        mode: "edit",
        scopeNodeId: aiEditOnlyNode && selectedNodeId ? selectedNodeId : undefined,
      });
      setAiEditOpen(false);
      startCopilot(session, 0);
    } catch (err) {
      setAiEditError(err instanceof Error ? err.message : "AI 修改启动失败");
    } finally {
      setAiEditBusy(false);
    }
  };

  const applyPreview = async () => {
    if (!currentCopilot || copilotActionBusy) return;
    setCopilotActionBusy(true);
    try {
      const result = await applyCopilotSession(currentCopilot.id, useWorkflowStore.getState().revision);
      skipNextAutoSaveRef.current = true;
      useWorkflowStore.getState().commitCopilot(result.revision);
      setCopilotClarification(null);
      setCurrentCopilot((prev) => (prev ? { ...prev, status: "active", working_graph: null } : prev));
      flash("ok", "AI 修改已应用并保存");
      const detail = await getCopilotSession(currentCopilot.id).catch(() => null);
      if (detail) {
        setCurrentCopilot(detail);
        setCopilotMessages(detail.messages || []);
      }
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "应用修改失败", "应用失败");
    } finally {
      setCopilotActionBusy(false);
    }
  };

  const rejectPreview = async () => {
    if (!currentCopilot || copilotActionBusy) return;
    setCopilotActionBusy(true);
    try {
      await rejectCopilotSession(currentCopilot.id);
      skipNextAutoSaveRef.current = true;
      setCopilotClarification(null);
      useWorkflowStore.getState().failCopilot("已放弃本次 AI 修改", "cancelled");
      setCurrentCopilot((prev) => (prev ? { ...prev, status: "cancelled", working_graph: null } : prev));
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "放弃修改失败", "操作失败");
    } finally {
      setCopilotActionBusy(false);
    }
  };

  const submitFollowup = async (textOverride?: string) => {
    const prompt = (textOverride ?? followupPrompt).trim();
    if (!currentCopilot || !prompt || followupBusy) return;
    setFollowupBusy(true);
    try {
      const session = await postCopilotMessage(
        currentCopilot.id,
        prompt,
        selectedNodeId || undefined
      );
      setFollowupPrompt("");
      setCopilotClarification(null);
      setCopilotMessages((prev) => [
        ...prev,
        { id: -Date.now(), role: "user", content: prompt, turn_no: session.turn_no || 0, created_at: new Date().toISOString() },
      ]);
      startCopilot(session, session.last_seq || 0);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "继续修改失败", "操作失败");
    } finally {
      setFollowupBusy(false);
    }
  };

  // 只允许撤销最新一轮“已应用”的修改；撤销后刷新页面，后端会把该轮标成
  // reverted，下一次就能继续撤销更早的一轮（严格按 revision 倒序回滚）。
  const lastAppliedTurnNo = (() => {
    const turns = currentCopilot?.turns;
    if (Array.isArray(turns)) {
      const applied = turns
        .filter((turn) => turn.status === "applied")
        .map((turn) => turn.turn_no);
      return applied.length > 0 ? Math.max(...applied) : null;
    }
    // 兼容旧会话详情没有 turns 字段的情况
    return currentCopilot?.turn_no || null;
  })();

  const undoLastTurn = async () => {
    if (!currentCopilot || !lastAppliedTurnNo) return;
    try {
      await undoCopilotTurn(currentCopilot.id, lastAppliedTurnNo);
      flash("ok", `已撤销第 ${lastAppliedTurnNo} 轮 AI 修改`);
      window.location.reload();
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "撤销失败", "撤销失败");
    }
  };

  /**
   * 「变量聚合」供线体检：输入全部来自条件分支、且没有必然执行的输入线时提醒。
   * 只在用户主动操作（保存 / 试运行 / 发布）时弹，自动保存不弹 —— 800ms 防抖里
   * 弹提示就是刷屏。非阻断：图仍照常保存与运行。
   */
  const warnAggregatorFeeders = useCallback(() => {
    const warnings = aggregatorFeederWarnings(useWorkflowStore.getState().toGraph());
    if (warnings.length) flash("warn", warnings[0].message, warnings[0].title);
  }, [flash]);

  // ---------- 自动保存 ----------
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const nodes = useWorkflowStore((s) => s.nodes);
  const edges = useWorkflowStore((s) => s.edges);
  const wfDescription = useWorkflowStore((s) => s.wfDescription);
  const wfIcon = useWorkflowStore((s) => s.wfIcon);
  // 全局变量存在 features.global_variables 里，不在 nodes/edges 上。
  // 不订阅它、不把它放进签名，就会出现「改完全局变量只显示未保存、自动保存永不触发，
  // 离开页面即丢失」——而且变量赋值节点的目标指向未声明变量时运行会报
  // VARIABLE_ASSIGN_TARGET_NOT_DECLARED，排查起来非常绕。
  const features = useWorkflowStore((s) => s.features);
  const setSaveState = useWorkflowStore((s) => s.setSaveState);
  const copilotActive = useWorkflowStore((s) => s.copilotActive);
  const copilotStatus = useWorkflowStore((s) => s.copilotStatus);
  const copilotMessage = useWorkflowStore((s) => s.copilotMessage);
  const copilotEvents = useWorkflowStore((s) => s.copilotEvents);
  const copilotError = useWorkflowStore((s) => s.copilotError);

  /**
   * 面板顶部已经单独展示「本轮需求」（`currentCopilot.prompt`），而历史消息里
   * 那条 user 记录的内容与它一字不差 —— 直接渲染就会同一句话上下各出现一次。
   * 这里只滤掉「第一条与需求完全相同的 user 消息」，后续追问（内容不同）照常显示；
   * 面板里「修改记录」只显示轮次与状态，不显示 prompt 正文，所以不会再有第三处。
   */
  const visibleCopilotMessages = useMemo(() => {
    const prompt = (currentCopilot?.prompt || "").trim();
    if (!prompt) return copilotMessages;
    const echo = copilotMessages.findIndex(
      (message) => message.role === "user" && message.content.trim() === prompt,
    );
    return echo < 0 ? copilotMessages : copilotMessages.filter((_, index) => index !== echo);
  }, [currentCopilot?.prompt, copilotMessages]);

  /**
   * 单次落库请求：不含并发去重，失败时不更新基线（下次改动仍会重试）。
   *
   * `force=true` 时不带 `expected_revision` —— 用户在冲突提示里明确选了「仍然覆盖」。
   */
  const performSave = useCallback(async (force = false): Promise<boolean> => {
    const st = useWorkflowStore.getState();
    if (!st.workflowId || st.copilotActive) return false;
    setSaveState("saving");
    try {
      const graph = st.toGraph();
      const errors = validateGraph(graph);
      if (errors.length) {
        // 结构性错误不落库，仅提示（未连完的图允许暂存吗？——空节点列表才拦截）
        if (graph.nodes.length === 0) {
          setSaveState("error", errors[0]);
          return false;
        }
      }
      const saved = await updateWorkflow(st.workflowId, {
        name: st.wfName,
        description: st.wfDescription,
        icon: st.wfIcon,
        graph_dsl: graph,
        // 「我这份草稿基于哪一版」：别处改过时后端返回 409，不让旧页面把新改动整份覆盖。
        // 这是整份 PATCH 唯一的护栏 —— 没有它，覆盖是静默发生的。
        ...(force ? {} : { expected_revision: st.revision }),
      });
      // 服务端每次保存都会 +1，必须跟着同步，否则下一次保存会被自己的旧版本号拦住
      useWorkflowStore.getState().setRevision(saved.revision ?? st.revision);
      setConflict(false);
      // 记下这次落库的内容，自动保存据此判断「还有没有新改动」。
      // 放在 await 之后：失败时不更新基线，下次改动仍会重试
      savedRef.current = { id: st.workflowId, sig: documentSignature(st) };
      setSaveState("saved");
      // 保存成功说明问题已解决：清掉「已忽略」标记，下次再出同样的错还会提示
      dismissedErrorRef.current = null;
      return true;
    } catch (err) {
      // 409：别处已经改过这份草稿。停下来让用户处理（刷新页面，或点「仍然覆盖」），
      // 不自动重试 —— 每次都 409，重试只会刷屏
      if (err instanceof ApiError && err.status === 409) {
        setConflict(true);
      }
      const message = err instanceof Error ? err.message : "保存失败";
      setSaveState("error", message);
      // 顶栏那行放不下、也不该塞原文（10px 挤在工具栏里没人看得清），
      // 统一走可读的错误卡片：哪里错 + 怎么改 + 定位到出问题的节点
      flash("err", message, "保存失败");
      return false;
    }
  }, [setSaveState, flash]);

  /**
   * 在飞中的保存请求，以及「期间又有人要求保存」的补跑标记。
   *
   * 打到 save() 的入口不止一个：自动保存防抖、Ctrl+S、顶栏「保存」、
   * 试运行前的 `await save()`、发布前的 `await save()`。原先完全没有去重，
   * 于是同一份文档可能有两个 PATCH 同时在飞，谁后返回谁说了算 ——
   * 后返回的那个可能是**更早**的一次快照（网络乱序即可复现），
   * 于是新改动被旧快照覆盖回库里；更糟的是两次成功都会写
   * `savedRef.current`，基线被标成「已保存」，之后自动保存不再触发，
   * 用户以为存住了，实际库里是旧版本。
   *
   * 这里改成：同一时刻最多一个请求在飞；期间所有 save() 调用只登记一次
   * 补跑，并把**同一个 Promise** 返回出去 —— 补跑读的是最新 store 状态，
   * 所以不会有改动被丢掉，而 `await save()` 的调用方（试运行/发布）也确实
   * 等到了含补跑在内的最后一次真正落库。
   */
  const saveInFlight = useRef<Promise<boolean> | null>(null);
  const saveQueued = useRef(false);

  const save = useCallback(async (force = false): Promise<boolean> => {
    if (saveInFlight.current) {
      saveQueued.current = true;
      return saveInFlight.current;
    }
    const task = (async () => {
      let ok = true;
      try {
        do {
          saveQueued.current = false;
          ok = await performSave(force);
        } while (saveQueued.current);
      } finally {
        saveInFlight.current = null;
      }
      return ok;
    })();
    saveInFlight.current = task;
    return task;
  }, [performSave]);

  useEffect(() => {
    // 用「文档签名」而不是 nodes/edges 的数组引用来判断有没有真的改动。
    //
    // 之前用一次性布尔量跳过首次保存，但那个标志位在挂载那次 commit 就被消费掉了，
    // 而 `init()` 引起的状态变化落在下一次 commit —— 于是打开一张工作流会立刻
    // 标脏并真的往后端写一次。实测：只打开编辑器不做任何操作，也会发出
    // PATCH /workflows/{id}（根因是 ReactFlow 挂载时派发的节点测量变更也会换新 nodes）。
    const signature = documentSignature({ nodes, edges, wfName, wfDescription, wfIcon, features });
    const cur = savedRef.current;

    // AI 编排期间暂停自动保存：此时画布是 AI 事件拼出来的中间态，
    // 既不该落库，也不该拿旧 revision 与最终提交抢写。
    if (copilotActive) {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      return;
    }
    // 最终提交/失败回滚已经由后端或 store 处理完，这一轮不要再多发一次 PATCH
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      savedRef.current = { id: workflowId, sig: signature };
      return;
    }

    // 首次挂载、或换了一份工作流：把基线定到当前这份，这属于「加载」不是「编辑」
    if (!cur || cur.id !== workflowId) {
      savedRef.current = { id: workflowId, sig: signature };
      return;
    }
    // 只是测量/选中/运行态这类界面变化，文档内容没变 —— 不标脏、不保存
    if (cur.sig === signature) return;

    // 有未解决的并发冲突（别处已改过这份草稿）：不自动重试，后端每次都 409。
    // 用户刷新页面后冲突自然消失，或在顶栏点「仍然覆盖」明确表示要盖掉别人的改动。
    if (conflict) return;

    setSaveState("dirty");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void save();
    }, SAVE_DEBOUNCE_MS);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, wfName, wfDescription, wfIcon, features, workflowId, conflict, copilotActive]);

  // 弹窗点「保存」时要求立刻落库（不等自动保存防抖）。放在自动保存 effect 之后：
  // 顺手把那一轮的防抖定时器清掉，避免同一份内容连发两次 PATCH。
  const saveRequestedAt = useWorkflowStore((s) => s.saveRequestedAt);
  useEffect(() => {
    if (!saveRequestedAt) return;
    if (useWorkflowStore.getState().copilotActive) return;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    void save();
  }, [saveRequestedAt, save]);

  // ---------- 整图试运行（SSE） ----------
  const [runDialogOpen, setRunDialogOpen] = useState(false);
  const [runInputs, setRunInputs] = useState<Record<string, string>>({});
  const [runFiles, setRunFiles] = useState<Record<string, File | null>>({});
  const [runUploading, setRunUploading] = useState(false);
  const [runError, setRunError] = useState("");

  const startVars = nodes.find((n) => n.data.nodeType === "start")?.data.data.variables as
    | { name: string; type?: string; required?: boolean; default?: unknown }[]
    | undefined;

  const isFileVar = (v: { type?: string }) => v.type === "document" || v.type === "image";
  // 有必填项，或有文件变量时才需要弹窗：文件必须走上传，不能直接塞进运行 JSON。
  // 没有这两个条件时保持原有「点运行直接跑」的体验。
  const needsRunDialog = (startVars || []).some((v) => v.required || isFileVar(v));

  const doRun = useCallback(
    async (inputs: Record<string, unknown>) => {
      const st = useWorkflowStore.getState();
      if (!st.workflowId) return;
      // 已在运行：忽略重复触发。运行历史面板的「重跑」按钮此时是禁用的，
      // 这里再兜一层，防止 Ctrl+Enter / 连点 / 别的入口绕过 —— 否则会并发起
      // 两条 SSE 流，同一个节点的状态被两条流交替写入，画布看起来像在乱跳，
      // 而且后一条流会把 abortRef.current 覆盖掉，前一条再也停不下来。
      if (st.runStatus === "running") return;
      // 先保存草稿，保证后端拿到最新图
      const saved = await save();
      if (!saved) {
        flash("err", "当前改动未保存成功，已取消运行", "运行已取消");
        return;
      }
      // save() 期间用户可能又点了一次；上面那个检查发生在 await 之前，
      // 这里必须重查（startRun 是同步改状态，所以两条并发调用只会放行一条）
      if (useWorkflowStore.getState().runStatus === "running") return;
      startRun();
      // 跑起来时默认停在「时间轴」——用户此刻关心的是这次的执行过程
      setDebugView("timeline");
      setDebugOpen(true);
      // 兜底：onDone 之后若还有残留 controller，先中止再替换 ——
      // 直接覆盖 abortRef.current 会让旧那条流永远无法被「停止」按钮终止
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const token = typeof window !== "undefined" ? window.localStorage.getItem("enjiu_token") : null;
      const currentStreamText: Record<string, string> = {};
      // node.log 高频事件缓冲：150ms 批量写入 store，保证渲染不卡顿、日志不丢失
      const logBuffer: { node_id: string; node_title: string; ts: number; level: string; message: string }[] = [];
      let logTimer: ReturnType<typeof setTimeout> | null = null;
      const flushLogs = () => {
        if (logBuffer.length) {
          appendLiveLogs(logBuffer.splice(0));
        }
        logTimer = null;
      };
      const queueLog = (payload: Record<string, unknown>) => {
        logBuffer.push({
          node_id: String(payload.node_id || ""),
          node_title: String(payload.node_title || payload.node_id || ""),
          ts: Number(payload.ts || Date.now() / 1000),
          level: String(payload.level || "info"),
          message: String(payload.message || ""),
        });
        if (!logTimer) logTimer = setTimeout(flushLogs, 150);
      };

      await streamSSE(
        workflowRunStreamUrl(st.workflowId),
        { method: "POST", body: { inputs, source: "draft" }, token, signal: controller.signal },
        {
          onEvent: (event, data) => {
            switch (event) {
              case "node.started":
                setNodeState(String(data.node_id), { status: "running", sequence: Number(data.sequence || 0) });
                break;
              case "node.log":
                queueLog(data);
                break;
              case "answer":
                appendAnswer(String(data.chunk || ""));
                break;
              case "node.delta": {
                const nid = String(data.node_id);
                currentStreamText[nid] = (currentStreamText[nid] || "") + String(data.delta || "");
                setNodeState(nid, { status: "running", stream_text: currentStreamText[nid] });
                break;
              }
              case "node.completed": {
                const patch: Record<string, unknown> = {
                  status: String(data.status || "succeeded"),
                  elapsed_time: Number(data.elapsed_time || 0),
                  error: (data.error as string) || null,
                  outputs: data.outputs as Record<string, unknown> | null,
                  inputs: data.inputs as Record<string, unknown> | null,
                  execution_metadata: data.execution_metadata as Record<string, unknown> | null,
                  total_tokens: Number(data.total_tokens || 0),
                  attempt: Number(data.attempt || 1),
                  retry_count: Number(data.retry_count || 0),
                  error_code: (data.error_code as string) || null,
                  error_suggestion: (data.error_suggestion as string) || null,
                  error_detail: (data.error_detail as Record<string, unknown>) || null,
                  stack_trace: (data.stack_trace as string) || null,
                  step_logs: (data.step_logs as unknown[]) || null,
                };
                if (data.outputs && typeof data.outputs === "object" && "text" in data.outputs) {
                  patch.stream_text = String(data.outputs.text);
                }
                setNodeState(String(data.node_id), patch);
                break;
              }
              case "workflow.completed":
                finishRun({
                  runId: Number(data.run_id || 0),
                  status: "succeeded",
                  elapsedTime: Number(data.elapsed_time || 0),
                  totalTokens: Number(data.total_tokens || 0),
                  outputs: (data.outputs as Record<string, unknown>) || null,
                });
                break;
              case "workflow.failed":
                finishRun({
                  status: "failed",
                  elapsedTime: Number(data.elapsed_time || 0),
                  error: (data.error as string) || "执行失败",
                  errorNodeId: (data.error_node_id as string) || null,
                  errorCode: (data.error_code as string) || null,
                });
                break;
              case "workflow.stopped":
                finishRun({ status: "stopped" });
                break;
              default:
                break;
            }
          },
          onError: (err) => {
            finishRun({ status: "failed", error: err.message });
            flash("err", err.message, "运行失败");
          },
          onDone: () => {
            flushLogs();
            abortRef.current = null;
            // 三条终止事件（completed / failed / stopped）已经各自写过终态；
            // 只有「用户点了停止」和「流被异常中断」这两种情况下 runStatus 还停在
            // running —— 不兜底的话顶部按钮会永远显示「停止」，再点也只会 abort
            // 一个已经为 null 的 controller，用户既看不到结束状态也无法重跑。
            if (useWorkflowStore.getState().runStatus === "running") {
              finishRun({ status: "stopped" });
            }
          },
        },
      );
    },
    [save, startRun, setNodeState, finishRun, appendLiveLogs, appendAnswer, setDebugOpen, setDebugView, flash],
  );

  const onRunClick = () => {
    if (useWorkflowStore.getState().copilotActive) {
      flash("warn", "AI 正在编排画布，完成后再试运行");
      return;
    }
    if (runStatus === "running") {
      abortRef.current?.abort();
      return;
    }
    warnAggregatorFeeders();
    if (needsRunDialog) {
      const initial: Record<string, string> = {};
      (startVars || []).forEach((v) => {
        if (!isFileVar(v)) {
          initial[v.name] = v.default !== undefined && v.default !== null ? String(v.default) : "";
        }
      });
      setRunInputs(initial);
      setRunFiles({});
      setRunError("");
      setRunDialogOpen(true);
    } else {
      void doRun({});
    }
  };

  const submitRun = async () => {
    const st = useWorkflowStore.getState();
    if (!st.workflowId || runUploading) return;
    setRunError("");

    const inputs: Record<string, unknown> = {};
    const uploads: { name: string; kind: "document" | "image"; file: File }[] = [];
    for (const v of startVars || []) {
      if (isFileVar(v)) {
        const file = runFiles[v.name];
        if (!file) {
          if (v.required) {
            setRunError(`请上传「${v.name}」对应的${v.type === "image" ? "图片" : "文档"}`);
            return;
          }
          continue;
        }
        uploads.push({ name: v.name, kind: v.type === "image" ? "image" : "document", file });
      } else {
        const value = runInputs[v.name] ?? "";
        if (v.required && !value.trim()) {
          setRunError(`请填写「${v.name}」`);
          return;
        }
        inputs[v.name] = value;
      }
    }

    setRunUploading(true);
    try {
      // 顺序上传：任一失败立即停，错误能指到具体文件；也避免一次占满带宽
      for (const item of uploads) {
        inputs[item.name] = await uploadWorkflowInput(st.workflowId, item.kind, item.file);
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "文件上传失败，请重试");
      setRunUploading(false);
      return;
    }
    setRunUploading(false);
    setRunDialogOpen(false);
    void doRun(inputs);
  };

  // ---------- 导入 / 导出 ----------
  const onExport = async (format: "yaml" | "json") => {
    setMenuOpen(false);
    const st = useWorkflowStore.getState();
    if (!st.workflowId) return;
    try {
      const text = await exportWorkflowDSLText(st.workflowId, format);
      const { downloadTextFile } = await import("@/components/workflow/dsl");
      downloadTextFile(`${st.wfName || "workflow"}.${format === "yaml" ? "yml" : "json"}`, text, format === "yaml" ? "application/x-yaml" : "application/json");
      flash("ok", "导出成功");
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "导出失败", "导出失败");
    }
  };

  const onImportFile = async (file: File) => {
    setMenuOpen(false);
    try {
      const text = await file.text();
      const parsed = parseDslText(text);
      const errors = validateGraph(parsed.graph);
      if (errors.length) {
        flash("err", `DSL 校验失败：${errors[0]}`, "导入失败");
        return;
      }
      useWorkflowStore.getState().replaceGraph(parsed.graph);
      flash("ok", `已导入「${parsed.name}」的图结构（保存后生效）`);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "导入失败", "导入失败");
    }
  };

  const onImportText = () => {
    try {
      const parsed = parseDslText(importText);
      const errors = validateGraph(parsed.graph);
      if (errors.length) {
        flash("err", `DSL 校验失败：${errors[0]}`, "导入失败");
        return;
      }
      useWorkflowStore.getState().replaceGraph(parsed.graph);
      setImportText("");
      setPasteOpen(false);
      flash("ok", "已导入图结构（保存后生效）");
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "导入失败", "导入失败");
    }
  };

  // ---------- 发布 / 版本 ----------
  const onPublish = async () => {
    if (useWorkflowStore.getState().copilotActive) {
      flash("warn", "AI 正在编排画布，完成后再发布");
      return;
    }
    if (!canPublish) {
      flash("err", "只有组织管理员可以发布工作流", "无发布权限");
      return;
    }
    if (publishingRef.current) return;
    publishingRef.current = true;
    setPublishing(true);
    try {
      const saved = await save();
      if (!saved) {
        flash("err", "当前改动未保存成功，已取消发布", "发布已取消");
        return;
      }
      warnAggregatorFeeders();
      const st = useWorkflowStore.getState();
      if (!st.workflowId) return;
      // 说明留空：后端会按图自动生成一句（如「5 个节点 · 4 条连线」）。
      // 带上 revision/version：双击或旧页面不会把过期草稿重复发布成新版本。
      const { version: v } = await publishWorkflow(st.workflowId, "", {
        expectedRevision: st.revision,
        expectedVersion: st.version,
      });
      setMeta({ version: v, isPublished: true });
      flash("ok", `已发布 v${v}，线上应用已同步更新`);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "发布失败", "发布失败");
    } finally {
      publishingRef.current = false;
      setPublishing(false);
    }
  };

  const onRollback = async (v: number) => {
    const st = useWorkflowStore.getState();
    if (!st.workflowId) return;
    try {
      const detail = await rollbackWorkflow(st.workflowId, v);
      const store = useWorkflowStore.getState();
      store.replaceGraph((detail.graph_dsl || { version: "1.0", nodes: [], edges: [], features: {} }) as GraphDSL);
      // 回滚在服务端也把草稿改了（revision +1），本地要跟着同步，否则下一次保存必 409
      store.setRevision(detail.revision ?? store.revision);
      setHistoryOpen(false);
      flash("ok", `已回滚到 v${v}（保存后生效）`);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "回滚失败", "回滚失败");
    }
  };

  // 节点级调试结果由调试面板展示，无需单独拉取历史 run
  // 四种保存状态统一成「同形状的圆角胶囊 + 各自的语义色」，只改样式，不改判定逻辑。
  // 原先四态都是裸文字：已保存=绿字、未保存=灰字、保存中=灰字，扫一眼分不出谁是谁。
  const SAVE_PILL =
    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ring-1 ring-inset";
  const saveIndicator = {
    saved: (
      <span className={`${SAVE_PILL} bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25`}>
        已保存
      </span>
    ),
    saving: (
      <span className={`${SAVE_PILL} bg-slate-100 text-slate-500 ring-slate-200/80 dark:bg-white/5 dark:text-stone-400 dark:ring-white/10`}>
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> 保存中…
      </span>
    ),
    dirty: (
      <span className={`${SAVE_PILL} bg-amber-50 text-amber-700 ring-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/25`}>
        未保存
      </span>
    ),
    error: (
      <span className={`${SAVE_PILL} bg-red-50 text-red-600 ring-red-200/80 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/25`}>
        保存失败
      </span>
    ),
  }[saveState];

  // 失败提示统一走文案映射：把后端/前端的诊断文本翻译成「哪里错 + 怎么改」
  const friendlyError = toast?.kind === "err" ? describeWorkflowError(toast.text, toast.title) : null;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background">
      {/* 顶栏 */}
      <header className="z-20 flex h-14 shrink-0 items-center gap-2 overflow-x-auto border-b border-slate-200 bg-white px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-3 dark:border-white/10 dark:bg-white/10">
        <Link
          href="/workflows"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 dark:text-stone-400 dark:hover:bg-white/10"
          title="返回列表"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <span className="text-base">{wfIcon}</span>
        <input
          className="w-32 shrink-0 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold sm:w-56 text-slate-800 outline-none transition hover:border-slate-200 focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:text-stone-200 dark:hover:border-white/10 dark:focus:border-brand-400 dark:focus:ring-brand-400/40"
          autoComplete="off"
          data-form-type="other"
          value={wfName}
          onChange={(e) => setMeta({ name: e.target.value })}
          placeholder="工作流名称"
          disabled={copilotActive}
          title={copilotActive ? "AI 编排完成后才能修改名称" : undefined}
        />
        {/* 版本徽标：草稿=中性灰、已发布=品牌色，配一个小圆点，一眼能分出状态。
            只改样式，isPublished / version 的取值逻辑没动。 */}
        <span
          title={
            !isPublished && version > 0
              ? "当前草稿有未发布修改；外部 API 默认仍运行上一次发布的版本"
              : undefined
          }
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
            isPublished
              ? "bg-brand-50 text-brand-700 ring-brand-200/80 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/25"
              : version > 0
                ? "bg-amber-50 text-amber-700 ring-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/25"
                : "bg-slate-100 text-slate-500 ring-slate-200/80 dark:bg-white/5 dark:text-stone-400 dark:ring-white/10"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPublished
                ? "bg-brand-500"
                : version > 0
                  ? "bg-amber-500"
                  : "bg-slate-400 dark:bg-slate-500"
            }`}
          />
          {isPublished ? `v${version} 已发布` : version > 0 ? `草稿 · 已发布 v${version}` : "草稿"}
        </span>
        <span className="inline-flex shrink-0 items-center whitespace-nowrap text-[13px]">{saveIndicator}</span>
        {saveState === "error" && saveError && (
          // 顶栏只放一个短入口，不塞原文（长句挤在工具栏里根本读不了）。
          // hover 用 title 给出「一句话结论」，点开才展开完整的原因与改法。
          <button
            type="button"
            onClick={() => flash("err", saveError, "保存失败", { force: true })}
            title={describeWorkflowError(saveError, "保存失败").title}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-red-50 px-2.5 py-1 text-xs font-medium text-red-600 transition hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-950/70"
          >
            <AlertTriangle className="h-3.5 w-3.5" /> 查看原因
          </button>
        )}
        {conflict && (
          // 冲突时给一条出路：用户确认「我就是要用这页的内容覆盖服务端」才放行
          <button
            type="button"
            onClick={() => void save(true)}
            title="用你当前页面上的内容覆盖服务端（会丢掉别处刚做的改动）"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 transition hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25"
          >
            <AlertTriangle className="h-3.5 w-3.5" /> 仍然覆盖
          </button>
        )}
        <div className="flex-1" />

        <div className="flex shrink-0 items-center gap-1 rounded-2xl bg-slate-100/70 p-1 shadow-sm dark:bg-white/[0.04] dark:shadow-none">
          <button
            type="button"
            onClick={openAiEdit}
            disabled={copilotActive}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-violet-50 px-3.5 py-2 text-sm font-medium text-violet-700 transition hover:bg-violet-100 hover:shadow-sm active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-violet-500/10 dark:text-violet-300 dark:hover:bg-violet-500/20"
          >
            <Sparkles className="h-4 w-4" /> AI 修改
          </button>
          <div className="relative">
            <button
              ref={dslBtnRef}
              type="button"
              onClick={() => {
                if (menuOpen) {
                  setMenuOpen(false);
                  return;
                }
                // 点开前按按钮当前位置算菜单坐标：右边缘与按钮右边缘对齐，
                // 上边缘落在按钮下方 6px。min 8px 兜底，防止贴到窗口最右侧。
                const r = dslBtnRef.current?.getBoundingClientRect();
                if (!r) return;
                setMenuPos({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 6 });
                setMenuOpen(true);
              }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-violet-50 px-3.5 py-2 text-sm font-medium text-violet-700 transition hover:bg-violet-100 hover:shadow-sm active:scale-[0.97] dark:bg-violet-500/10 dark:text-violet-300 dark:hover:bg-violet-500/20"
            >
              <Download className="h-4 w-4" />
              DSL
              <ChevronDown className="h-4 w-4" />
            </button>
          {menuOpen && menuPos && (
            <div
              // fixed + 现算坐标：绕开顶栏 overflow-x-auto 造成的裁剪（见 menuPos 的说明）
              style={{ right: menuPos.right, top: menuPos.top }}
              className="fixed z-50 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-warm-lg dark:border-white/10 dark:bg-[#151e2a]"
              onMouseLeave={() => setMenuOpen(false)}
            >
              <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-brand-500/15" onClick={() => void onExport("yaml")}>
                <Download className="h-4 w-4" /> 导出 YAML
              </button>
              <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-brand-500/15" onClick={() => void onExport("json")}>
                <Download className="h-4 w-4" /> 导出 JSON
              </button>
              <label className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-brand-500/15">
                <Upload className="h-4 w-4" /> 导入文件（YAML/JSON）
                <input
                  type="file"
                  accept=".yaml,.yml,.json,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onImportFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-brand-500/15"
                onClick={() => {
                  setMenuOpen(false);
                  setPasteOpen(true);
                }}
              >
                <Upload className="h-4 w-4" /> 粘贴 DSL 导入
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setGlobalVarsOpen(true)}
          disabled={copilotActive}
          title={copilotActive ? "AI 编排完成后才能修改全局变量" : "声明工作流运行中要用的变量（「变量赋值」节点只能改这里声明过的）"}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 hover:shadow-sm active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
        >
          <Braces className="h-4 w-4" /> 全局变量
        </button>


        {/* 运行记录的入口。
            每次「试运行」后端都已落库（wf_workflow_runs），但调试面板一关就没有入口能
            再打开它了 —— 原先只能靠「再跑一次」把面板顶出来。这个按钮直接把面板
            打开到「运行历史」Tab。 */}
        <button
          type="button"
          onClick={() => {
            setDebugView("history");
            setDebugOpen(true);
          }}
          title="查看历次运行记录（每次「试运行」都已保存在服务端）"
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-50 px-3.5 py-2 text-sm font-medium text-sky-700 transition hover:bg-sky-100 hover:shadow-sm active:scale-[0.97] dark:bg-sky-500/10 dark:text-sky-300 dark:hover:bg-sky-500/20"
        >
          <ListChecks className="h-4 w-4" /> 运行记录
        </button>


        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-50 px-3.5 py-2 text-sm font-medium text-amber-700 transition hover:bg-amber-100 hover:shadow-sm active:scale-[0.97] dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
        >
          <History className="h-4 w-4" /> 版本
        </button>

        {/* 面板关掉后的回入口。面板里的「修改记录 / 继续修改 / 撤销」只存在于面板里，
            原先关掉就再没有任何地方能把它打开（只能刷新页面重新恢复会话），
            所以只要当前还有会话，就在工具栏留一个口子。 */}
        {!copilotPanelOpen && currentCopilot ? (
          <button
            type="button"
            onClick={() => setCopilotPanelOpen(true)}
            title="重新打开 AI 编排面板"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-violet-200 bg-white px-3.5 py-2 text-sm font-medium text-violet-700 transition hover:bg-violet-50 active:scale-[0.97] dark:border-violet-400/30 dark:bg-transparent dark:text-violet-300 dark:hover:bg-violet-500/15"
          >
            <Sparkles className="h-4 w-4" /> AI 编排
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => {
            void save();
            warnAggregatorFeeders();
          }}
          disabled={copilotActive}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-100 px-4 py-2 text-sm font-semibold text-brand-800 shadow-sm transition hover:bg-brand-200 hover:shadow active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-brand-500/15 dark:text-brand-300 dark:hover:bg-brand-500/25"
          title={copilotActive ? "AI 编排完成后才能保存" : "Ctrl+S"}
        >
          <Save className="h-4 w-4" /> 保存
        </button>
        </div>

        <button
          type="button"
          onClick={onRunClick}
          disabled={copilotActive}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
            runStatus === "running" ? "bg-red-500 hover:bg-red-600" : "bg-slate-800 hover:bg-slate-900"
          }`}
          title={copilotActive ? "AI 编排完成后才能试运行" : "Ctrl+Enter"}
        >
          {runStatus === "running" ? (
            <>
              <Square className="h-3.5 w-3.5" /> 停止
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" /> 试运行
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (copilotActive || !canPublish || publishing) return;
            // 直接进二次确认：不再有「更新发布 / 打开应用」下拉菜单
            setPublishConfirmOpen(true);
          }}
          disabled={copilotActive || !canPublish || publishing}
          title={
            copilotActive
              ? "AI 编排完成后才能发布"
              : !canPublish
                ? "只有组织管理员可以发布工作流"
                : publishing
                  ? "正在发布…"
                  : isPublished
                    ? "发布即上线：发布新版本后，分享链接、嵌入页立即使用新版本"
                    : "发布后会自动上线，可直接运行和分享"
          }
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-brand-600 dark:bg-brand-700 dark:hover:bg-brand-600 dark:disabled:hover:bg-brand-700"
        >
          {publishing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> 发布中…
            </>
          ) : isPublished ? (
            `发布 v${version + 1}`
          ) : (
            "发布"
          )}
        </button>
      </header>

      {/* 主体：画布与右侧参数面板**并排**。
          面板不再是盖在画布上的弹窗，而是占一列的常驻面板 —— 画布会相应收窄，
          右下角的小地图/缩放控件不会被压住。面板 z-40 高于下面的调试面板层（z-30），
          所以运行调试面板展开时也不会盖到它。 */}
      <div className="relative flex flex-1 overflow-hidden">
        <div className="min-w-0 flex-1">
          <WorkflowCanvas onSave={() => void save()} onRun={onRunClick} />
        </div>
        <ConfigDrawer />
        {copilotActive && (
          <div className="absolute inset-0 z-20 flex items-start justify-center bg-slate-900/5 backdrop-blur-[1px]">
            <div className="mt-6 rounded-full border border-brand-200/70 bg-white/95 px-4 py-1.5 text-xs font-medium text-brand-700 shadow-sm dark:border-brand-400/30 dark:bg-[#131c28]/95 dark:text-brand-300">
              AI 正在编排画布，暂时只读
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 z-30">
          <DebugPanel onRerun={(inputs) => void doRun(inputs)} />
        </div>
      </div>

      {copilotPanelOpen && (
        <div
          ref={copilotPanelRef}
          // 拖过之后改用绝对坐标定位；`right: "auto"` 用来盖掉 class 里的 right-4，
          // 不然后两套定位同时生效，面板会被 right 拽回右边缘。
          // maxHeight 跟着 top 走：面板拖到靠下的位置后内容再变长（比如出现「继续修改」
          // 输入框），也不会撑到视口外 —— 超出部分在面板内滚动。
          style={
            copilotPanelPos
              ? {
                  left: copilotPanelPos.x,
                  top: copilotPanelPos.y,
                  right: "auto",
                  maxHeight: `calc(100vh - ${copilotPanelPos.y + 8}px)`,
                }
              : undefined
          }
          className="fixed right-4 top-20 z-[60] flex max-h-[calc(100vh-6rem)] w-[min(400px,calc(100vw-2rem))] flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-[#131c28]"
        >
          <div
            className="flex cursor-move touch-none select-none items-start justify-between gap-2"
            title="按住这里可拖动面板，双击复位到右上角"
            onPointerDown={onCopilotPanelDragStart}
            onPointerMove={onCopilotPanelDragMove}
            onPointerUp={onCopilotPanelDragEnd}
            onPointerCancel={onCopilotPanelDragEnd}
            onDoubleClick={() => setCopilotPanelPos(null)}
          >
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-800 dark:text-stone-200">AI 编排</p>
                <p className="text-[11px] text-slate-400 dark:text-stone-500">
                  {copilotClarification
                    ? "待补充信息"
                    : copilotStatus === "preview"
                      ? "待确认修改"
                      : copilotStatus === "done"
                        ? "已完成"
                        : copilotStatus === "error"
                          ? "生成失败"
                          : copilotStatus === "cancelled"
                            ? "已停止"
                            : "正在生成工作流"}
                </p>
              </div>
            </div>
            {!copilotActive && (
              <button
                type="button"
                aria-label="关闭 AI 编排面板"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-stone-200"
                onClick={() => setCopilotPanelOpen(false)}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {currentCopilot?.prompt && (
            // 需求现在只在这一处展示（消息列表里那条同文 user 记录已被过滤），
            // 所以不再截断到三行 —— 改成限定高度可滚动，长需求也能读全。
            <p className="mt-3 max-h-24 overflow-y-auto rounded-xl bg-slate-50 px-2.5 py-2 text-[11px] leading-5 text-slate-500 dark:bg-white/5 dark:text-stone-400">
              {currentCopilot.prompt}
            </p>
          )}

          {visibleCopilotMessages.length > 0 && (
            <div className="mt-3 max-h-44 space-y-2 overflow-y-auto border-t border-slate-100 pt-2 dark:border-white/10">
              {visibleCopilotMessages.slice(-6).map((message) => (
                <p
                  key={message.id}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] leading-5 ${
                    message.role === "user"
                      ? "bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200"
                      : "bg-slate-50 text-slate-600 dark:bg-white/5 dark:text-stone-300"
                  }`}
                >
                  {message.content}
                </p>
              ))}
            </div>
          )}

          {currentCopilot?.turns && currentCopilot.turns.length > 0 && (
            <div className="mt-3 max-h-28 space-y-1 overflow-y-auto border-t border-slate-100 pt-2 dark:border-white/10">
              <p className="text-[10px] font-medium text-slate-400 dark:text-stone-500">修改记录</p>
              {currentCopilot.turns.slice(-6).map((turn) => (
                <div
                  key={turn.turn_no}
                  className="flex items-center justify-between gap-2 text-[11px] leading-5 text-slate-500 dark:text-stone-400"
                >
                  <span className="min-w-0 truncate" title={turn.prompt}>
                    第 {turn.turn_no} 轮 ·{" "}
                    {turn.status === "applied"
                      ? "已应用"
                      : turn.status === "reverted"
                        ? "已撤销"
                        : turn.status === "rejected"
                          ? "已放弃"
                          : "未应用"}
                  </span>
                  {!copilotActive &&
                  !copilotClarification &&
                  copilotStatus === "done" &&
                  turn.status === "applied" &&
                  turn.turn_no === lastAppliedTurnNo ? (
                    <button
                      type="button"
                      onClick={() => void undoLastTurn()}
                      className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] text-brand-600 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/10"
                    >
                      撤销
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 flex items-start gap-2">
            {copilotActive ? (
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-brand-600 dark:text-brand-300" />
            ) : copilotStatus === "done" ? (
              <span className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full bg-emerald-500" />
            ) : copilotStatus === "error" ? (
              <span className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full bg-red-500" />
            ) : (
              <span className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full bg-amber-500" />
            )}
            {/*
              失败详情只在这里渲染一次：`copilotError` 优先于 `copilotMessage`，
              下文不再重复输出（原来这里和下方红框各渲染一遍，同一句话出现两次）。
              红色底块样式跟着挪进来，视觉上仍然是「一块红字」，不丢强调。
            */}
            <p
              className={`text-xs leading-5 ${
                copilotError && !copilotActive
                  ? "rounded-lg bg-red-50 px-2.5 py-1.5 text-red-600 dark:bg-red-500/10 dark:text-red-300"
                  : "text-slate-600 dark:text-stone-300"
              }`}
            >
              {(copilotError && !copilotActive ? copilotError : copilotMessage) || "正在准备…"}
            </p>
          </div>

          {copilotEvents.length > 0 && (
            <ul className="mt-3 max-h-32 space-y-1 overflow-y-auto border-t border-slate-100 pt-2 text-[11px] leading-4 text-slate-400 dark:border-white/10 dark:text-stone-500">
              {copilotEvents.slice(-8).map((line, index) => (
                <li key={`${index}-${line}`} className="truncate">
                  · {line}
                </li>
              ))}
            </ul>
          )}

          {copilotStatus === "preview" && currentCopilot?.mode === "edit" && (
            <div className="mt-3 rounded-xl border border-brand-100 bg-brand-50/60 px-3 py-2 text-[11px] leading-5 text-brand-800 dark:border-brand-400/20 dark:bg-brand-500/10 dark:text-brand-200">
              以上修改尚未写入草稿。确认无误后点「应用修改」；也可以放弃并恢复生成前的图。
            </div>
          )}

          {copilotClarification && !copilotActive && copilotClarification.options.length > 0 && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 dark:border-amber-500/25 dark:bg-amber-500/10">
              <p className="text-[11px] font-medium text-amber-800 dark:text-amber-200">
                请选择一项，或直接在下方输入回答
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {copilotClarification.options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    disabled={followupBusy}
                    onClick={() => void submitFollowup(option)}
                    className="rounded-lg border border-amber-300/70 bg-white px-2.5 py-1 text-[11px] text-amber-800 transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/30 dark:bg-white/5 dark:text-amber-200 dark:hover:bg-amber-500/20"
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap justify-end gap-2">
            {copilotActive && copilotStatus !== "preview" ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:border-red-500/30 dark:text-red-300 dark:hover:bg-red-500/10"
                onClick={stopCopilot}
              >
                <Square className="h-3 w-3" /> 停止生成
              </button>
            ) : null}
            {copilotStatus === "preview" ? (
              <>
                <button
                  type="button"
                  disabled={copilotActionBusy}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5"
                  onClick={() => void rejectPreview()}
                >
                  放弃
                </button>
                <button
                  type="button"
                  disabled={copilotActionBusy}
                  className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-700 dark:hover:bg-brand-600"
                  onClick={() => void applyPreview()}
                >
                  {copilotActionBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                  应用修改
                </button>
              </>
            ) : !copilotActive ? (
              <button
                type="button"
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5"
                onClick={() => setCopilotPanelOpen(false)}
              >
                关闭
              </button>
            ) : null}
          </div>

          {!copilotActive && currentCopilot?.mode === "edit" && copilotStatus === "done" && (
            <div className="mt-3 border-t border-slate-100 pt-3 dark:border-white/10">
              <textarea
                rows={2}
                className="w-full resize-none rounded-xl border border-slate-200 px-2.5 py-2 text-xs outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/40"
                placeholder="继续修改，例如：再增加一个条件分支…"
                value={followupPrompt}
                onChange={(e) => setFollowupPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submitFollowup();
                }}
              />
              <div className="mt-2 flex justify-end gap-2">
                {lastAppliedTurnNo ? (
                  <button
                    type="button"
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5"
                    onClick={() => void undoLastTurn()}
                  >
                    撤销第 {lastAppliedTurnNo} 轮
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={followupBusy || !followupPrompt.trim()}
                  className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-700 dark:hover:bg-brand-600"
                  onClick={() => void submitFollowup()}
                >
                  {followupBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                  继续修改
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 提示条：成功用轻量 pill（自动消失）；失败用可读卡片（不自动消失、可关闭、能定位节点）。
          原先失败和成功共用一行 12px 的红底白字 pill，2.6 秒消失，
          用户来不及看清「哪里错、怎么改」，所以这里分开处理。 */}
      {toast?.kind === "ok" && (
        <div className="fixed left-1/2 top-16 z-[60] -translate-x-1/2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-medium text-white shadow-warm-lg">
          {toast.text}
        </div>
      )}

      {/* 编排提醒（非阻断）：画布能保存能运行，但有值得注意的拓扑问题。琥珀色、
          不自动消失，与失败的红色卡片区分开 —— 它是「建议照做」，不是「做错了」。 */}
      {toast?.kind === "warn" && (
        <div
          role="alert"
          className="fixed left-1/2 top-16 z-[60] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-amber-200 bg-white p-4 shadow-2xl dark:border-amber-500/30 dark:bg-[#151e2a]"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800 dark:text-stone-100">{toast.title || "编排提醒"}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-slate-600 dark:text-stone-300">
                {toast.text}
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={closeToast}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {friendlyError && (
        <div
          role="alert"
          className="fixed left-1/2 top-16 z-[60] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-red-200 bg-white p-4 shadow-2xl dark:border-red-500/30 dark:bg-[#151e2a]"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800 dark:text-stone-100">{friendlyError.title}</p>
              {friendlyError.detail && (
                <p className="mt-1 break-words text-[13px] leading-5 text-slate-600 dark:text-stone-300">
                  {friendlyError.detail}
                </p>
              )}
              {friendlyError.hint && (
                // hint 里用 \n 分条（网络类错误要给 3-4 步排查，挤成一行没法读）。
                // 外层用 div 而非 p：p 里塞 p 会被浏览器自动闭合，样式全丢。
                <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[12px] leading-5 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                  <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div className="min-w-0 space-y-0.5 break-words">
                    {friendlyError.hint.split("\n").map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                </div>
              )}
              {friendlyError.nodeId && (
                <button
                  type="button"
                  onClick={() => {
                    select(friendlyError.nodeId!, true);
                    closeToast();
                  }}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-white/10 dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15"
                >
                  <Crosshair className="h-3 w-3" /> 定位到该节点
                </button>
              )}
              {/* 「连不上 / 超时 / 5xx」这类失败原样再试一次就有意义，
                  比让用户自己去猜「现在该刷新还是该改配置」直接得多 */}
              {friendlyError.retryable && toast?.title === "保存失败" && (
                <button
                  type="button"
                  onClick={() => {
                    closeToast();
                    void save();
                  }}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg bg-brand-500 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-brand-600"
                >
                  <RefreshCw className="h-3 w-3" /> 重新保存
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={closeToast}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* AI 修改对话框 */}
      <Dialog.Root
        open={aiEditOpen}
        onOpenChange={(open) => {
          if (!aiEditBusy) setAiEditOpen(open);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-[#131c28]">
            <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">
              AI 修改工作流
            </Dialog.Title>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
              告诉 AI 要怎么改；生成后先预览，确认「应用修改」才写入草稿。
            </p>
            <textarea
              autoFocus
              rows={4}
              maxLength={4000}
              className="mt-3 w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/40"
              placeholder="例如：在回答前增加知识库检索节点，并把回答节点的提示词改成基于检索资料作答。"
              value={aiEditPrompt}
              onChange={(e) => setAiEditPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submitAiEdit();
              }}
            />
            {selectedNodeId && (
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-stone-300">
                <input
                  type="checkbox"
                  checked={aiEditOnlyNode}
                  onChange={(e) => setAiEditOnlyNode(e.target.checked)}
                />
                只修改选中节点（{selectedNodeId}）
              </label>
            )}
            {aiEditError && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-600 dark:bg-red-500/15 dark:text-red-300">
                {aiEditError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={aiEditBusy}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 disabled:opacity-50 dark:border-white/10 dark:text-stone-300"
                onClick={() => setAiEditOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={aiEditBusy || !aiEditPrompt.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-700 dark:hover:bg-brand-600"
                onClick={() => void submitAiEdit()}
              >
                {aiEditBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                {aiEditBusy ? "生成中…" : "生成预览"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* 运行输入对话框 */}
      <Dialog.Root
        open={runDialogOpen}
        onOpenChange={(open) => {
          // 上传中不允许关闭：关掉后请求仍会完成，资产却没人引用，用户只会以为没传
          if (!runUploading) setRunDialogOpen(open);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-[#131c28]">
            <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">运行输入</Dialog.Title>
            <div className="mt-3 max-h-[60vh] space-y-3 overflow-y-auto pr-1">
              {(startVars || []).map((v) => (
                <div key={v.name}>
                  <Label>
                    {v.name}
                    {v.required ? " *" : ""}
                  </Label>
                  {isFileVar(v) ? (
                    <div>
                      {runFiles[v.name] ? (
                        <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-white/10">
                          {v.type === "image" ? (
                            <ImageIcon className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" />
                          ) : (
                            <FileText className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs text-slate-700 dark:text-stone-200">{runFiles[v.name]?.name}</p>
                            <p className="text-[11px] text-slate-400 dark:text-stone-500">
                              {formatFileSize(runFiles[v.name]?.size || 0)} · 上传后保留 24 小时
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label="移除文件"
                            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-stone-200"
                            onClick={() => setRunFiles((prev) => ({ ...prev, [v.name]: null }))}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-3 text-xs text-slate-500 transition hover:border-brand-400 hover:bg-brand-50 hover:text-brand-600 dark:border-white/15 dark:text-stone-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300">
                          <Upload className="h-3.5 w-3.5" />
                          选择{v.type === "image" ? "图片" : "文档"}
                          <input
                            type="file"
                            className="hidden"
                            accept={v.type === "image" ? ".png,.jpg,.jpeg,.webp" : ".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.json"}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              if (file) {
                                setRunError("");
                                setRunFiles((prev) => ({ ...prev, [v.name]: file }));
                              }
                              e.target.value = "";
                            }}
                          />
                        </label>
                      )}
                      <p className="mt-1 text-[11px] leading-4 text-slate-400 dark:text-stone-500">
                        {v.type === "image"
                          ? "支持 PNG / JPG / WEBP，单个 ≤20MB；上传时会重新编码并清除 EXIF"
                          : "支持 PDF / DOCX / PPTX / XLSX / TXT / MD / CSV / JSON，单个 ≤20MB"}
                      </p>
                    </div>
                  ) : (
                    <TextArea
                      rows={2}
                      mono
                      value={runInputs[v.name] ?? ""}
                      onChange={(val) => setRunInputs((prev) => ({ ...prev, [v.name]: val }))}
                      placeholder={v.default !== undefined && v.default !== null ? "留空则使用默认值" : ""}
                    />
                  )}
                </div>
              ))}
            </div>
            {runError && (
              <p className="mt-3 rounded-lg bg-rose-50 px-2.5 py-2 text-xs leading-5 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                {runError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={runUploading}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:text-stone-300"
                onClick={() => setRunDialogOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={runUploading}
                className="rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-brand-700 dark:hover:bg-brand-600"
                onClick={() => void submitRun()}
              >
                <span className="inline-flex items-center gap-1">
                  {runUploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                  {runUploading ? "上传中…" : "运行"}
                </span>
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* 粘贴导入对话框 */}
      <Dialog.Root open={pasteOpen} onOpenChange={setPasteOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-[#131c28]">
            <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">粘贴 DSL 导入（YAML / JSON）</Dialog.Title>
            <div className="mt-3">
              <TextArea rows={12} mono value={importText} onChange={setImportText} placeholder="kind: enjiu-workflow …" />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-white/10 dark:text-stone-300" onClick={() => setPasteOpen(false)}>
                取消
              </button>
              <button type="button" className="rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 dark:bg-brand-700 dark:hover:bg-brand-600" onClick={onImportText}>
                导入并替换画布
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* 发布二次确认：发布即上线，明确告知会作用到分享链接 / 嵌入页 / IM 渠道 */}
      <Dialog.Root open={publishConfirmOpen} onOpenChange={setPublishConfirmOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm dark:bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-[#131c28]">
            <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">
              {isPublished ? "更新发布并上线" : "发布并上线"}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-xs leading-5 text-slate-500 dark:text-stone-400">
              将发布 <span className="font-medium text-slate-700 dark:text-stone-200">v{version + 1}</span>
              ，并立即应用到线上：分享链接、嵌入页、钉钉/飞书接入都会运行这个版本。
              正在进行的对话不受影响，下一次提问才会走新版本。
            </Dialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={publishing}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 disabled:opacity-50 dark:border-white/10 dark:text-stone-300"
                onClick={() => setPublishConfirmOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={publishing}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-brand-700 dark:hover:bg-brand-600"
                onClick={() => {
                  setPublishConfirmOpen(false);
                  void onPublish();
                }}
              >
                {publishing ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                {publishing ? "发布中…" : "确认发布"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* 版本历史对话框（列表摘要 / 展开看配置 / 与上一版对比 / 回滚） */}
      <VersionHistoryDialog onRollback={onRollback} />

      {/* 全局变量编辑对话框（features.global_variables） */}
      <GlobalVariablesDialog />
    </div>
  );
}
