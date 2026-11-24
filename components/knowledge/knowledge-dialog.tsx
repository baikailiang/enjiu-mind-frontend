"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookMarked,
  Download,
  FileCode2,
  ListChecks,
  Loader2,
  Network,
  Sparkles,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MermaidView } from "@/components/knowledge/mermaid-view";
import { MindmapView } from "@/components/knowledge/mindmap-view";
import { SvgDiagramView } from "@/components/knowledge/svg-diagram-view";
import {
  extractMermaid,
  extractMindmap,
  extractSvg,
  isStreamComplete,
  isSvgDiagram,
} from "@/components/knowledge/artifact-protocol";
import { streamSSE } from "@/components/workflow/sse";
import { useLlmModels } from "@/components/knowledge/use-llm-models";
import { apiUrl, authToken, getImportTaskResult } from "@/lib/api";
import type { AiModel } from "@/types/model";
import type {
  ImportTask,
  ImportTaskArtifact,
  ImportTaskArtifactKind,
  ImportTaskResultDetail,
  KnowledgePointItem,
} from "@/types/knowledge";
import { cn } from "@/lib/utils";

/**
 * 知识解读弹窗：任务列表「知识解读」按钮的入口。
 *
 * 四个页签分两类：
 * - 知识概览：导入时自动生成，直接读 detail.summary
 * - 知识总结 / 知识图解 / 思维导图：**不在解析阶段生成**，用户点「生成」才跑，
 *   生成一次后落库缓存，之后打开直接读缓存、不再消耗 Token
 */

export type KnowledgeDialogTab = "overview" | "summary" | "diagram" | "mindmap";

type TabKey = KnowledgeDialogTab;

const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "知识概览" },
  { key: "summary", label: "知识总结" },
  { key: "diagram", label: "知识图解" },
  { key: "mindmap", label: "思维导图" },
];

/** 四个知识产物各用一个色相，页签标题一眼能区分 */
const TAB_TEXT_TONE: Record<TabKey, string> = {
  overview: "text-amber-700 dark:text-amber-300",
  summary: "text-emerald-700 dark:text-emerald-300",
  diagram: "text-indigo-700 dark:text-indigo-300",
  mindmap: "text-rose-700 dark:text-rose-300",
};

/** 需要按需生成的三页签 → 后端产物类型。知识概览不在其中（导入时已生成） */
const ARTIFACT_OF: Partial<Record<TabKey, ImportTaskArtifactKind>> = {
  summary: "summary",
  diagram: "diagram",
  mindmap: "mindmap",
};

/**
 * 思考深度档位。value 必须与后端 `artifact_service.THINKING_LEVELS` 的键一致。
 *
 * 默认「关闭」：这些产物都是「照着正文重新组织」，不需要推理；而 qwen3.8-max
 * 的 reasoning_effort 默认是 xhigh（思维链上限 262144 token），开着会让用户
 * 对着转圈等好几分钟，却看不出是在思考。
 */
const THINKING_OPTIONS = [
  { value: "off", label: "关闭" },
  { value: "fast", label: "快速" },
  { value: "normal", label: "标准" },
  { value: "deep", label: "深度" },
] as const;

type ThinkingValue = (typeof THINKING_OPTIONS)[number]["value"];


const TAB_META: Record<
  ImportTaskArtifactKind,
  { title: string; icon: React.ReactNode }
> = {
  summary: { title: "知识总结", icon: <FileCode2 className="h-5 w-5" /> },
  diagram: { title: "知识图解", icon: <Network className="h-5 w-5" /> },
  mindmap: { title: "思维导图", icon: <BookMarked className="h-5 w-5" /> },
};

/* ── 提示块 ─────────────────────────────────────────────────────────────────── */

function Notice({
  tone,
  title,
  hint,
  detail,
}: {
  tone: "amber" | "red";
  title: string;
  hint?: string;
  detail?: string | null;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-xl border p-3.5",
        tone === "amber"
          ? "border-amber-200/80 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10"
          : "border-red-200/80 bg-red-50/70 dark:border-red-500/30 dark:bg-red-500/10",
      )}
      role="alert"
    >
      <AlertCircle
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          tone === "amber" ? "text-amber-500 dark:text-amber-400" : "text-red-500 dark:text-red-400",
        )}
        aria-hidden
      />
      <div className="min-w-0">
        <p
          className={cn(
            "text-sm font-medium",
            tone === "amber" ? "text-amber-800 dark:text-amber-200" : "text-red-700 dark:text-red-300",
          )}
        >
          {title}
          {hint && <span className="ml-2 text-xs font-normal opacity-70">{hint}</span>}
        </p>
        {detail && (
          <p
            className={cn(
              "mt-1 break-all text-xs leading-relaxed",
              tone === "amber"
                ? "text-amber-700/90 dark:text-amber-300/80"
                : "text-red-600/90 dark:text-red-300/80",
            )}
          >
            {detail}
          </p>
        )}
      </div>
    </div>
  );
}

/* ── 知识概览正文 ───────────────────────────────────────────────────────────── */

