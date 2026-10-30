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
import type { ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Eye,
  FileWarning,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Reply,
  SkipForward,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { useWorkflowStore } from "@/components/workflow/store";
import {
  CONDITION_OPERATORS, nodeMeta } from "@/components/workflow/constants";
import RunHistoryPanel from "@/components/workflow/RunHistoryPanel";
import { errorCodeLabel } from "@/components/workflow/error-message";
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
      {state?.error_code ? (
        <span
          title={errorCodeLabel(state.error_code) || "内部错误码（供排查参考）"}
          className="rounded bg-red-50 dark:bg-red-500/15 px-1 text-sm text-red-600 dark:text-red-300"
        >
          {state.error_code}
        </span>
      ) : null}
      {state?.elapsed_time !== undefined && state.status !== "pending" && (
        <span className="inline-flex items-center gap-0.5 text-sm text-slate-400 dark:text-stone-500">
          <Clock className="h-3.5 w-3.5" />
          {(state.elapsed_time * 1000).toFixed(0)}ms
        </span>
      )}
    </button>
  );
}

// ---------------- 执行元数据 ----------------
/** 条件分支节点 evaluated 里每条条件的形状（见后端 IfElseExecutor 的 metadata） */
interface EvaluatedCondition {
  left?: unknown;
  operator?: string;
  right?: unknown;
  passed?: boolean;
}
interface EvaluatedCase {
  case_id: string;
  title?: string;
  passed?: boolean;
  conditions?: EvaluatedCondition[];
}

/** 不需要右值的运算符（与条件分支面板里「隐藏右值框」的判断保持一致） */
const NO_RIGHT_OPS = new Set(["empty", "not_empty", "null", "not_null", "true", "false"]);

// —— 通用字段名 → 中文（覆盖所有节点 execution_metadata 里的 key）——
const META_LABELS: Record<string, string> = {
  // 请求类（HTTP / 工具调用）
  method: "请求方法",
  url: "请求地址",
  actual_url: "实际请求地址",
  response_bytes: "响应大小",
  headers: "请求头（已掩码）",
  params: "查询参数",
  body_type: "正文类型",
  body: "请求正文",
  response_key: "取响应字段",
  auth_type: "认证方式",
  // 能力调用（MCP / 技能包）
  source: "调用来源",
  server_id: "服务器 ID",
  server_name: "MCP 服务器",
  tool_id: "工具 ID",
  tool_name: "MCP 工具",
  argument_keys: "参数名",
  skill_id: "技能包 ID",
  skill_name: "技能包",
  execution_mode: "执行方式",
  script_path: "技能脚本",
  script_args: "脚本参数",
  sandbox_id: "沙箱 ID",
  execution_backend: "执行后端",
  output_truncated: "输出已截断",
  exit_code: "退出码",
  input_chars: "输入字数",
  script_count: "脚本数",
  scripts_skipped: "跳过脚本",
  scripts_enabled: "脚本开关",
  duration_ms: "耗时（毫秒）",
  // 模型类（LLM / 分类 / 提取）
  model: "模型",
  provider: "服务商",
  stream: "流式输出",
  is_result: "最终结果",
  temperature: "温度",
  system_prompt: "系统提示词",
  prompt: "提示词",
  finish_reason: "结束原因",
  usage: "Token 用量",
  // 知识库检索
  kb_id: "知识库",
  query: "查询内容",
  top_k: "召回条数",
  score_threshold: "分数阈值",
  max_chars: "最大字符数",
  raw_hit_count: "原始命中数",
  filtered_by_threshold: "被阈值过滤数",
  // 分类 / 提取
  branch: "走的分支",
  classes: "候选类别",
  raw_output: "模型原文",
  fields: "提取字段",
  input: "输入内容",
  // 代码执行
  language: "语言",
  logs: "日志",
  timeout: "超时（秒）",
  download_timeout: "下载超时（秒）",
  parse_timeout: "解析超时（秒）",
  // 变量赋值 / 聚合
  target: "目标变量",
  action: "操作",
  variable_type: "变量类型",
  refs: "候选变量",
  tried: "尝试过的变量",
  chosen: "最终采用",
  // 迭代
  items_count: "条目数",
  concurrency: "并发",
  error_policy: "失败策略",
  error_count: "失败次数",
  truncated: "已截断",
  input_items: "输入条目数",
  input_count: "输入条数",
  // 列表操作
  steps: "操作步骤",
  // 文档提取
  bytes: "文件大小",
  content_length: "内容长度",
  download_truncated: "下载被截断",
  // 开始 / 结束 / 回复 / 模板
  declared: "声明变量数",
  output_names: "输出字段",
  char_count: "字符数",
  // 引擎附加
  skip_reason: "跳过原因",
};

