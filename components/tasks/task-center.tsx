"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlertCircle,
  Archive,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  FileText,
  FolderInput,
  FolderOpen,
  Globe,
  LayoutGrid,
  ListTodo,
  Loader2,
  Lock,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Table2,
  Terminal,
  Trash2,
  Users,
  X,
} from "lucide-react";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { useLlmModels } from "@/components/knowledge/use-llm-models";
import { ArtifactPreview, type ArtifactPreviewKind } from "@/components/tasks/artifact-preview";
import { PendingInputCard } from "@/components/tasks/pending-input-card";
import {
  TaskTimeline,
  buildLegacyTimelineBlocks,
  normalizeTimelineBlocks,
  type TimelineBlock,
  type TimelineTool,
} from "@/components/tasks/task-timeline";
import { TeamPanel } from "@/components/tasks/team-panel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  apiUrl,
  continueAgentTask,
  createAgentTask,
  fetchAgentTaskArtifactBlob,
  fetchAgentTaskAttachmentBlob,
  getAgentTask,
  importKnowledge,
  listAgentTaskArtifacts,
  listAgentTaskAttachments,
  listAgentThreadAttachments,
  listAgentTasks,
  listKnowledgeBases,
  retryAgentTask,
  stopAgentTask,
  streamAgentTask,
  submitAgentTaskInput,
  uploadAgentTaskAttachment,
  type AgentTaskArtifactOut,
  type AgentTaskAttachmentOut,
  type AgentTaskOut,
  type AgentTaskPendingInput,
  type AgentTaskPlanStep,
  type AgentTaskTeamConfig,
  type AgentTaskTimelineBlock,
  type AgentTaskTimelineTool,
  type AgentTaskTool,
  type AgentTaskTeamMember,
  type AgentTaskTeamState,
  type AgentTaskTeamTask,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type { KnowledgeBase } from "@/types/knowledge";

type TaskStatus = "running" | "completed" | "failed" | "stopped";

type PendingAttachment = AgentTaskAttachmentOut;

type ToolEvent = {
  id: string;
  name: string;
  status: "running" | "done" | "failed" | "stopped";
  summary?: string;
  duration?: string;
};

type Artifact = {
  id: string;
  /** 后端产物/附件主键；本地 mock 产物为空 */
  backendId?: number;
  /** 区分任务产物和用户上传附件，下载接口不同 */
  source?: "artifact" | "attachment";
  name: string;
  kind: ArtifactPreviewKind;
  size: string;
  sizeBytes?: number;
  status: "generating" | "ready";
  content: string;
  url?: string;
  contentUrl?: string;
  createdAt?: string | null;
  sheets?: { name: string; rows: string[][] }[];
  slides?: { title: string; bullets: string[] }[];
};

type Task = {
  id: string;
  /** 后端 AgentTask 主键，用于调用任务 API */
  taskId: number;
  /** 用户第一次输入的内容，同时作为任务标题 */
  goal: string;
  status: TaskStatus;
  elapsed: number;
  createdAt: string;
  /** 排序用时间戳；createdAt 只负责展示，格式不参与比较 */
  createdAtMs: number;
  /** 最近一次执行状态变化的时间，任务列表按它倒序 */
  updatedAtMs: number;
  tools: ToolEvent[];
  /** 按时间顺序展示的旁白 / 工具组 / 生命周期块 */
  timeline: TimelineBlock[];
  /** 创建请求尚未返回时先占位，避免自动组队/引擎启动期间空白 */
  pending?: boolean;
  summary?: string;
  /** 模型在步骤中产生的思考/观察文本 */
  processMessages: string[];
  /** 当前正在流式接收、尚未通过 message.completed 收尾的文本 */
  streamText?: string;
  /** 已完成但尚未确认是过程旁白还是最终回答的消息 */
  pendingProcessText?: string;
  pendingProcessId?: string;
  table?: { head: string[]; rows: string[][] };
  note?: string;
  error?: string;
  artifacts: Artifact[];
  /** 模型可选创建的计划；为空时不展示计划面板 */
  plan: AgentTaskPlanStep[];
  /** 本轮上传的附件（历史任务从后端恢复） */
  attachments: Artifact[];
  /** 当前线程上传过的全部附件，用于追问时再次选择 */
  threadAttachments: Artifact[];
  usage: string;
  pendingInput?: AgentTaskPendingInput;
  memoryCount?: number;
  team?: AgentTaskTeamConfig;
  teamState?: AgentTaskTeamState;
  threadId: number | null;
  parentTaskId: number | null;
  turnIndex: number;
  engineSessionId: string | null;
  modelId: number | null;
  modelName: string | null;
};

function makeOptimisticTask(text: string): Task {
  const nowIso = new Date().toISOString();
  return {
    id: `T-pending-${Date.now()}`,
    taskId: -Date.now(),
    goal: text,
    status: "running",
    elapsed: 0,
    createdAt: formatTaskTime(nowIso),
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
    tools: [],
    timeline: [
      {
        kind: "lifecycle",
        id: `lifecycle-local-${Date.now()}`,
        phase: "submitting",
        startedAt: nowIso,
        endedAt: null,
      },
    ],
    processMessages: [],
    artifacts: [],
    plan: [],
    attachments: [],
    threadAttachments: [],
    usage: "",
    pending: true,
    threadId: null,
    parentTaskId: null,
    turnIndex: 0,
    engineSessionId: null,
    modelId: null,
    modelName: null,
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatTaskTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (date.toDateString() === now.toDateString()) return `今天 ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${time}`;
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${time}`;
}

function appendNarration(
  timeline: TimelineBlock[],
  text: string,
  options: {
    source?: "model" | "system";
    id?: string;
    at?: string | null;
  } = {},
): TimelineBlock[] {
  const normalized = text.trim();
  if (!normalized) return timeline;
  const last = timeline[timeline.length - 1];
  if (
    last?.kind === "narration" &&
    last.text.trim() === normalized &&
    last.source === (options.source ?? "model")
  ) {
    return timeline;
  }
  return [
    ...timeline,
    {
      kind: "narration",
      id: options.id ?? `narration-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text: normalized,
      source: options.source ?? "model",
      at: options.at ?? null,
    },
  ];
}

