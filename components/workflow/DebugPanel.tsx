"use client";

/**
 * 深度调试与日志面板（可观测性核心 UI）：
 * - 执行时间轴：按 sequence 展示节点状态（绿/红/灰/琥珀）
 * - 实时日志：node.log 事件流式控制台（批量缓冲渲染，高压不卡顿）
 * - 运行历史：历次运行列表 + 节点明细 + 同输入重跑（补齐「执行 → 查看历史 → 重跑」闭环）
 * - 节点详情抽屉：【输入参数】【输出结果】【排错诊断】三 Tab（失败自动定位诊断）
 *
 * 面板默认贴底，**可以拖动（拖标题栏）与拉伸（拖上边缘向上加高 / 拖右下角）**，
 * 位置与尺寸记在 localStorage；拖歪了点标题栏右侧的「还原」回到默认贴底。
 *
 * 字号约定（2026-10 两次上调：10/11px → 12/14px → 现在 14/16px）：
 * - 标题 / 列表主文字 / 回复内容 → `text-base`（16px）
 * - 次要信息（耗时、重试、状态、错误码） → `text-sm`（14px）
 * - 等宽内容（JSON / 日志 / 堆栈） → `text-sm` + `leading-6`
 * **不要再写 `text-[10px]` / `text-[11px]` / `text-xs`**。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileWarning,
  Lightbulb,
  Loader2,
  Minimize2,
  Reply,
  SkipForward,
  X,
  Zap,
} from "lucide-react";
import { useWorkflowStore } from "@/components/workflow/store";
import { nodeMeta } from "@/components/workflow/constants";
import RunHistoryPanel from "@/components/workflow/RunHistoryPanel";
import type { RunNodeState } from "@/types/workflow";

// ---------------- 面板几何：拖动 / 缩放 ----------------
/** 面板位置与尺寸（相对画布容器的像素值） */
interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const RECT_STORAGE_KEY = "enjiu_wf_debug_panel_rect_v1";
const MIN_W = 360;
const MIN_H = 180;

// ---- 字体缩放（拖上边缘调节）----
const FONT_STORAGE_KEY = "enjiu_wf_debug_panel_font_v1";
const FONT_MIN = 0.7;
const FONT_MAX = 2.5;
/** 拖动多少像素算 1 倍字号：240px ≈ ±1.0，手感比较跟手 */
const FONT_PX_PER_UNIT = 240;

function clampFont(v: number): number {
  return Math.min(FONT_MAX, Math.max(FONT_MIN, v));
}

function loadFontScale(): number {
  if (typeof window === "undefined") return 1;
  try {
    const raw = window.localStorage.getItem(FONT_STORAGE_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n)) return clampFont(n);
  } catch {
    /* 存储不可用：用默认 1 倍 */
  }
  return 1;
}

function saveFontScale(v: number) {
  try {
    window.localStorage.setItem(FONT_STORAGE_KEY, String(v));
  } catch {
    /* 存不下就算了，不影响使用 */
  }
}

function loadRect(): PanelRect | null {
  // 服务端没有 window：首帧一律按默认贴底，水合后再读
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(RECT_STORAGE_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as PanelRect;
    if ([r.x, r.y, r.w, r.h].every((v) => typeof v === "number" && Number.isFinite(v))) {
      return r;
    }
  } catch {
    /* 存储不可用 / 脏数据：回默认贴底 */
  }
  return null;
}

function saveRect(rect: PanelRect | null) {
  try {
    if (rect) window.localStorage.setItem(RECT_STORAGE_KEY, JSON.stringify(rect));
    else window.localStorage.removeItem(RECT_STORAGE_KEY);
  } catch {
    /* 存不下就算了，不影响使用 */
  }
}

