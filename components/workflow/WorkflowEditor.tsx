"use client";

/**
 * 工作流编辑器主组件：全屏工作台（顶栏 + 画布 + 配置抽屉 + 调试面板）。
 * 职责：自动保存、整图试运行（SSE）、发布、导入导出、版本回滚。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  ArrowLeft,
  Braces,
  ChevronDown,
  Crosshair,
  Download,
  History,
  Lightbulb,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Save,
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
import {
  ApiError,
  exportWorkflowDSLText,
  publishWorkflow,
  rollbackWorkflow,
  updateWorkflow,
  workflowRunStreamUrl,
} from "@/lib/api";
import type { GraphDSL } from "@/types/workflow";

const SAVE_DEBOUNCE_MS = 1200;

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

export default function WorkflowEditor({ initialWorkflow }: { initialWorkflow: import("@/types/workflow").WorkflowDetail }) {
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
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * 上一次「已保存/已加载」的基线：{ 属于哪份工作流, 文档签名 }。
   * 自动保存只在这之后签名真的变了才触发。见下面 effect 的说明。
   */
  const savedRef = useRef<{ id: number | null; sig: string } | null>(null);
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

  /**
   * 单次落库请求：不含并发去重，失败时不更新基线（下次改动仍会重试）。
   *
   * `force=true` 时不带 `expected_revision` —— 用户在冲突提示里明确选了「仍然覆盖」。
   */
  const performSave = useCallback(async (force = false) => {
    const st = useWorkflowStore.getState();
    if (!st.workflowId) return;
    setSaveState("saving");
    try {
      const graph = st.toGraph();
      const errors = validateGraph(graph);
      if (errors.length) {
        // 结构性错误不落库，仅提示（未连完的图允许暂存吗？——空节点列表才拦截）
        if (graph.nodes.length === 0) {
          setSaveState("error", errors[0]);
          return;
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
  const saveInFlight = useRef<Promise<void> | null>(null);
  const saveQueued = useRef(false);

  const save = useCallback(async (force = false): Promise<void> => {
    if (saveInFlight.current) {
      saveQueued.current = true;
      return saveInFlight.current;
    }
    const task = (async () => {
      try {
        do {
          saveQueued.current = false;
          await performSave(force);
        } while (saveQueued.current);
      } finally {
        saveInFlight.current = null;
      }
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
  }, [nodes, edges, wfName, wfDescription, wfIcon, features, workflowId, conflict]);

  // 弹窗点「保存」时要求立刻落库（不等自动保存防抖）。放在自动保存 effect 之后：
  // 顺手把那一轮的防抖定时器清掉，避免同一份内容连发两次 PATCH。
  const saveRequestedAt = useWorkflowStore((s) => s.saveRequestedAt);
  useEffect(() => {
    if (!saveRequestedAt) return;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    void save();
  }, [saveRequestedAt, save]);

  // ---------- 整图试运行（SSE） ----------
  const [runDialogOpen, setRunDialogOpen] = useState(false);
  const [runInputs, setRunInputs] = useState<Record<string, string>>({});

  const startVars = nodes.find((n) => n.data.nodeType === "start")?.data.data.variables as
    | { name: string; required?: boolean; default?: unknown }[]
    | undefined;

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
      await save();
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
    if (runStatus === "running") {
      abortRef.current?.abort();
      return;
    }
    warnAggregatorFeeders();
    const required = (startVars || []).filter((v) => v.required);
    if (required.length) {
      setRunInputs(Object.fromEntries(required.map((v) => [v.name, v.default !== undefined && v.default !== null ? String(v.default) : ""])));
      setRunDialogOpen(true);
    } else {
      void doRun({});
    }
  };

  const submitRun = () => {
    setRunDialogOpen(false);
    void doRun(runInputs);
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
    await save();
    warnAggregatorFeeders();
    const st = useWorkflowStore.getState();
    if (!st.workflowId) return;
    try {
      // 说明留空：后端会按图自动生成一句（如「5 个节点 · 4 条连线」）。
      // 原先这里写死「编辑器发布」，导致每条版本说明都一模一样，等于没有说明。
      const { version: v } = await publishWorkflow(st.workflowId, "");
      setMeta({ version: v, isPublished: true });
      flash("ok", `已发布版本 v${v}`);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "发布失败", "发布失败");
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
    <div className="fixed inset-0 z-40 flex flex-col bg-[#f6f3ef] dark:bg-[#16110e]">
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
        />
        {/* 版本徽标：草稿=中性灰、已发布=品牌色，配一个小圆点，一眼能分出状态。
            只改样式，isPublished / version 的取值逻辑没动。 */}
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
            isPublished
              ? "bg-brand-50 text-brand-700 ring-brand-200/80 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-500/25"
              : "bg-slate-100 text-slate-500 ring-slate-200/80 dark:bg-white/5 dark:text-stone-400 dark:ring-white/10"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPublished ? "bg-brand-500" : "bg-slate-400 dark:bg-stone-500"
            }`}
          />
          {isPublished ? `v${version} 已发布` : "草稿"}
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
              className="fixed z-50 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-warm-lg dark:border-white/10 dark:bg-stone-800"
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
          title="声明工作流运行中要用的变量（「变量赋值」节点只能改这里声明过的）"
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 hover:shadow-sm active:scale-[0.97] dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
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

        <button
          type="button"
          onClick={() => {
            void save();
            warnAggregatorFeeders();
          }}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-100 px-4 py-2 text-sm font-semibold text-brand-800 shadow-sm transition hover:bg-brand-200 hover:shadow active:scale-[0.97] dark:bg-brand-500/15 dark:text-brand-300 dark:hover:bg-brand-500/25"
          title="Ctrl+S"
        >
          <Save className="h-4 w-4" /> 保存
        </button>
        </div>

        <button
          type="button"
          onClick={onRunClick}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium text-white transition ${
            runStatus === "running" ? "bg-red-500 hover:bg-red-600" : "bg-slate-800 hover:bg-slate-900"
          }`}
          title="Ctrl+Enter"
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
          onClick={() => void onPublish()}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-700 dark:bg-brand-700 dark:hover:bg-brand-600"
        >
          发布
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
        <div className="pointer-events-none absolute inset-0 z-30">
          <DebugPanel onRerun={(inputs) => void doRun(inputs)} />
        </div>
      </div>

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
          className="fixed left-1/2 top-16 z-[60] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-amber-200 bg-white p-4 shadow-2xl dark:border-amber-500/30 dark:bg-stone-800"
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
          className="fixed left-1/2 top-16 z-[60] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-red-200 bg-white p-4 shadow-2xl dark:border-red-500/30 dark:bg-stone-800"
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

      {/* 运行输入对话框 */}
      <Dialog.Root open={runDialogOpen} onOpenChange={setRunDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(380px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-stone-800">
            <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">运行输入</Dialog.Title>
            <div className="mt-3 space-y-3">
              {(startVars || []).map((v) => (
                <div key={v.name}>
                  <Label>
                    {v.name}
                    {v.required ? " *" : ""}
                  </Label>
                  <TextArea
                    rows={2}
                    mono
                    value={runInputs[v.name] ?? ""}
                    onChange={(val) => setRunInputs((prev) => ({ ...prev, [v.name]: val }))}
                  />
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-white/10 dark:text-stone-300" onClick={() => setRunDialogOpen(false)}>
                取消
              </button>
              <button type="button" className="rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 dark:bg-brand-700 dark:hover:bg-brand-600" onClick={submitRun}>
                <span className="inline-flex items-center gap-1">
                  <Play className="h-3 w-3" /> 运行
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
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-stone-800">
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

      {/* 版本历史对话框（列表摘要 / 展开看配置 / 与上一版对比 / 回滚） */}
      <VersionHistoryDialog onRollback={onRollback} />

      {/* 全局变量编辑对话框（features.global_variables） */}
      <GlobalVariablesDialog />
    </div>
  );
}