/** 需要按「字节」格式化的数值字段 */
const BYTE_KEYS = new Set(["response_bytes", "bytes", "content_length"]);
/** 变量赋值节点 action 的人话 */
const ASSIGN_ACTIONS: Record<string, string> = {
  overwrite: "覆盖",
  append: "追加",
  increment: "自增",
  decrement: "自减",
};
/** 引擎打的跳过原因（英文枚举） */
const SKIP_REASON_LABELS: Record<string, string> = {
  no_active_upstream: "上游分支未激活（走了别的分支）",
  cancelled: "被取消",
  run_aborted: "运行中止",
};

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/** 长文本折叠：默认前 200 字，点开看全量 */
function ExpandableText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const TRUNC = 200;
  if (text.length <= TRUNC) return <>{text}</>;
  return (
    <span>
      {open ? text : `${text.slice(0, TRUNC)}…`}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="ml-1 text-xs text-brand-600 underline-offset-2 hover:underline dark:text-brand-400"
      >
        {open ? "收起" : `展开（共 ${text.length} 字）`}
      </button>
    </span>
  );
}

/** 值格式化：布尔→是/否、字节→KB/MB、空→（空）、长文本折叠、对象/数组转 JSON */
function fmtMetaValue(key: string, v: unknown): ReactNode {
  if (v === null || v === undefined) {
    return <span className="italic text-slate-400 dark:text-stone-500">（空）</span>;
  }
  if (typeof v === "boolean") return v ? "是" : "否";
  if (typeof v === "number") {
    if (BYTE_KEYS.has(key)) return fmtBytes(v);
    return String(v);
  }
  if (typeof v === "string") {
    if (v === "") return <span className="italic text-slate-400 dark:text-stone-500">（空）</span>;
    if (key === "skip_reason") return SKIP_REASON_LABELS[v] ?? v;
    if (key === "action") return ASSIGN_ACTIONS[v] ?? v;
    return <ExpandableText text={v} />;
  }
  // 对象 / 数组
  return <ExpandableText text={JSON.stringify(v)} />;
}