// ---------------- JSON 树 ----------------
function JsonTree({ value, depth = 0, name }: { value: unknown; depth?: number; name?: string }) {
  const [open, setOpen] = useState(depth < 2);
  const indent = { paddingLeft: depth * 16 };

  if (value === null) return <div style={indent}><span className="text-slate-400 dark:text-stone-500">{name ? `${name}: ` : ""}null</span></div>;
  if (typeof value === "string") {
    const long = value.length > 300;
    return (
      <div style={indent} className="break-all">
        {name && <span className="text-sky-600 dark:text-sky-400">{name}: </span>}
        <span className="text-emerald-700 dark:text-emerald-400">{"\u201c"}{long ? value.slice(0, 300) + "…" : value}{"\u201d"}</span>
      </div>
    );
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return (
      <div style={indent}>
        {name && <span className="text-sky-600 dark:text-sky-400">{name}: </span>}
        <span className={typeof value === "number" ? "text-violet-700 dark:text-violet-400" : "text-amber-700 dark:text-amber-300"}>{String(value)}</span>
      </div>
    );
  }
  const isArr = Array.isArray(value);
  const entries = isArr
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    return <div style={indent}><span className="text-slate-400 dark:text-stone-500">{name ? `${name}: ` : ""}{isArr ? "[]" : "{}"}</span></div>;
  }
  return (
    <div style={indent}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-left text-slate-600 dark:text-stone-300 hover:text-brand-600 dark:hover:text-brand-300">
        <span className="inline-block w-3">{open ? "▾" : "▸"}</span>
        {name && <span className="text-sky-600 dark:text-sky-400">{name}: </span>}
        <span className="text-slate-400 dark:text-stone-500">{isArr ? `Array(${entries.length})` : `{${entries.length}}`}</span>
      </button>
      {open && (
        <div className="border-l border-slate-100 dark:border-white/10 pl-1">
          {entries.map(([k, v]) => (
            <JsonTree key={k} name={k} value={v} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function PrettyJson({ data }: { data: unknown }) {
  return (
    <div className="max-h-72 overflow-auto rounded-lg bg-slate-50 dark:bg-white/5 p-2.5 font-mono text-sm leading-6">
      <JsonTree value={data} />
    </div>
  );
}

// ---------------- 时间轴行 ----------------
function statusIcon(status: string) {
  if (status === "running") return <Loader2 className="h-4 w-4 animate-spin text-amber-500 dark:text-amber-400" />;
  if (status === "succeeded") return <CheckCircle2 className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />;
  if (status === "failed") return <AlertTriangle className="h-4 w-4 text-red-500 dark:text-red-400" />;
  if (status === "skipped") return <SkipForward className="h-4 w-4 text-slate-300 dark:text-stone-600" />;
  return <span className="h-2 w-2 rounded-full bg-slate-200 dark:bg-white/10 inline-block" />;
}

function TimelineRow({ nodeId, onOpen }: { nodeId: string; onOpen: (id: string) => void }) {
  const node = useWorkflowStore((s) => s.nodes.find((n) => n.id === nodeId));
  const state = useWorkflowStore((s) => s.nodeStates[nodeId]);
  if (!node) return null;
  const meta = nodeMeta(node.data.nodeType);
  return (
    <button
      type="button"
      onClick={() => onOpen(nodeId)}
      className="flex w-full items-center gap-2 rounded-xl border border-slate-100 dark:border-white/10 px-3 py-2 text-left transition hover:border-brand-300 dark:hover:border-brand-400/50 hover:bg-brand-50/60 dark:hover:bg-brand-500/15"
    >
      {statusIcon(state?.status || "pending")}
      <span className={`flex h-4.5 w-4.5 items-center justify-center rounded ${meta.iconClass}`} style={{ height: 20, width: 20 }}>
        <meta.icon className="h-3 w-3" />
      </span>
      <span className="flex-1 truncate text-base text-slate-700 dark:text-stone-200">{node.data.title}</span>
      {state && state.retry_count ? <span className="text-sm text-amber-600 dark:text-amber-300">重试{state.retry_count}</span> : null}
      {state?.error_code ? <span className="rounded bg-red-50 dark:bg-red-500/15 px-1 text-sm text-red-600 dark:text-red-300">{state.error_code}</span> : null}
      {state?.elapsed_time !== undefined && state.status !== "pending" && (
        <span className="inline-flex items-center gap-0.5 text-sm text-slate-400 dark:text-stone-500">
          <Clock className="h-3.5 w-3.5" />
          {(state.elapsed_time * 1000).toFixed(0)}ms
        </span>
      )}
    </button>
  );
}

// ---------------- 节点详情抽屉 ----------------
function DetailDrawer({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const node = useWorkflowStore((s) => s.nodes.find((n) => n.id === nodeId));
  const state = useWorkflowStore((s) => s.nodeStates[nodeId]);
  const [tab, setTab] = useState<"inputs" | "outputs" | "diagnosis">("inputs");

  useEffect(() => {
    // 失败节点自动定位到排错诊断 Tab
    if (state?.status === "failed") setTab("diagnosis");
  }, [state?.status, nodeId]);

  if (!node) return null;
  const meta = nodeMeta(node.data.nodeType);

  const tabs = [
    { key: "inputs" as const, label: "输入参数" },
    { key: "outputs" as const, label: "输出结果" },
    { key: "diagnosis" as const, label: "排错诊断" },
  ];

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 px-4 py-2.5">
        <span className={`flex h-6 w-6 items-center justify-center rounded ${meta.iconClass}`}>
          <meta.icon className="h-3.5 w-3.5" />
        </span>
        <span className="text-base font-semibold text-slate-700 dark:text-stone-200">{node.data.title}</span>
        {state?.retry_count ? <span className="rounded bg-amber-50 dark:bg-amber-500/15 px-1.5 text-sm text-amber-600 dark:text-amber-300">重试 {state.retry_count} 次</span> : null}
        <div className="flex-1" />
        <button type="button" onClick={onClose} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="flex gap-1 border-b border-slate-100 dark:border-white/10 px-4 py-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              tab === t.key ? "bg-brand-600 dark:bg-brand-700 text-white" : t.key === "diagnosis" && state?.status === "failed" ? "bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-300" : "text-slate-500 dark:text-stone-400 hover:bg-slate-100 dark:hover:bg-white/10"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 space-y-2.5 overflow-y-auto p-4 text-base">
        {tab === "inputs" && (
          state?.inputs && Object.keys(state.inputs).length > 0 ? (
            <PrettyJson data={state.inputs} />
          ) : (
            <p className="py-4 text-center text-slate-400 dark:text-stone-500">暂无输入快照（节点尚未执行或无上游变量）</p>
          )
        )}
        {tab === "outputs" && (
          state?.outputs && Object.keys(state.outputs).length > 0 ? (
            <PrettyJson data={state.outputs} />
          ) : (
            <p className="py-4 text-center text-slate-400 dark:text-stone-500">暂无输出（节点尚未完成）</p>
          )
        )}
        {tab === "diagnosis" && (
          <DiagnosisView state={state} />
        )}
      </div>
    </div>
  );
}

function DiagnosisView({ state }: { state: RunNodeState | undefined }) {
  if (!state || state.status === "pending") {
    return <p className="py-4 text-center text-slate-400 dark:text-stone-500">节点尚未执行</p>;
  }
  if (state.status !== "failed") {
    return (
      <div className="space-y-2.5">
        <p className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4" /> 执行成功，无异常
        </p>
        {state.step_logs && state.step_logs.length > 0 && <StepLogList logs={state.step_logs} />}
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/15 p-3">
        <p className="flex items-center gap-1.5 text-base font-semibold text-red-700 dark:text-red-300">
          <FileWarning className="h-4 w-4" />
          {state.error_code || "UNKNOWN_ERROR"}
        </p>
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-red-600 dark:text-red-300">{state.error}</p>
      </div>
      {state.error_suggestion && (
        <div className="rounded-xl border border-sky-100 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/15 p-3">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-sky-700 dark:text-sky-400">
            <Lightbulb className="h-4 w-4" /> 排错建议
          </p>
          <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-sky-700 dark:text-sky-400">{state.error_suggestion}</p>
        </div>
      )}
      {state.error_detail && Object.keys(state.error_detail).length > 0 && (
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-400 dark:text-stone-500">错误上下文</p>
          <PrettyJson data={state.error_detail} />
        </div>
      )}
      {state.step_logs && state.step_logs.length > 0 && <StepLogList logs={state.step_logs} />}
      {state.stack_trace && (
        <details className="rounded-xl border border-slate-200 dark:border-white/10">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-600 dark:text-stone-300">原始堆栈（点击展开）</summary>
          <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap border-t border-slate-100 dark:border-white/10 bg-slate-900 p-2.5 font-mono text-sm leading-6 text-slate-100">
            {state.stack_trace}
          </pre>
        </details>
      )}
    </div>
  );
}

function StepLogList({ logs }: { logs: { ts: number; level: string; message: string }[] }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-white/10">
      <p className="border-b border-slate-100 dark:border-white/10 px-3 py-1.5 text-sm font-medium text-slate-400 dark:text-stone-500">节点内打点</p>
      <div className="max-h-40 overflow-y-auto p-2">
        {logs.map((l, i) => (
          <div key={i} className="flex gap-2 px-1 py-0.5 font-mono text-sm">
            <span className="shrink-0 text-slate-300 dark:text-stone-600">{new Date(l.ts * 1000).toLocaleTimeString("zh-CN", { hour12: false })}</span>
            <span className={`shrink-0 ${l.level === "error" ? "text-red-500 dark:text-red-400" : l.level === "warn" ? "text-amber-500 dark:text-amber-400" : "text-emerald-500 dark:text-emerald-400"}`}>
              {l.level.toUpperCase()}
            </span>
            <span className="text-slate-600 dark:text-stone-300">{l.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------- 主面板 ----------------
export interface DebugPanelProps {
  /** 用某次运行的输入重跑（运行历史 Tab 用；不传则不显示「重跑」按钮） */
  onRerun?: (inputs: Record<string, unknown>) => void;
}

export default function DebugPanel({ onRerun }: DebugPanelProps = {}) {
  const debugOpen = useWorkflowStore((s) => s.debugOpen);
  const setDebugOpen = useWorkflowStore((s) => s.setDebugOpen);
  const view = useWorkflowStore((s) => s.debugView);
  const setView = useWorkflowStore((s) => s.setDebugView);
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const runStatus = useWorkflowStore((s) => s.runStatus);
  const runInfo = useWorkflowStore((s) => s.runInfo);
  const nodeStates = useWorkflowStore((s) => s.nodeStates);
  const nodes = useWorkflowStore((s) => s.nodes);
  const liveLogs = useWorkflowStore((s) => s.liveLogs);
  const answerText = useWorkflowStore((s) => s.answerText);
  const selectedLogNodeId = useWorkflowStore((s) => s.selectedLogNodeId);
  const setSelectedLogNode = useWorkflowStore((s) => s.setSelectedLogNode);
  const [expanded, setExpanded] = useState(true);
  const logBoxRef = useRef<HTMLDivElement>(null);

  // ---- 拖动 / 缩放 ----
  // rect 为 null = 默认贴底（用 class 定位）；一旦拖动或改尺寸就切到显式像素定位。
  const [rect, setRect] = useState<PanelRect | null>(loadRect);
  /** 字体倍率：拖面板上边缘调它（往上变大 / 往下变小） */
  const [fontScale, setFontScale] = useState<number>(loadFontScale);
  const panelRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<{
    mode: "move" | "resize" | "font";
    sx: number;
    sy: number;
    base: PanelRect;
    baseScale: number;
  } | null>(null);

  /** 面板当前的实际几何（相对定位父容器） */
  const measure = (): PanelRect | null => {
    const el = panelRef.current;
    if (!el) return null;
    const parent = el.offsetParent as HTMLElement | null;
    const pr = parent?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: r.left - (pr?.left ?? 0), y: r.top - (pr?.top ?? 0), w: r.width, h: r.height };
  };

  /** 定位父容器的可用尺寸 */
  const bounds = () => {
    const parent = panelRef.current?.offsetParent as HTMLElement | null;
    return { w: parent?.clientWidth ?? 0, h: parent?.clientHeight ?? 0 };
  };

  const startGesture = (e: React.PointerEvent, mode: "move" | "resize" | "font") => {
    // 标题栏上还有一堆按钮：从按钮上按下时不启动拖动
    if (mode === "move" && (e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    const base = rect ?? measure();
    if (!base) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gestureRef.current = { mode, sx: e.clientX, sy: e.clientY, base, baseScale: fontScale };
    // 字体缩放不动面板几何，所以不必把贴底切成像素定位
    if (mode !== "font" && !rect) setRect(base);
  };

  const moveGesture = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    if (!g) return;
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    const b = bounds();
    if (g.mode === "font") {
      // 向上拖（dy 为负）→ 倍率变大；向下拖 → 变小
      setFontScale(clampFont(g.baseScale - dy / FONT_PX_PER_UNIT));
    } else if (g.mode === "move") {
      setRect({
        ...g.base,
        x: Math.min(Math.max(0, g.base.x + dx), Math.max(0, b.w - g.base.w)),
        y: Math.min(Math.max(0, g.base.y + dy), Math.max(0, b.h - g.base.h)),
      });
    } else {
      setRect({
        ...g.base,
        w: Math.min(Math.max(MIN_W, g.base.w + dx), Math.max(MIN_W, b.w - g.base.x)),
        h: Math.min(Math.max(MIN_H, g.base.h + dy), Math.max(MIN_H, b.h - g.base.y)),
      });
    }
  };

  const endGesture = (e: React.PointerEvent) => {
    if (!gestureRef.current) return;
    gestureRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* 指针早已释放：忽略 */
    }
  };

  /** 还原默认：位置回贴底、字体回 1 倍 */
  const resetLayout = () => {
    setRect(null);
    saveRect(null);
    setFontScale(1);
    saveFontScale(1);
  };

  const fontChanged = Math.abs(fontScale - 1) > 0.01;
  const layoutChanged = Boolean(rect) || fontChanged;

  // 拖动过程中不写存储（一次拖动会触发几十次），停手 300ms 后再落盘
  useEffect(() => {
    if (!rect) return;
    const timer = window.setTimeout(() => saveRect(rect), 300);
    return () => window.clearTimeout(timer);
  }, [rect]);

  // 字体倍率同理：拖动中不写，停手后再落盘
  useEffect(() => {
    const timer = window.setTimeout(() => saveFontScale(fontScale), 300);
    return () => window.clearTimeout(timer);
  }, [fontScale]);

  // 窗口变小后把面板拉回可视区，避免它飘到画布外面
  useEffect(() => {
    const clamp = () => {
      const b = bounds();
      if (!b.w || !b.h) return;
      setRect((r) =>
        r
          ? {
              x: Math.min(Math.max(0, r.x), Math.max(0, b.w - r.w)),
              y: Math.min(Math.max(0, r.y), Math.max(0, b.h - r.h)),
              w: Math.min(r.w, b.w),
              h: Math.min(r.h, b.h),
            }
          : r,
      );
    };
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, []);

  const executedNodeIds = useMemo(
    () =>
      nodes
        .map((n) => n.id)
        .filter((id) => nodeStates[id] && nodeStates[id].status !== "pending")
        .sort((a, b) => (nodeStates[a]?.sequence || 0) - (nodeStates[b]?.sequence || 0)),
    [nodes, nodeStates],
  );

  // 日志自动滚动
  useEffect(() => {
    if (view === "logs" && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [liveLogs, view]);

  if (!debugOpen) return null;

  return (
    <div
      ref={panelRef}
      onPointerMove={moveGesture}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      style={rect ? { left: rect.x, top: rect.y, width: rect.w, height: rect.h } : undefined}
      className={
        rect
          ? "pointer-events-auto absolute z-30 flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-white/10 shadow-warm-lg backdrop-blur"
          : "pointer-events-auto absolute bottom-5 left-5 right-5 z-30 flex max-h-[72%] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-white/10 shadow-warm-lg backdrop-blur"
      }
    >
      <header
        onPointerDown={(e) => startGesture(e, "move")}
        title="按住拖动面板"
        style={{ zoom: fontScale }}
        className="flex cursor-grab touch-none select-none items-center gap-2 border-b border-slate-100 px-4 py-2.5 active:cursor-grabbing dark:border-white/10"
      >
        <Zap className={`h-4 w-4 ${runStatus === "running" ? "animate-pulse text-amber-500 dark:text-amber-400" : "text-brand-500 dark:text-brand-400"}`} />
        <span className="shrink-0 text-base font-semibold text-slate-700 dark:text-stone-200">运行调试</span>
        {runStatus === "running" && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-500 dark:text-amber-400" />}
        {runStatus === "done" && (
          <span className="inline-flex min-w-0 items-center gap-2 text-sm text-slate-500 dark:text-stone-400">
            {runInfo.status === "succeeded" && (
              <span className="inline-flex shrink-0 items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" /> 成功
              </span>
            )}
            {runInfo.status === "failed" && (
              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-300">
                <AlertTriangle className="h-3.5 w-3.5" /> 失败
                {runInfo.errorCode && (
                  <span className="rounded bg-red-50 dark:bg-red-500/15 px-1 font-mono text-sm">{runInfo.errorCode}</span>
                )}
              </span>
            )}
            {runInfo.status === "stopped" && <span className="text-slate-400 dark:text-stone-500">已停止</span>}
            {runInfo.elapsedTime !== undefined && `${(runInfo.elapsedTime * 1000).toFixed(0)}ms`}
            {runInfo.totalTokens ? `· ${runInfo.totalTokens} tokens` : ""}
          </span>
        )}
        {runInfo.error && <span className="min-w-0 truncate text-sm text-red-500 dark:text-red-400">{runInfo.error}</span>}
        <div className="flex-1" />
        {runInfo.outputs && Object.keys(runInfo.outputs).length > 0 && (
          <pre className="hidden max-w-md overflow-x-auto whitespace-pre-wrap rounded-lg bg-emerald-50 dark:bg-emerald-500/15 px-2 py-1 font-mono text-sm text-emerald-700 dark:text-emerald-400 md:block">
            {JSON.stringify(runInfo.outputs)}
          </pre>
        )}
        <div className="flex shrink-0 overflow-hidden rounded-lg border border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setView("timeline")}
            className={`px-2.5 py-1 text-sm ${view === "timeline" ? "bg-brand-600 dark:bg-brand-700 text-white" : "text-slate-500 dark:text-stone-400"}`}
          >
            时间轴
          </button>
          <button
            type="button"
            onClick={() => setView("logs")}
            className={`px-2.5 py-1 text-sm ${view === "logs" ? "bg-brand-600 dark:bg-brand-700 text-white" : "text-slate-500 dark:text-stone-400"}`}
          >
            实时日志
          </button>
          <button
            type="button"
            onClick={() => setView("history")}
            className={`px-2.5 py-1 text-sm ${view === "history" ? "bg-brand-600 dark:bg-brand-700 text-white" : "text-slate-500 dark:text-stone-400"}`}
          >
            运行历史
          </button>
        </div>
        {fontChanged && (
          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-sm tabular-nums text-slate-500 dark:bg-white/10 dark:text-stone-400">
            {Math.round(fontScale * 100)}%
          </span>
        )}
        {layoutChanged && (
          <button
            type="button"
            onClick={resetLayout}
            title="还原默认（位置 + 字体大小）"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:text-stone-500 dark:hover:bg-white/10"
          >
            <Minimize2 className="h-4 w-4" />
          </button>
        )}
        <button type="button" onClick={() => setExpanded((v) => !v)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => setDebugOpen(false)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* 上边缘：**字体缩放**把手。
          向上拖 = 内容整体放大，向下拖 = 缩小。
          它压在标题栏顶部、且**不在 <header> 里** —— 所以从它按下走的是缩放，
          不会触发标题栏的拖动（事件不会冒泡到 header）。 */}
      <div
        onPointerDown={(e) => startGesture(e, "font")}
        title="向上拖动放大字体，向下拖动缩小"
        className="group absolute left-0 right-0 top-0 z-10 flex h-2.5 cursor-ns-resize touch-none items-start justify-center"
      >
        <span className="mt-0.5 h-1 w-12 rounded-full bg-slate-300/80 transition group-hover:bg-brand-500 dark:bg-white/20 dark:group-hover:bg-brand-400" />
      </div>

      {expanded && (
        // 外层是**不受缩放影响**的滚动容器，内层才套 zoom：
        // zoom 套在 flex-1 元素上会让它的盒尺寸也一起放大，面板会被撑破。
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div style={{ zoom: fontScale }} className="p-4">
          {answerText && (
            <div className="mb-3 rounded-xl border border-brand-200 dark:border-brand-500/30 bg-brand-50/70 dark:bg-brand-500/15 p-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-brand-600 dark:text-brand-300">
                <Reply className="h-3.5 w-3.5" /> 直接回复（流式）
              </p>
              <p className="whitespace-pre-wrap text-base leading-6 text-slate-800 dark:text-stone-200">{answerText}</p>
            </div>
          )}
          {view === "timeline" ? (
            <div className="grid gap-2 lg:grid-cols-2">
              {runStatus === "idle" && <p className="col-span-full py-6 text-center text-base text-slate-400 dark:text-stone-500">点击顶部「试运行」开始整图调试；点击节点行查看输入/输出/排错诊断</p>}              {executedNodeIds.length === 0 && runStatus === "done" && (
                <p className="col-span-full py-6 text-center text-base text-slate-400 dark:text-stone-500">没有节点执行记录</p>
              )}
              {executedNodeIds.map((id) => (
                <TimelineRow key={id} nodeId={id} onOpen={(nid) => setSelectedLogNode(nid)} />
              ))}
            </div>
          ) : view === "logs" ? (
            <div ref={logBoxRef} className="h-full max-h-64 overflow-y-auto rounded-xl bg-slate-900 p-2.5 font-mono text-sm leading-6">
              {liveLogs.length === 0 && <p className="py-4 text-center text-slate-500 dark:text-stone-400">暂无日志（试运行时实时输出每一步打点）</p>}
              {liveLogs.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <span className="shrink-0 text-slate-500 dark:text-stone-400">{new Date(l.ts * 1000).toLocaleTimeString("zh-CN", { hour12: false })}</span>
                  <span className="shrink-0 text-sky-400">[{l.node_title}]</span>
                  <span className={`shrink-0 ${l.level === "error" ? "text-red-400" : l.level === "warn" ? "text-amber-400" : "text-emerald-400"}`}>
                    {l.level.toUpperCase()}
                  </span>
                  <span className="text-slate-200">{l.message}</span>
                </div>
              ))}
            </div>
          ) : (
            <RunHistoryPanel workflowId={workflowId} onRerun={onRerun} />
          )}
        </div>
      )}

      {/* 右下角拉伸把手 */}
      <div
        onPointerDown={(e) => startGesture(e, "resize")}
        title="拖动调整面板大小"
        className="absolute bottom-0 right-0 flex h-5 w-5 cursor-nwse-resize touch-none items-end justify-end p-1 text-slate-300 transition hover:text-brand-500 dark:text-stone-600 dark:hover:text-brand-400"
      >
        <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <path d="M9 1 1 9" />
          <path d="M9 5 5 9" />
        </svg>
      </div>

      {/* 节点详情抽屉 */}
      <Dialog.Root open={selectedLogNodeId !== null} onOpenChange={(o) => !o && setSelectedLogNode(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/20 dark:bg-black/60" />
          <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-full flex-col bg-white sm:w-[480px] dark:bg-[#1e1815] shadow-2xl outline-none">
            <Dialog.Title className="sr-only">节点执行详情</Dialog.Title>
            {selectedLogNodeId && <DetailDrawer nodeId={selectedLogNodeId} onClose={() => setSelectedLogNode(null)} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