/** 知识点卡片的强调色序列：每条一个色相，扫一眼就能区分条目 */
const POINT_ACCENTS = [
  {
    bar: "from-sky-400 to-sky-600 dark:from-sky-400 dark:to-sky-500",
    chip: "bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
    dot: "bg-sky-500",
  },
  {
    bar: "from-emerald-400 to-emerald-600 dark:from-emerald-400 dark:to-emerald-500",
    chip: "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
    dot: "bg-emerald-500",
  },
  {
    bar: "from-amber-400 to-orange-500 dark:from-amber-400 dark:to-orange-500",
    chip: "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    dot: "bg-amber-500",
  },
  {
    bar: "from-violet-400 to-violet-600 dark:from-violet-400 dark:to-violet-500",
    chip: "bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
    dot: "bg-violet-500",
  },
  {
    bar: "from-rose-400 to-rose-600 dark:from-rose-400 dark:to-rose-500",
    chip: "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30",
    dot: "bg-rose-500",
  },
  {
    bar: "from-cyan-400 to-teal-500 dark:from-cyan-400 dark:to-teal-500",
    chip: "bg-cyan-50 text-cyan-700 border-cyan-200/80 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30",
    dot: "bg-cyan-500",
  },
] as const;

function KnowledgePointCard({
  point,
  index,
}: {
  point: KnowledgePointItem;
  index: number;
}) {
  const accent = POINT_ACCENTS[index % POINT_ACCENTS.length];
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200/70 bg-white/80 py-3 pl-4 pr-3.5 dark:border-white/10 dark:bg-white/[0.04]">
      <span
        className={cn("absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b", accent.bar)}
        aria-hidden
      />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
            accent.chip,
          )}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", accent.dot)} aria-hidden />
          {point.topic}
        </span>
      </div>
      {point.core_concept && (
        <p className="mt-2 text-[13.5px] leading-relaxed text-slate-700 dark:text-stone-200">
          {point.core_concept}
        </p>
      )}
      {point.details.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {point.details.map((detail, di) => (
            <li
              key={di}
              className="flex items-start gap-2 text-[12.5px] leading-relaxed text-slate-500 dark:text-stone-400"
            >
              <span
                className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-300 dark:bg-slate-600"
                aria-hidden
              />
              {detail}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * 知识概览失败原因 → 给用户看的提示。
 *
 * 后端 `summary_error` 会带异常类名、HTTP 状态码和厂商原始 JSON（例如余额不足
 * 时的 402 响应体）。这些细节用于日志排查，不适合直接展示给使用者；这里按
 * 常见原因收敛成一句可执行的提示，未识别的一律给通用兜底。
 */
function formatSummaryError(raw: string | null | undefined): string {
  const message = (raw ?? "").trim();
  if (!message) return "知识概览生成失败，请稍后重试或联系管理员处理。";

  // 这两条后端本来就是面向用户的说明，原样保留
  if (message === "服务端未开启知识概览" || message === "没有可概览的正文") {
    return message;
  }
  if (/insufficient[_ ]?balance|余额不足|\b402\b/i.test(message)) {
    return "生成知识概览所用模型的账户余额不足，请联系管理员充值或更换模型。";
  }
  if (/\b(401|403)\b|unauthorized|forbidden|api[ _-]?key|认证|鉴权/i.test(message)) {
    return "生成知识概览所用模型认证失败，请联系管理员检查模型配置。";
  }
  if (/\b429\b|rate.?limit|too many requests|请求过于频繁/i.test(message)) {
    return "知识概览生成请求过于频繁，请稍后重试。";
  }
  if (/timeout|timed out|connection|econn|network|连接失败|网络/i.test(message)) {
    return "知识概览生成服务连接失败，请稍后重试或联系管理员。";
  }
  if (/未配置|未找到|没有可用.*模型|no.*(model|llm)|model.*not/i.test(message)) {
    return "尚未配置可用的深度思考模型，请联系管理员配置后再试。";
  }
  if (message.startsWith("未生成：")) {
    return "未生成知识概览：模型服务未就绪，请联系管理员检查模型配置。";
  }
  return "知识概览生成失败，请稍后重试或联系管理员处理。";
}

function OverviewContent({ detail }: { detail: ImportTaskResultDetail }) {
  if (!detail.summary) {
    if (detail.summary_status === "failed") {
      return (
        <Notice
          tone="amber"
          title="知识概览生成失败"
          hint="不影响文档导入与检索"
          detail={formatSummaryError(detail.summary_error)}
        />
      );
    }
    return (
      <p className="py-6 text-center text-sm text-slate-400 dark:text-stone-500">
        {detail.summary_status === "skipped"
          ? detail.summary_error
            ? formatSummaryError(detail.summary_error)
            : "未生成知识概览（服务端未开启或正文为空）"
          : "该任务没有生成知识概览"}
      </p>
    );
  }
  const points = (detail.key_points_structured ?? []).filter(
    (p) => p && (p.topic || p.core_concept),
  );
  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-brand-100/80 bg-gradient-to-br from-brand-50/90 to-white/50 p-4 pl-5 dark:border-brand-500/25 dark:from-brand-500/10 dark:to-transparent">
        <span
          className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b from-brand-400 to-brand-600"
          aria-hidden
        />
        <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-brand-600 dark:text-brand-300">
          <Sparkles className="h-3 w-3" aria-hidden />
          知识概览
        </p>
        <p className="mt-2.5 text-[15px] leading-[1.9] text-slate-700 dark:text-stone-200">
          {detail.summary}
        </p>
        {detail.summary_error && (
          <p className="mt-2 text-xs text-slate-400 dark:text-stone-500">
            {formatSummaryError(detail.summary_error)}
          </p>
        )}
      </div>
      {points.length > 0 && (
        <div className="space-y-2.5">
          <p className="flex items-center gap-2 px-0.5 text-[11px] font-medium tracking-wide text-slate-400 dark:text-stone-500">
            <ListChecks className="h-3.5 w-3.5" aria-hidden />
            核心知识点 · {points.length} 条
          </p>
          <div className="grid gap-2.5">
            {points.map((point, index) => (
              <KnowledgePointCard key={index} point={point} index={index} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── 生成选项：模型 + 思考深度 ──────────────────────────────────────────────── */

/** 生成前的两个选择。只出现在「还没生成」的空状态里——产物只生成一次，
 *  生成完再改这两个值也不会生效，摆在那里只会让人以为能改。 */
function GenerationOptions({
  models,
  modelsLoading,
  modelsError,
  onRetryModels,
  modelId,
  onModelChange,
  thinking,
  onThinkingChange,
}: {
  models: AiModel[];
  modelsLoading: boolean;
  modelsError: string | null;
  onRetryModels: () => void;
  modelId: string;
  onModelChange: (v: string) => void;
  thinking: ThinkingValue;
  onThinkingChange: (v: ThinkingValue) => void;
}) {
  // 选中模型的能力：某些模型根本不支持调思考深度（思考始终开启且没有强度档位），
  // 这时整个档位选择器要禁掉 —— 否则用户选「关闭」以为会变快，实际毫无变化。
  // 没选模型时（用默认记录）拿不到能力，保持可点。
  const selected = models.find((m) => String(m.id) === modelId);
  const capability = selected?.thinking;
  const locked = capability?.adjustable === false;
  // 只有「一条都没有且正在加载」才禁用：缓存里已有旧列表时后台刷新不挡操作
  const loadingEmpty = modelsLoading && models.length === 0;
  const failedEmpty = !modelsLoading && models.length === 0 && modelsError != null;

  return (
    <div className="w-full max-w-md space-y-3 text-left">
      <div className="flex items-center gap-3">
        <span className="w-16 shrink-0 text-[13px] text-slate-500 dark:text-stone-400">
          模型
        </span>
        <Select value={modelId} onValueChange={onModelChange} disabled={loadingEmpty}>
          <SelectTrigger className="h-9 flex-1 text-[13px]">
            <SelectValue
              placeholder={
                loadingEmpty
                  ? "正在加载模型…"
                  : failedEmpty
                    ? "模型列表加载失败"
                    : "默认深度思考模型"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {loadingEmpty && (
              <p className="px-2 py-1.5 text-xs text-slate-400 dark:text-stone-500">
                正在加载深度思考模型…
              </p>
            )}
            {!modelsLoading && models.length === 0 && !modelsError && (
              <p className="px-2 py-1.5 text-xs text-slate-400 dark:text-stone-500">
                模型中心暂无深度思考模型
              </p>
            )}
            {failedEmpty && (
              <p className="px-2 py-1.5 text-xs text-red-500 dark:text-red-400">
                模型列表加载失败
              </p>
            )}
            {models.map((m) => (
              <SelectItem key={m.id} value={String(m.id)}>
                {m.name}（{m.model_name}）
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {failedEmpty && (
        <div className="flex items-center gap-2 pl-[76px] text-[11px] text-slate-500 dark:text-stone-400">
          <span className="min-w-0 truncate" title={modelsError ?? undefined}>
            {modelsError}
          </span>
          <button
            type="button"
            onClick={onRetryModels}
            className="shrink-0 font-medium text-brand-600 hover:underline dark:text-brand-300"
          >
            重试
          </button>
        </div>
      )}

      <div className="flex items-center gap-3">
        <span className="w-16 shrink-0 text-[13px] text-slate-500 dark:text-stone-400">
          思考深度
        </span>
        <div className="flex flex-1 items-center gap-0.5 rounded-lg bg-slate-100/80 p-0.5 dark:bg-white/5">
          {THINKING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={locked}
              onClick={() => onThinkingChange(opt.value)}
              aria-pressed={thinking === opt.value}
              className={cn(
                "flex-1 rounded-[7px] px-2 py-1.5 text-[12px] transition-colors",
                locked && "cursor-not-allowed opacity-40",
                thinking === opt.value
                  ? "bg-white font-medium text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                  : "text-slate-500 dark:text-slate-400",
                !locked && thinking !== opt.value &&
                  "hover:text-brand-700 dark:hover:text-brand-300",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 能力说明：不能调 / 只有开关 时告诉用户一声，别让他以为界面坏了 */}
      {capability?.note && (
        <p className="pl-[76px] text-[11px] leading-relaxed text-slate-400 dark:text-stone-500">
          {capability.note}
        </p>
      )}

    </div>
  );
}

/* ── 按需生成的页签内容 ─────────────────────────────────────────────────────── */

/* ── 产物面板 ─────────────────────────────────────────────────────────────────
 *
 * 三种产物**各是一个组件**，不共用一个按 kind 分支的大组件。
 *
 * 为什么拆开：共用一个组件时，三种产物的 props 形状一样、组件类型也相同，
 * React 在切页签时会**复用同一个实例** —— 内部状态（Mermaid 渲染出的 svg、
 * Markmap 的实例）会从一种产物串到另一种上，出现「切几下才显示对」这类怪象。
 * 拆开之后每种产物各有独立实例，互不影响。
 *
 * 三个组件共用的只有下面两个**渲染函数**（注意是函数不是组件 —— 做成组件就又
 * 回到「同一类型被复用」的老问题上了）。
 */

/** 三个产物面板共用的 props */
interface PaneProps {
  artifact?: ImportTaskArtifact;
  /** 正在生成这一份产物 */
  generating: boolean;
  /** 流式生成中已经收到的增量文本 */
  streamText: string;
  /** 增量推完、后端在清洗落库的那一两秒 */
  finalizing: boolean;
  /** 正文已经收完（闭合标记到了）—— 加载态该收掉了 */
  streamComplete: boolean;
  /** 当前页签是否可见；思维导图只在可见时初始化 Markmap */
  active: boolean;
  error: string | null;
  /** 生成前的模型 / 思考深度选择器，由主弹窗注入 */
  options: React.ReactNode;
  onGenerate: () => void;
  /** 当前文档文件名，下载图解/导图时用来生成文件名 */
  fileName: string;
  /**
   * 是否有该库的内容写权限（后端的 can_write）。
   *
   * 生成产物要花大模型 Token，属于**写**动作 —— 只读成员看不到「生成 / 重新生成」
   * 按钮，只能看别人已经生成好的内容。后端对这两个端点也做了同样判定，
   * 前端隐藏只是为了别让用户「点下去才 403」。
   */
  canWrite: boolean;
}

/** 加载中那一行；正文收完（streamComplete）就不再显示 —— 后面的等待没有意义 */
function statusLineOf(meta: (typeof TAB_META)[keyof typeof TAB_META], p: PaneProps) {
  if (!p.generating || p.streamComplete) return null;
  return (
    <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-stone-400">
      <Loader2 className="h-4 w-4 animate-spin text-brand-500 dark:text-brand-400" aria-hidden />
      {p.finalizing ? "正在整理成文…" : `正在生成${meta.title}…`}
      {!p.streamText && !p.finalizing && (
        <span className="text-[13px] text-slate-400 dark:text-stone-500">
          需要通读整篇正文，通常几十秒
        </span>
      )}
    </p>
  );
}

/** 还没生成过的空状态 */
function emptyStateOf(
  meta: (typeof TAB_META)[keyof typeof TAB_META],
  p: PaneProps,
) {
  // 只读成员：只说「还没有」，不给生成入口（连模型选择器一起藏掉，
  // 否则摆着选不了、点不了，比不显示更让人困惑）
  if (!p.canWrite) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
        <span
          className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/10 dark:text-stone-500"
          aria-hidden
        >
          {meta.icon}
        </span>
        <p className="text-[15px] font-medium text-slate-600 dark:text-stone-300">
          还没有生成{meta.title}
        </p>
        <p className="text-sm text-slate-400 dark:text-stone-500">
          你对该知识库只有查看权限，无法生成内容。
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
      <span
        className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-300"
        aria-hidden
      >
        {meta.icon}
      </span>
      <p className="text-[15px] font-medium text-slate-700 dark:text-stone-200">
        还没有生成{meta.title}
      </p>
      {p.options}
      <Button type="button" className="mt-1" onClick={p.onGenerate}>
        <Sparkles className="mr-1.5 h-4 w-4" aria-hidden />
        生成{meta.title}
      </Button>
    </div>
  );
}

/** 生成失败 */
function errorOf(
  meta: (typeof TAB_META)[keyof typeof TAB_META],
  p: PaneProps,
  withRetry: boolean,
) {
  return (
    <div className="space-y-3">
      <Notice tone="red" title={`${meta.title}生成失败`} detail={p.error ?? ""} />
      {/* 只读成员不给「重新生成」：他本来也没有生成权限，重试只会再吃一个 403 */}
      {withRetry && p.canWrite && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" size="sm" onClick={p.onGenerate}>
            重新生成
          </Button>
        </div>
      )}
    </div>
  );
}

/** 知识总结：Markdown，边收边渲染（Markdown 对半截内容容错） */
function SummaryPane(p: PaneProps) {
  const meta = TAB_META.summary;
  const persisted = p.artifact?.content ?? "";
  // 生成中直接用流式原文（Markdown 没有闭合标记，内容一直在长）。
  // done 之后若产物状态还没落到本帧，继续用刚收到的流式原文兜底，
  // 避免空表单和正文之间闪一帧。
  const body = p.generating ? p.streamText : persisted || p.streamText;
  const working = p.generating || p.finalizing || p.streamComplete;

  return (
    <div className="space-y-3">
      {statusLineOf(meta, p)}
      {p.error ? (
        errorOf(meta, p, true)
      ) : body ? (
        // 生成中包一层边框，生成完去掉 —— 视觉上区分「正在长」和「已定稿」。
        // 不设 max-h / overflow：让内容自然长高，由弹窗内容区统一滚动。
        <div
          className={cn(
            "rag-markdown text-[15px] leading-[1.85] text-slate-700 dark:text-stone-200",
            p.generating &&
              "rounded-xl border border-brand-100/70 bg-white/60 p-4 dark:border-white/10 dark:bg-white/5",
          )}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{body}</ReactMarkdown>
        </div>
      ) : working ? null : (
        emptyStateOf(meta, p)
      )}
    </div>
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function downloadSvgIn(container: HTMLElement | null, filename: string): boolean {
  const svg = container?.querySelector("svg");
  if (!svg) return false;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  downloadBlob(
    new Blob([new XMLSerializer().serializeToString(clone)], {
      type: "image/svg+xml;charset=utf-8",
    }),
    filename
  );
  return true;
}

function artifactBaseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "") || "document";
}

/** 知识图解：优先导出渲染后的 SVG；渲染尚未完成时退回源码 */
function DiagramPane(p: PaneProps) {
  const meta = TAB_META.diagram;
  const viewRef = useRef<HTMLDivElement>(null);
  // 生成中从流式增量里抽 ```svg 块（```mermaid 是历史协议，闭合标记可能还没到）；
  // 生成完直接用 artifact.content —— 后端清洗过，是纯 SVG / Mermaid 源码
  const body = p.generating
    ? extractSvg(p.streamText) || extractMermaid(p.streamText)
    : p.artifact?.content ?? "";

  function handleDownload() {
    const base = `${artifactBaseName(p.fileName)}-知识图解`;
    if (downloadSvgIn(viewRef.current, `${base}.svg`)) return;
    const svg = isSvgDiagram(body);
    downloadBlob(
      new Blob([body], {
        type: svg ? "image/svg+xml;charset=utf-8" : "text/plain;charset=utf-8",
      }),
      `${base}.${svg ? "svg" : "mmd"}`
    );
  }

  return (
    <div className="space-y-3">
      {statusLineOf(meta, p)}
      {p.error ? (
        errorOf(meta, p, false)
      ) : body ? (
        <div ref={viewRef} className="relative">
          {!p.generating && (
            <button
              type="button"
              onClick={handleDownload}
              aria-label="下载知识图解"
              title="下载图解"
              className="absolute right-3 top-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full border border-indigo-200/70 bg-white/90 text-indigo-600 shadow-sm backdrop-blur-sm transition-colors hover:bg-white hover:text-indigo-700 dark:border-indigo-500/30 dark:bg-[#1b2735]/90 dark:text-indigo-300 dark:hover:bg-[#1b2735]"
            >
              <Download className="h-4 w-4" aria-hidden />
            </button>
          )}
          {isSvgDiagram(body) ? (
            <SvgDiagramView code={body} />
          ) : (
            <MermaidView code={body} />
          )}
        </div>
      ) : p.generating || p.streamComplete || p.finalizing ? null : (
        emptyStateOf(meta, p)
      )}
    </div>
  );
}

/** 思维导图：Markmap（Markdown 大纲，D3 架构） */
function MindmapPane(p: PaneProps) {
  const meta = TAB_META.mindmap;
  const viewRef = useRef<HTMLDivElement>(null);
  // 生成中从流式增量里抽 <mindmap> 里的 Markdown 大纲；
  // 生成完直接用 artifact.content
  const body = p.generating ? extractMindmap(p.streamText) : p.artifact?.content ?? "";

  function handleDownload() {
    const base = `${artifactBaseName(p.fileName)}-思维导图`;
    if (downloadSvgIn(viewRef.current, `${base}.svg`)) return;
    downloadBlob(
      new Blob([body], { type: "text/markdown;charset=utf-8" }),
      `${base}.md`
    );
  }

  return (
    <div className="space-y-3">
      {statusLineOf(meta, p)}
      {p.error ? (
        errorOf(meta, p, false)
      ) : body ? (
        <div ref={viewRef} className="relative">
          {!p.generating && (
            <button
              type="button"
              onClick={handleDownload}
              aria-label="下载思维导图"
              title="下载导图"
              className="absolute bottom-3 right-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-200/70 bg-white/90 text-rose-600 shadow-sm backdrop-blur-sm transition-colors hover:bg-white hover:text-rose-700 dark:border-rose-500/30 dark:bg-[#1b2735]/90 dark:text-rose-300 dark:hover:bg-[#1b2735]"
            >
              <Download className="h-4 w-4" aria-hidden />
            </button>
          )}
          <MindmapView markdown={body} visible={p.active} />
        </div>
      ) : p.generating || p.streamComplete || p.finalizing ? null : (
        emptyStateOf(meta, p)
      )}
    </div>
  );
}


/* ── 知识解读面板（弹窗与右栏共用） ─────────────────────────────────────────── */

/**
 * 面板本体：数据、生成流、四个页签内容都在这里。
 *
 * - 弹窗由 `KnowledgeDialog` 包一层 Dialog 使用；
 * - 知识库详情页的右侧概览栏直接内联渲染（受控页签 + 隐藏自带页签栏）。
 */
export function KnowledgePanel({
  kbId,
  task,
  canWrite,
  initialTab = "overview",
  tab: controlledTab,
  onTabChange,
  showTabs = true,
  compact = false,
  footer,
  className,
}: {
  kbId: number;
  task: ImportTask | null;
  /** 该库的内容写权限（后端的 can_write）—— 决定产物能否生成 / 重新生成 */
  canWrite: boolean;
  initialTab?: KnowledgeDialogTab;
  /** 受控页签：外层容器统一管理时传入 */
  tab?: KnowledgeDialogTab;
  onTabChange?: (tab: KnowledgeDialogTab) => void;
  /** 是否渲染自带的页签条；右栏由外层页签控制时关掉 */
  showTabs?: boolean;
  /** 紧凑排版：右栏宽度有限时用 */
  compact?: boolean;
  /** 追加在滚动内容末尾的节点（例如右栏的知识图谱摘要） */
  footer?: React.ReactNode;
  className?: string;
}) {
  const [detail, setDetail] = useState<ImportTaskResultDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [innerTab, setInnerTab] = useState<TabKey>(initialTab);
  const tab = controlledTab ?? innerTab;
  // 以 task_id 而不是整个对象做依赖：任务列表轮询会重建对象，但同一任务不该重新拉详情
  const taskId = task?.task_id ?? null;
  // 解析入库成功后会继续跑概览/图谱；阶段变化时重新拉一次结果，
  // 让右栏不用手动刷新也能看到刚生成的内容。
  const taskStage = task?.current_stage ?? null;
  const setTab = useCallback(
    (next: TabKey) => {
      setInnerTab(next);
      onTabChange?.(next);
    },
    [onTabChange],
  );
  /** 本地产物缓存：生成成功后直接更新，切页签不再打接口 */
  const [artifacts, setArtifacts] = useState<
    Partial<Record<ImportTaskArtifactKind, ImportTaskArtifact>>
  >({});
  /**
   * 已经为哪个任务拉过产物了。
   *
   * 用途：区分「真的换了任务」和「effect 因为别的原因重跑」—— 只有前者才该
   * 清空产物缓存。以前无条件 `setArtifacts({})`，一旦 effect 重跑就会把刚生成的
   * 产物抹掉，界面闪回空状态（用户看到「生成了又没了，切几下才回来」）。
   */
  const loadedTaskIdRef = useRef<string | null>(null);
  const [generating, setGenerating] = useState<ImportTaskArtifactKind | null>(null);
  /** 流式生成中已收到的增量文本 */
  const [streamText, setStreamText] = useState("");
  /** 这份流式文本属于哪种产物：生成结束后保留，用于产物落库前的内容兜底 */
  const [streamKind, setStreamKind] = useState<ImportTaskArtifactKind | null>(null);
  /** 可选的深度思考模型：共享缓存 + 独立的加载/失败状态，不再跟任务阶段绑定 */
  const {
    models,
    loading: modelsLoading,
    error: modelsError,
    reload: reloadModels,
  } = useLlmModels();
  /** 选中的模型 id；空串表示用默认记录 */
  const [modelId, setModelId] = useState("");
  /** 思考深度；默认关闭 —— 这些产物不需要推理，开着只会让人干等 */
  const [thinking, setThinking] = useState<ThinkingValue>("off");
  const [genError, setGenError] = useState<{
    kind: ImportTaskArtifactKind;
    message: string;
  } | null>(null);
  /** 模型增量推完了、还在清洗落库的那一两秒（后端 finalizing 事件） */
  const [finalizing, setFinalizing] = useState(false);
  /**
   * 流式正文是否已经收完（协议规定的闭合标记出现了）。
   *
   * 图解 / 导图在闭合标记之后，模型常会再唠叨几句（「以上是思维导图…」）——
   * 那部分被抽取函数忽略、不渲染，所以**画面早就完整了**。
   * 用它把加载态提前收掉，别让用户对着已经画好的图继续等。
   */
  const [streamComplete, setStreamComplete] = useState(false);

  /** 内容区的滚动容器：流式生成时要把视口跟着内容往下带 */
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 是否「贴着底部」。用户手动往上滚了就置 false，不再自动跟 —— 否则读到一半会被拽回去 */
  const stickToBottomRef = useRef(true);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distance < 48;
  }

  // 内容区 DOM 变化时自动贴底（前提是用户没有主动往上滚）。
  //
  // 用 MutationObserver 而不是 useEffect([streamText])：
  // 知识图解和思维导图的实际 DOM 更新是**异步**的（Mermaid 防抖 250ms + render，
  // Markmap 防抖 200ms + D3 布局），streamText 变的时候 DOM 还没变，
  // 基于 streamText 的滚动会滚到旧高度。MutationObserver 直接监听 DOM 变化，
  // 不管渲染延迟多久都能跟上。
  //
  // 依赖 generating：只在流式期间开启观察，避免平时白费性能；
  // 同时保证 dialog 已打开、ref 已绑定（generating 一定晚于 dialog 打开）。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !generating) return;
    let raf = 0;
    const tick = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (stickToBottomRef.current) {
          el.scrollTop = el.scrollHeight;
        }
      });
    };
    const mo = new MutationObserver(tick);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    // 立即滚一次，防止 generating 刚变为 true 时有未跟上的内容
    tick();
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [generating]);

  // 重新打开 / 换页签时回到「贴底」的初始状态，并把视口拉回顶部
  useEffect(() => {
    stickToBottomRef.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
  }, [taskId, tab]);

  // 非受控模式下跟着任务/初始页签重置；受控模式由外层决定当前页签
  useEffect(() => {
    if (controlledTab == null) setInnerTab(initialTab);
  }, [taskId, initialTab, controlledTab]);

  useEffect(() => {
    if (!taskId) {
      setDetail(null);
      setError(null);
      setArtifacts({});
      loadedTaskIdRef.current = null;   // 关掉后下次打开要重新拉一次
      setGenError(null);
      setGenerating(null);
      setStreamText("");
      setStreamKind(null);
      return;
    }
    let alive = true;
    // 只有真的换了任务才清空产物缓存；同一个任务重复进 effect（依赖变化、
    // 父组件重渲染等）绝不能把已经生成的产物抹掉。
    const isNewTask = loadedTaskIdRef.current !== taskId;
    loadedTaskIdRef.current = taskId;
    setError(null);
    // 阶段刷新（概览/图谱完成）只静默补数据，不清空已有内容、不打断正在生成的产物
    if (isNewTask) {
      setDetail(null);
      setArtifacts({});
      setGenError(null);
      setGenerating(null);
      setStreamText("");
      setStreamKind(null);
    }
    if (isNewTask) setLoading(true);
    getImportTaskResult(kbId, taskId)
      .then((res) => {
        if (!alive) return;
          setDetail(res);
          // 服务端已生成过的产物进本地缓存，页签上能立刻显示出来。
          //
          // **必须合并而不是覆盖**：这次请求是打开弹窗时发的，返回时可能已经过了
          // 几十秒 —— 期间用户可能刚生成完一份产物（done 事件已经写进本地缓存）。
          // 直接 setArtifacts(res.artifacts) 会拿「打开那一刻的旧快照」把刚生成的
          // 结果盖掉，界面闪回空状态；刷新页面才又能看到（那时服务端已存好）。
          // 本地已有的优先：它一定是本次会话里更新的。
          setArtifacts((prev) => ({ ...(res.artifacts ?? {}), ...prev }));
      })
      .catch(() => {
        if (alive) setError("加载知识解读失败，请稍后重试");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, taskId, taskStage]);

  const kind = ARTIFACT_OF[tab];

  const handleGenerate = useCallback(async (artifactKind: ImportTaskArtifactKind) => {
    if (!task || generating) return;
    setGenerating(artifactKind);
    setStreamKind(artifactKind);
    // 只清掉同一种产物的旧错误，保留其他产物的错误状态
    setGenError((prev) => (prev?.kind === artifactKind ? null : prev));
    setStreamText("");
    setFinalizing(false);
    setStreamComplete(false);
    // 增量累积在局部变量里：setState 是异步的，onEvent 里读不到最新值
    let buffered = "";
    // done/error 事件已经把 generating 清掉了就不用 finally 再来一次
    let settled = false;
    try {
      await streamSSE(
        apiUrl(
          `/knowledge/${kbId}/import-tasks/${task.task_id}/artifacts/${artifactKind}/stream`,
        ),
        {
          method: "POST",
          token: authToken(),
          body: {
            // 空串表示「用默认记录」，不传字段而不是传 null
            ...(modelId ? { model_id: Number(modelId) } : {}),
            thinking,
          },
          // 收到 done/error 即视为流结束，不等后端关闭连接——
          // 否则 generating 状态要等连接物理关闭才清除，界面一直转圈
          terminal: ["done", "error"],
        },
        {
          onEvent: (event, data) => {
            if (event === "delta") {
              buffered += String(data.text ?? "");
              setStreamText(buffered);
              // 闭合标记一到，正文就完整了 —— 后面的唠叨不渲染，加载态可以收了
              if (isStreamComplete(buffered, artifactKind)) {
                setStreamComplete(true);
                // 绿点同步点亮：页签圆点认的是 artifacts[kind].status==="built"，
                // 若等 done 事件（模型收尾 + 清洗落库之后）才写，画面早已完整、
                // 圆点却晚好几秒，看着像坏了。这里先写入闭合标记内的原文，
                // done 到达时再用服务端清洗版覆盖（同一键，无冲突）
                setArtifacts((prev) =>
                  prev[artifactKind]?.status === "built"
                    ? prev
                    : {
                        ...prev,
                        [artifactKind]: {
                          status: "built",
                          content:
                            artifactKind === "mindmap"
                              ? extractMindmap(buffered)
                              : artifactKind === "diagram"
                                ? extractSvg(buffered) || extractMermaid(buffered)
                                : buffered,
                          model: prev[artifactKind]?.model ?? null,
                        },
                      },
                );
              }
            } else if (event === "done") {
              // 服务端返回的是清洗后的最终内容（剥了围栏、补齐了 Mermaid 指令头），
              // 不能拿流式拼接的原文当结果
              const content = String(data.content ?? buffered);
              setArtifacts((prev) => ({
                ...prev,
                [artifactKind]: {
                  status: "built",
                  content,
                  model: (data.model as string | null) ?? null,
                },
              }));
              // 在同一个同步调用里清掉 generating，确保和 setArtifacts 在同一
              // React 渲染批次——否则可能出现「产物已到位、转圈还在」的中间态
              setGenerating(null);
              setFinalizing(false);
              settled = true;
            } else if (event === "finalizing") {
              // 增量推完了，后端在清洗 + 落库。换个说法，别让用户以为卡住。
              setFinalizing(true);
            } else if (event === "error") {
              setGenError({ kind: artifactKind, message: String(data.message ?? "生成失败，请稍后重试") });
            }
          },
          onError: (err) => setGenError({ kind: artifactKind, message: err.message }),
        },
      );
    } catch (err) {
      setGenError({ kind: artifactKind, message: err instanceof Error ? err.message : "生成失败，请稍后重试" });
    } finally {
      // done 事件已经在同一批次里清掉了 generating —— 只有异常 / error 才需要 finally 兜底
      if (!settled) {
        setGenerating(null);
        // 失败才丢掉流式内容；成功时留着，避免 done 与本地产物状态之间
        // 出现一帧空档，把「生成总结」的空表单又闪出来
        setStreamText("");
      }
      setFinalizing(false);
      setStreamComplete(false);
    }
  }, [kbId, task, modelId, thinking, generating]);

  /** 页签上的小圆点：已经生成过的标一下，用户不用逐个点开找 */
  function tabReady(key: TabKey): boolean {
    const k = ARTIFACT_OF[key];
    if (!k) return Boolean(detail?.summary);
    return artifacts[k]?.status === "built";
  }

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      {showTabs && task && (
        <div
          className={cn(
            "shrink-0 border-b border-brand-100/70 dark:border-white/10",
            compact ? "px-2 pb-2" : "px-6 pb-3",
          )}
        >
          <KnowledgeTabBar tab={tab} onChange={setTab} ready={tabReady} />
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={cn(
          "min-h-0 flex-1 overflow-y-auto",
          compact ? "px-3 py-3" : "px-6 py-5",
        )}
      >
        {loading && (
          <p className="flex items-center justify-center gap-2 py-14 text-[15px] text-slate-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            正在加载…
          </p>
        )}
        {error && <Notice tone="red" title={error} />}
        {detail && (
          <>
            {tab === "overview" && <OverviewContent detail={detail} />}
            {/* 三种产物面板始终保持挂载、靠 display:none 隐藏非活跃面板。
             *  避免 MermaidView svg / Markmap 实例在切页签时被销毁重建，
             *  否则切回来要重跑异步渲染，出现闪一下空状态的问题。 */}
            {(["summary", "diagram", "mindmap"] as const).map((tabKey) => {
              const ak = ARTIFACT_OF[tabKey]!;
              const active = tab === tabKey;
              const paneProps: PaneProps = {
                artifact: artifacts[ak],
                generating: generating === ak,
                streamText:
                  (generating ?? streamKind) === ak ? streamText : "",
                finalizing: generating === ak && finalizing,
                streamComplete: generating === ak && streamComplete,
                active,
                error:
                  generating === null && genError?.kind === ak
                    ? genError.message
                    : null,
                options: (
                  <GenerationOptions
                    models={models}
                    modelsLoading={modelsLoading}
                    modelsError={modelsError}
                    onRetryModels={reloadModels}
                    modelId={modelId}
                    onModelChange={setModelId}
                    thinking={thinking}
                    onThinkingChange={setThinking}
                  />
                ),
                onGenerate: () => void handleGenerate(ak),
                canWrite,
                fileName: task?.filename ?? "document",
              };
              const Pane =
                tabKey === "summary"
                  ? SummaryPane
                  : tabKey === "diagram"
                    ? DiagramPane
                    : MindmapPane;
              return (
                <div
                  key={tabKey}
                  style={active ? undefined : { display: "none" }}
                >
                  <Pane {...paneProps} />
                </div>
              );
            })}
            {footer}
          </>
        )}
      </div>
    </div>
  );
}

/* ── 页签条 ─────────────────────────────────────────────────────────────────── */

function KnowledgeTabBar({
  tab,
  onChange,
  ready,
}: {
  tab: TabKey;
  onChange: (tab: TabKey) => void;
  ready: (tab: TabKey) => boolean;
}) {
  return (
    <div
      className="flex items-center gap-1 overflow-x-auto pt-3"
      role="tablist"
      aria-label="知识解读内容"
    >
      {TABS.map((item) => {
        const active = tab === item.key;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={cn(
              "relative shrink-0 rounded-lg px-3.5 py-2 text-sm transition-colors",
              TAB_TEXT_TONE[item.key],
              active
                ? "bg-brand-100 font-medium dark:bg-brand-500/20"
                : "hover:bg-brand-50 dark:hover:bg-white/5",
            )}
          >
            {item.label}
            {ready(item.key) && (
              <span
                className={cn(
                  "absolute right-1 top-1 h-1.5 w-1.5 rounded-full",
                  active
                    ? "bg-brand-500 dark:bg-brand-300"
                    : "bg-emerald-400/80 dark:bg-emerald-500/70",
                )}
                aria-hidden
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ── 弹窗壳 ─────────────────────────────────────────────────────────────────── */

export function KnowledgeDialog({
  kbId,
  task,
  canWrite,
  initialTab = "overview",
  onOpenChange,
}: {
  kbId: number;
  task: ImportTask | null;
  canWrite: boolean;
  /** 打开时落在哪个页签 */
  initialTab?: KnowledgeDialogTab;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={task !== null} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[90vh] max-w-5xl flex-col overflow-hidden p-0"
      >
        <DialogHeader className="shrink-0 border-b border-brand-100/70 px-6 pb-3 pr-12 pt-6 dark:border-white/10">
          <div className="flex items-center gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-white ring-1 ring-inset ring-white/25"
              aria-hidden
            >
              <BookMarked className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              {/* 标题位放文件名，和结果详情弹窗保持同一套约定 */}
              <DialogTitle
                className="truncate leading-tight"
                title={task?.filename ?? undefined}
              >
                {task?.filename ?? ""}
              </DialogTitle>
            </div>
          </div>
        </DialogHeader>

        <KnowledgePanel
          kbId={kbId}
          task={task}
          canWrite={canWrite}
          initialTab={initialTab}
          className="min-h-0 flex-1"
        />

        <div className="flex shrink-0 items-center justify-end border-t border-brand-100/70 bg-white/40 px-6 py-3.5 dark:border-white/10 dark:bg-white/5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            关闭
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
