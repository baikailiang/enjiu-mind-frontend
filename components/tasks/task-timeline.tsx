"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  FileText,
  Globe,
  LayoutGrid,
  ListTodo,
  Loader2,
  Search,
  Sparkles,
  Square,
  Terminal,
} from "lucide-react";

import { cn } from "@/lib/utils";

export type TimelineTaskStatus = "running" | "completed" | "failed" | "stopped";
export type TimelineToolStatus = "running" | "done" | "failed" | "stopped";

export type TimelineTool = {
  id: string;
  name: string;
  action?: string;
  status: TimelineToolStatus;
  summary?: string;
  duration?: string;
  startedAt?: string | null;
  endedAt?: string | null;
};

export type TimelineBlock =
  | {
      kind: "lifecycle";
      id: string;
      phase: string;
      startedAt?: string | null;
      endedAt?: string | null;
    }
  | {
      kind: "narration";
      id: string;
      text: string;
      source: "model" | "system";
      at?: string | null;
    }
  | {
      kind: "context_read";
      id: string;
      source: string;
      target: string;
      count: number;
      status: TimelineToolStatus;
      duration_ms?: number;
      at?: string | null;
    }
  | {
      kind: "file_change";
      id: string;
      files: {
        path: string;
        additions: number;
        deletions: number;
        generated?: boolean;
      }[];
      additions: number;
      deletions: number;
      status: TimelineToolStatus;
      at?: string | null;
    }
  | {
      kind: "agent_message";
      id: string;
      from: string;
      messageKind: "incoming" | "status";
      text: string;
      at?: string | null;
    }
  | {
      kind: "error";
      id: string;
      message: string;
      tool?: string;
      at?: string | null;
    }
  | {
      kind: "tool_group";
      id: string;
      tools: TimelineTool[];
      startedAt?: string | null;
      endedAt?: string | null;
    };

export type TimelineToolGroup = {
  key: string;
  tools: TimelineTool[];
  status: TimelineToolStatus;
  duration?: string;
};

