"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BookMarked,
  Check,
  Copy,
  FileCode2,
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
import { streamSSE } from "@/components/workflow/sse";
import { apiUrl, authToken, getImportTaskResult, listModels } from "@/lib/api";
import type { AiModel } from "@/types/model";
import type {
  ImportTask,
  ImportTaskArtifact,
  ImportTaskArtifactKind,
  ImportTaskResultDetail,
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

type TabKey = "overview" | "summary" | "diagram" | "mindmap";

const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "知识概览" },
  { key: "summary", label: "知识总结" },
  { key: "diagram", label: "知识图解" },
  { key: "mindmap", label: "思维导图" },
];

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

function OverviewContent({ detail }: { detail: ImportTaskResultDetail }) {
  if (!detail.summary) {
    if (detail.summary_status === "failed") {
      return (
        <Notice
          tone="amber"
          title="知识概览生成失败"
          hint="不影响文档导入与检索"
          detail={detail.summary_error}
        />
      );
    }
    return (
      <p className="py-6 text-center text-sm text-slate-400 dark:text-stone-500">
        {detail.summary_status === "skipped"
          ? detail.summary_error || "未生成知识概览（服务端未开启或正文为空）"
          : "该任务没有生成知识概览"}
      </p>
    );
  }
  return (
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
          {detail.summary_error}
        </p>
      )}
    </div>
  );
}

/* ── 生成选项：模型 + 思考深度 ──────────────────────────────────────────────── */

/** 生成前的两个选择。只出现在「还没生成」的空状态里——产物只生成一次，
 *  生成完再改这两个值也不会生效，摆在那里只会让人以为能改。 */