function appendLifecycleBlock(
  timeline: TimelineBlock[],
  phase: string,
  at?: string | null,
): TimelineBlock[] {
  const last = timeline[timeline.length - 1];
  const moment = at ?? new Date().toISOString();
  if (last?.kind === "lifecycle" && !last.endedAt) {
    return [
      ...timeline.slice(0, -1),
      { ...last, phase, startedAt: last.startedAt ?? moment },
    ];
  }
  return [
    ...timeline,
    {
      kind: "lifecycle",
      id: `lifecycle-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      phase,
      startedAt: moment,
      endedAt: null,
    },
  ];
}

function closeLifecycle(
  timeline: TimelineBlock[],
  at: string,
): TimelineBlock[] {
  const last = timeline[timeline.length - 1];
  if (last?.kind === "lifecycle" && !last.endedAt) {
    return [...timeline.slice(0, -1), { ...last, endedAt: at }];
  }
  return timeline;
}

function addTimelineTool(task: Task, tool: TimelineTool): Task {
  const timeline = closeLifecycle(task.timeline, new Date().toISOString());
  const last = timeline[timeline.length - 1];
  if (last?.kind === "tool_group") {
    if (last.tools.some((item) => item.id === tool.id)) return task;
    return {
      ...task,
      timeline: [
        ...timeline.slice(0, -1),
        {
          ...last,
          tools: [...last.tools, tool],
          endedAt: null,
        },
      ],
    };
  }
  return {
    ...task,
    timeline: [
      ...timeline,
      {
        kind: "tool_group",
        id: `tool-group-${tool.id}`,
        tools: [tool],
        startedAt: tool.startedAt ?? new Date().toISOString(),
        endedAt: null,
      },
    ],
  };
}

function updateTimelineTool(
  task: Task,
  toolId: string,
  patch: Partial<TimelineTool>,
): Task {
  return {
    ...task,
    timeline: task.timeline.map((block) => {
      if (block.kind !== "tool_group") return block;
      let changed = false;
      const tools = block.tools.map((tool) => {
        if (tool.id !== toolId) return tool;
        changed = true;
        return { ...tool, ...patch };
      });
      if (!changed) return block;
      return {
        ...block,
        tools,
        endedAt: tools.every((tool) => tool.status !== "running")
          ? new Date().toISOString()
          : null,
      };
    }),
  };
}

function flushPendingProcess(task: Task): Task {
  if (!task.pendingProcessText) return task;
  const text = task.pendingProcessText;
  return {
    ...task,
    processMessages: [...task.processMessages, text],
    timeline: appendNarration(task.timeline, text, {
      source: "model",
      id: task.pendingProcessId,
    }),
    pendingProcessText: undefined,
    pendingProcessId: undefined,
  };
}

function toTask(item: AgentTaskOut): Task {
  const createdMs = item.created_at ? Date.parse(item.created_at) : NaN;
  const finishedMs = item.finished_at ? Date.parse(item.finished_at) : NaN;
  // 总耗时从提交时算起，自动组队/引擎启动的等待也要计入。
  const start = Number.isFinite(createdMs) ? createdMs : Date.now();
  const end = Number.isFinite(finishedMs) ? finishedMs : Date.now();
  const tools: TimelineTool[] = item.tools.map((tool) => mapTimelineTool(tool));
  const processMessages = item.process_messages ?? [];
  return {
    id: `T-${item.id}`,
    taskId: item.id,
    goal: item.input,
    status: item.status === "queued" ? "running" : item.status,
    elapsed: Math.max(0, Math.floor((end - start) / 1000)),
    createdAt: formatTaskTime(item.created_at),
    createdAtMs: Number.isFinite(createdMs) ? createdMs : Date.now(),
    updatedAtMs: item.updated_at ? Date.parse(item.updated_at) || Date.now() : Date.now(),
    tools,
    timeline: mapTimelineBlocks(item.timeline_blocks, tools, processMessages),
    summary: item.result || undefined,
    processMessages,
    error: item.error || undefined,
    artifacts: [],
    plan: item.plan ?? [],
    attachments: (item.attachments ?? []).map(toAttachment),
    threadAttachments: (item.thread_attachments ?? []).map(toAttachment),
    usage: "",
    pendingInput: item.pending_input ?? undefined,
    team: item.team,
    teamState: item.team_state,
    threadId: item.thread_id ?? null,
    parentTaskId: item.parent_task_id ?? null,
    turnIndex: item.turn_index ?? 0,
    engineSessionId: item.engine_session_id ?? null,
    modelId: item.model_id ?? null,
    modelName: item.model_name ?? null,
  };
}

const STATUS_META: Record<
  TaskStatus,
  { label: string; className: string; dot: string }
> = {
  running: {
    label: "执行中",
    className: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  completed: {
    label: "已完成",
    className:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  failed: {
    label: "失败",
    className: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300",
    dot: "bg-rose-500",
  },
  stopped: {
    label: "已停止",
    className:
      "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400",
    dot: "bg-slate-400",
  },
};

const TASK_MENU_ITEM_CLASS =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-body-sm text-slate-600 transition-colors hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-white/10";

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return "0 B";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function toArtifact(item: AgentTaskArtifactOut, taskId: number): Artifact {
  const base = `/agent-tasks/${taskId}/artifacts/${item.id}`;
  return {
    id: `a-${item.id}`,
    backendId: item.id,
    source: "artifact",
    name: item.name,
    kind: item.kind,
    size: formatBytes(item.size),
    sizeBytes: item.size,
    status: "ready",
    content: "",
    url: item.download_url || apiUrl(`${base}/download`),
    contentUrl: item.content_url || apiUrl(`${base}/content`),
    createdAt: item.created_at,
  };
}

function toAttachment(item: AgentTaskAttachmentOut): Artifact {
  const base = `/agent-tasks/attachments/${item.id}`;
  return {
    id: `att-${item.id}`,
    backendId: item.id,
    source: "attachment",
    name: item.name,
    kind: item.kind,
    size: formatBytes(item.size),
    sizeBytes: item.size,
    status: "ready",
    content: "",
    url: item.download_url || apiUrl(`${base}/download`),
    contentUrl: item.content_url || apiUrl(`${base}/content`),
    createdAt: item.created_at,
  };
}

function PlanPanel({ steps }: { steps: AgentTaskPlanStep[] }) {
  if (steps.length === 0) return null;
  return (
    <div className="rounded-xl border border-brand-100/70 bg-white/55 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="mb-1.5 flex items-center gap-1.5 text-caption font-medium text-slate-500 dark:text-stone-400">
        <ListTodo className="h-3.5 w-3.5 text-brand-500 dark:text-brand-300" aria-hidden />
        执行计划
      </div>
      <ol className="space-y-1">
        {steps.map((step) => (
          <li key={step.id} className="flex items-start gap-2 text-caption">
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
              {step.status === "running" ? (
                <Loader2 className="h-3 w-3 animate-spin text-brand-500 dark:text-brand-300" aria-hidden />
              ) : step.status === "failed" ? (
                <AlertCircle className="h-3 w-3 text-rose-500 dark:text-rose-300" aria-hidden />
              ) : step.status === "done" ? (
                <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-300" aria-hidden />
              ) : (
                <Square className="h-2.5 w-2.5 text-slate-300 dark:text-stone-600" aria-hidden />
              )}
            </span>
            <span className="min-w-0 flex-1 text-slate-600 dark:text-stone-300">
              {step.title}
              {step.detail ? (
                <span className="ml-1 text-slate-400 dark:text-stone-500">
                  {step.detail}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function artifactIcon(kind: Artifact["kind"]) {
  if (kind === "xlsx") return Table2;
  if (kind === "pptx") return Presentation;
  return FileText;
}

// 内部路径脱敏已下沉到后端（`app/core/path_redaction.py`，出站唯一出口）：
// REST 响应、SSE 事件、产物元数据都由服务端统一清洗，前端不再重复实现同一套规则。
function normalizeProcessText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function stripFinalProcessText(message: string, finalText: string): string {
  if (!finalText) return message;
  if (message.includes(finalText)) {
    return message.split(finalText, 1)[0].trimEnd();
  }
  if (isFinalProcessMessage(message, finalText)) return "";
  for (let size = Math.min(message.length, finalText.length); size >= 8; size -= 1) {
    if (message.endsWith(finalText.slice(0, size))) {
      return message.slice(0, -size).trimEnd();
    }
  }
  return message;
}

function isFinalProcessMessage(message: string, finalText: string): boolean {
  const normalizedMessage = normalizeProcessText(message);
  const normalizedFinal = normalizeProcessText(finalText);
  if (!normalizedMessage || !normalizedFinal) return false;
  if (normalizedMessage === normalizedFinal) return true;
  if (
    normalizedFinal.length >= 20 &&
    normalizedMessage.includes(normalizedFinal)
  ) {
    return true;
  }
  const marker = "## 假设与限制";
  if (normalizedFinal.includes(marker)) {
    return normalizedFinal.split(marker, 1)[0].trim() === normalizedMessage;
  }
  return false;
}

function mapTimelineTool(tool: AgentTaskTimelineTool | AgentTaskTool): TimelineTool {
  const status =
    tool.status === "ok"
      ? "done"
      : tool.status === "error"
        ? "failed"
        : tool.status === "stopped"
          ? "stopped"
          : "running";
  return {
    id: tool.id,
    name: tool.name,
    action: tool.action,
    status,
    summary: tool.summary,
    duration:
      typeof tool.duration_ms === "number" && tool.duration_ms > 0
        ? `${(tool.duration_ms / 1000).toFixed(1)}s`
        : undefined,
    startedAt: tool.started_at ?? null,
    endedAt: tool.ended_at ?? null,
  };
}

function mapTimelineBlocks(
  blocks: AgentTaskTimelineBlock[] | undefined,
  tools: TimelineTool[],
  processMessages: string[],
): TimelineBlock[] {
  if (blocks && blocks.length > 0) {
    return normalizeTimelineBlocks(
      blocks.map((block) => {
        if (block.kind === "lifecycle") {
          return {
            kind: "lifecycle" as const,
            id: block.id,
            phase: block.phase,
            startedAt: block.started_at ?? null,
            endedAt: block.ended_at ?? null,
          };
        }
        if (block.kind === "narration") {
          return {
            kind: "narration" as const,
            id: block.id,
            text: block.text,
            source: block.source === "system" ? "system" : "model",
            at: block.at ?? null,
          };
        }
        if (block.kind === "context_read") {
          return {
            kind: "context_read" as const,
            id: block.id,
            source: block.source,
            target: block.target,
            count: block.count,
            status: block.status,
            duration_ms: block.duration_ms,
            at: block.at ?? null,
          };
        }
        if (block.kind === "file_change") {
          return {
            kind: "file_change" as const,
            id: block.id,
            files: block.files,
            additions: block.additions,
            deletions: block.deletions,
            status: block.status,
            at: block.at ?? null,
          };
        }
        if (block.kind === "agent_message") {
          return {
            kind: "agent_message" as const,
            id: block.id,
            from: block.from,
            messageKind: block.message_kind,
            text: block.text,
            at: block.at ?? null,
          };
        }
        if (block.kind === "error") {
          return {
            kind: "error" as const,
            id: block.id,
            message: block.message,
            tool: block.tool,
            at: block.at ?? null,
          };
        }
        return {
          kind: "tool_group" as const,
          id: block.id,
          tools: block.tools.map(mapTimelineTool),
          startedAt: block.started_at ?? null,
          endedAt: block.ended_at ?? null,
        };
      }),
    );
  }
  return buildLegacyTimelineBlocks(tools, processMessages);
}

function inputTimeoutNotice(data: {
  kind?: "ask" | "approval";
  status?: string;
  default_option?: string;
  default_label?: string;
}): string {
  if (data.status !== "timeout") return "";
  if (data.kind === "ask") {
    const option = (data.default_option ?? "").trim();
    const label = (data.default_label ?? "").trim();
    return option
      ? `系统提示：询问超时，未收到回答，已按默认选项 ${option}${label ? `「${label}」` : ""}继续执行`
      : "系统提示：询问超时，未收到回答，已按保守策略继续执行";
  }
  if (data.kind === "approval") {
    return "系统提示：审批超时，未收到确认，已按拒绝处理，相关操作不会执行";
  }
  return "";
}

/**
 * CommonMark 对粗体边界很严格：
 * - 闭合标记紧贴汉字时不识别，补空格；
 * - 标记内侧有多余空格（如 `**标题 **`）时也不识别，先去掉。
 */
function normalizeMarkdown(text: string): string {
  // 按 ** 切段：奇数段是粗体内容。成对时去掉内侧多余空格，并补汉字边界空格。
  const parts = text.split("**");
  if (parts.length % 2 === 0) return text;
  let output = parts[0];
  for (let index = 1; index < parts.length; index += 2) {
    const bold = parts[index].trim();
    const rest = parts[index + 1] ?? "";
    if (/[\u4e00-\u9fff]$/.test(output) && !/\s$/.test(output)) output += " ";
    output += `**${bold}**`;
    if (/^[\u4e00-\u9fff]/.test(rest)) output += " ";
    output += rest;
  }
  return output;
}

const ARTIFACT_KIND_LABEL: Record<Artifact["kind"], string> = {
  md: "Markdown",
  txt: "文本",
  docx: "Word",
  pptx: "PPT",
  xlsx: "Excel",
  pdf: "PDF",
  image: "图片",
  other: "文件",
};

export function TaskCenter() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [streamPreview, setStreamPreview] = useState("");
  const [draft, setDraft] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [creating, setCreating] = useState(false);
  const [inputSubmitting, setInputSubmitting] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [taskTotal, setTaskTotal] = useState(0);
  const [taskPageOffset, setTaskPageOffset] = useState(0);
  const [loadingMoreTasks, setLoadingMoreTasks] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [taskMenuOpen, setTaskMenuOpen] = useState(false);
  const [permissionOpen, setPermissionOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<number | null>(null);
  const [fullAccess, setFullAccess] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [riskChecked, setRiskChecked] = useState(false);
  const [artifactListOpen, setArtifactListOpen] = useState(false);
  const [attachmentListOpen, setAttachmentListOpen] = useState(false);
  const [saveTargetOpen, setSaveTargetOpen] = useState(false);
  const [saveTargetKbs, setSaveTargetKbs] = useState<KnowledgeBase[]>([]);
  const [saveTargetKbId, setSaveTargetKbId] = useState<number | null>(null);
  const [saveTargetLoading, setSaveTargetLoading] = useState(false);
  const [saveTargetSaving, setSaveTargetSaving] = useState(false);
  const [saveTargetError, setSaveTargetError] = useState("");
  const [previewArtifactId, setPreviewArtifactId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [asideWidth, setAsideWidth] = useState(300);
  const [resizing, setResizing] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(600);
  const [previewResizing, setPreviewResizing] = useState(false);
  const resizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const previewResizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const streamsRef = useRef<Map<number, AbortController>>(new Map());
  const lastEventIdRef = useRef<Map<number, number>>(new Map());
  const reconnectTimersRef = useRef<Map<number, number>>(new Map());
  const reconnectAttemptsRef = useRef<Map<number, number>>(new Map());
  const fileRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const taskMenuRef = useRef<HTMLDivElement | null>(null);
  const permissionRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);

  // 模型中心已添加并启用的深度思考模型（llm 类型），优先展示默认项
  const { models: llmModels, loading: llmModelsLoading } = useLlmModels();
  const activeModel = useMemo(() => {
    const selected =
      selectedModelId != null
        ? llmModels.find((model) => model.id === selectedModelId)
        : null;
    return selected ?? llmModels.find((model) => model.is_default) ?? llmModels[0] ?? null;
  }, [llmModels, selectedModelId]);
  const modelLabel = activeModel
    ? activeModel.name?.trim() || activeModel.model_name
    : llmModelsLoading
      ? "模型加载中…"
      : "未配置深度思考模型";

  // 输入框随内容增高，空状态也保留多行输入空间
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
  }, [input]);
  // 选择过的模型被删除/停用时回落到默认项，避免把失效 id 发给后端
  const effectiveModelId = activeModel?.id;

  const selectedTask = useMemo(
    () => tasks.find((task) => task.id === selectedId) ?? null,
    [tasks, selectedId],
  );

  const reusableAttachments = useMemo(() => {
    if (!selectedTask) return [];
    const picked = new Set(attachments.map((item) => item.id));
    return selectedTask.threadAttachments.filter(
      (item) => item.backendId != null && !picked.has(item.backendId),
    );
  }, [attachments, selectedTask]);

  /** 按最近一次编辑更新时间倒序；搜索只过滤不改变顺序 */
  const visibleTasks = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    return tasks
      .filter((task) => !key || task.goal.toLowerCase().includes(key))
      .slice()
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [tasks, keyword]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTasks((current) =>
        current.map((task) =>
          task.status === "running"
            ? { ...task, elapsed: task.elapsed + 1 }
            : task,
        ),
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // 选中的任务仍在执行时续上事件流；已在流的任务由 streamsRef 去重。
  useEffect(() => {
    if (!selectedTask) return;
    if (selectedTask.status === "running") {
      startTaskStream(selectedTask.taskId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedTask?.status]);

  useEffect(() => {
    if (!selectedTask || selectedTask.taskId <= 0) return;
    // 列表接口不返回过程消息，选中任务时补一次详情
    void refreshTask(selectedTask.taskId);
    void loadTaskArtifacts(selectedTask.taskId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let alive = true;
    const streams = streamsRef.current;
    const reconnectTimers = reconnectTimersRef.current;
    const reconnectAttempts = reconnectAttemptsRef.current;
    const lastEventIds = lastEventIdRef.current;
    setLoadingTasks(true);
    void listAgentTasks({ limit: 50, offset: 0 })
      .then((page) => {
        if (!alive) return;
        const items = page.items.map(toTask);
        setTasks(items);
        setTaskTotal(page.total);
        setTaskPageOffset(page.items.length);
        const requested =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("task")
            : null;
        const preferred = requested
          ? items.find((item) => String(item.taskId) === requested)
          : null;
        if (preferred) {
          setSelectedId(preferred.id);
          setSelectedModelId(preferred.modelId);
          setDraft(false);
        } else if (items.length > 0) {
          setSelectedId(items[0].id);
          setSelectedModelId(items[0].modelId);
          setDraft(false);
        } else {
          setDraft(true);
        }
      })
      .catch((err) => {
        if (!alive) return;
        setToast(err instanceof Error ? err.message : "任务列表加载失败");
      })
      .finally(() => {
        if (alive) setLoadingTasks(false);
      });
    return () => {
      alive = false;
      for (const controller of streams.values()) controller.abort();
      streams.clear();
      for (const timer of reconnectTimers.values()) {
        window.clearTimeout(timer);
      }
      reconnectTimers.clear();
      reconnectAttempts.clear();
      lastEventIds.clear();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setTaskMenuOpen(false);
      setPlusOpen(false);
      setPermissionOpen(false);
      setModelMenuOpen(false);
      setArtifactListOpen(false);
      setPreviewArtifactId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!taskMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (taskMenuRef.current?.contains(event.target as Node)) return;
      setTaskMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [taskMenuOpen]);

  useEffect(() => {
    if (!permissionOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (permissionRef.current?.contains(event.target as Node)) return;
      setPermissionOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [permissionOpen]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (modelMenuRef.current?.contains(event.target as Node)) return;
      setModelMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [modelMenuOpen]);

  useEffect(() => {
    if (!resizing && !previewResizing) return;
    const previous = document.body.style.cursor;
    document.body.style.cursor = "col-resize";
    return () => {
      document.body.style.cursor = previous;
    };
  }, [resizing, previewResizing]);

  useEffect(() => {
    if (!previewArtifactId) return;
    const el = rootRef.current;
    if (!el) return;
    const max = Math.max(320, el.getBoundingClientRect().width - asideWidth - 380);
    setPreviewWidth((width) => Math.min(width, max));
  }, [previewArtifactId, asideWidth]);

  function beginResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeStartRef.current = { x: event.clientX, width: asideWidth };
    setResizing(true);
  }

  function moveResize(event: ReactPointerEvent<HTMLDivElement>) {
    const start = resizeStartRef.current;
    if (!start) return;
    setAsideWidth(
      Math.min(520, Math.max(240, start.width + event.clientX - start.x)),
    );
  }

  function endResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!resizeStartRef.current) return;
    resizeStartRef.current = null;
    setResizing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function beginPreviewResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    previewResizeStartRef.current = { x: event.clientX, width: previewWidth };
    setPreviewResizing(true);
  }

  function movePreviewResize(event: ReactPointerEvent<HTMLDivElement>) {
    const start = previewResizeStartRef.current;
    if (!start) return;
    const rootWidth = rootRef.current?.getBoundingClientRect().width ?? 0;
    const max = Math.max(320, rootWidth - asideWidth - 380);
    setPreviewWidth(
      Math.min(max, Math.max(320, start.width + start.x - event.clientX)),
    );
  }

  function endPreviewResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!previewResizeStartRef.current) return;
    previewResizeStartRef.current = null;
    setPreviewResizing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function patchTaskByNumericId(
    taskId: number,
    patch: (task: Task) => Task,
  ) {
    setTasks((current) =>
      current.map((task) =>
        task.taskId === taskId
          ? { ...patch(task), updatedAtMs: Date.now() }
          : task,
      ),
    );
  }

  function mapDoneStatus(status?: string): TaskStatus | null {
    if (status === "completed") return "completed";
    if (status === "failed") return "failed";
    if (status === "stopped") return "stopped";
    if (status === "running" || status === "queued") return "running";
    return null;
  }

  async function refreshTask(taskId: number): Promise<Task | null> {
    try {
      const fresh = await getAgentTask(taskId);
      const mapped = toTask(fresh);
      setTasks((current) =>
        current.map((task) =>
          task.taskId === taskId
            ? {
                ...mapped,
                artifacts: task.artifacts,
                memoryCount: task.memoryCount,
                processMessages:
                  mapped.processMessages.length > 0
                    ? mapped.processMessages
                    : task.processMessages,
                timeline:
                  mapped.timeline.length > 0 ? mapped.timeline : task.timeline,
                elapsed: Math.max(task.elapsed, mapped.elapsed),
                streamText: task.streamText,
              }
            : task,
        ),
      );
      return mapped;
    } catch {
      // 同步失败不影响已经收到的流式结果
      return null;
    }
  }

  async function loadTaskArtifacts(taskId: number) {
    try {
      const page = await listAgentTaskArtifacts(taskId);
      patchTaskByNumericId(taskId, (task) => ({
        ...task,
        artifacts: page.items.map((item) => toArtifact(item, taskId)),
      }));
    } catch {
      // 产物列表失败不影响任务正文
    }
  }

  async function loadMoreTasks() {
    if (loadingMoreTasks || taskPageOffset >= taskTotal) return;
    setLoadingMoreTasks(true);
    try {
      const page = await listAgentTasks({
        limit: 50,
        offset: taskPageOffset,
      });
      setTasks((current) => {
        const existing = new Set(current.map((task) => task.id));
        return [
          ...current,
          ...page.items
            .map(toTask)
            .filter((task) => !existing.has(task.id)),
        ];
      });
      setTaskTotal(page.total);
      setTaskPageOffset((offset) => offset + page.items.length);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "加载更多任务失败");
    } finally {
      setLoadingMoreTasks(false);
    }
  }

  function scheduleReconnect(taskId: number) {
    if (streamsRef.current.has(taskId)) return;
    if (reconnectTimersRef.current.has(taskId)) return;
    const attempts = (reconnectAttemptsRef.current.get(taskId) ?? 0) + 1;
    if (attempts > 5) {
      setToast("任务连接中断，请刷新页面重试");
      return;
    }
    reconnectAttemptsRef.current.set(taskId, attempts);
    const timer = window.setTimeout(() => {
      reconnectTimersRef.current.delete(taskId);
      startTaskStream(taskId);
    }, 1500);
    reconnectTimersRef.current.set(taskId, timer);
  }

  function clearReconnect(taskId: number) {
    const timer = reconnectTimersRef.current.get(taskId);
    if (timer) window.clearTimeout(timer);
    reconnectTimersRef.current.delete(taskId);
    reconnectAttemptsRef.current.delete(taskId);
  }

  function startTaskStream(taskId: number, after?: number) {
    if (taskId <= 0) return;
    if (streamsRef.current.has(taskId)) return;
    const pendingTimer = reconnectTimersRef.current.get(taskId);
    if (pendingTimer) {
      window.clearTimeout(pendingTimer);
      reconnectTimersRef.current.delete(taskId);
    }
    const lastId = after ?? lastEventIdRef.current.get(taskId) ?? 0;
    const controller = new AbortController();
    streamsRef.current.set(taskId, controller);
    patchTaskByNumericId(taskId, (task) => ({
      ...task,
      status: "running",
      error: undefined,
    }));
    void streamAgentTask(
      taskId,
      {
        onEventId: (id) => {
          lastEventIdRef.current.set(taskId, id);
        },
        onLifecycle: (phase, at) => {
          patchTaskByNumericId(taskId, (task) => ({
            ...task,
            timeline: appendLifecycleBlock(task.timeline, phase, at),
          }));
        },
        onNarration: (narration) => {
          patchTaskByNumericId(taskId, (task) => {
            const closed = {
              ...task,
              timeline: closeLifecycle(task.timeline, new Date().toISOString()),
            };
            return {
              ...closed,
              timeline: appendNarration(closed.timeline, narration.text, {
                source: narration.source,
                at: narration.at,
              }),
            };
          });
        },
        onPlan: (steps) => {
          patchTaskByNumericId(taskId, (task) => ({ ...task, plan: steps }));
        },
        onToolStart: (tool) => {
          patchTaskByNumericId(taskId, (task) => {
            const flushed = flushPendingProcess(task);
            const startedAt = new Date().toISOString();
            const timelineTool: TimelineTool = {
              id: tool.id,
              name: tool.name,
              action: tool.action,
              status: "running",
              startedAt,
            };
            const withTool = addTimelineTool(flushed, timelineTool);
            return {
              ...withTool,
              streamText: "",
              tools: withTool.tools.some((item) => item.id === tool.id)
                ? withTool.tools
                : [...withTool.tools, timelineTool],
            };
          });
        },
        onToolEnd: (tool) => {
          patchTaskByNumericId(taskId, (task) => {
            const status = tool.status === "error" ? "failed" : "done";
            const duration =
              typeof tool.duration_ms === "number" && tool.duration_ms > 0
                ? `${(tool.duration_ms / 1000).toFixed(1)}s`
                : undefined;
            const patch = {
              status,
              summary: tool.summary,
              duration,
              endedAt: new Date().toISOString(),
            } as const;
            return {
              ...updateTimelineTool(task, tool.id, patch),
              tools: task.tools.map((item) =>
                item.id === tool.id ? { ...item, ...patch } : item,
              ),
            };
          });
        },
        onDelta: (text) => {
          patchTaskByNumericId(taskId, (task) => ({
            ...task,
            streamText: `${task.streamText ?? ""}${text}`,
          }));
        },
        onAssistantMessage: ({ text }) => {
          patchTaskByNumericId(taskId, (task) => ({
            ...flushPendingProcess(task),
            pendingProcessText: text,
            pendingProcessId: `narration-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          }));
        },
        onArtifacts: (items) => {
          patchTaskByNumericId(taskId, (task) => ({
            ...task,
            artifacts: items.map((item) => toArtifact(item, taskId)),
          }));
        },
        onMemoryRecalled: (data) => {
          if (data.count > 0) {
            patchTaskByNumericId(taskId, (task) => ({
              ...task,
              memoryCount: data.count,
            }));
          }
        },
        onTeamTask: (nextTask) => {
          patchTaskByNumericId(taskId, (task) => {
            const state = task.teamState ?? { enabled: true, members: [], tasks: [] };
            const tasks = [...(state.tasks ?? [])];
            const index = tasks.findIndex((item) => item.id === nextTask.id);
            if (index >= 0) tasks[index] = nextTask;
            else tasks.push(nextTask);
            return { ...task, teamState: { ...state, enabled: true, tasks } };
          });
        },
        onTeamMember: (member) => {
          patchTaskByNumericId(taskId, (task) => {
            const state = task.teamState ?? { enabled: true, members: [], tasks: [] };
            const members = [...(state.members ?? [])];
            const index = members.findIndex(
              (item) => item.id === member.id || (member.session_id && item.session_id === member.session_id),
            );
            if (index >= 0) members[index] = { ...members[index], ...member };
            else members.push(member);
            return { ...task, teamState: { ...state, enabled: true, members } };
          });
        },
        onInputRequested: (input) => {
          patchTaskByNumericId(taskId, (task) => ({
            ...task,
            pendingInput: input,
          }));
        },
        onInputAnswered: (data) => {
          const notice = inputTimeoutNotice(data);
          patchTaskByNumericId(taskId, (task) => ({
            ...task,
            pendingInput: undefined,
            processMessages: notice
              ? [...task.processMessages, notice]
              : task.processMessages,
          }));
        },
        onDone: (data) => {
          const status = mapDoneStatus(data.status);
          patchTaskByNumericId(taskId, (task) => {
            const output = data.output || task.summary;
            const nextStatus = status ?? task.status;
            const terminalToolStatus: TimelineTool["status"] =
              nextStatus === "completed"
                ? "done"
                : nextStatus === "stopped"
                  ? "stopped"
                  : "failed";
            const finishedAt = new Date().toISOString();
            const timeline = closeLifecycle(task.timeline, finishedAt).map((block) => {
              if (block.kind !== "tool_group") return block;
              const tools = block.tools.map((tool) =>
                tool.status === "running"
                  ? { ...tool, status: terminalToolStatus, endedAt: finishedAt }
                  : tool,
              );
              return {
                ...block,
                tools,
                endedAt: tools.every((tool) => tool.status !== "running")
                  ? finishedAt
                  : block.endedAt,
              };
            });
            return {
              ...task,
              status: nextStatus,
              timeline,
              tools: task.tools.map((tool) =>
                tool.status === "running"
                  ? { ...tool, status: terminalToolStatus }
                  : tool,
              ),
              summary: output,
              pendingProcessText: undefined,
              pendingProcessId: undefined,
              streamText: "",
              error: data.error || task.error,
              pendingInput: status ? undefined : task.pendingInput,
            };
          });
          if (status) clearReconnect(taskId);
          void refreshTask(taskId);
        },
        onError: (message) => {
          patchTaskByNumericId(taskId, (task) => ({
            ...task,
            error: message,
          }));
          setToast(message);
          void refreshTask(taskId);
        },
      },
      controller.signal,
      lastId,
    ).finally(async () => {
      streamsRef.current.delete(taskId);
      const fresh = await refreshTask(taskId);
      if (!controller.signal.aborted && fresh?.status === "running") {
        scheduleReconnect(taskId);
      }
    });
  }

  function adoptTask(item: AgentTaskOut, optimisticId?: string) {
    const mapped = toTask(item);
    clearReconnect(mapped.taskId);
    lastEventIdRef.current.delete(mapped.taskId);
    setTasks((current) => {
      const optimistic = optimisticId
        ? current.find((task) => task.id === optimisticId)
        : undefined;
      const optimisticStart = optimistic?.timeline.find(
        (block) => block.kind === "lifecycle",
      )?.startedAt;
      let timeline = mapped.timeline;
      if (optimisticStart) {
        if (timeline.length === 0) {
          timeline = optimistic?.timeline ?? [];
        } else if (timeline[0]?.kind === "lifecycle") {
          const serverStart = timeline[0].startedAt;
          if (!serverStart || Date.parse(serverStart) > Date.parse(optimisticStart)) {
            timeline = [
              { ...timeline[0], startedAt: optimisticStart },
              ...timeline.slice(1),
            ];
          }
        }
      }
      return [
        {
          ...mapped,
          timeline,
          elapsed: Math.max(mapped.elapsed, optimistic?.elapsed ?? 0),
        },
        ...current.filter(
          (task) => task.taskId !== mapped.taskId && task.id !== optimisticId,
        ),
      ];
    });
    setSelectedId(mapped.id);
    setSelectedModelId(mapped.modelId);
    setDraft(false);
    setInput("");
    setAttachments([]);
    setPlusOpen(false);
    setArtifactListOpen(false);
    setPreviewArtifactId(null);
    if (item.status === "failed") {
      setToast(item.error || "任务启动失败");
    }
  }

  async function submitGoal(goal: string) {
    const text = goal.trim();
    if (!text || creating) return;
    if (attachmentUploading) {
      setToast("附件正在上传，请稍候");
      return;
    }
    const pendingAttachments = attachments;
    setCreating(true);
    const optimistic = makeOptimisticTask(text);
    setTasks((current) => [optimistic, ...current]);
    setSelectedId(optimistic.id);
    setSelectedModelId(effectiveModelId ?? null);
    setDraft(false);
    setInput("");
    setAttachments([]);
    try {
      const item = await createAgentTask({
        input: text,
        client_request_id:
          window.crypto?.randomUUID?.() ?? `task-${Date.now()}`,
        permission_mode: "default",
        model_id: effectiveModelId,
        attachment_ids: pendingAttachments.map((item) => item.id),
      });
      adoptTask(item, optimistic.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "任务创建失败";
      patchTaskByNumericId(optimistic.taskId, (task) => ({
        ...task,
        pending: false,
        status: "failed",
        error: message,
        timeline: closeLifecycle(task.timeline, new Date().toISOString()),
      }));
      setInput(text);
      setAttachments(pendingAttachments);
      setToast(message);
    } finally {
      setCreating(false);
    }
  }

  async function continueGoal(goal: string) {
    const text = goal.trim();
    if (!text || !selectedTask || creating) return;
    if (attachmentUploading) {
      setToast("附件正在上传，请稍候");
      return;
    }
    const parent = selectedTask;
    const pendingAttachments = attachments;
    setCreating(true);
    const optimistic = makeOptimisticTask(text);
    optimistic.turnIndex = parent.turnIndex + 1;
    optimistic.threadId = parent.threadId;
    optimistic.parentTaskId = parent.taskId;
    setTasks((current) => [optimistic, ...current]);
    setSelectedId(optimistic.id);
    setSelectedModelId(effectiveModelId ?? null);
    setDraft(false);
    setInput("");
    setAttachments([]);
    try {
      const item = await continueAgentTask(parent.taskId, {
        input: text,
        client_request_id:
          window.crypto?.randomUUID?.() ?? `task-${Date.now()}`,
        model_id: effectiveModelId,
        attachment_ids: pendingAttachments.map((item) => item.id),
      });
      adoptTask(item, optimistic.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "追问失败";
      patchTaskByNumericId(optimistic.taskId, (task) => ({
        ...task,
        pending: false,
        status: "failed",
        error: message,
        timeline: closeLifecycle(task.timeline, new Date().toISOString()),
      }));
      setSelectedId(parent.id);
      setInput(text);
      setAttachments(pendingAttachments);
      setToast(message);
    } finally {
      setCreating(false);
    }
  }

  function submitComposer() {
    const text = input.trim();
    if (!text) return;
    const canContinue =
      !draft &&
      selectedTask != null &&
      selectedTask.status !== "running" &&
      Boolean(selectedTask.engineSessionId);
    if (canContinue && selectedTask) {
      void continueGoal(text);
    } else {
      void submitGoal(text);
    }
  }

  function createTask() {
    submitComposer();
  }

  function startNewTask() {
    setDraft(true);
    setSelectedId(null);
    setSelectedModelId(null);
    setInput("");
    setAttachments([]);
    setPlusOpen(false);
    setArtifactListOpen(false);
    setAttachmentListOpen(false);
    setPreviewArtifactId(null);
    window.setTimeout(() => inputRef.current?.focus(), 30);
  }

  async function stopTask() {
    if (!selectedTask) return;
    try {
      const item = await stopAgentTask(selectedTask.taskId);
      clearReconnect(selectedTask.taskId);
      streamsRef.current.get(selectedTask.taskId)?.abort();
      streamsRef.current.delete(selectedTask.taskId);
      const mapped = toTask(item);
      setTasks((current) =>
        current.map((task) =>
          task.taskId === item.id
            ? {
                ...mapped,
                artifacts: task.artifacts,
                processMessages:
                  mapped.processMessages.length > 0
                    ? mapped.processMessages
                    : task.processMessages,
                timeline: task.timeline,
                pendingInput: undefined,
                streamText: "",
                tools: mapped.tools.map((tool) =>
                  tool.status === "running"
                    ? { ...tool, status: "stopped" as const }
                    : tool,
                ),
              }
            : task,
        ),
      );
      setToast("任务已停止");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "停止任务失败");
    }
  }

  async function submitInput(payload: {
    answer?: string;
    approved?: boolean;
    comment?: string;
  }) {
    if (!selectedTask || inputSubmitting) return;
    const taskId = selectedTask.taskId;
    setInputSubmitting(true);
    try {
      const item = await submitAgentTaskInput(taskId, payload);
      setTasks((current) =>
        current.map((task) =>
          task.taskId === item.id
            ? { ...toTask(item), artifacts: task.artifacts, timeline: task.timeline }
            : task,
        ),
      );
      setToast("已提交，智能体继续执行");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "提交确认失败");
      void refreshTask(taskId);
    } finally {
      setInputSubmitting(false);
    }
  }

  async function retryTask() {
    if (!selectedTask) return;
    try {
      clearReconnect(selectedTask.taskId);
      lastEventIdRef.current.delete(selectedTask.taskId);
      const item = await retryAgentTask(selectedTask.taskId);
      setTasks((current) =>
        current.map((task) =>
          task.taskId === item.id ? toTask(item) : task,
        ),
      );
      setToast("任务已重新开始");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "重试任务失败");
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0 || attachmentUploading) return;
    const selected = Array.from(files);
    if (attachments.length + selected.length > 8) {
      setToast("每轮最多上传 8 个附件");
      return;
    }
    const maxTotal = 20 * 1024 * 1024;
    if (
      selected.reduce((sum, file) => sum + file.size, 0) +
        attachments.reduce((sum, file) => sum + file.size, 0) >
      maxTotal
    ) {
      setToast("附件总大小不能超过 20MB");
      return;
    }
    setAttachmentUploading(true);
    const uploaded: PendingAttachment[] = [];
    const failed: string[] = [];
    try {
      for (const file of selected) {
        if (file.size > 8 * 1024 * 1024) {
          failed.push(`${file.name} 超过 8MB`);
          continue;
        }
        try {
          uploaded.push(await uploadAgentTaskAttachment(file));
        } catch (err) {
          failed.push(
            `${file.name}：${err instanceof Error ? err.message : "上传失败"}`,
          );
        }
      }
      if (uploaded.length > 0) {
        setAttachments((current) => [...current, ...uploaded]);
      }
    } finally {
      setAttachmentUploading(false);
    }
    if (failed.length > 0) {
      setToast(failed.slice(0, 2).join("；"));
    }
  }

  function handleMenu(action: string) {
    setPlusOpen(false);
    if (action === "file") {
      fileRef.current?.click();
      return;
    }
    const hints: Record<string, string> = {
      context: "已引用当前任务的上下文",
      mode: "模式由系统自动选择",
      expert: "执行者由系统自动匹配",
      skill: "技能由系统自动选择",
      connector: "连接器由系统自动选择",
    };
    setToast(hints[action] ?? "已更新");
  }

  function handleTaskMenu(action: string) {
    setTaskMenuOpen(false);
    if (action === "files") {
      setArtifactListOpen(true);
      return;
    }
    const hints: Record<string, string> = {
      rename: "重命名将在接入任务服务后开放",
      pin: "置顶将在接入任务服务后开放",
      plugin: "插件功能将在后续版本开放",
      lock: "锁定将在接入任务服务后开放",
      archive: "归档将在接入任务服务后开放",
      delete: "删除将在接入任务服务后开放",
      move: "移至项目将在后续版本开放",
    };
    setToast(hints[action] ?? "已更新");
  }

  function toggleFullAccess() {
    if (fullAccess) {
      setFullAccess(false);
      setPermissionOpen(false);
      setToast("已恢复默认权限");
      return;
    }
    // 开启完全访问要先确认风险；取消时开关保持关闭
    setPermissionOpen(false);
    setConfirmOpen(true);
  }

  function confirmFullAccess() {
    if (!riskChecked) return;
    // P0 固定默认沙箱：完全访问需要引擎支持 per-run sandbox，先不假装已生效。
    setConfirmOpen(false);
    setRiskChecked(false);
    setToast("完全访问暂未接入任务引擎，当前仍使用默认沙箱");
  }

  async function downloadArtifact(artifact: Artifact) {
    if (artifact.status !== "ready") {
      setToast("产物还在生成中");
      return;
    }
    if (!artifact.backendId && artifact.kind !== "md") {
      setToast("示例产物暂不支持下载原文件");
      return;
    }
    try {
      const blob =
        artifact.backendId && selectedTask
          ? artifact.source === "attachment"
            ? await fetchAgentTaskAttachmentBlob(artifact.backendId)
            : await fetchAgentTaskArtifactBlob(
                selectedTask.taskId,
                artifact.backendId,
              )
          : new Blob([artifact.content], {
              type: "text/markdown;charset=utf-8",
            });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = artifact.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "下载产物失败");
    }
  }

  async function openSaveArtifactDialog(artifact: Artifact) {
    if (!artifact) return;
    setSaveTargetOpen(true);
    setSaveTargetLoading(true);
    setSaveTargetKbId(null);
    setSaveTargetError("");
    try {
      const response = await listKnowledgeBases({ page_size: 100 });
      const writable = response.items.filter((kb) => kb.can_write !== false);
      setSaveTargetKbs(writable);
      setSaveTargetKbId(writable[0]?.id ?? null);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "加载知识库失败");
      setSaveTargetKbs([]);
    } finally {
      setSaveTargetLoading(false);
    }
  }

  async function saveArtifactToKnowledgeBase(artifact: Artifact) {
    if (!selectedTask || !saveTargetKbId || saveTargetSaving) return;
    if (!artifact.backendId) {
      setToast("示例产物暂不支持保存到知识库");
      return;
    }
    setSaveTargetSaving(true);
    setSaveTargetError("");
    try {
      const blob =
        artifact.source === "attachment"
          ? await fetchAgentTaskAttachmentBlob(artifact.backendId)
          : await fetchAgentTaskArtifactBlob(
              selectedTask.taskId,
              artifact.backendId,
            );
      const file = new File([blob], artifact.name, {
        type: blob.type || "application/octet-stream",
      });
      const formData = new FormData();
      formData.append("files", file, file.name);
      formData.append("config", JSON.stringify({}));
      await importKnowledge(saveTargetKbId, formData);
      setSaveTargetOpen(false);
      setToast("已提交到知识库，正在解析");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "保存到知识库失败";
      setSaveTargetError(message);
      setToast(message);
    } finally {
      setSaveTargetSaving(false);
    }
  }

  const activeTask = selectedTask;

  useEffect(() => {
    setStreamPreview("");
  }, [activeTask?.taskId]);

  useEffect(() => {
    if (!activeTask || activeTask.status !== "running") {
      setStreamPreview("");
      return;
    }
    const target = (activeTask.streamText ?? "").trimStart();
    if (!target) {
      setStreamPreview("");
      return;
    }
    const timer = window.setInterval(() => {
      setStreamPreview((current) => {
        if (current.length >= target.length) return current;
        const step = Math.max(2, Math.ceil(target.length / 120));
        return target.slice(0, Math.min(target.length, current.length + step));
      });
    }, 28);
    return () => window.clearInterval(timer);
  }, [activeTask?.streamText, activeTask?.status, activeTask?.taskId]);
  const canContinueSelected =
    !draft &&
    selectedTask != null &&
    selectedTask.status !== "running" &&
    Boolean(selectedTask.engineSessionId);
  const previewArtifact =
    previewArtifactId && activeTask
      ? (activeTask.artifacts.find((item) => item.id === previewArtifactId) ??
          activeTask.attachments.find((item) => item.id === previewArtifactId) ??
          null)
      : null;

  /** 执行中且输入框为空时，发送按钮变成停止；一旦继续输入就恢复发送 */
  const showStop =
    activeTask?.status === "running" && !input.trim() && !activeTask.pending;

  const composer = (
    <div className="shrink-0 border-t border-brand-100/70 dark:border-white/10">
      <div className="relative mx-auto w-full max-w-3xl px-4 pb-4 pt-3 lg:px-6">
      {plusOpen && (
        <div className="absolute bottom-[calc(100%-2px)] left-4 z-20 w-48 overflow-hidden rounded-xl border border-brand-100/80 bg-white py-1 shadow-xl lg:left-6 dark:border-white/10 dark:bg-[#1b2735]">
          {[
            ["file", "添加文件", Paperclip],
            ["context", "引用对话中的文件", FileText],
            ["mode", "模式", Sparkles],
            ["expert", "专家", ListTodo],
            ["skill", "技能", Sparkles],
            ["connector", "连接器", MoreHorizontal],
          ].map(([key, label, Icon]) => {
            const IconComponent = Icon as typeof FileText;
            return (
              <button
                key={String(key)}
                type="button"
                onClick={() => handleMenu(String(key))}
                className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-body-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-white/10"
              >
                <IconComponent className="h-4 w-4 text-slate-400" aria-hidden />
                {String(label)}
                <ChevronDown className="ml-auto h-3 w-3 -rotate-90 text-slate-300" aria-hidden />
              </button>
            );
          })}
        </div>
      )}

      {reusableAttachments.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-micro text-slate-400 dark:text-stone-500">历史附件</span>
          {reusableAttachments.map((attachment) => (
            <button
              key={`history-${attachment.id}`}
              type="button"
              disabled={attachments.length >= 8}
              onClick={() =>
                setAttachments((current) => [
                  ...current,
                  {
                    id: attachment.backendId!,
                    name: attachment.name,
                    kind: attachment.kind,
                    mime: "",
                    size: attachment.sizeBytes ?? 0,
                    created_at: attachment.createdAt ?? null,
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded-md border border-dashed border-brand-200/80 bg-white/50 px-2.5 py-1 text-micro text-slate-500 transition-colors hover:border-brand-300 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/15 dark:bg-white/5 dark:text-stone-400 dark:hover:text-brand-300"
            >
              <Plus className="h-3 w-3" aria-hidden />
              {attachment.name}
            </button>
          ))}
        </div>
      )}

      {attachmentUploading && (
        <p className="mb-2 flex items-center gap-1.5 text-micro text-brand-600 dark:text-brand-300">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
          正在上传附件…
        </p>
      )}

      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((attachment, index) => (
            <span
              key={`${attachment.id}-${index}`}
              className="inline-flex items-center gap-1 rounded-md border border-brand-100/70 bg-white/70 px-2.5 py-1 text-micro text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400"
            >
              <Paperclip className="h-3 w-3" aria-hidden />
              {attachment.name}
              <span className="text-slate-300 dark:text-stone-600">
                {formatBytes(attachment.size)}
              </span>
              <button
                type="button"
                onClick={() =>
                  setAttachments((current) => current.filter((_, i) => i !== index))
                }
                aria-label={`移除 ${attachment.name}`}
              >
                <X className="h-2.5 w-2.5" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}

      {canContinueSelected ? (
        <p className="mb-2 flex items-center gap-1.5 text-micro text-brand-600 dark:text-brand-300">
          <Sparkles className="h-3 w-3" aria-hidden />
          将基于上一轮上下文继续追问；点「新建」可开始独立任务
        </p>
      ) : null}
      <div className="rounded-xl border border-brand-200/70 bg-white/80 shadow-sm dark:border-white/10 dark:bg-white/[0.04]">
        <textarea
          ref={inputRef}
          rows={3}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              createTask();
            }
          }}
          placeholder={
            canContinueSelected
              ? "继续追问这个任务…"
              : "今天帮你做些什么？ @ 添加文件，/调用技能与指令"
          }
          className="block max-h-44 min-h-[96px] w-full resize-none bg-transparent px-3.5 py-3 text-body-sm leading-6 text-slate-700 outline-none placeholder:text-slate-400 dark:text-stone-200 dark:placeholder:text-stone-500"
        />
        <div className="flex items-center justify-between px-2 pb-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPermissionOpen(false);
                setModelMenuOpen(false);
                setPlusOpen((open) => !open);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-brand-600 transition-colors hover:bg-brand-100 dark:bg-brand-500/10 dark:text-brand-300"
              aria-label="更多输入选项"
            >
              <Plus className="h-4 w-4" aria-hidden />
            </button>

            <div ref={permissionRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setPlusOpen(false);
                  setModelMenuOpen(false);
                  setPermissionOpen((open) => !open);
                }}
                aria-expanded={permissionOpen}
                className={cn(
                  "flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[14px] font-normal transition-colors",
                  fullAccess
                    ? "border-amber-200/80 bg-amber-50/70 text-amber-700 hover:bg-amber-50 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/15"
                    : "border-brand-100/80 bg-white/60 text-slate-600 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-300 dark:hover:text-brand-300",
                )}
              >
                {fullAccess ? (
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-brand-600 dark:text-brand-300" aria-hidden />
                )}
                {fullAccess ? "完全访问" : "默认权限"}
                <ChevronUp
                  className={cn(
                    "h-3 w-3 transition-transform",
                    permissionOpen && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>

              {permissionOpen && (
                <div className="absolute bottom-[calc(100%+56px)] left-0 z-30 w-[min(300px,calc(100vw-2rem))] rounded-2xl border border-brand-100/80 bg-white/95 p-4 shadow-xl backdrop-blur dark:border-white/10 dark:bg-[#1b2735]/95">
                  <p className="text-caption leading-relaxed text-slate-500 dark:text-stone-400">
                    {fullAccess
                      ? "当前已允许完全访问，任务会直接操作您的电脑，请谨慎使用。"
                      : "当前为默认权限，所有操作都会在安全沙箱约束内进行，超出范围会请求你的允许。"}
                  </p>
                  <div className="my-3 h-px bg-brand-100/70 dark:bg-white/10" />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fullAccess}
                    onClick={toggleFullAccess}
                    className="flex w-full items-center justify-between gap-3 text-left text-body-sm font-medium text-slate-700 dark:text-stone-200"
                  >
                    允许完全访问
                    <span
                      aria-hidden
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                        fullAccess
                          ? "bg-rose-500"
                          : "bg-slate-200 dark:bg-white/15",
                      )}
                    >
                      <span
                        className={cn(
                          "h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
                          fullAccess ? "translate-x-[18px]" : "translate-x-0.5",
                        )}
                      />
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div ref={modelMenuRef} className="relative min-w-0 max-w-[200px]">
              <button
                type="button"
                onClick={() => {
                  setPlusOpen(false);
                  setPermissionOpen(false);
                  setModelMenuOpen((open) => !open);
                }}
                aria-expanded={modelMenuOpen}
                aria-label="选择深度思考模型"
                title={modelLabel}
                className="flex h-7 w-full min-w-0 items-center gap-1 rounded-lg px-2 text-[12px] text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-brand-300"
              >
                <span className="truncate">{modelLabel}</span>
                <ChevronDown
                  className={cn(
                    "h-3 w-3 shrink-0 transition-transform",
                    modelMenuOpen && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>

              {modelMenuOpen && (
                <div className="absolute bottom-[calc(100%+56px)] right-0 z-30 w-[260px] overflow-hidden rounded-xl border border-brand-100/80 bg-white/95 py-1 shadow-xl backdrop-blur dark:border-white/10 dark:bg-[#1b2735]/95">
                  <p className="px-3 pb-1.5 pt-2 text-[12px] font-medium text-slate-400 dark:text-stone-500">
                    深度思考模型
                  </p>
                  {llmModels.length === 0 ? (
                    <p className="px-3 py-2 text-[13px] text-slate-400 dark:text-stone-500">
                      {llmModelsLoading
                        ? "正在加载模型…"
                        : "模型中心暂无可用的深度思考模型"}
                    </p>
                  ) : (
                    llmModels.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => {
                          setSelectedModelId(model.id);
                          setModelMenuOpen(false);
                        }}
                        className={cn(
                          "flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-brand-50 dark:hover:bg-white/10",
                          activeModel?.id === model.id &&
                            "bg-brand-50/70 dark:bg-brand-500/10",
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-medium text-slate-700 dark:text-stone-200">
                            {model.name?.trim() || model.model_name}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] text-slate-400 dark:text-stone-500">
                            {model.model_name}
                          </span>
                        </span>
                        {activeModel?.id === model.id && (
                          <Check
                            className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300"
                            aria-hidden
                          />
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setToast("语音输入将在后续版本开放")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-white/10"
              aria-label="语音输入"
            >
              <Mic className="h-4 w-4" aria-hidden />
            </button>
            <Button
              type="button"
              size="sm"
              className="h-9 w-9 shrink-0 rounded-full p-0"
              disabled={!showStop && (!input.trim() || creating || attachmentUploading)}
              onClick={showStop ? stopTask : createTask}
              aria-label={showStop ? "停止任务" : "发送任务"}
            >
              {showStop ? (
                <Square className="h-4 w-4" aria-hidden />
              ) : (
                <ArrowUp className="h-4 w-4" aria-hidden />
              )}
            </Button>
          </div>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={cn(
        "flex h-full min-h-0 w-full flex-col overflow-hidden lg:flex-row",
        (resizing || previewResizing) && "select-none",
      )}
      style={
        {
          "--task-aside": `${asideWidth}px`,
          "--task-preview": `min(${previewWidth}px, calc(100% - var(--task-aside) - 380px))`,
        } as CSSProperties
      }
    >
      {/* 左侧任务栏紧贴页面左边缘：新建、搜索和任务列表都在这一列 */}
      <aside className="relative flex max-h-[46vh] min-h-0 w-full shrink-0 flex-col border-b border-brand-100/70 bg-white/45 backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.03] lg:h-full lg:max-h-none lg:w-[var(--task-aside)] lg:border-b-0 lg:border-r">
        {/* 拖动分隔线调整任务栏宽度；只在桌面双栏形态生效 */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整任务列表宽度"
          title="拖动调整任务列表宽度"
          onPointerDown={beginResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          className={cn(
            "absolute right-0 top-0 z-20 hidden h-full w-2 translate-x-1/2 touch-none cursor-col-resize items-center justify-center lg:flex",
            resizing ? "bg-brand-400/20" : "hover:bg-brand-400/15",
          )}
        >
          <span
            className={cn(
              "h-12 w-1 rounded-full transition-colors",
              resizing
                ? "bg-brand-500"
                : "bg-brand-300/90 dark:bg-white/20",
            )}
            aria-hidden
          />
        </div>
        <div className="shrink-0 px-4 pb-3 pt-4">
          <h1 className="sr-only">聊天</h1>
          <Button type="button" className="w-full" onClick={startNewTask}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            新建
          </Button>
          <div className="relative mt-2.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索任务"
              className="h-9 pl-9 text-body-sm"
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between px-4 pb-1.5">
          <span className="text-caption font-medium text-slate-400 dark:text-stone-500">
            最近任务
          </span>
          <span className="text-micro tabular-nums text-slate-400 dark:text-stone-500">
            {visibleTasks.length} 项
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
            {visibleTasks.length === 0 ? (
              <p className="px-3 py-10 text-center text-caption text-slate-400 dark:text-stone-500">
                {loadingTasks ? "正在加载任务…" : "没有匹配的任务"}
              </p>
            ) : (
              <ul className="space-y-1">
                {visibleTasks.map((task) => {
                  const meta = STATUS_META[task.status];
                  const active = selectedId === task.id && !draft;
                  return (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(task.id);
                          setSelectedModelId(task.modelId);
                          setDraft(false);
                          setArtifactListOpen(false);
                          setAttachmentListOpen(false);
                          setPreviewArtifactId(null);
                        }}
                        className={cn(
                          "w-full rounded-xl border px-3 py-2.5 text-left transition-colors",
                          active
                            ? "border-brand-200/70 bg-white/85 shadow-sm dark:border-brand-500/30 dark:bg-white/[0.07]"
                            : "border-transparent hover:bg-white/55 dark:hover:bg-white/[0.04]",
                        )}
                      >
                        <span className="block truncate text-body-sm font-medium text-slate-700 dark:text-stone-200">
                          {task.goal}
                        </span>
                        <span className="mt-1 flex items-center gap-1.5 text-caption text-slate-400 dark:text-stone-500">
                          <span
                            title={meta.label}
                            aria-label={meta.label}
                            className={cn(
                              "h-1.5 w-1.5 shrink-0 rounded-full",
                              meta.dot,
                            )}
                          />
                          {task.turnIndex > 0 && (
                            <span className="shrink-0 rounded-full bg-brand-50 px-1.5 py-px text-micro text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                              第 {task.turnIndex + 1} 轮
                            </span>
                          )}
                          <span className="truncate">{task.createdAt}</span>
                          {task.status === "running" && (
                            <Loader2
                              className="ml-auto h-3 w-3 shrink-0 animate-spin text-sky-500 motion-reduce:animate-none dark:text-sky-300"
                              aria-label="进行中"
                            />
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {taskPageOffset > 0 && taskPageOffset < taskTotal ? (
              <button
                type="button"
                onClick={() => void loadMoreTasks()}
                disabled={loadingMoreTasks}
                className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-caption text-slate-400 transition-colors hover:bg-white/70 hover:text-brand-700 disabled:cursor-wait dark:text-stone-500 dark:hover:bg-white/5 dark:hover:text-brand-300"
              >
                {loadingMoreTasks ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                )}
                加载更多
              </button>
            ) : null}
          </div>
          <p className="shrink-0 border-t border-brand-100/70 px-4 py-2.5 text-center text-micro text-slate-400 dark:border-white/10 dark:text-stone-500">
            任务可并行执行，切换不中断
          </p>
        </aside>

        <section
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
            previewArtifact && "hidden min-[1440px]:flex",
          )}
        >
          {draft ? (
            <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 py-12 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                  <Sparkles className="h-6 w-6" aria-hidden />
                </span>
                <div>
                  <h2 className="text-card-title font-semibold text-slate-700 dark:text-stone-200">
                    今天帮你做些什么？
                  </h2>
                  <p className="mt-1.5 text-body-sm text-slate-500 dark:text-stone-400">
                    输入任务，智能体会自动判断是否需要组队，并规划、调用工具、交付结果。
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {["汇总本周客服工单", "调研一个主题", "整理一份文档"].map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setInput(item);
                        inputRef.current?.focus();
                      }}
                      className="rounded-full border border-brand-100/80 bg-white/60 px-3.5 py-1.5 text-caption text-slate-500 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-400 dark:hover:text-brand-300"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
              {composer}
            </div>
          ) : activeTask ? (
            <>
              <div className="shrink-0 px-4 pb-2 pt-4 lg:px-6">
                <div ref={taskMenuRef} className="relative inline-flex max-w-full">
                  <button
                    type="button"
                    onClick={() => setTaskMenuOpen((open) => !open)}
                    aria-expanded={taskMenuOpen}
                    aria-label="任务操作"
                    className="flex max-w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-body-sm font-medium text-slate-600 transition-colors hover:bg-brand-50/70 hover:text-brand-800 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-brand-200"
                  >
                    <span className="truncate">{activeTask.goal}</span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform",
                        taskMenuOpen && "rotate-180",
                      )}
                      aria-hidden
                    />
                  </button>

                  {taskMenuOpen && (
                    <div className="absolute left-0 top-[calc(100%+6px)] z-30 w-[260px] rounded-2xl border border-brand-100/80 bg-white/95 p-1.5 shadow-xl backdrop-blur dark:border-white/10 dark:bg-[#1b2735]/95">
                      <button
                        type="button"
                        onClick={() => handleTaskMenu("rename")}
                        className={TASK_MENU_ITEM_CLASS}
                      >
                        <Pencil className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        重命名
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTaskMenu("pin")}
                        className={TASK_MENU_ITEM_CLASS}
                      >
                        <Pin className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        置顶任务
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTaskMenu("plugin")}
                        className={TASK_MENU_ITEM_CLASS}
                      >
                        <LayoutGrid className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        插件
                        <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTaskMenu("lock")}
                        className={TASK_MENU_ITEM_CLASS}
                      >
                        <Lock className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        锁定任务
                      </button>

                      <div className="my-1.5 h-px bg-brand-100/70 dark:bg-white/10" />

                      <button
                        type="button"
                        onClick={() => handleTaskMenu("files")}
                        className={TASK_MENU_ITEM_CLASS}
                      >
                        <FolderOpen className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        查看任务中的文件
                      </button>

                      <div className="my-1.5 h-px bg-brand-100/70 dark:bg-white/10" />

                      <button
                        type="button"
                        onClick={() => handleTaskMenu("archive")}
                        className={TASK_MENU_ITEM_CLASS}
                      >
                        <Archive className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        归档
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTaskMenu("delete")}
                        className={cn(
                          TASK_MENU_ITEM_CLASS,
                          "text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10",
                        )}
                      >
                        <Trash2 className="h-4 w-4 shrink-0" aria-hidden />
                        删除
                      </button>

                      <div className="my-1.5 h-px bg-brand-100/70 dark:bg-white/10" />

                      <button
                        type="button"
                        onClick={() => handleTaskMenu("move")}
                        className={TASK_MENU_ITEM_CLASS}
                      >
                        <FolderInput className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                        移至项目
                        <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5 lg:px-6">
                  {/* 用户第一次输入：作为标题，也作为对话里的用户消息 */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-brand-600 px-4 py-3 text-body-sm leading-relaxed text-white shadow-sm dark:bg-brand-500">
                      {activeTask.goal}
                    </div>
                  </div>

                  {/* 智能体回答：执行计划、工具调用和结果都归在左侧 */}
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                      <Sparkles className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 space-y-3">
                {activeTask.memoryCount ? (
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-micro text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                    <Sparkles className="h-3 w-3" aria-hidden />
                    已加载 {activeTask.memoryCount} 条长期记忆
                  </div>
                ) : null}
                {activeTask.team?.enabled && (activeTask.team.members?.length ?? 0) > 0 ? (
                  <div className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-micro text-violet-700 dark:bg-violet-500/10 dark:text-violet-300">
                    <Users className="h-3 w-3 shrink-0" aria-hidden />
                    <span className="truncate">
                      团队：{activeTask.team.members?.map((member) => member.name).join("、")}
                    </span>
                  </div>
                ) : null}
                <TeamPanel
                  state={activeTask.teamState}
                  fallbackMembers={activeTask.team?.members}
                  auto={activeTask.team?.auto}
                  reason={activeTask.team?.reason}
                />
                <TaskTimeline
                  key={activeTask.taskId}
                  blocks={activeTask.timeline}
                  status={activeTask.status}
                  elapsed={activeTask.elapsed}
                  onRetry={
                    activeTask.status !== "running" ? () => void retryTask() : undefined
                  }
                />

                {activeTask.plan.length > 0 ? (
                  <div className="mb-3">
                    <PlanPanel steps={activeTask.plan} />
                  </div>
                ) : null}

                {activeTask.error ? (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200/70 bg-rose-50/70 px-3.5 py-2.5 text-body-sm text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    {activeTask.error}
                  </div>
                ) : activeTask.summary ? (
                  <article className="text-body-sm leading-relaxed text-slate-600 dark:text-stone-300">
                    <h3 className="text-body font-semibold text-slate-700 dark:text-stone-200">
                      {activeTask.status === "running" ? "实时输出" : "任务结果"}
                    </h3>
                    <div className="rag-markdown mt-2">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {normalizeMarkdown(activeTask.summary)}
                      </ReactMarkdown>
                    </div>
                    {activeTask.table && (
                      <div className="mt-3 overflow-hidden rounded-xl border border-brand-100/60 dark:border-white/10">
                        <table className="w-full border-collapse text-left text-caption">
                          <thead className="bg-brand-50/50 dark:bg-white/5">
                            <tr>
                              {activeTask.table.head.map((cell) => (
                                <th key={cell} className="px-3 py-2 font-medium text-slate-500 dark:text-stone-400">
                                  {cell}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {activeTask.table.rows.map((row) => (
                              <tr key={row[0]} className="border-t border-brand-100/50 dark:border-white/5">
                                {row.map((cell) => (
                                  <td key={cell} className="px-3 py-2 text-slate-500 dark:text-stone-400">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {activeTask.note && (
                      <p className="mt-2.5 text-caption text-slate-400 dark:text-stone-500">
                        {activeTask.note}
                      </p>
                    )}
                  </article>
                ) : activeTask.status === "running" && streamPreview.trim() ? (
                  <article className="text-body-sm leading-relaxed text-slate-600 dark:text-stone-300">
                    <div className="rag-markdown">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {normalizeMarkdown(streamPreview)}
                      </ReactMarkdown>
                    </div>
                  </article>
                ) : null}

                {activeTask.attachments.length > 0 && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setAttachmentListOpen((open) => !open)}
                      aria-expanded={attachmentListOpen}
                      className="flex w-full items-center gap-2 rounded-xl border border-brand-100/70 bg-white/50 px-3.5 py-2.5 text-left text-body-sm text-brand-700 transition-colors hover:border-brand-300 hover:bg-white/80 dark:border-white/10 dark:bg-white/5 dark:text-brand-300"
                    >
                      <Paperclip className="h-4 w-4" aria-hidden />
                      附件
                      <span className="ml-auto text-micro text-slate-400">
                        {activeTask.attachments.length}
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 text-slate-400 transition-transform",
                          !attachmentListOpen && "-rotate-90",
                        )}
                        aria-hidden
                      />
                    </button>

                    {attachmentListOpen && (
                      <div className="overflow-hidden rounded-xl border border-brand-100/70 bg-white/60 dark:border-white/10 dark:bg-white/[0.04]">
                        {activeTask.attachments.map((attachment) => {
                          const Icon = artifactIcon(attachment.kind);
                          return (
                            <button
                              key={attachment.id}
                              type="button"
                              onClick={() => {
                                setPreviewArtifactId(attachment.id);
                                setAttachmentListOpen(false);
                              }}
                              className={cn(
                                "flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-brand-50/70 dark:hover:bg-white/10",
                                previewArtifactId === attachment.id &&
                                  "bg-brand-50/70 dark:bg-brand-500/10",
                              )}
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                                <Icon className="h-4 w-4" aria-hidden />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-body-sm font-medium text-slate-600 dark:text-stone-300">
                                  {attachment.name}
                                </span>
                                <span className="mt-0.5 block text-micro text-slate-400 dark:text-stone-500">
                                  {ARTIFACT_KIND_LABEL[attachment.kind]} · {attachment.size}
                                </span>
                              </span>
                              <ChevronRight
                                className="h-3.5 w-3.5 shrink-0 text-slate-300"
                                aria-hidden
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {activeTask.artifacts.length > 0 && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setArtifactListOpen((open) => !open)}
                      aria-expanded={artifactListOpen}
                      className="flex w-full items-center gap-2 rounded-xl border border-brand-100/70 bg-white/50 px-3.5 py-2.5 text-left text-body-sm text-brand-700 transition-colors hover:border-brand-300 hover:bg-white/80 dark:border-white/10 dark:bg-white/5 dark:text-brand-300"
                    >
                      <FileText className="h-4 w-4" aria-hidden />
                      查看所有产物
                      <span className="ml-auto text-micro text-slate-400">
                        {activeTask.artifacts.length}
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 text-slate-400 transition-transform",
                          !artifactListOpen && "-rotate-90",
                        )}
                        aria-hidden
                      />
                    </button>

                    {artifactListOpen && (
                      <div className="overflow-hidden rounded-xl border border-brand-100/70 bg-white/60 dark:border-white/10 dark:bg-white/[0.04]">
                        {activeTask.artifacts.map((artifact) => {
                          const Icon = artifactIcon(artifact.kind);
                          return (
                            <button
                              key={artifact.id}
                              type="button"
                              onClick={() => {
                                setPreviewArtifactId(artifact.id);
                                setArtifactListOpen(false);
                              }}
                              className={cn(
                                "flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-brand-50/70 dark:hover:bg-white/10",
                                previewArtifactId === artifact.id &&
                                  "bg-brand-50/70 dark:bg-brand-500/10",
                              )}
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                                <Icon className="h-4 w-4" aria-hidden />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-body-sm font-medium text-slate-600 dark:text-stone-300">
                                  {artifact.name}
                                </span>
                                <span className="mt-0.5 block text-micro text-slate-400 dark:text-stone-500">
                                  {ARTIFACT_KIND_LABEL[artifact.kind]} · {artifact.size}
                                  {artifact.status === "generating" ? " · 生成中" : ""}
                                </span>
                              </span>
                              <ChevronRight
                                className="h-3.5 w-3.5 shrink-0 text-slate-300"
                                aria-hidden
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {activeTask.status !== "running" && (
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={retryTask}
                      className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-caption text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-brand-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                      重试
                    </button>
                  </div>
                )}
                    </div>
                  </div>
                </div>
              </div>

              {activeTask.pendingInput && activeTask.status === "running" ? (
                <PendingInputCard
                  input={activeTask.pendingInput}
                  submitting={inputSubmitting}
                  onSubmit={submitInput}
                />
              ) : null}
              {composer}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-slate-400 dark:text-stone-500">
              <ListTodo className="h-8 w-8 text-brand-200 dark:text-brand-500/40" aria-hidden />
              <p className="text-body-sm">选择左侧任务查看详情</p>
            </div>
          )}
        </section>

        {previewArtifact && activeTask && (
          <aside className="relative flex min-h-0 w-full flex-1 flex-col border-t border-brand-100/70 bg-white/45 backdrop-blur-xl lg:h-full lg:border-l lg:border-t-0 min-[1440px]:w-[var(--task-preview)] min-[1440px]:flex-none dark:border-white/10 dark:bg-white/[0.03]">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整产物预览宽度"
              title="拖动调整产物预览宽度"
              onPointerDown={beginPreviewResize}
              onPointerMove={movePreviewResize}
              onPointerUp={endPreviewResize}
              onPointerCancel={endPreviewResize}
              className={cn(
                "absolute left-0 top-0 z-20 hidden h-full w-2 -translate-x-1/2 touch-none cursor-col-resize items-center justify-center min-[1440px]:flex",
                previewResizing ? "bg-brand-400/20" : "hover:bg-brand-400/15",
              )}
            >
              <span
                className={cn(
                  "h-12 w-1 rounded-full transition-colors",
                  previewResizing
                    ? "bg-brand-500"
                    : "bg-brand-300/90 dark:bg-white/20",
                )}
                aria-hidden
              />
            </div>

            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-brand-100/70 px-4 py-3.5 dark:border-white/10">
              <div className="min-w-0">
                <p className="text-micro text-slate-400 dark:text-stone-500">
                  {ARTIFACT_KIND_LABEL[previewArtifact.kind]} 预览
                </p>
                <h3 className="mt-0.5 truncate text-body font-semibold text-slate-700 dark:text-stone-200">
                  {previewArtifact.name}
                </h3>
                <p className="mt-0.5 truncate text-micro text-slate-400 dark:text-stone-500">
                  {activeTask.goal}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewArtifactId(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:hover:bg-white/10 dark:hover:text-brand-300"
                aria-label="关闭产物预览"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-5">
              {previewArtifact.status === "ready" ? (
                <ArtifactPreview
                  kind={previewArtifact.kind}
                  content={previewArtifact.content}
                  sheets={previewArtifact.sheets}
                  slides={previewArtifact.slides}
                  url={previewArtifact.url}
                  contentUrl={previewArtifact.contentUrl}
                />
              ) : (
                <div className="space-y-2 rounded-xl border border-brand-100/70 bg-white/50 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <div className="skeleton-block h-4 w-2/3 rounded" />
                  <div className="skeleton-block h-3 w-full rounded" />
                  <div className="skeleton-block h-3 w-5/6 rounded" />
                  <p className="pt-1 text-caption text-slate-400 dark:text-stone-500">
                    产物生成中，完成后自动刷新。
                  </p>
                </div>
              )}
            </div>

            <div className="flex shrink-0 gap-2 border-t border-brand-100/70 p-3 dark:border-white/10">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={previewArtifact.status !== "ready"}
                onClick={() => downloadArtifact(previewArtifact)}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                下载
              </Button>
              <Button
                type="button"
                size="sm"
                className="flex-1"
                disabled={
                  previewArtifact.status !== "ready" ||
                  !previewArtifact.backendId
                }
                onClick={() => openSaveArtifactDialog(previewArtifact)}
              >
                保存到知识库
              </Button>
            </div>
          </aside>
        )}

      <Dialog
        open={saveTargetOpen}
        onOpenChange={(open) => {
          if (!saveTargetSaving) setSaveTargetOpen(open);
        }}
      >
        <DialogContent className="max-w-[480px]">
          <DialogHeader className="mb-4 gap-2">
            <DialogTitle className="text-card-title">保存到知识库</DialogTitle>
            <DialogDescription className="text-body-sm leading-6">
              选择一个有写入权限的知识库，保存后会自动进入解析队列。
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {saveTargetLoading ? (
              <p className="flex items-center gap-2 px-1 py-6 text-body-sm text-slate-500 dark:text-stone-400">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                正在加载知识库…
              </p>
            ) : saveTargetKbs.length === 0 ? (
              <p className="px-1 py-6 text-body-sm text-slate-500 dark:text-stone-400">
                没有可写入的知识库，请先在知识库页面创建或获取编辑权限。
              </p>
            ) : (
              saveTargetKbs.map((kb) => {
                const selected = saveTargetKbId === kb.id;
                return (
                  <button
                    key={kb.id}
                    type="button"
                    onClick={() => setSaveTargetKbId(kb.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                      selected
                        ? "border-brand-400 bg-brand-50/70 dark:border-brand-400/60 dark:bg-brand-500/10"
                        : "border-brand-100/70 bg-white/55 hover:border-brand-300 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-brand-500/40",
                    )}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                      <FileText className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body-sm font-medium text-slate-700 dark:text-stone-200">
                        {kb.name}
                      </span>
                      <span className="mt-0.5 block truncate text-micro text-slate-400 dark:text-stone-500">
                        {kb.doc_count} 篇文档
                      </span>
                    </span>
                    {selected ? (
                      <Check className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>

          {saveTargetError ? (
            <p className="mt-3 rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption leading-relaxed text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {saveTargetError}
            </p>
          ) : null}

          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saveTargetSaving}
              onClick={() => setSaveTargetOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={!saveTargetKbId || saveTargetSaving || !previewArtifact}
              onClick={() => {
                if (previewArtifact) {
                  void saveArtifactToKnowledgeBase(previewArtifact);
                }
              }}
            >
              {saveTargetSaving ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : null}
              保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open);
          if (!open) setRiskChecked(false);
        }}
      >
        <DialogContent className="max-w-[520px]">
          <DialogHeader className="mb-4 gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                <AlertCircle className="h-4 w-4" aria-hidden />
              </span>
              <DialogTitle className="text-card-title">
                确认允许完全访问？
              </DialogTitle>
            </div>
            <DialogDescription className="text-body-sm leading-6">
              开启完全访问后，所有任务将减少确认步骤并直接操作您的电脑，请谨慎操作。包括以下内容：
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 rounded-xl border border-brand-100/70 bg-white/55 p-4 dark:border-white/10 dark:bg-white/[0.04]">
            {[
              {
                icon: FolderOpen,
                title: "文件操作",
                desc: "读取、创建、修改、上传或删除此计算机上任意位置的文件",
              },
              {
                icon: Terminal,
                title: "终端命令",
                desc: "运行命令、安装软件和更改系统设置",
              },
              {
                icon: Globe,
                title: "访问互联网",
                desc: "访问网站、发送数据并使用已启用的连接器",
              },
            ].map(({ icon: Icon, title, desc }) => (
              <div key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-body-sm font-medium text-slate-700 dark:text-stone-200">
                    {title}
                  </p>
                  <p className="mt-0.5 text-caption leading-relaxed text-slate-500 dark:text-stone-400">
                    {desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-body-sm text-slate-600 dark:text-stone-300">
            <input
              type="checkbox"
              checked={riskChecked}
              onChange={(event) => setRiskChecked(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-rose-600 dark:border-stone-600"
            />
            我已了解风险，并对自己的数据安全负责
          </label>

          <div className="mt-6 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={!riskChecked}
              onClick={confirmFullAccess}
              className="bg-rose-600 text-white hover:bg-rose-700 disabled:bg-rose-600/50"
            >
              允许完全访问
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-2 text-caption text-white shadow-lg dark:bg-white/90 dark:text-slate-800">
          {toast}
        </div>
      )}
    </div>
  );
}