const TOOL_STATUS_META: Record<TimelineToolStatus, { label: string; box: string }> = {
  running: {
    label: "执行中",
    box: "border-sky-200 bg-sky-50 text-sky-500 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
  },
  done: {
    label: "完成",
    box: "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  },
  failed: {
    label: "失败",
    box: "border-rose-200 bg-rose-50 text-rose-500 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
  },
  stopped: {
    label: "已停止",
    box: "border-slate-200 bg-slate-50 text-slate-400 dark:border-white/10 dark:bg-white/5 dark:text-stone-500",
  },
};

const TOOL_DISPLAY_NAMES: Record<string, string> = {
  pwsh: "运行命令",
  bash: "运行命令",
  shell: "运行命令",
  terminal: "运行命令",
  str_replace_editor: "编辑文件",
  read_image: "查看图片",
  working_directory: "切换工作目录",
  skill: "加载技能",
  subagent: "委派子代理",
  office_create: "生成 Office 文档",
  office_read: "读取 Office 文件",
};

function actionLabel(tool: TimelineTool): string {
  return (
    (tool.action ?? "").trim() ||
    TOOL_DISPLAY_NAMES[tool.name] ||
    tool.name
  );
}

/** 摘要是多行输出时，优先跳过空行、表格表头和分隔线，取第一条有效内容。 */
export function previewSummary(summary?: string): string {
  const lines = (summary ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return "";
  const separator = /^[-=_]{2,}(?:\s+[-=_]{2,})*$/;
  const isTableHeader = (index: number) =>
    /\s{2,}/.test(lines[index] ?? "") &&
    separator.test(lines[index + 1] ?? "");
  if (isTableHeader(0)) {
    const data = lines.find(
      (line, index) => index > 1 && !separator.test(line),
    );
    if (data) return data;
  }
  if (lines[0].startsWith("Traceback (most recent call last):")) {
    return "执行失败，展开查看详情";
  }
  return lines[0];
}

function toolGroupStatus(tools: TimelineTool[]): TimelineToolStatus {
  if (tools.some((tool) => tool.status === "running")) return "running";
  if (tools.some((tool) => tool.status === "failed")) return "failed";
  if (tools.every((tool) => tool.status === "stopped")) return "stopped";
  return "done";
}

function sumToolDuration(tools: TimelineTool[]): string | undefined {
  let total = 0;
  let found = false;
  for (const tool of tools) {
    const match = tool.duration?.match(/([\d.]+)s/);
    if (match) {
      total += Number(match[1]);
      found = true;
    }
  }
  return found ? `${total.toFixed(1)}s` : undefined;
}

/** 连续工具合并为一组；旁白块会在后端/状态层切断分组。 */
export function groupTimelineTools(tools: TimelineTool[]): TimelineToolGroup[] {
  const groups: TimelineToolGroup[] = [];
  for (const tool of tools) {
    const last = groups[groups.length - 1];
    if (last) {
      last.tools.push(tool);
      last.status = toolGroupStatus(last.tools);
      last.duration = sumToolDuration(last.tools);
      continue;
    }
    groups.push({
      key: `tools:${tool.id}`,
      tools: [tool],
      status: tool.status,
      duration: tool.duration,
    });
  }
  return groups;
}

/** 合并连续生命周期块，避免每个引擎阶段都单独占一行。 */
export function normalizeTimelineBlocks(blocks: TimelineBlock[]): TimelineBlock[] {
  const result: TimelineBlock[] = [];
  for (const block of blocks) {
    const last = result[result.length - 1];
    if (block.kind === "lifecycle" && last?.kind === "lifecycle") {
      result[result.length - 1] = {
        ...last,
        phase: block.phase,
        startedAt: last.startedAt ?? block.startedAt ?? null,
        endedAt: block.endedAt ?? last.endedAt ?? null,
      };
      continue;
    }
    if (block.kind === "tool_group" && last?.kind === "tool_group") {
      result[result.length - 1] = {
        ...last,
        tools: [...last.tools, ...block.tools],
        startedAt: last.startedAt ?? block.startedAt,
        endedAt: block.endedAt ?? last.endedAt,
      };
      continue;
    }
    if (block.kind === "narration" && !block.text.trim()) continue;
    result.push(block);
  }
  return result;
}

export function buildLegacyTimelineBlocks(
  tools: TimelineTool[],
  processMessages: string[],
): TimelineBlock[] {
  const blocks: TimelineBlock[] = processMessages
    .filter((text) => text.trim())
    .map((text, index) => ({
      kind: "narration" as const,
      id: `legacy-narration-${index}`,
      text,
      source: "model" as const,
    }));
  if (tools.length > 0) {
    blocks.push({
      kind: "tool_group",
      id: "legacy-tools",
      tools,
      startedAt: tools[0]?.startedAt ?? null,
      endedAt: tools[tools.length - 1]?.endedAt ?? null,
    });
  }
  return normalizeTimelineBlocks(blocks);
}

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  return `${String(minutes).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function elapsedSeconds(
  start?: string | null,
  end?: string | null,
  now = Date.now(),
): number | null {
  if (!start) return null;
  const startMs = Date.parse(start);
  if (!Number.isFinite(startMs)) return null;
  const endMs = end ? Date.parse(end) : now;
  if (!Number.isFinite(endMs)) return null;
  return Math.max(0, (endMs - startMs) / 1000);
}

function toolTypeIcon(name: string) {
  if (name.startsWith("doc_") || name.endsWith("_file") || name === "list_dir") {
    return FileText;
  }
  if (name.startsWith("memory_") || name === "subagent") return Sparkles;
  if (name.startsWith("web_") || name.includes("fetch")) return Globe;
  if (name.startsWith("kb_") || name.includes("search")) return Search;
  if (name.startsWith("mcp_")) return LayoutGrid;
  if (name.startsWith("plan_")) return ListTodo;
  return Terminal;
}

function StatusNode({ status }: { status: TimelineToolStatus }) {
  const meta = TOOL_STATUS_META[status];
  return (
    <span
      className={cn(
        "relative z-10 flex h-5 w-5 items-center justify-center rounded-full border",
        meta.box,
      )}
      aria-label={meta.label}
    >
      {status === "running" ? (
        <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : status === "failed" ? (
        <AlertCircle className="h-3 w-3" aria-hidden />
      ) : status === "stopped" ? (
        <Square className="h-2.5 w-2.5" aria-hidden />
      ) : (
        <Check className="h-3 w-3" aria-hidden />
      )}
    </span>
  );
}

function ToolRow({
  tool,
  open,
  onToggle,
}: {
  tool: TimelineTool;
  open: boolean;
  onToggle: () => void;
}) {
  const summary = tool.summary ?? "";
  const preview = previewSummary(summary);
  const canExpand = Boolean(summary);
  const meta = TOOL_STATUS_META[tool.status];
  const TypeIcon = toolTypeIcon(tool.name);

  return (
    <div className="overflow-hidden rounded-xl border border-brand-100/50 bg-white/55 dark:border-white/10 dark:bg-white/[0.03]">
      <button
        type="button"
        aria-expanded={canExpand ? open : undefined}
        onClick={() => {
          if (canExpand) onToggle();
        }}
        className="flex w-full items-start gap-2 px-2.5 py-2 text-left"
      >
        <span
          className={cn(
            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
            meta.box,
          )}
        >
          {tool.status === "running" ? (
            <Loader2 className="h-2.5 w-2.5 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : tool.status === "failed" ? (
            <AlertCircle className="h-2.5 w-2.5" aria-hidden />
          ) : tool.status === "stopped" ? (
            <Square className="h-2 w-2" aria-hidden />
          ) : (
            <Check className="h-2.5 w-2.5" aria-hidden />
          )}
          <span className="sr-only">{meta.label}</span>
        </span>
        <TypeIcon
          className="mt-[3px] h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-stone-500"
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="min-w-0 truncate text-caption font-medium text-slate-600 dark:text-stone-300">
              {actionLabel(tool)}
            </p>
            {tool.duration ? (
              <span className="ml-auto shrink-0 text-micro tabular-nums text-slate-400 dark:text-stone-500">
                {tool.duration}
              </span>
            ) : null}
            {canExpand ? (
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform dark:text-stone-500",
                  open && "rotate-180",
                )}
                aria-hidden
              />
            ) : null}
          </div>
          {preview ? (
            <p className="mt-0.5 truncate text-caption text-slate-400 dark:text-stone-500">
              {preview}
            </p>
          ) : null}
        </div>
      </button>
      {open && summary ? (
        <div className="border-t border-brand-100/50 px-3 py-2 dark:border-white/10">
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-slate-900/90 p-2.5 text-[11px] leading-relaxed text-slate-100">
            {summary}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

function ToolGroupRow({
  block,
  now,
  open,
  onToggle,
  openToolIds,
  onToggleTool,
}: {
  block: Extract<TimelineBlock, { kind: "tool_group" }>;
  now: number;
  open: boolean;
  onToggle: () => void;
  openToolIds: Record<string, boolean>;
  onToggleTool: (id: string) => void;
}) {
  const status = toolGroupStatus(block.tools);
  const TypeIcon = toolTypeIcon(block.tools[0]?.name ?? "");
  const lastSummary = [...block.tools]
    .reverse()
    .map((tool) => tool.summary ?? "")
    .find((summary) => previewSummary(summary));
  const preview = previewSummary(lastSummary);
  const lastTool = block.tools[block.tools.length - 1] ?? block.tools[0];
  const displayName = lastTool ? actionLabel(lastTool) : "";
  const failed = block.tools.filter((tool) => tool.status === "failed").length;
  const start = block.startedAt ?? block.tools[0]?.startedAt;
  const end = block.endedAt ?? (status === "running" ? null : undefined);
  const elapsed = elapsedSeconds(start, end || null, now);
  const duration = block.tools.length > 1 ? sumToolDuration(block.tools) : undefined;

  return (
    <div className="overflow-hidden rounded-xl border border-brand-100/50 bg-white/55 dark:border-white/10 dark:bg-white/[0.03]">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-start gap-2 px-2.5 py-2 text-left"
      >
        <StatusNode status={status} />
        <TypeIcon
          className="mt-[3px] h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-stone-500"
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="min-w-0 truncate text-caption font-medium text-slate-600 dark:text-stone-300">
              执行工具 {block.tools.length} 次
              {failed > 0 ? (
                <span className="ml-1 text-rose-500 dark:text-rose-300">
                  · {failed} 次失败
                </span>
              ) : null}
            </p>
            {elapsed != null || duration ? (
              <span className="ml-auto shrink-0 text-micro tabular-nums text-slate-400 dark:text-stone-500">
                {elapsed != null ? formatClock(elapsed) : duration}
              </span>
            ) : null}
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform dark:text-stone-500",
                open && "rotate-180",
              )}
              aria-hidden
            />
          </div>
          {displayName || preview ? (
            <p className="mt-0.5 truncate text-caption text-slate-400 dark:text-stone-500">
              {displayName}
              {displayName && preview ? " · " : ""}
              {preview}
            </p>
          ) : null}
        </div>
      </button>
      {open ? (
        <div className="space-y-1.5 border-t border-brand-100/50 bg-white/30 p-2 dark:border-white/10 dark:bg-white/[0.02]">
          {block.tools.map((tool) => (
            <ToolRow
              key={tool.id}
              tool={tool}
              open={Boolean(openToolIds[tool.id])}
              onToggle={() => onToggleTool(tool.id)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ContextEventRow({
  block,
}: {
  block: Extract<TimelineBlock, { kind: "context_read" }>;
}) {
  const Icon =
    block.source === "网页" || block.source === "公开资料"
      ? Globe
      : block.source.includes("知识") || block.source === "记忆"
        ? Search
        : FileText;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-slate-500 dark:text-stone-400">
      <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-stone-500" aria-hidden />
      <span className="shrink-0">{block.source}</span>
      <span className="min-w-0 max-w-full truncate text-slate-600 dark:text-stone-300">
        {block.target || "已完成读取"}
      </span>
      {block.count > 1 ? (
        <span className="rounded-full bg-brand-50 px-1.5 py-px text-micro text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
          +{block.count}
        </span>
      ) : null}
      {block.duration_ms ? (
        <span className="ml-auto shrink-0 text-micro tabular-nums text-slate-300 dark:text-stone-600">
          {(block.duration_ms / 1000).toFixed(1)}s
        </span>
      ) : null}
    </div>
  );
}

function FileChangeCard({
  block,
}: {
  block: Extract<TimelineBlock, { kind: "file_change" }>;
}) {
  const [open, setOpen] = useState(false);
  const files = block.files ?? [];
  const visible = open ? files : files.slice(0, 4);
  const hasMore = files.length > visible.length;
  const title = files.some((file) => file.generated)
    ? "已生成/修改"
    : "已编辑";
  return (
    <div className="overflow-hidden rounded-xl border border-brand-100/60 bg-white/70 dark:border-white/10 dark:bg-white/[0.04]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
          <FileText className="h-3.5 w-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate text-body-sm font-medium text-slate-600 dark:text-stone-300">
          {title} {files.length} 个文件
        </span>
        <span className="shrink-0 text-micro tabular-nums text-emerald-600 dark:text-emerald-300">
          +{block.additions}
        </span>
        <span className="shrink-0 text-micro tabular-nums text-rose-500 dark:text-rose-300">
          -{block.deletions}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform dark:text-stone-500",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      <div className="border-t border-brand-100/50 px-3 py-1.5 dark:border-white/10">
        {visible.map((file, index) => (
          <div key={`${file.path}-${index}`} className="flex items-center gap-2 py-0.5 text-micro">
            <span className="min-w-0 flex-1 truncate text-slate-500 dark:text-stone-400">
              {file.path}
            </span>
            <span className="shrink-0 tabular-nums text-emerald-600 dark:text-emerald-300">
              +{file.additions}
            </span>
            <span className="shrink-0 tabular-nums text-rose-500 dark:text-rose-300">
              -{file.deletions}
            </span>
          </div>
        ))}
        {hasMore ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-1 text-micro text-brand-600 hover:underline dark:text-brand-300"
          >
            全部 {files.length} 个文件
          </button>
        ) : null}
      </div>
    </div>
  );
}

function AgentMessageChip({
  block,
}: {
  block: Extract<TimelineBlock, { kind: "agent_message" }>;
}) {
  return (
    <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-brand-100/70 bg-white/70 px-2.5 py-1 text-micro text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
      <Sparkles className="h-3 w-3 shrink-0 text-brand-500 dark:text-brand-300" aria-hidden />
      <span className="shrink-0">
        {block.messageKind === "incoming" ? "收到消息：" : "子代理："}
      </span>
      <span className="min-w-0 truncate font-medium text-slate-600 dark:text-stone-300">
        {block.from}
      </span>
      {block.text && block.text !== "收到消息" ? (
        <span className="min-w-0 truncate text-slate-400 dark:text-stone-500">
          {block.text}
        </span>
      ) : null}
    </div>
  );
}

function ErrorBlock({
  block,
  onRetry,
}: {
  block: Extract<TimelineBlock, { kind: "error" }>;
  onRetry?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 px-3 py-2.5 dark:border-rose-500/25 dark:bg-rose-500/10">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500 dark:text-rose-300" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium text-rose-700 dark:text-rose-200">
            {block.message || "执行失败"}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-md bg-rose-600 px-2 py-1 text-micro text-white hover:bg-rose-700"
              >
                重试
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              className="text-micro text-rose-600/80 hover:underline dark:text-rose-300/80"
            >
              技术详情
            </button>
          </div>
          {open ? (
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-white/70 p-2 text-[11px] leading-relaxed text-rose-700 dark:bg-black/20 dark:text-rose-200">
              {block.message}
            </pre>
          ) : null}
        </div>
      </div>
    </div>
  );
}


export function TaskTimeline({
  blocks,
  status,
  elapsed,
  onRetry,
}: {
  blocks: TimelineBlock[];
  status: TimelineTaskStatus;
  elapsed: number;
  onRetry?: () => void;
}) {
  const [openToolIds, setOpenToolIds] = useState<Record<string, boolean>>({});
  const [openGroupKeys, setOpenGroupKeys] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());
  const normalized = normalizeTimelineBlocks(blocks).filter(
    (block) => block.kind !== "lifecycle",
  );

  useEffect(() => {
    if (status !== "running") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  if (normalized.length === 0) return null;

  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-2.5 flex items-center justify-end">
        <span className="text-micro tabular-nums text-slate-400 dark:text-stone-500">
          {formatClock(elapsed)}
        </span>
      </div>

      <div className="max-h-[44vh] min-h-0 overflow-y-auto overscroll-contain pr-1">
        <ol className="space-y-0">
          {normalized.map((block, index) => {
            const isLast = index === normalized.length - 1;
            const lineTone =
              status === "failed"
                ? "bg-rose-200/70 dark:bg-rose-500/30"
                : status === "stopped"
                  ? "bg-slate-200/70 dark:bg-white/10"
                  : "bg-brand-100/80 dark:bg-white/10";

            if (block.kind === "narration") {
              return (
                <li key={block.id} className="relative flex gap-3">
                  <div className="relative flex w-6 shrink-0 justify-center" aria-hidden>
                    <span className="relative z-10 mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-brand-100 bg-white/80 text-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-brand-300">
                      <Sparkles className="h-2.5 w-2.5" />
                    </span>
                    {!isLast ? (
                      <span className={cn("absolute top-5 -bottom-2 w-px", lineTone)} />
                    ) : null}
                  </div>
                  <div className="mb-3 min-w-0 flex-1">
                    <p
                      className={cn(
                        "max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-tl-md border px-3 py-2 text-caption leading-relaxed",
                        block.source === "system"
                          ? "border-slate-200/60 bg-slate-50/70 text-slate-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-500"
                          : "border-brand-100/70 bg-white/80 text-slate-600 shadow-sm dark:border-white/10 dark:bg-white/[0.05] dark:text-stone-300",
                      )}
                    >
                      {block.text}
                    </p>
                  </div>
                </li>
              );
            }

            if (block.kind === "context_read") {
              const Icon =
                block.source === "网页" || block.source === "公开资料"
                  ? Globe
                  : block.source.includes("知识") || block.source === "记忆"
                    ? Search
                    : FileText;
              return (
                <li key={block.id} className="relative flex gap-3">
                  <div className="relative flex w-6 shrink-0 justify-center" aria-hidden>
                    <span className="relative z-10 mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-brand-100 bg-white/80 text-slate-400 dark:border-white/10 dark:bg-white/5 dark:text-stone-500">
                      <Icon className="h-2.5 w-2.5" />
                    </span>
                    {!isLast ? (
                      <span className={cn("absolute top-5 -bottom-2 w-px", lineTone)} />
                    ) : null}
                  </div>
                  <div className="mb-2 min-w-0 flex-1 pt-0.5">
                    <ContextEventRow block={block} />
                  </div>
                </li>
              );
            }

            if (block.kind === "file_change") {
              return (
                <li key={block.id} className="relative flex gap-3">
                  <div className="relative flex w-6 shrink-0 justify-center" aria-hidden>
                    <span className="relative z-10 mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300">
                      <FileText className="h-2.5 w-2.5" />
                    </span>
                    {!isLast ? (
                      <span className={cn("absolute top-5 -bottom-2 w-px", lineTone)} />
                    ) : null}
                  </div>
                  <div className="mb-3 min-w-0 flex-1">
                    <FileChangeCard block={block} />
                  </div>
                </li>
              );
            }

            if (block.kind === "agent_message") {
              return (
                <li key={block.id} className="relative flex gap-3">
                  <div className="relative flex w-6 shrink-0 justify-center" aria-hidden>
                    <span className="relative z-10 mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-brand-100 bg-white/80 text-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-brand-300">
                      <Sparkles className="h-2.5 w-2.5" />
                    </span>
                    {!isLast ? (
                      <span className={cn("absolute top-5 -bottom-2 w-px", lineTone)} />
                    ) : null}
                  </div>
                  <div className="mb-2 min-w-0 flex-1 pt-0.5">
                    <AgentMessageChip block={block} />
                  </div>
                </li>
              );
            }

            if (block.kind === "error") {
              return (
                <li key={block.id} className="relative flex gap-3">
                  <div className="relative flex w-6 shrink-0 justify-center" aria-hidden>
                    <span className="relative z-10 mt-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-rose-500 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300">
                      <AlertCircle className="h-2.5 w-2.5" />
                    </span>
                    {!isLast ? (
                      <span className={cn("absolute top-5 -bottom-2 w-px", lineTone)} />
                    ) : null}
                  </div>
                  <div className="mb-3 min-w-0 flex-1">
                    <ErrorBlock block={block} onRetry={onRetry} />
                  </div>
                </li>
              );
            }

            return (
              <li key={block.id} className="relative flex gap-3">
                <div className="relative flex w-6 shrink-0 justify-center" aria-hidden>
                  <StatusNode status={toolGroupStatus(block.tools)} />
                  {!isLast ? (
                    <span className={cn("absolute top-5 -bottom-2 w-px", lineTone)} />
                  ) : null}
                </div>
                <div className="mb-3 min-w-0 flex-1">
                  <ToolGroupRow
                    block={block}
                    now={now}
                    open={Boolean(openGroupKeys[block.id])}
                    onToggle={() =>
                      setOpenGroupKeys((current) => ({
                        ...current,
                        [block.id]: !current[block.id],
                      }))
                    }
                    openToolIds={openToolIds}
                    onToggleTool={(id) =>
                      setOpenToolIds((current) => ({
                        ...current,
                        [id]: !current[id],
                      }))
                    }
                  />
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