/** 把 metadata 里的 inputs.* 拍平到顶层（多数节点把关键信息塞在 inputs 里） */
function flattenMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k === "inputs" && v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** 各节点的「一句话摘要」；没有专属摘要时返回 null（走键值清单） */
function nodeSummary(nodeType: string, flat: Record<string, unknown>): ReactNode | null {
  const s = (k: string) => (flat[k] === undefined || flat[k] === null ? "" : String(flat[k]));
  const b = (k: string) => (flat[k] === true ? "是" : flat[k] === false ? "否" : "—");
  switch (nodeType) {
    case "http_request":
      return (
        <span>
          <b>{s("method") || "GET"}</b> 请求 · {s("url") || s("actual_url") || "—"} · 响应 {fmtBytes(Number(flat.response_bytes ?? 0))}
        </span>
      );
    case "tool_call": {
      const source = s("source");
      if (source === "mcp") {
        return (
          <span>
            MCP <b>{s("server_name") || "—"}</b> · {s("tool_name") || "—"}
            {flat.duration_ms !== undefined ? ` · 耗时 ${s("duration_ms")}ms` : ""}
          </span>
        );
      }
      if (source === "skill") {
        if (s("execution_mode") === "script") {
          return (
            <span>
              技能 <b>{s("skill_name") || "—"}</b> · 脚本 {s("script_path") || "—"}
              {flat.exit_code !== undefined ? ` · 退出码 ${s("exit_code")}` : ""}
              {flat.duration_ms !== undefined ? ` · 耗时 ${s("duration_ms")}ms` : ""}
            </span>
          );
        }
        return (
          <span>
            技能 <b>{s("skill_name") || "—"}</b> · 模型 {s("model") || "—"}
            {flat.duration_ms !== undefined ? ` · 耗时 ${s("duration_ms")}ms` : ""}
          </span>
        );
      }
      return (
        <span>
          <b>{s("method") || "GET"}</b> 请求 · {s("url") || s("actual_url") || "—"} · 响应 {fmtBytes(Number(flat.response_bytes ?? 0))}
        </span>
      );
    }
    case "knowledge_retrieval":
      return (
        <span>
          召回 <b>{s("raw_hit_count") || "0"}</b> 条
          {Number(flat.filtered_by_threshold) > 0 ? `，其中 ${s("filtered_by_threshold")} 条被分数阈值过滤` : ""}
          {` · TopK ${s("top_k") || "—"} / 阈值 ${s("score_threshold") || "—"}`}
        </span>
      );
    case "llm":
      return (
        <span>
          模型 <b>{s("model") || "—"}</b> · 温度 {s("temperature") || "—"} · 流式 {b("stream")} · 最终结果 {b("is_result")}
        </span>
      );
    case "question_classifier":
      return (
        <span>
          分到「<b>{s("branch") || "否则"}</b>」· 模型 {s("model") || "—"}
        </span>
      );
    case "extractor":
      return <span>提取 <b>{Array.isArray(flat.fields) ? (flat.fields as unknown[]).length : "—"}</b> 个字段</span>;
    case "code":
      return (
        <span>
          <b>{s("language") || "—"}</b> · {Array.isArray(flat.logs) ? `${(flat.logs as unknown[]).length} 条日志` : "日志"}
        </span>
      );
    case "variable_assigner":
      return (
        <span>
          {ASSIGN_ACTIONS[s("action")] || s("action") || "赋值"} 变量「<b>{s("target") || "—"}</b>」
        </span>
      );
    case "aggregator":
      return <span>按优先级取第一个非空 → 「{s("chosen") || "（都没取到）"}」</span>;
    case "iteration":
      return (
        <span>
          共 <b>{s("items_count") || "—"}</b> 条 · 并发 {s("concurrency") || "—"} · 失败 {s("error_count") || "0"}
          {flat.truncated ? " · 已截断" : ""}
        </span>
      );
    case "list_operator":
      return <span>输入 <b>{s("input_count") || "—"}</b> 条</span>;
    case "document_extractor":
      return (
        <span>
          文件 {fmtBytes(Number(flat.bytes ?? 0))} · {flat.truncated ? "内容已截断" : "内容未截断"}
        </span>
      );
    case "start":
      return <span>接收 <b>{s("declared") || "—"}</b> 个输入</span>;
    case "end":
      return <span>输出 <b>{Array.isArray(flat.output_names) ? (flat.output_names as unknown[]).length : "—"}</b> 个字段</span>;
    case "answer":
      return <span>回复 {s("char_count") || "—"} 字 · 流式 {b("stream")}</span>;
    default:
      return null;
  }
}

/**
 * 执行元数据（执行器自己写的附加信息）。
 *
 * 分层展示，让用户一眼看懂：
 *  1. 条件分支节点（有 branch + evaluated）→ 走专有的「走了哪条分支 + 逐条求值」渲染；
 *  2. 其它节点 → 先给一句人话摘要，再列「字段名→中文」的键值清单，长内容折叠可展开；
 *  3. 底部保留「原始 JSON」折叠区（默认收起，供排查）。
 */