function GenerationOptions({
  models,
  modelId,
  onModelChange,
  thinking,
  onThinkingChange,
}: {
  models: AiModel[];
  modelId: string;
  onModelChange: (v: string) => void;
  thinking: ThinkingValue;
  onThinkingChange: (v: ThinkingValue) => void;
}) {
  return (
    <div className="w-full max-w-md space-y-3 text-left">
      <div className="flex items-center gap-3">
        <span className="w-16 shrink-0 text-[13px] text-slate-500 dark:text-stone-400">
          模型
        </span>
        <Select value={modelId} onValueChange={onModelChange}>
          <SelectTrigger className="h-9 flex-1 text-[13px]">
            <SelectValue placeholder="默认深度思考模型" />
          </SelectTrigger>
          <SelectContent>
            {models.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-slate-400 dark:text-stone-500">
                模型中心暂无深度思考模型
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

      <div className="flex items-center gap-3">
        <span className="w-16 shrink-0 text-[13px] text-slate-500 dark:text-stone-400">
          思考深度
        </span>
        <div className="flex flex-1 items-center gap-0.5 rounded-lg bg-slate-100/80 p-0.5 dark:bg-white/5">
          {THINKING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onThinkingChange(opt.value)}
              aria-pressed={thinking === opt.value}
              className={cn(
                "flex-1 rounded-[7px] px-2 py-1.5 text-[12px] transition-colors",
                thinking === opt.value
                  ? "bg-white font-medium text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                  : "text-slate-500 hover:text-brand-700 dark:text-slate-400 dark:hover:text-brand-300",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

    </div>
  );
}

/* ── 按需生成的页签内容 ─────────────────────────────────────────────────────── */

function ArtifactPane({
  kind,
  artifact,
  generating,
  streamText,
  error,
  options,
  onGenerate,
}: {
  kind: ImportTaskArtifactKind;
  artifact?: ImportTaskArtifact;
  generating: boolean;
  /** 流式生成中已经收到的增量文本，边到边显示 */
  streamText: string;
  error: string | null;
  /** 生成前的模型 / 思考深度选择器，由主弹窗注入 */
  options: React.ReactNode;
  onGenerate: () => void;
}) {
  const meta = TAB_META[kind];

  if (generating) {
    return (
      <div className="space-y-3">
        <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin text-brand-500 dark:text-brand-400" aria-hidden />
          正在生成{meta.title}…
          {!streamText && (
            <span className="text-[13px] text-slate-400 dark:text-stone-500">
              需要通读整篇正文，通常几十秒
            </span>
          )}
        </p>
        {/* 增量到达就渲染：Mermaid 要等整段语法完整才能画，所以流式期间只露源码 */}
        {streamText && (
          <pre className="max-h-[26rem] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-brand-100/70 bg-white/60 p-4 font-mono text-[13px] leading-[1.8] text-slate-700 dark:border-white/10 dark:bg-black/20 dark:text-stone-300">
            {streamText}
          </pre>
        )}
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-3">
        <Notice tone="red" title={`${meta.title}生成失败`} detail={error} />
        <div className="flex justify-center">
          <Button type="button" variant="outline" size="sm" onClick={onGenerate}>
            重新生成
          </Button>
        </div>
      </div>
    );
  }

  if (artifact?.status === "built" && artifact.content) {
    return kind === "summary" ? (
      // 复用 RAG 对话那套 Markdown 样式（含表格、代码块、链接），
      // 避免知识总结和问答里的排版各走一套、越长越不一致
      <div className="rag-markdown text-[15px] leading-[1.85] text-slate-700 dark:text-stone-200">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{artifact.content}</ReactMarkdown>
      </div>
    ) : (
      <MermaidView code={artifact.content} />
    );
  }

  // 还没生成过：给一个明确的入口，并说明「只生成一次」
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
      {options}
      <Button type="button" className="mt-1" onClick={onGenerate}>
        <Sparkles className="mr-1.5 h-4 w-4" aria-hidden />
        生成{meta.title}
      </Button>
    </div>
  );
}

/* ── 主弹窗 ─────────────────────────────────────────────────────────────────── */

export function KnowledgeDialog({
  kbId,
  task,
  onOpenChange,
}: {
  kbId: number;
  task: ImportTask | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [detail, setDetail] = useState<ImportTaskResultDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("overview");
  /** 本地产物缓存：生成成功后直接更新，切页签不再打接口 */
  const [artifacts, setArtifacts] = useState<
    Partial<Record<ImportTaskArtifactKind, ImportTaskArtifact>>
  >({});
  const [generating, setGenerating] = useState<ImportTaskArtifactKind | null>(null);
  /** 流式生成中已收到的增量文本 */
  const [streamText, setStreamText] = useState("");
  /** 可选的深度思考模型（模型中心 llm 类型）；空表示还没拉到 */
  const [models, setModels] = useState<AiModel[]>([]);
  /** 选中的模型 id；空串表示用默认记录 */
  const [modelId, setModelId] = useState("");
  /** 思考深度；默认关闭 —— 这些产物不需要推理，开着只会让人干等 */
  const [thinking, setThinking] = useState<ThinkingValue>("off");
  const [genError, setGenError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const open = task !== null;

  useEffect(() => {
    if (!task) {
      setDetail(null);
      setError(null);
      setArtifacts({});
      setGenError(null);
      setGenerating(null);
      setCopied(false);
      return;
    }
    let alive = true;
    setDetail(null);
    setError(null);
    setArtifacts({});
    setGenError(null);
    setGenerating(null);
    setCopied(false);
    setTab("overview");
    setLoading(true);
    // 深度思考模型列表：与模型中心同源，用户在那里加/停用这里跟着变。
    // 拉不到不影响主流程（生成时后端会回落到默认记录）
    listModels("llm")
      .then((res) => {
        if (alive) setModels(res.items.filter((m) => m.enabled));
      })
      .catch(() => undefined);
    getImportTaskResult(kbId, task.task_id)
      .then((res) => {
        if (!alive) return;
        setDetail(res);
        // 服务端已生成过的产物直接进本地缓存，页签上能立刻显示出来
        setArtifacts(res.artifacts ?? {});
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
  }, [kbId, task]);

  const kind = ARTIFACT_OF[tab];

  const handleGenerate = useCallback(async () => {
    if (!task || !kind) return;
    setGenerating(kind);
    setGenError(null);
    setStreamText("");
    // 增量累积在局部变量里：setState 是异步的，onEvent 里读不到最新值
    let buffered = "";
    try {
      await streamSSE(
        apiUrl(
          `/knowledge/${kbId}/import-tasks/${task.task_id}/artifacts/${kind}/stream`,
        ),
        {
          method: "POST",
          token: authToken(),
          body: {
            // 空串表示「用默认记录」，不传字段而不是传 null
            ...(modelId ? { model_id: Number(modelId) } : {}),
            thinking,
          },
        },
        {
          onEvent: (event, data) => {
            if (event === "delta") {
              buffered += String(data.text ?? "");
              setStreamText(buffered);
            } else if (event === "done") {
              // 服务端返回的是清洗后的最终内容（剥了围栏、补齐了 Mermaid 指令头），
              // 不能拿流式拼接的原文当结果
              const content = String(data.content ?? buffered);
              setArtifacts((prev) => ({
                ...prev,
                [kind]: {
                  status: "built",
                  content,
                  model: (data.model as string | null) ?? null,
                },
              }));
            } else if (event === "error") {
              setGenError(String(data.message ?? "生成失败，请稍后重试"));
            }
          },
          onError: (err) => setGenError(err.message),
        },
      );
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "生成失败，请稍后重试");
    } finally {
      setGenerating(null);
      setStreamText("");
    }
  }, [kbId, task, kind, modelId, thinking]);

  /** 当前页签可复制的内容：概览取 summary，其余取产物正文 */
  const copyText = kind
    ? artifacts[kind]?.content ?? ""
    : detail?.summary ?? "";

  async function handleCopy() {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板权限被拒：静默
    }
  }

  /** 页签上的小圆点：已经生成过的标一下，用户不用逐个点开找 */
  function tabReady(key: TabKey): boolean {
    const k = ARTIFACT_OF[key];
    if (!k) return Boolean(detail?.summary);
    return artifacts[k]?.status === "built";
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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

          {/* 页签：自绘分段控件，跟着品牌色走 */}
          <div
            className="mt-3 flex items-center gap-1 overflow-x-auto"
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
                  onClick={() => setTab(item.key)}
                  className={cn(
                    "relative shrink-0 rounded-lg px-3.5 py-2 text-sm transition-colors",
                    active
                      ? "bg-brand-100 font-medium text-brand-800 dark:bg-brand-500/20 dark:text-brand-200"
                      : "text-slate-500 hover:bg-brand-50 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-white/5 dark:hover:text-brand-300",
                  )}
                >
                  {item.label}
                  {tabReady(item.key) && (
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
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {loading && (
            <p className="flex items-center justify-center gap-2 py-14 text-[15px] text-slate-500 dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在加载…
            </p>
          )}
          {error && <Notice tone="red" title={error} />}
          {detail && (
            <>
              {tab === "overview" ? (
                <OverviewContent detail={detail} />
              ) : kind ? (
                <ArtifactPane
                  kind={kind}
                  artifact={artifacts[kind]}
                  generating={generating === kind}
                  streamText={generating === kind ? streamText : ""}
                  error={generating === null ? genError : null}
                  options={
                    <GenerationOptions
                      models={models}
                      modelId={modelId}
                      onModelChange={setModelId}
                      thinking={thinking}
                      onThinkingChange={setThinking}
                    />
                  }
                  onGenerate={() => void handleGenerate()}
                />
              ) : null}
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-brand-100/70 bg-white/40 px-6 py-3.5 dark:border-white/10 dark:bg-white/5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!copyText || copied}
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
            ) : (
              <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            )}
            {copied ? "已复制" : "复制本页"}
          </Button>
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