export function MetadataView({
  nodeType,
  metadata,
}: {
  nodeType?: string;
  metadata?: Record<string, unknown> | null;
}) {
  if (!metadata || Object.keys(metadata).length === 0) {
    return <p className="py-4 text-center text-slate-400 dark:text-stone-500">该节点没有执行元数据</p>;
  }

  const branch = typeof metadata.branch === "string" ? metadata.branch : null;
  const evaluated = Array.isArray(metadata.evaluated) ? (metadata.evaluated as EvaluatedCase[]) : null;

  // —— 条件分支节点：专有渲染 ——
  if (branch && evaluated) {
    const opLabel = (key?: string) => CONDITION_OPERATORS.find((o) => o.value === key)?.label ?? key ?? "";
    const show = (v: unknown) => {
      if (v === null || v === undefined) return "（空）";
      if (typeof v === "object") return JSON.stringify(v);
      return String(v) === "" ? "（空）" : String(v);
    };
    const takenCase = branch === "else" ? null : evaluated.find((c) => `case-${c.case_id}` === branch);
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-brand-200/70 bg-brand-50/60 px-3 py-2 dark:border-brand-500/30 dark:bg-brand-500/10">
          <p className="text-sm text-slate-500 dark:text-stone-400">走的分支</p>
          <p className="mt-0.5 text-base font-semibold text-brand-700 dark:text-brand-300">
            {branch === "else" ? "否则" : `${takenCase?.title || branch}（${branch}）`}
          </p>
        </div>
        {evaluated.map((c) => (
          <div key={c.case_id} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded px-1.5 py-0.5 text-sm font-medium ${
                  c.passed
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-stone-400"
                }`}
              >
                {c.passed ? "命中" : "未命中"}
              </span>
              <span className="text-sm font-medium text-slate-700 dark:text-stone-200">{c.title || c.case_id}</span>
              <span className="font-mono text-[11px] text-slate-400 dark:text-stone-500">case-{c.case_id}</span>
            </div>
            {(c.conditions ?? []).map((cond, i) => (
              <div key={i} className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm">
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-white/10 dark:text-stone-200">
                  {show(cond.left)}
                </code>
                <span className="text-slate-500 dark:text-stone-400">{opLabel(cond.operator)}</span>
                {!NO_RIGHT_OPS.has(cond.operator ?? "") && (
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-white/10 dark:text-stone-200">
                    {show(cond.right)}
                  </code>
                )}
                <span className={cond.passed ? "text-emerald-600 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}>
                  {cond.passed ? "通过" : "不通过"}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  // —— 其它节点：摘要 + 中文键值清单 + 原始 JSON ——
  const flat = flattenMeta(metadata);
  const summary = nodeType ? nodeSummary(nodeType, flat) : null;
  const entries = Object.entries(flat);

  return (
    <div className="space-y-3">
      {summary && (
        <div className="rounded-xl border border-brand-200/70 bg-brand-50/60 px-3 py-2 text-sm leading-6 text-slate-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-stone-200">
          {summary}
        </div>
      )}

      {entries.length > 0 && (
        <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
          <p className="text-sm font-medium text-slate-600 dark:text-stone-300">执行信息</p>
          <div className="mt-1.5 space-y-1.5">
            {entries.map(([k, v]) => (
              <div key={k} className="flex gap-2 text-sm">
                <span className="w-32 shrink-0 text-slate-500 dark:text-stone-400">{META_LABELS[k] ?? k}</span>
                <span className="min-w-0 flex-1 break-all text-slate-800 dark:text-stone-200">{fmtMetaValue(k, v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <details className="rounded-xl border border-slate-200 dark:border-white/10">
        <summary className="cursor-pointer select-none px-3 py-2 text-sm text-slate-500 dark:text-stone-400 hover:text-slate-700 dark:hover:text-stone-200">
          原始 JSON（排查用）
        </summary>
        <div className="max-h-72 overflow-auto px-2 pb-2">
          <PrettyJson data={metadata} />
        </div>
      </details>
    </div>
  );
}


// ---------------- 节点详情抽屉 ----------------
function DetailDrawer({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const node = useWorkflowStore((s) => s.nodes.find((n) => n.id === nodeId));
  const state = useWorkflowStore((s) => s.nodeStates[nodeId]);
  const [tab, setTab] = useState<"inputs" | "outputs" | "metadata" | "diagnosis">("inputs");

  useEffect(() => {
    // 失败节点自动定位到排错诊断 Tab
    if (state?.status === "failed") setTab("diagnosis");
  }, [state?.status, nodeId]);

  useEffect(() => {
    // 条件分支节点没有任何输出变量，它的「结果」就是走了哪条分支 —— 那信息在 metadata 里，
    // 所以打开它时默认停在「执行元数据」，不用用户再点一下。
    if (node?.data.nodeType === "if_else" && state?.status === "succeeded") setTab("metadata");
  }, [node?.data.nodeType, state?.status, nodeId]);

  if (!node) return null;
  const meta = nodeMeta(node.data.nodeType);

  const tabs = [
    { key: "inputs" as const, label: "输入参数" },
    { key: "outputs" as const, label: "输出结果" },
    { key: "metadata" as const, label: "执行元数据" },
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
            <div className="space-y-3">
              {typeof state.outputs.reasoning_content === "string" &&
                state.outputs.reasoning_content.trim() && (
                  <details className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
                    <summary className="cursor-pointer select-none text-xs font-medium text-slate-600 dark:text-stone-300">
                      思考过程（{state.outputs.reasoning_content.length} 字）
                    </summary>
                    <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-600 dark:text-stone-300">
                      {state.outputs.reasoning_content}
                    </pre>
                  </details>
                )}
              <PrettyJson data={state.outputs} />
            </div>
          ) : (
            <p className="py-4 text-center text-slate-400 dark:text-stone-500">暂无输出（节点尚未完成）</p>
          )
        )}
        {tab === "metadata" && <MetadataView nodeType={node.data.nodeType} metadata={state?.execution_metadata} />}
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
        <p className="flex flex-wrap items-center gap-1.5 text-base font-semibold text-red-700 dark:text-red-300">
          <FileWarning className="h-4 w-4" />
          <span>{errorCodeLabel(state.error_code) || state.error_code || "未知错误"}</span>
          {state.error_code && (
            <span className="rounded bg-red-100 px-1 font-mono text-sm font-normal text-red-500 dark:bg-red-500/20 dark:text-red-300">
              {state.error_code}
            </span>
          )}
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

// ---------------- 运行结果里的 Markdown ----------------
/**
 * 运行结果 `outputs.text` 里通常是一整段 Markdown（模型或脚本产出的正文）。
 * 直接读 JSON 字符串只能看见 `##`、`|`、`- ` 这些标记本身，判断不了渲染出来对不对，
 * 所以这里抽一个只负责渲染的小组件：面板里（小字号）和放大页（正文大小）共用，
 * 排版样式复用智能问答那套 `.rag-markdown`（见 app/globals.css）。
 */
function ResultMarkdown({ text, size = "sm" }: { text: string; size?: "sm" | "base" }) {
  return (
    <div
      className={`rag-markdown ${size === "sm" ? "text-sm leading-6" : "text-base leading-7"} text-slate-800 dark:text-stone-200`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}

/**
 * 结束节点的输出字段名是用户自己起的（默认 `result`），正文不一定叫 `text`。
 * 只认 `text` 的话，`{answer: "## …"}` 这类最常见的 RAG 工作流全都会掉回 JSON。
 */
const RESULT_TEXT_KEYS = ["answer", "result"] as const;

/**
 * 「像不像 Markdown」的粗判：标题 / 列表 / 引用 / 表格 / 代码块 / 加粗 / 行内代码 / 链接。
 *
 * 只用来决定**要不要**切到渲染视图 —— 不带任何标记的纯文本渲染出来和原文一模一样，
 * 却会让「看源码」里那些结构化字段（sources、usage…）默认看不见。
 */
const MARKDOWN_HINT =
  /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s|\|)|\*\*[^*\n]+\*\*|```|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)/;

/**
 * 取出可渲染的 Markdown 正文。
 *
 * 1. `text`：约定的正文字段，是字符串就渲染（保持原有行为）；
 * 2. `answer` / `result`：结束节点里最常见的两个名字，但只有确实带 Markdown 标记才算；
 * 3. 输出里只有一个非空字符串字段时，同样按标记判断一次。
 * 都不满足就返回 null —— 面板继续显示完整 JSON。
 */
function resultMarkdownOf(outputs: Record<string, unknown> | null | undefined): string | null {
  if (!outputs) return null;
  const asText = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

  const declared = asText(outputs.text);
  if (declared) return declared;

  for (const key of RESULT_TEXT_KEYS) {
    const candidate = asText(outputs[key]);
    if (candidate && MARKDOWN_HINT.test(candidate)) return candidate;
  }

  const strings = Object.values(outputs).filter(
    (v): v is string => typeof v === "string" && v.trim() !== "",
  );
  if (strings.length === 1 && MARKDOWN_HINT.test(strings[0])) return strings[0];
  return null;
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

  // ---- 运行结果：Markdown 渲染 / 源码切换 + 放大预览 ----
  /** 运行结果里的 text 按 Markdown 渲染；没有 text 就只给原始 JSON */
  const resultMarkdown = resultMarkdownOf(runInfo.outputs);
  /** true = 看原始 JSON（默认看渲染效果，因为「看着费劲」的正是那段 JSON） */
  const [resultRaw, setResultRaw] = useState(false);
  const [mdViewerOpen, setMdViewerOpen] = useState(false);
  const [mdCopied, setMdCopied] = useState(false);

  const copyResultMarkdown = async () => {
    if (!resultMarkdown) return;
    try {
      await navigator.clipboard.writeText(resultMarkdown);
      setMdCopied(true);
      setTimeout(() => setMdCopied(false), 1500);
    } catch {
      /* 非安全上下文拿不到剪贴板就静默失败，正文本身在页面上能看 */
    }
  };

  // ---- 拖动 / 缩放 ----
  // rect 为 null = 默认贴底（用 class 定位）；一旦拖动或改尺寸就切到显式像素定位。
  const [rect, setRect] = useState<PanelRect | null>(loadRect);
  const panelRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<{
    mode: "move" | "resize" | "resize-top";
    sx: number;
    sy: number;
    base: PanelRect;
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

  const startGesture = (e: React.PointerEvent, mode: "move" | "resize" | "resize-top") => {
    // 标题栏上还有一堆按钮：从按钮上按下时不启动拖动
    if (mode === "move" && (e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    const base = rect ?? measure();
    if (!base) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gestureRef.current = { mode, sx: e.clientX, sy: e.clientY, base };
    if (!rect) setRect(base);
  };

  const moveGesture = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    if (!g) return;
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    const b = bounds();
    if (g.mode === "resize-top") {
      const bottom = Math.min(b.h, g.base.y + g.base.h);
      const top = Math.max(0, Math.min(g.base.y + dy, bottom - Math.min(MIN_H, bottom)));
      setRect({ ...g.base, y: top, h: bottom - top });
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

  const resetLayout = () => {
    setRect(null);
    saveRect(null);
  };

  // 拖动过程中不写存储（一次拖动会触发几十次），停手 300ms 后再落盘
  useEffect(() => {
    if (!rect) return;
    const timer = window.setTimeout(() => saveRect(rect), 300);
    return () => window.clearTimeout(timer);
  }, [rect]);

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

  /**
   * 有流式文本的 LLM 节点。
   *
   * `stream_text` 是 SSE `node.delta` 逐字累积出来的（节点完成时用 `outputs.text` 兜底），
   * 原先只渲染在**画布节点卡片**上，调试面板完全没用它 —— 于是用户开了「流式输出」，
   * 面板里却只能看到最后那坨 JSON。这里把它也摊到面板上。
   *
   * 跑完不清空（`stream_text` 只在下次 `startRun` 时重置），所以运行结束后这段就是
   * 「模型回复」，不用再去 JSON 里翻。
   *
   * 标了「最终结果」的节点，同一段文本还会经 `answer` 事件出现在下面的
   * 「最终用户看到的回复」里。两处一模一样时这里让位，避免同一条回答显示两遍。
   */
  const streamingModels = useMemo(() => {
    const models = nodes
      .filter((n) => n.data.nodeType === "llm" && (nodeStates[n.id]?.stream_text ?? "") !== "")
      .map((n) => ({
        id: n.id,
        title: n.data.title || nodeMeta(n.data.nodeType).label,
        text: String(nodeStates[n.id]?.stream_text ?? ""),
      }));
    const reply = answerText.trim();
    return reply ? models.filter((m) => m.text.trim() !== reply) : models;
  }, [nodes, nodeStates, answerText]);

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
      role="region"
      aria-label="运行调试面板"
      onPointerMove={moveGesture}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      style={rect ? { left: rect.x, top: rect.y, width: rect.w, height: expanded ? rect.h : undefined } : undefined}
      className={
        rect
          ? "pointer-events-auto absolute z-30 flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-white/10 shadow-warm-lg backdrop-blur"
          : "pointer-events-auto absolute bottom-5 left-5 right-5 z-30 flex max-h-[72%] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-white/10 shadow-warm-lg backdrop-blur"
      }
    >
      <header
        onPointerDown={(e) => startGesture(e, "move")}
        title="按住拖动面板"
        className="flex shrink-0 cursor-grab touch-none select-none flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5 active:cursor-grabbing dark:border-white/10"
      >
        <Zap className={`h-4 w-4 ${runStatus === "running" ? "animate-pulse text-amber-500 dark:text-amber-400" : "text-brand-500 dark:text-brand-400"}`} />
        <span className="shrink-0 text-base font-semibold text-slate-700 dark:text-stone-200">运行调试</span>
        {runStatus === "running" && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-500 dark:text-amber-400" />}
        {runStatus === "done" && (
          <span className="inline-flex min-w-0 items-center gap-2 text-sm text-slate-500 dark:text-stone-400">
            {runInfo.elapsedTime !== undefined && `${(runInfo.elapsedTime * 1000).toFixed(0)}ms`}
            {runInfo.totalTokens ? `· ${runInfo.totalTokens} tokens` : ""}
            {runInfo.status === "succeeded" && (
              <span className="inline-flex shrink-0 items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" /> 成功
              </span>
            )}
            {runInfo.status === "failed" && (
              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-300">
                <AlertTriangle className="h-3.5 w-3.5" /> 失败
                {runInfo.errorCode && (
                  <span
                    title="内部错误码（供排查参考）"
                    className="rounded bg-slate-100 px-1 font-mono text-xs text-slate-400 dark:bg-white/10 dark:text-stone-500"
                  >
                    {runInfo.errorCode}
                  </span>
                )}
              </span>
            )}
            {runInfo.status === "stopped" && <span className="text-slate-400 dark:text-stone-500">已停止</span>}
          </span>
        )}
        {runInfo.error && <span className="min-w-0 truncate text-sm text-red-500 dark:text-red-400">{runInfo.error}</span>}
        <div className="flex-1" />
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
        {rect && (
          <button
            type="button"
            onClick={resetLayout}
            title="还原默认（位置 + 大小）"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:text-stone-500 dark:hover:bg-white/10"
          >
            <Minimize2 className="h-4 w-4" />
          </button>
        )}
        <button type="button" onClick={() => setExpanded((v) => !v)} aria-label={expanded ? "收起运行结果" : "展开运行结果"} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => setDebugOpen(false)} aria-label="关闭运行结果" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 dark:text-stone-500 hover:bg-slate-100 dark:hover:bg-white/10">
          <X className="h-4 w-4" />
        </button>
      </header>

      {expanded && (
        <div
          onPointerDown={(e) => startGesture(e, "resize-top")}
          title="向上拖动增高面板，向下拖动缩小"
          className="group absolute left-0 right-0 top-0 z-10 flex h-2.5 cursor-ns-resize touch-none items-start justify-center"
        >
          <span className="mt-0.5 h-1 w-12 rounded-full bg-slate-300/80 transition group-hover:bg-brand-500 dark:bg-white/20 dark:group-hover:bg-brand-400" />
        </div>
      )}

      {expanded && (
        <div ref={logBoxRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex min-h-full flex-col p-4">
          {view === "timeline" && streamingModels.length > 0 && (
            <section aria-label="模型输出（流式）" className="mb-3 shrink-0 space-y-2">
              {streamingModels.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-500/30 dark:bg-sky-500/15"
                >
                  <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-sky-700 dark:text-sky-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    模型输出（流式）· {m.title}
                  </p>
                  <ResultMarkdown text={m.text} size="base" />
                </div>
              ))}
            </section>
          )}
          {view === "timeline" && runInfo.outputs && Object.keys(runInfo.outputs).length > 0 && (
            <section aria-label="运行结果" className="mb-3 shrink-0 rounded-xl bg-emerald-50 p-3 dark:bg-emerald-500/15">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <p className="flex-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400">运行结果</p>
                {/* 取到正文才有「渲染 / 源码」这组开关；
                    其它结构（比如只有 status、url）本来就没有排版可看，直接给 JSON */}
                {resultMarkdown !== null && (
                  <>
                    <button
                      type="button"
                      onClick={() => setResultRaw((v) => !v)}
                      title={resultRaw ? "按 Markdown 渲染这段正文" : "看原始 JSON（outputs 的完整结构）"}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-300/70 px-2 py-1 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-400/30 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                    >
                      {resultRaw ? <Eye className="h-3.5 w-3.5" /> : <Code2 className="h-3.5 w-3.5" />}
                      {resultRaw ? "看渲染效果" : "看源码"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMdViewerOpen(true)}
                      title="在独立页面里按正文大小查看这段 Markdown"
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-300/70 px-2 py-1 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-400/30 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      放大查看
                    </button>
                  </>
                )}
              </div>
              {resultMarkdown !== null && !resultRaw ? (
                <div className="max-h-72 overflow-y-auto rounded-lg border border-emerald-200/70 bg-white/80 px-3.5 py-2.5 dark:border-emerald-400/20 dark:bg-black/20">
                  <ResultMarkdown text={resultMarkdown} />
                </div>
              ) : (
                <pre className="whitespace-pre-wrap break-words font-mono text-sm leading-6 text-emerald-700 dark:text-emerald-400">{JSON.stringify(runInfo.outputs, null, 2)}</pre>
              )}
            </section>
          )}
          {answerText && (
            <section
              aria-label="最终用户回复"
              className="mb-3 rounded-xl border border-brand-200 dark:border-brand-500/30 bg-brand-50/70 dark:bg-brand-500/15 p-3"
            >
              <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-brand-600 dark:text-brand-300">
                <Reply className="h-3.5 w-3.5" /> 最终用户看到的回复（流式）
              </p>
              {/* 名字里带「流式」很容易被当成「直接回复」节点，这里点明来源 */}
              <p className="mb-1.5 text-sm text-slate-500 dark:text-stone-400">
                模型节点标记「作为最终结果」后，生成过程中推送给用户的正文
              </p>
              <ResultMarkdown text={answerText} size="base" />
            </section>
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
            <div className="flex-1 rounded-xl bg-slate-900 p-2.5 font-mono text-sm leading-6">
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
        </div>
      )}

      {/* 右下角拉伸把手 */}
      {expanded && (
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
      )}

      {/* 节点详情抽屉 */}
      <Dialog.Root open={selectedLogNodeId !== null} onOpenChange={(o) => !o && setSelectedLogNode(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/20 dark:bg-black/60" />
          <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-full flex-col bg-white sm:w-[480px] dark:bg-[#131c28] shadow-2xl outline-none">
            <Dialog.Title className="sr-only">节点执行详情</Dialog.Title>
            {selectedLogNodeId && <DetailDrawer nodeId={selectedLogNodeId} onClose={() => setSelectedLogNode(null)} />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* 运行结果的 Markdown 全文预览：面板里那块只有 72 高、字号也小，
          长文档看不出层级和表格对不对，所以给一个整页的查看视图 */}
      <Dialog.Root open={mdViewerOpen} onOpenChange={setMdViewerOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 dark:bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[86vh] w-[min(920px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none dark:bg-[#131c28]">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-white/10">
              <div className="min-w-0">
                <Dialog.Title className="text-base font-semibold text-slate-800 dark:text-stone-100">
                  运行结果 · Markdown 预览
                </Dialog.Title>
                <p className="mt-0.5 text-sm text-slate-400 dark:text-stone-500">
                  最终输出的正文按 Markdown 排版后的效果，可确认标题、列表、表格显示是否正常
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void copyResultMarkdown()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-slate-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-white/10 dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                >
                  {mdCopied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Code2 className="h-3.5 w-3.5" />}
                  {mdCopied ? "已复制原文" : "复制原文"}
                </button>
                <Dialog.Close className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300">
                  <X className="h-4 w-4" />
                </Dialog.Close>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              {resultMarkdown ? <ResultMarkdown text={resultMarkdown} size="base" /> : null}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
