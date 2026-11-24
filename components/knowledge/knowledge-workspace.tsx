"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Circle,
  ChevronRight,
  Download,
  File,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  Globe,
  ListChecks,
  ListTree,
  Info,
  Loader2,
  MessageCircle,
  Network,
  Pencil,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLlmModels } from "@/components/knowledge/use-llm-models";
import { DocxPreview } from "@/components/knowledge/docx-preview";
import { PptxPreview } from "@/components/knowledge/pptx-preview";
import { XlsxPreview } from "@/components/knowledge/xlsx-preview";
import { KnowledgePanel, type KnowledgeDialogTab } from "@/components/knowledge/knowledge-dialog";
import { CitationMarkdown } from "@/components/rag-chat/citation";
import { MediaPlayerDialog } from "@/components/rag-chat/media-player-dialog";
import { MediaPreview } from "@/components/knowledge/media-preview";
import { ImportProgressFloat } from "@/components/knowledge/import-progress-float";
import { TopicOverview } from "@/components/knowledge/topic-overview";
import { TaskGraphPreviewDialog } from "@/components/knowledge/task-graph-preview";
import {
  buildMarkdownOutline,
  type MarkdownOutlineItem,
} from "@/components/knowledge/import-task-detail-parts";
import {
  ApiError,
  assignTaskTopic,
  createKnowledgeFolder,
  deleteImportTask,
  deleteKnowledgeFolder,
  fetchImportTaskMarkdown,
  fetchImportTaskSource,
  getImportTaskResult,
  getKnowledgeChunkByIndex,
  getKnowledgeTopicJob,
  importKnowledge,
  listImportTasks,
  listKnowledgeFolders,
  listKnowledgeTopics,
  listRagMessages,
  listTopicDocuments,
  mergeKnowledgeTopics,
  moveImportTask,
  rebuildKnowledgeTopics,
  renameKnowledgeTopic,
  stopRagConversation,
  streamDocumentAgent,
  streamRagMessage,
  updateKnowledgeFolder,
  type AgentPlanStep,
  type RagSource,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  buildAutoEnhancementConfig,
  detectFileType,
  resolveAutoModelDefaults,
} from "@/components/knowledge/add-data-wizard/utils";
import {
  chatUnavailableReason,
  isChatReady,
  isImportTaskRunning,
  type ImportTask,
  type ImportTaskResultDetail,
  type KgGlobalResultSummary,
  type KgResultSummary,
  type KnowledgeChunk,
  type KnowledgeFolder,
  type KnowledgeTopic,
  type KnowledgeTopicJob,
} from "@/types/knowledge";

const TASK_PAGE_SIZE = 100;
/** 左侧目录宽度：可拖动右边框调整，限制在既不挤没中栏、也不至于窄到看不全文件名 */
const TREE_MIN_WIDTH = 220;
const TREE_MAX_WIDTH = 520;
const TREE_DEFAULT_WIDTH = 256;
const TREE_WIDTH_STORAGE_KEY = "kb-workspace-tree-width";
/** 左栏视图：目录 / 智能专题，记住用户上次选择 */
const VIEW_MODE_STORAGE_KEY = "kb-workspace-view-mode";
/** 文档大纲（Word 目录）宽度：同样支持拖动右边框，避免长目录被截断 */
const OUTLINE_MIN_WIDTH = 160;
const OUTLINE_MAX_WIDTH = 480;
const OUTLINE_DEFAULT_WIDTH = 208;
const OUTLINE_WIDTH_STORAGE_KEY = "kb-workspace-outline-width";
/** 右侧概览栏宽度：拖动左边框向左加宽，给知识解读内容更多展示空间 */
const PANEL_MIN_WIDTH = 320;
/** 宽屏上限：图解、导图需要更大画布，窄屏由实际可用宽度另行收紧 */
const PANEL_MAX_WIDTH = 960;
const PANEL_DEFAULT_WIDTH = 380;
const PANEL_WIDTH_STORAGE_KEY = "kb-workspace-panel-width";
/** 概览再宽也要给中栏留出的宽度（含文档大纲），避免原文档预览被挤没 */
const MIDDLE_MIN_WIDTH = 420;
/** 两条纵向拖拽条与三栏间距占用的宽度 */
const COLUMN_GUTTER = 44;

/** 每份文档记住自己最后一次问答会话，重新进入文档时恢复历史 */
function docChatHistoryKey(taskId: string): string {
  return `enjiu_rag_doc_${taskId}`;
}

type PanelTab = KnowledgeDialogTab | "chat";

type PreviewKind =
  | "pdf"
  | "image"
  | "docx"
  | "pptx"
  | "xlsx"
  | "text"
  | "audio"
  | "video"
  | null;

type AgentBlock =
  | { id: string; kind: "text" | "process" | "answer"; text: string }
  | {
      id: string;
      kind: "tool";
      name: string;
      status: "running" | "ok" | "error";
      summary?: string;
      durationMs?: number;
      planStepId?: string;
    };

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  sources?: RagSource[];
  /** 智能体时间线：过程文本、工具卡片、最终回答 */
  blocks?: AgentBlock[];
  /** 结构化执行计划；最终回答出现后隐藏 */
  plan?: AgentPlanStep[];
};

function previewKindOf(filename: string): PreviewKind {
  const type = detectFileType(filename);
  if (type === "pdf") return "pdf";
  if (type === "image") return "image";
  if (type === "word" && filename.toLowerCase().endsWith(".docx")) return "docx";
  if (type === "ppt" && filename.toLowerCase().endsWith(".pptx")) return "pptx";
  if (type === "sheet") return "xlsx";
  if (type === "text") return "text";
  if (type === "audio") return "audio";
  if (type === "video") return "video";
  return null;
}

/** 目录树里只显示主文件名：图标已经表达了类型，后缀只是噪音 */
function displayFileName(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(0, dot) : filename;
}

function TaskIcon({ filename }: { filename: string }) {
  const cls = "h-4 w-4 shrink-0";
  const type = detectFileType(filename);
  if (type === "image") return <FileImage className={cls} />;
  if (type === "sheet") return <FileSpreadsheet className={cls} />;
  if (type === "audio") return <FileAudio className={cls} />;
  if (type === "video") return <FileVideo className={cls} />;
  if (type === "text") return <FileCode2 className={cls} />;
  if (type === "pdf" || type === "word" || type === "ppt") return <FileText className={cls} />;
  return <File className={cls} />;
}

/** 结构化执行计划：步骤 + 状态；最终回答出现后由父组件隐藏 */
function AgentPlanCard({ steps }: { steps: AgentPlanStep[] }) {
  return (
    <div className="mb-2 rounded-lg border border-brand-100/70 bg-brand-50/35 px-2.5 py-2 dark:border-white/10 dark:bg-white/5">
      <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-stone-400">
        执行计划
      </p>
      <ol className="space-y-1">
        {steps.map((step, index) => {
          const running = step.status === "running";
          const failed = step.status === "failed";
          const done = step.status === "done";
          return (
            <li
              key={step.id}
              className={cn(
                "flex items-start gap-1.5 rounded px-1 py-0.5 text-xs",
                running && "bg-brand-50/80 dark:bg-brand-500/10",
              )}
            >
              <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                {running ? (
                  <Loader2
                    className="h-3 w-3 animate-spin text-brand-500"
                    aria-hidden
                  />
                ) : failed ? (
                  <AlertCircle className="h-3 w-3 text-rose-500" aria-hidden />
                ) : done ? (
                  <CheckCircle2
                    className="h-3 w-3 text-emerald-500"
                    aria-hidden
                  />
                ) : (
                  <Circle className="h-3 w-3 text-slate-300 dark:text-stone-600" aria-hidden />
                )}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 leading-relaxed",
                  done
                    ? "text-slate-500 dark:text-stone-400"
                    : "text-slate-700 dark:text-stone-200",
                )}
              >
                {index + 1}. {step.title}
                {step.detail ? (
                  <span className="ml-1 text-slate-400 dark:text-stone-500">
                    · {step.detail}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 智能体时间线里的工具卡片：名称 + 运行状态 + 结果摘要 */
function AgentToolCard({
  block,
  stepLabel,
}: {
  block: Extract<AgentBlock, { kind: "tool" }>;
  stepLabel?: string;
}) {
  const StatusIcon =
    block.status === "running"
      ? Loader2
      : block.status === "error"
        ? AlertCircle
        : CheckCircle2;
  return (
    <div className="rounded-lg border border-brand-100/70 bg-brand-50/35 px-2.5 py-2 dark:border-white/10 dark:bg-white/5">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Wrench className="h-3 w-3 text-brand-500" aria-hidden />
        {stepLabel && (
          <span className="rounded bg-brand-100/70 px-1 text-[10px] text-brand-700 dark:bg-brand-500/20 dark:text-brand-300">
            {stepLabel}
          </span>
        )}
        <span className="font-medium text-slate-600 dark:text-stone-300">
          {block.name}
        </span>
        <StatusIcon
          className={cn(
            "h-3 w-3",
            block.status === "running"
              ? "animate-spin text-brand-500"
              : block.status === "error"
                ? "text-rose-500"
                : "text-emerald-500",
          )}
          aria-hidden
        />
        {typeof block.durationMs === "number" && (
          <span className="tabular-nums text-[10px] text-slate-400 dark:text-stone-500">
            {block.durationMs}ms
          </span>
        )}
      </div>
      {block.summary && (
        <details className="mt-1">
          <summary className="cursor-pointer select-none text-[11px] text-slate-400 dark:text-stone-500">
            工具结果
          </summary>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-white/70 p-2 text-[10px] leading-relaxed text-slate-500 dark:bg-black/20 dark:text-stone-400">
            {block.summary}
          </pre>
        </details>
      )}
    </div>
  );
}

function AgentTimeline({
  blocks,
  plan,
  sources,
  streaming,
  onOpenSource,
}: {
  blocks: AgentBlock[];
  plan?: AgentPlanStep[];
  sources: RagSource[];
  streaming: boolean;
  onOpenSource: (index: number, source: RagSource) => void;
}) {
  const hasAnswer = blocks.some((block) => block.kind === "answer");
  const hasText = blocks.some(
    (block) => block.kind !== "tool" && block.text.trim().length > 0,
  );
  // 最终回答一旦生成，过程/工具只保留在内部，不再继续展示
  const visible = hasAnswer
    ? blocks.filter((block) => block.kind === "answer")
    : blocks;
  return (
    <div className="space-y-2">
      {visible.map((block) => {
        if (block.kind === "tool") {
          if (block.name.startsWith("plan_")) return null;
          const index = block.planStepId
            ? (plan ?? []).findIndex((step) => step.id === block.planStepId)
            : -1;
          return (
            <AgentToolCard
              key={block.id}
              block={block}
              stepLabel={index >= 0 ? `步骤 ${index + 1}` : undefined}
            />
          );
        }
        if (block.kind === "text") {
          return (
            <div
              key={block.id}
              className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600 dark:text-stone-300"
            >
              {block.text}
            </div>
          );
        }
        if (block.kind === "process") {
          return (
            <div
              key={block.id}
              className="whitespace-pre-wrap break-words border-l-2 border-brand-100 pl-2 text-xs leading-relaxed text-slate-500 dark:border-white/10 dark:text-stone-400"
            >
              {block.text}
            </div>
          );
        }
        return (
          <CitationMarkdown
            key={block.id}
            content={block.text}
            sources={sources}
            actions={{ onOpenSource }}
            className="text-sm leading-relaxed"
          />
        );
      })}
      {streaming && !hasAnswer && !hasText && (
        <p className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-stone-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          正在生成回答…
        </p>
      )}
    </div>
  );
}

function TaskStatusDot({ task }: { task: ImportTask }) {
  if (isImportTaskRunning(task.status)) {
    return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-500" aria-hidden />;
  }
  if (task.status === "failed") {
    return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden />;
  }
  return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden />;
}

/** 概览里的图谱摘要：与单任务图谱弹窗同源，保留状态、规模和异常提示 */
function TaskGraphSummary({
  kg,
  kgGlobal,
}: {
  kg: KgResultSummary;
  kgGlobal?: KgGlobalResultSummary | null;
}) {
  const errors = kg.errors ?? [];
  return (
    <div className="mt-3 rounded-xl border border-teal-100/80 bg-teal-50/40 p-3 text-xs dark:border-teal-500/20 dark:bg-teal-500/10">
      <p className="font-medium text-teal-700 dark:text-teal-300">知识图谱</p>
      {kg.status === "built" ? (
        <div className="mt-1.5 space-y-1 leading-relaxed text-slate-600 dark:text-stone-300">
          <p>
            实体 {kg.node_count ?? 0} · 关系 {kg.edge_count ?? 0}
            {kg.model ? ` · ${kg.model}` : ""}
          </p>
          {!!kg.pending_review && (
            <p className="text-amber-700 dark:text-amber-300">
              {kg.pending_review} 个知识点待人工复核
            </p>
          )}
          {kg.alignment?.status === "degraded" && (
            <p className="text-amber-700 dark:text-amber-300">
              本次对齐降级：
              {kg.alignment.reason || "向量服务不可用或概念库为空"}
            </p>
          )}
          {errors.length > 0 && (
            <p className="text-amber-700 dark:text-amber-300">
              有 {errors.length} 处抽取失败
            </p>
          )}
          {kg.coverage?.truncated && (
            <p className="text-amber-700 dark:text-amber-300">
              图谱仅覆盖正文前 {kg.coverage.covered_chars} / {kg.coverage.total_chars} 字，
              后续内容未参与抽取
            </p>
          )}
          {!!kg.warnings?.length && (
            <p className="text-amber-700 dark:text-amber-300">
              {kg.warnings.join("；")}
            </p>
          )}
          {kgGlobal && (
            <p className="text-slate-500 dark:text-stone-400">
              全局宏观图谱：{globalGraphHint(kgGlobal)}
            </p>
          )}
        </div>
      ) : kg.status === "failed" ? (
        <p className="mt-1.5 leading-relaxed text-amber-700 dark:text-amber-300">
          构建失败：{kg.error ?? "未知原因"}（不影响文档导入与检索）
        </p>
      ) : kg.status === "extracting" ? (
        <p className="mt-1.5 leading-relaxed text-slate-500 dark:text-stone-400">
          正在抽取图谱…
        </p>
      ) : (
        <p className="mt-1.5 leading-relaxed text-slate-500 dark:text-stone-400">
          {kg.warning ?? "该任务未开启知识图谱构建"}
        </p>
      )}
    </div>
  );
}

type UploadEntry = { file: File; relativePath: string };

type PickedFile = {
  kind: "file";
  name: string;
  getFile: () => Promise<File>;
};

type PickedDirectory = {
  kind: "directory";
  name: string;
  values: () => AsyncIterableIterator<PickedEntry>;
};

type PickedEntry = PickedFile | PickedDirectory;

function fileListToUploadEntries(files: FileList | null): UploadEntry[] {
  return Array.from(files ?? []).map((file) => ({
    file,
    relativePath: file.webkitRelativePath || file.name,
  }));
}

// Chrome 对 webkitdirectory 输入框会弹“将 N 个文件上传到此网站”的安全确认，
// 这个确认无法用代码关闭；改走 File System Access API 的目录选择器，
// 只弹系统目录框，选完即可直接读取文件上传。
async function collectPickedFiles(
  directory: PickedDirectory,
  prefix: string,
  out: UploadEntry[],
) {
  for await (const entry of directory.values()) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === "file") {
      out.push({ file: await entry.getFile(), relativePath });
    } else {
      await collectPickedFiles(entry, relativePath, out);
    }
  }
}

function globalGraphHint(graph: KgGlobalResultSummary): string {
  if (graph.status === "failed") {
    return `构建失败：${graph.error ?? "未知原因"}（不影响本次导入）`;
  }
  if (graph.status === "skipped") {
    const required = graph.min_texts ?? 2;
    const found = graph.texts;
    if (typeof found === "number" && found < required) {
      return `本次只识别到 ${found} 门课程，未达到全局宏观图谱所需的 ${required} 门课程，已跳过。`;
    }
    return graph.reason ?? "本次未参与全局聚类";
  }
  if (graph.mode === "cold_start") {
    const calls = graph.llm_calls ? `，LLM 调用 ${graph.llm_calls} 次` : "";
    return `首次构建：${graph.clusters ?? 0} 个簇、${graph.summarized ?? 0} 份摘要${calls}`;
  }
  const alerts = graph.alerts ? `，脱节预警 ${graph.alerts} 条` : "";
  return `增量归入 ${graph.assigned ?? 0} 条，新增 ${graph.new_clusters ?? 0} 个簇${alerts}`;
}

export function KnowledgeWorkspace({
  kbId,
  canWrite,
  refreshKey,
  onImport,
  onOpenRecords,
  sidebarHeader,
}: {
  kbId: number;
  canWrite: boolean;
  /** 导入/重建后自增，驱动目录树刷新 */
  refreshKey: number;
  /** 打开高级导入，可指定初始录入方式 */
  onImport: (mode?: "file" | "qa" | "url") => void;
  /** 打开「处理记录」弹窗：右下角进度浮层里的快捷入口 */
  onOpenRecords?: () => void;
  /** 左栏顶部：知识库名称、返回与工具入口，与目录放在同一列 */
  sidebarHeader?: React.ReactNode;
}) {
  const [tasks, setTasks] = useState<ImportTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [listTick, setListTick] = useState(0);
  const lastRefreshKeyRef = useRef(refreshKey);
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  /** 文件夹上传会新建目录树，用它触发目录列表刷新 */
  const [foldersRefreshTick, setFoldersRefreshTick] = useState(0);
  const [viewMode, setViewMode] = useState<"folders" | "topics">("folders");
  const [topics, setTopics] = useState<KnowledgeTopic[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [topicsError, setTopicsError] = useState<string | null>(null);
  const [topicsRefreshTick, setTopicsRefreshTick] = useState(0);
  const [topicJob, setTopicJob] = useState<KnowledgeTopicJob | null>(null);
  const [topicNotice, setTopicNotice] = useState<string | null>(null);
  const topicFeedbackJobRef = useRef<number | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<
    number | "uncategorized" | null
  >(null);
  const [topicDocs, setTopicDocs] = useState<ImportTask[]>([]);
  const [topicDocsLoading, setTopicDocsLoading] = useState(false);
  const [topicDocsTotal, setTopicDocsTotal] = useState(0);
  const [uncategorizedCount, setUncategorizedCount] = useState(0);
  const [expandedFolders, setExpandedFolders] = useState<Set<number>>(new Set());
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  // 文件夹编辑器的位置：原地新建或原地重命名；null 表示没在编辑
  const [folderEditor, setFolderEditor] = useState<
    | { mode: "create"; parentId: number | null }
    | { mode: "edit"; folderId: number }
    | null
  >(null);
  const [folderName, setFolderName] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const folderSubmittingRef = useRef(false);
  const [deletingFolder, setDeletingFolder] = useState<KnowledgeFolder | null>(null);
  /** 待删除的文档（导入任务）：删除文件功能，从原处理记录迁移到目录树 */
  const [deletingTask, setDeletingTask] = useState<ImportTask | null>(null);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [uploadToast, setUploadToast] = useState<{
    name: string;
    percent: number;
    status: "uploading" | "success" | "error";
    message?: string;
    taskId?: string;
  } | null>(null);
  const uploadFolderRef = useRef<HTMLInputElement | null>(null);
  // 智能专题的人工调整
  const [topicRename, setTopicRename] = useState<{
    topic: KnowledgeTopic;
    name: string;
  } | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTopicIds, setMergeTopicIds] = useState<number[]>([]);
  const [movingTopicTask, setMovingTopicTask] = useState<ImportTask | null>(null);
  const [moveTopicTarget, setMoveTopicTarget] = useState<string>("");
  const [rebuildOpen, setRebuildOpen] = useState(false);
  const [topicBusy, setTopicBusy] = useState(false);
  const [topicActionError, setTopicActionError] = useState<string | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const [treeWidth, setTreeWidth] = useState(TREE_DEFAULT_WIDTH);
  const treeResizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const [outlineWidth, setOutlineWidth] = useState(OUTLINE_DEFAULT_WIDTH);
  const outlineResizeRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const [panelWidth, setPanelWidth] = useState(PANEL_DEFAULT_WIDTH);
  const panelResizeRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState(0);

  // 记住用户拖出来的目录宽度；首次进来用默认值
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(TREE_WIDTH_STORAGE_KEY));
    if (
      Number.isFinite(saved) &&
      saved >= TREE_MIN_WIDTH &&
      saved <= TREE_MAX_WIDTH
    ) {
      setTreeWidth(saved);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(TREE_WIDTH_STORAGE_KEY, String(treeWidth));
  }, [treeWidth]);

  useEffect(() => {
    if (window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "topics") {
      setViewMode("topics");
      setSelectedId(null);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
  }, [viewMode]);

  const topicViewActive = viewMode === "topics" && selectedTopicId !== null;
  const topicViewRef = useRef(topicViewActive);
  const viewModeRef = useRef(viewMode);
  useEffect(() => {
    topicViewRef.current = topicViewActive;
  }, [topicViewActive]);
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  // 大纲宽度同样记住，长目录不用每次重新拖
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(OUTLINE_WIDTH_STORAGE_KEY));
    if (
      Number.isFinite(saved) &&
      saved >= OUTLINE_MIN_WIDTH &&
      saved <= OUTLINE_MAX_WIDTH
    ) {
      setOutlineWidth(saved);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(OUTLINE_WIDTH_STORAGE_KEY, String(outlineWidth));
  }, [outlineWidth]);

  // 右侧概览栏宽度同样持久化：用户拖宽后下次打开还是这个宽度
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
    if (
      Number.isFinite(saved) &&
      saved >= PANEL_MIN_WIDTH &&
      saved <= PANEL_MAX_WIDTH
    ) {
      setPanelWidth(saved);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(panelWidth));
  }, [panelWidth]);

  // 概览能拖多宽由三栏的实际可用空间决定：宽屏多给内容区，窄屏先保住中栏
  useEffect(() => {
    const node = workspaceRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      if (width > 0) setWorkspaceWidth(width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const panelMaxWidth = useMemo(() => {
    if (!workspaceWidth) return PANEL_MAX_WIDTH;
    const available = Math.floor(
      workspaceWidth - TREE_MIN_WIDTH - MIDDLE_MIN_WIDTH - COLUMN_GUTTER,
    );
    return Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, available));
  }, [workspaceWidth]);

  // 窗口变窄后把记住的宽度收回来，已存下的旧值也不会撑破布局
  useEffect(() => {
    setPanelWidth((current) =>
      Math.min(panelMaxWidth, Math.max(PANEL_MIN_WIDTH, current)),
    );
  }, [panelMaxWidth]);

  const [detail, setDetail] = useState<ImportTaskResultDetail | null>(null);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceText, setSourceText] = useState<string | null>(null);
  const [outline, setOutline] = useState<MarkdownOutlineItem[]>([]);
  const [downloadingSource, setDownloadingSource] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>("overview");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  /** 文档问答指定模型；空串表示用后端默认模型 */
  const [chatModelId, setChatModelId] = useState("");
  const [chatStreaming, setChatStreaming] = useState(false);
  const [chatHistoryLoading, setChatHistoryLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  /** 智能体执行步骤（正在看目录/读章节/核对表格） */
  const [chatStatus, setChatStatus] = useState<string | null>(null);
  /** 引用溯源：文本类在右侧抽屉里看切片，音视频打开播放器 */
  const [chatSource, setChatSource] = useState<{
    index: number;
    source: RagSource;
  } | null>(null);
  const [chatMediaSource, setChatMediaSource] = useState<RagSource | null>(null);
  /** 「查看完整切片」：来源 payload 只有预览，完整正文按需回读 */
  const [chatFullChunk, setChatFullChunk] = useState<KnowledgeChunk | null>(null);
  const [chatChunkLoading, setChatChunkLoading] = useState(false);
  const [chatChunkError, setChatChunkError] = useState<string | null>(null);
  const chatChunkCacheRef = useRef<Map<string, KnowledgeChunk>>(new Map());
  /** 防止切来源后，旧请求把内容写回新来源 */
  const chatChunkRequestRef = useRef(0);
  const conversationIdRef = useRef<number | undefined>(undefined);
  const clientConversationIdRef = useRef<string>(
    typeof crypto !== "undefined" ? crypto.randomUUID() : `doc-${Date.now()}`,
  );
  const chatAbortRef = useRef<AbortController | null>(null);
  /** 正在等待后端完成“停止生成”收尾；避免立刻重发撞上会话忙 */
  const chatStoppingRef = useRef(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  /** 输入框：随内容增高，超过上限后内部滚动 */
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);

  // 详情页一进来就加载深度思考模型：文档问答和知识概览共用同一份缓存
  const { models: chatModels, loading: chatModelsLoading } = useLlmModels();
  // 选中的模型被删除/停用后回落到默认，避免把失效 id 发给后端
  const chatModelValue =
    chatModelId && chatModels.some((model) => String(model.id) === chatModelId)
      ? chatModelId
      : "default";
  const defaultChatModelId = (
    chatModels.find((model) => model.is_default) ?? chatModels[0]
  )?.id;

  const selectedTask = useMemo(
    () => tasks.find((task) => task.task_id === selectedId) ?? null,
    [tasks, selectedId],
  );
  const previewKind = selectedTask ? previewKindOf(selectedTask.filename) : null;
  /**
   * 问 AI 的就绪门槛：解析成功 **且** 没有被标记为未向量化。
   * 旧任务的 result 里没有 indexed 字段，只有明确为 false 才拦截。
   */
  // 智能体问答依赖文档地图：地图 ready 才允许提问
  const mapStatus = detail?.map_status ?? null;
  const mapPending = mapStatus === null || mapStatus === "building";
  const suggestedQuestions = useMemo(() => {
    const fromDetail = (detail?.suggested_questions ?? []).filter(
      (question) => question.trim().length > 0,
    );
    if (fromDetail.length > 0) return fromDetail;
    return [
      "这份文档主要讲了什么？",
      "文档的核心要点有哪些？",
      "文档包含哪些章节和表格？",
    ];
  }, [detail?.suggested_questions]);
  const chatTaskReady = isChatReady(selectedTask, "ready");
  const chatReady = chatTaskReady && mapStatus === "ready";
  const chatUnavailableMessage =
    chatTaskReady && loading
      ? "正在加载文档信息…"
      : chatUnavailableReason(selectedTask, mapStatus);
  // 旧消息没有 snippet_truncated 字段：按旧版「…」约定兼容
  const chatSourceTruncated = Boolean(
    chatSource &&
      (chatSource.source.snippet_truncated ??
        chatSource.source.snippet.endsWith("…")),
  );

  useEffect(() => {
    let alive = true;
    setTasksLoading(true);
    const preferNewest = refreshKey !== lastRefreshKeyRef.current;
    lastRefreshKeyRef.current = refreshKey;
    listImportTasks(kbId, { page: 1, page_size: TASK_PAGE_SIZE })
      .then((res) => {
        if (!alive) return;
        setTasks(res.items);
        setSelectedId((current) => {
          // 专题视图下中间栏展示专题总览，不自动切到某篇文档
          if (viewModeRef.current === "topics") return current;
          // 导入成功后刷新：直接选中最新一条，原文档立即出现在中间
          if (preferNewest) return res.items[0]?.task_id ?? null;
          if (current && res.items.some((task) => task.task_id === current)) return current;
          return (
            res.items.find((task) => task.status === "success")?.task_id ??
            res.items[0]?.task_id ??
            null
          );
        });
        setTasksError(null);
      })
      .catch((err) => {
        if (alive) setTasksError(err instanceof ApiError ? err.message : "加载文档目录失败");
      })
      .finally(() => {
        if (alive) setTasksLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, refreshKey, listTick]);

  useEffect(() => {
    let alive = true;
    listKnowledgeFolders(kbId)
      .then((rows) => {
        if (!alive) return;
        setFolders(rows);
        setExpandedFolders((current) => {
          const next = new Set(current);
          rows.forEach((folder) => next.add(folder.id));
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [kbId, refreshKey, foldersRefreshTick]);

  useEffect(() => {
    let alive = true;
    setTopicsLoading(true);
    listKnowledgeTopics(kbId)
      .then((res) => {
        if (!alive) return;
        setTopics(res.items);
        setTopicJob(res.job ?? null);
        setUncategorizedCount(res.uncategorized);
        const feedbackId = topicFeedbackJobRef.current;
        if (feedbackId != null && res.job?.id === feedbackId) {
          if (res.job.status === "success") {
            setTopicNotice(
              res.items.length === 0 && res.document_total > 0
                ? "本次未找到足够相似的文档，已全部放入未归类"
                : null,
            );
            topicFeedbackJobRef.current = null;
          } else if (res.job.status === "failed") {
            topicFeedbackJobRef.current = null;
          }
        }
        setTopicsError(null);
        setSelectedTopicId((current) => {
          if (current === "uncategorized") return current;
          if (current != null && res.items.some((topic) => topic.id === current)) {
            return current;
          }
          if (viewMode === "topics") {
            if (res.items.length > 0) return res.items[0].id;
            if (res.uncategorized > 0) return "uncategorized";
          }
          return null;
        });
      })
      .catch((err) => {
        if (alive) {
          setTopicsError(
            err instanceof ApiError ? err.message : "加载智能专题失败",
          );
        }
      })
      .finally(() => {
        if (alive) setTopicsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, refreshKey, topicsRefreshTick, viewMode]);

  useEffect(() => {
    if (
      !topicJob ||
      (topicJob.status !== "queued" && topicJob.status !== "running")
    ) {
      return;
    }
    const timer = setInterval(() => {
      void getKnowledgeTopicJob(kbId)
        .then((res) => {
          setTopicJob(res.job ?? null);
          if (res.job?.status === "success" || res.job?.status === "failed") {
            setTopicsRefreshTick((tick) => tick + 1);
          }
        })
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [kbId, topicJob]);

  useEffect(() => {
    if (!topicViewActive || selectedTopicId === null) {
      setTopicDocs([]);
      setTopicDocsTotal(0);
      return;
    }
    let alive = true;
    setTopicDocsLoading(true);
    listTopicDocuments(kbId, selectedTopicId, { page: 1, page_size: 100 })
      .then((res) => {
        if (!alive) return;
        setTopicDocs(res.items);
        setTopicDocsTotal(res.total);
      })
      .catch(() => {
        if (alive) {
          setTopicDocs([]);
          setTopicDocsTotal(0);
        }
      })
      .finally(() => {
        if (alive) setTopicDocsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, selectedTopicId, topicViewActive, topicsRefreshTick]);

  // 有任务在跑时轮询目录，处理完成/失败状态自动更新
  const hasRunning = tasks.some((task) => isImportTaskRunning(task.status));
  // 解析入库先标成功，概览/图谱还在后台生成：继续轮询，让结果详情自动补上，
  // 否则用户会停在一个“成功但没有概览/图谱”的旧结果上。
  const hasEnhancementRunning = tasks.some(
    (task) =>
      task.status === "success" &&
      (task.current_stage === "summarizing" ||
        task.current_stage === "graph_building"),
  );
  useEffect(() => {
    if (!hasRunning && !hasEnhancementRunning) return;
    const timer = setInterval(() => setListTick((tick) => tick + 1), 3000);
    return () => clearInterval(timer);
  }, [hasRunning, hasEnhancementRunning]);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    setDetail(null);
    setMarkdown(null);
    setSourceBlob(null);
    setSourceText(null);
    setOutline([]);
    setLoadError(null);
    if (sourceUrl) {
      URL.revokeObjectURL(sourceUrl);
      setSourceUrl(null);
    }
    if (!selectedTask) {
      setLoading(false);
      return;
    }

    const task = selectedTask;
    const kind = previewKindOf(task.filename);
    setLoading(true);

    (async () => {
      // 结果详情失败不影响原文档预览：先把能拿到的内容显示出来
      try {
        const result = await getImportTaskResult(kbId, task.task_id);
        if (alive) {
          setDetail(result);
          if (result.has_markdown) {
            try {
              const blob = await fetchImportTaskMarkdown(kbId, task.task_id);
              const text = await blob.text();
              if (alive) setMarkdown(text);
            } catch {
              if (alive) setMarkdown(null);
            }
          }
        }
      } catch (err) {
        if (alive) setLoadError(err instanceof ApiError ? err.message : "加载解析结果失败");
      }

      // 解析中不拉原文件：解析 worker 正在下载同一个对象，前端再拉只会
      // 加剧存储侧争用；任务成功/失败后 effect 会因 status 变化重新执行。
      // 音视频不能走 blob：大文件会整体进内存，交给 MediaPreview 用 Range 流式播放。
      const isMedia = kind === "audio" || kind === "video";
      if (kind && alive && !isImportTaskRunning(task.status) && !isMedia) {
        try {
          const blob = await fetchImportTaskSource(kbId, task.task_id);
          if (!alive) return;
          setSourceBlob(blob);
          if (kind === "text") {
            setSourceText(await blob.text());
          } else {
            objectUrl = URL.createObjectURL(blob);
            setSourceUrl(objectUrl);
          }
        } catch {
          // 原文件不在盘上：中间区域显示「无法预览」，仍可下载或查看处理记录
        }
      }
      if (alive) setLoading(false);
    })();

    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // 只认任务 id + 状态：列表轮询会不断重建任务对象，按对象做依赖会导致
    // 每 3 秒重新拉原文件、预览闪烁。阶段变化由右侧知识面板单独刷新。
    // sourceUrl 故意不放进依赖：它只用于清理上一个任务的 object URL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbId, selectedTask?.task_id, selectedTask?.status]);

  // 地图是导入成功后的异步任务：未就绪时轮询详情，完成后自动放开问 AI。
  // 只刷新 detail，不重拉原文件，避免预览闪烁。
  useEffect(() => {
    const taskId = selectedTask?.task_id;
    if (!taskId || selectedTask?.status !== "success" || !mapPending) return;
    let alive = true;
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      if (attempts > 20) {
        clearInterval(timer);
        return;
      }
      try {
        const next = await getImportTaskResult(kbId, taskId);
        if (alive) setDetail(next);
      } catch {
        // 详情读取失败不阻塞：下一轮继续
      }
    }, 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [kbId, selectedTask?.task_id, selectedTask?.status, mapPending]);

  // 切换文档时结束上一轮问答，并恢复该文档上次的会话
  useEffect(() => {
    const taskId = selectedTask?.task_id;
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setChatMessages([]);
    setChatInput("");
    setChatError(null);
    setChatStatus(null);
    setChatStreaming(false);
    setChatHistoryLoading(false);
    setChatSource(null);
    setChatMediaSource(null);
    setChatFullChunk(null);
    setChatChunkLoading(false);
    setChatChunkError(null);
    chatChunkRequestRef.current += 1;
    conversationIdRef.current = undefined;
    clientConversationIdRef.current =
      typeof crypto !== "undefined" ? crypto.randomUUID() : `doc-${Date.now()}`;
    setPanelTab("overview");
    if (!taskId) return;

    let storedId: number | undefined;
    try {
      const raw = window.localStorage.getItem(docChatHistoryKey(taskId));
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isInteger(parsed) && parsed > 0) storedId = parsed;
    } catch {
      // 本地存储不可用：按新会话处理
    }
    if (!storedId) return;

    let alive = true;
    conversationIdRef.current = storedId;
    setChatHistoryLoading(true);
    listRagMessages(storedId, { limit: 50 })
      .then((page) => {
        if (!alive) return;
        setChatMessages(
          page.items
            .filter((message) => message.role === "user" || message.content.trim())
            .map((message) => ({
              role: message.role,
              content: message.content,
              sources: message.sources ?? [],
            })),
        );
      })
      .catch(() => {
        if (!alive) return;
        // 会话被删除 / 无权访问：清掉本地记录，下次提问新建会话
        conversationIdRef.current = undefined;
        try {
          window.localStorage.removeItem(docChatHistoryKey(taskId));
        } catch {
          // 忽略
        }
      })
      .finally(() => {
        if (alive) setChatHistoryLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [selectedTask?.task_id]);

  useEffect(() => {
    // 切到「问 AI」时列表刚挂载，必须在页签变化后也滚一次；
    // 否则历史消息会停在最顶部，用户每次都要手动往下拖。
    if (panelTab !== "chat") return;
    const node = chatScrollRef.current;
    if (!node) return;
    const raf = requestAnimationFrame(() => {
      node.scrollTop = node.scrollHeight;
    });
    return () => cancelAnimationFrame(raf);
  }, [chatMessages, chatStreaming, chatHistoryLoading, panelTab]);

  // 输入框高度跟着内容走：先归零再取 scrollHeight，删字时才能缩回去；
  // 到 132px 封顶，再多就框内滚动，不把上面的消息挤没。
  useEffect(() => {
    const el = chatInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [chatInput, panelTab]);

  async function sendChatMessage(questionOverride?: string) {
    const question = (questionOverride ?? chatInput).trim();
    if (
      !question ||
      !selectedTask ||
      chatStreaming ||
      chatHistoryLoading ||
      !chatReady
    ) {
      return;
    }
    if (chatStoppingRef.current) {
      setChatError("正在停止上一次生成，请稍后重试");
      return;
    }
    const taskId = selectedTask.task_id;
    setChatInput("");
    setChatError(null);
    setChatStatus(null);
    setChatMessages((current) => [
      ...current,
      { role: "user", content: question },
      { role: "assistant", content: "", blocks: [] },
    ]);
    const controller = new AbortController();
    chatAbortRef.current = controller;
    setChatStreaming(true);

    const appendDelta = (delta: string) => {
      setChatMessages((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = { ...last, content: last.content + delta };
        }
        return next;
      });
    };

    const updateBlocks = (
      update: (blocks: AgentBlock[]) => AgentBlock[],
    ) => {
      setChatMessages((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = { ...last, blocks: update(last.blocks ?? []) };
        }
        return next;
      });
    };

    const updatePlan = (steps: AgentPlanStep[]) => {
      setChatMessages((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = { ...last, plan: steps };
        }
        return next;
      });
    };

    const startBlock = (id: string, kind: "text" | "process" | "answer") => {
      if (!id) return;
      // 文本已开始输出：阶段提示（启动/规划）让位给正文，
      // 后续工具调用会重新写入工具状态。
      setChatStatus(null);
      updateBlocks((blocks) =>
        blocks.some((block) => block.id === id)
          ? blocks.map((block) =>
              block.id === id && block.kind !== "tool"
                ? { ...block, kind }
                : block,
            )
          : [...blocks, { id, kind, text: "" }],
      );
    };

    const appendBlockDelta = (id: string, text: string) => {
      if (!id || !text) return;
      updateBlocks((blocks) =>
        blocks.map((block) =>
          block.id === id && block.kind !== "tool"
            ? { ...block, text: block.text + text }
            : block,
        ),
      );
    };

    const endBlock = (id: string, kind?: string) => {
      if (!id || !kind || (kind !== "process" && kind !== "answer")) return;
      updateBlocks((blocks) =>
        blocks.map((block) =>
          block.id === id && block.kind !== "tool" ? { ...block, kind } : block,
        ),
      );
    };

    const toolStart = (id: string, name: string, planStepId?: string) => {
      if (!id) return;
      updateBlocks((blocks) =>
        blocks.some((block) => block.id === id)
          ? blocks
          : [
              ...blocks,
              {
                id,
                kind: "tool",
                name: name || "工具",
                status: "running",
                planStepId,
              },
            ],
      );
    };

    const toolEnd = (
      id: string,
      status: string,
      durationMs?: number,
      summary?: string,
      planStepId?: string,
    ) => {
      if (!id) return;
      updateBlocks((blocks) =>
        blocks.map((block) =>
          block.id === id && block.kind === "tool"
            ? {
                ...block,
                status: status === "error" ? "error" : "ok",
                durationMs,
                summary,
                planStepId: planStepId ?? block.planStepId,
              }
            : block,
        ),
      );
    };

    const answerBlock = (id: string, text: string) => {
      updateBlocks((blocks) => {
        const target = id || `answer-${blocks.length + 1}`;
        const found = blocks.some((block) => block.id === target);
        const next = found
          ? blocks.map((block) =>
              block.id === target
                ? { id: target, kind: "answer" as const, text }
                : block,
            )
          : [
              ...blocks,
              { id: target, kind: "answer" as const, text },
            ];
        return next;
      });
      setChatMessages((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last?.role === "assistant") next[next.length - 1] = { ...last, content: text };
        return next;
      });
    };

    /** 智能体失败降级 RAG：清掉时间线，避免和 RAG 回答混在一起 */
    const resetTimeline = () => {
      setChatMessages((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = { ...last, content: "", blocks: [], plan: [] };
        }
        return next;
      });
    };

    const baseRequest = {
      conversation_id: conversationIdRef.current,
      client_conversation_id: clientConversationIdRef.current,
      query: question,
      client_message_id: crypto.randomUUID(),
      model_id:
        chatModelValue === "default"
          ? defaultChatModelId
          : Number(chatModelValue),
    };
    const commonHandlers = {
      onMeta: (meta: { conversation_id: number }) => {
        conversationIdRef.current = meta.conversation_id;
        // 记住这份文档的会话，下次打开文档时恢复历史
        try {
          window.localStorage.setItem(
            docChatHistoryKey(taskId),
            String(meta.conversation_id),
          );
        } catch {
          // 本地存储不可用：仅本次会话内保留
        }
      },
      onSources: (sources: RagSource[]) => {
        setChatMessages((current) => {
          const next = [...current];
          const last = next[next.length - 1];
          if (last?.role === "assistant") {
            next[next.length - 1] = { ...last, sources };
          }
          return next;
        });
      },
      onDelta: appendDelta,
      onDone: () => {
        setChatStatus(null);
        setChatStreaming(false);
      },
      onError: (message: string) => {
        setChatStatus(null);
        setChatError(message);
        setChatStreaming(false);
      },
    };

    let fallback = false;
    try {
      await streamDocumentAgent(
        taskId,
        baseRequest,
        {
          ...commonHandlers,
          onStatus: (status) => {
            setChatStatus(status.message ?? null);
            if (status.phase === "fallback") resetTimeline();
          },
          onBlockStart: ({ id, kind }) =>
            startBlock(
              id,
              kind === "answer"
                ? "answer"
                : kind === "process"
                  ? "process"
                  : "text",
            ),
          onBlockDelta: appendBlockDelta,
          onBlockEnd: endBlock,
          onBlockAnswer: answerBlock,
          onPlan: updatePlan,
          onToolStart: ({ id, name, plan_step_id }) =>
            toolStart(id, name, plan_step_id),
          onToolEnd: ({ id, status, duration_ms, summary, plan_step_id }) =>
            toolEnd(id, status, duration_ms, summary, plan_step_id),
          onTimelineReset: resetTimeline,
          onHttpError: (status, detail) => {
            // 智能体未启用 / 地图未就绪 / 引擎不可用 → 自动退回普通 RAG。
            // 会话忙、文档范围不匹配等 409 不降级，否则会重复报错。
            if (status === 409 && !/会话|范围/.test(detail)) {
              fallback = true;
              return true;
            }
            return false;
          },
        },
        controller.signal,
      );
      if (fallback) {
        setChatStatus(null);
        await streamRagMessage(
          { ...baseRequest, kb_id: kbId, doc_ids: [taskId] },
          commonHandlers,
          controller.signal,
        );
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setChatError(err instanceof Error ? err.message : "问答失败，请重试");
      }
      setChatStatus(null);
      setChatStreaming(false);
    }
  }

  /** 主动停止生成：断开 SSE，并显式通知后端收尾 streaming 状态 */
  function stopChat() {
    const conversationId = conversationIdRef.current;
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    if (conversationId) {
      // 仅 abort 连接时，后端生成器不一定能及时收到取消；
      // 不显式收尾会导致下一条消息被判成“会话正在生成”。
      chatStoppingRef.current = true;
      void stopRagConversation(conversationId)
        .catch(() => undefined)
        .finally(() => {
          chatStoppingRef.current = false;
        });
    }
    setChatStreaming(false);
    setChatMessages((current) => {
      const next = [...current];
      const last = next[next.length - 1];
      // 一个字都没生成就停下：别留一个空的回答气泡
      if (last?.role === "assistant" && !last.content.trim()) next.pop();
      return next;
    });
  }

  /** 引用角标 / 来源行点击：文本看切片，音视频打开播放器 */
  function openChatSource(index: number, source: RagSource) {
    chatChunkRequestRef.current += 1;
    setChatChunkError(null);
    setChatChunkLoading(false);
    if (source.doc_type === "audio" || source.doc_type === "video") {
      setChatSource(null);
      setChatFullChunk(null);
      setChatMediaSource(source);
      return;
    }
    setChatMediaSource(null);
    setChatSource({ index, source });
    setChatFullChunk(chatChunkCacheRef.current.get(source.chunk_id) ?? null);
  }

  function closeChatSource() {
    chatChunkRequestRef.current += 1;
    setChatSource(null);
    setChatFullChunk(null);
    setChatChunkLoading(false);
    setChatChunkError(null);
  }

  /** 按需读取完整切片：预览被截断时用户点「查看完整切片」才请求 */
  async function loadFullChatChunk() {
    if (!chatSource || !selectedTask) return;
    const { source } = chatSource;
    const chunkIndex = source.chunk_index ?? source.paragraph_index;
    if (chunkIndex == null) {
      setChatChunkError("缺少切片序号，无法读取完整内容");
      return;
    }
    const cached = chatChunkCacheRef.current.get(source.chunk_id);
    if (cached) {
      setChatFullChunk(cached);
      return;
    }
    const requestId = ++chatChunkRequestRef.current;
    setChatChunkLoading(true);
    setChatChunkError(null);
    try {
      const chunk = await getKnowledgeChunkByIndex(
        kbId,
        selectedTask.task_id,
        chunkIndex,
      );
      if (requestId !== chatChunkRequestRef.current) return;
      chatChunkCacheRef.current.set(source.chunk_id, chunk);
      setChatFullChunk(chunk);
    } catch (err) {
      if (requestId !== chatChunkRequestRef.current) return;
      setChatChunkError(
        err instanceof ApiError ? err.message : "加载完整切片失败",
      );
    } finally {
      if (requestId === chatChunkRequestRef.current) setChatChunkLoading(false);
    }
  }

  const filteredTasks = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    if (!key) return tasks;
    return tasks.filter((task) => task.filename.toLowerCase().includes(key));
  }, [tasks, keyword]);

  const foldersByParent = useMemo(() => {
    const map = new Map<number | null, KnowledgeFolder[]>();
    for (const folder of folders) {
      const key = folder.parent_id ?? null;
      map.set(key, [...(map.get(key) ?? []), folder]);
    }
    return map;
  }, [folders]);

  const tasksByFolder = useMemo(() => {
    const map = new Map<number | null, ImportTask[]>();
    for (const task of filteredTasks) {
      const key = task.folder_id ?? null;
      map.set(key, [...(map.get(key) ?? []), task]);
    }
    return map;
  }, [filteredTasks]);

  const folderNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const folder of folders) map.set(folder.id, folder.name);
    return map;
  }, [folders]);

  const filteredTopics = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    if (!key) return topics;
    return topics.filter((topic) => topic.name.toLowerCase().includes(key));
  }, [topics, keyword]);

  const selectedTopic = useMemo(
    () =>
      typeof selectedTopicId === "number"
        ? topics.find((topic) => topic.id === selectedTopicId) ?? null
        : null,
    [topics, selectedTopicId],
  );

  function toggleFolder(folderId: number) {
    setExpandedFolders((current) => {
      const next = new Set(current);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  function handleTreeResizeStart(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    treeResizeRef.current = {
      startX: event.clientX,
      startWidth: treeWidth,
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
  }

  function handleTreeResizeMove(event: React.PointerEvent<HTMLDivElement>) {
    const state = treeResizeRef.current;
    if (!state) return;
    const next = Math.min(
      TREE_MAX_WIDTH,
      Math.max(TREE_MIN_WIDTH, state.startWidth + event.clientX - state.startX)
    );
    setTreeWidth(next);
  }

  function handleTreeResizeEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (!treeResizeRef.current) return;
    treeResizeRef.current = null;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleOutlineResizeStart(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    outlineResizeRef.current = {
      startX: event.clientX,
      startWidth: outlineWidth,
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
  }

  function handleOutlineResizeMove(event: React.PointerEvent<HTMLDivElement>) {
    const state = outlineResizeRef.current;
    if (!state) return;
    const next = Math.min(
      OUTLINE_MAX_WIDTH,
      Math.max(
        OUTLINE_MIN_WIDTH,
        state.startWidth + event.clientX - state.startX
      )
    );
    setOutlineWidth(next);
  }

  function handleOutlineResizeEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (!outlineResizeRef.current) return;
    outlineResizeRef.current = null;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handlePanelResizeStart(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    panelResizeRef.current = {
      startX: event.clientX,
      startWidth: panelWidth,
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
  }

  function handlePanelResizeMove(event: React.PointerEvent<HTMLDivElement>) {
    const state = panelResizeRef.current;
    if (!state) return;
    // 往左拖 = 变宽，所以方向与目录/大纲的拖拽条相反
    const next = Math.min(
      panelMaxWidth,
      Math.max(PANEL_MIN_WIDTH, state.startWidth - (event.clientX - state.startX))
    );
    setPanelWidth(next);
  }

  /** 拖拽条可聚焦：方向键同样能调宽窄，Shift 加速 */
  function handlePanelResizeKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setPanelWidth((current) => Math.min(panelMaxWidth, current + step));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setPanelWidth((current) => Math.max(PANEL_MIN_WIDTH, current - step));
    }
  }

  function handlePanelResizeEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (!panelResizeRef.current) return;
    panelResizeRef.current = null;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  useEffect(() => {
    if (!folderEditor) return;
    folderInputRef.current?.focus();
    folderInputRef.current?.select();
  }, [folderEditor]);

  function openCreateFolder(parentId: number | null) {
    if (!canWrite) return;
    setFolderEditor({ mode: "create", parentId });
    setFolderName("");
    setFolderError(null);
    if (parentId !== null) {
      setExpandedFolders((current) => new Set(current).add(parentId));
    }
  }

  function startEditFolder(folder: KnowledgeFolder) {
    if (!canWrite) return;
    setFolderEditor({ mode: "edit", folderId: folder.id });
    setFolderName(folder.name);
    setFolderError(null);
  }

  function closeFolderEditor() {
    setFolderEditor(null);
    setFolderName("");
    setFolderError(null);
  }

  async function submitFolderEditor(refocusOnError = false) {
    if (!folderEditor || folderSubmittingRef.current) return;
    const name = folderName.trim();
    const editingId = folderEditor.mode === "edit" ? folderEditor.folderId : null;
    if (!name) {
      setFolderError("请输入文件夹名称");
      if (refocusOnError) folderInputRef.current?.focus();
      return;
    }
    // 同一知识库内文件夹名全局唯一，与后端校验保持一致
    const duplicate = folders.some(
      (folder) =>
        folder.id !== editingId &&
        folder.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      // 新建时失焦直接收起无效输入；重命名时保留输入框让用户改
      if (!refocusOnError && editingId === null) {
        closeFolderEditor();
        return;
      }
      setFolderError("文件夹名称已存在");
      if (refocusOnError) folderInputRef.current?.focus();
      return;
    }
    if (editingId !== null) {
      const current = folders.find((folder) => folder.id === editingId);
      if (current && current.name === name) {
        closeFolderEditor();
        return;
      }
    }
    folderSubmittingRef.current = true;
    setFolderBusy(true);
    setFolderError(null);
    try {
      if (folderEditor.mode === "edit") {
        const updated = await updateKnowledgeFolder(kbId, folderEditor.folderId, {
          name,
        });
        setFolders((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
        closeFolderEditor();
      } else {
        const folder = await createKnowledgeFolder(kbId, {
          name,
          parent_id: folderEditor.parentId,
        });
        setFolders((current) => [...current, folder]);
        if (folder.parent_id != null) {
          setExpandedFolders((current) => new Set(current).add(folder.parent_id!));
        }
        closeFolderEditor();
      }
    } catch (err) {
      // 并发创建时后端也会回 409：失焦同样收起
      if (
        !refocusOnError &&
        editingId === null &&
        err instanceof ApiError &&
        err.status === 409
      ) {
        closeFolderEditor();
        return;
      }
      setFolderError(
        err instanceof ApiError
          ? err.message
          : editingId === null
            ? "新建文件夹失败"
            : "重命名文件夹失败"
      );
      if (refocusOnError) folderInputRef.current?.focus();
    } finally {
      folderSubmittingRef.current = false;
      setFolderBusy(false);
    }
  }

  async function dropTaskIntoFolder(folderId: number | null) {
    if (!draggingTaskId || !canWrite) return;
    const taskId = draggingTaskId;
    setDraggingTaskId(null);
    try {
      const updated = await moveImportTask(kbId, taskId, folderId);
      setTasks((current) =>
        current.map((task) => (task.task_id === updated.task_id ? updated : task)),
      );
    } catch (err) {
      setTasksError(err instanceof ApiError ? err.message : "移动文档失败");
    }
  }

  async function pickUploadFolder() {
    setUploadMenuOpen(false);
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (options?: {
          mode?: "read" | "readwrite";
        }) => Promise<unknown>;
      }
    ).showDirectoryPicker;
    if (typeof picker !== "function") {
      uploadFolderRef.current?.click();
      return;
    }
    let directory: PickedDirectory;
    try {
      directory = (await picker.call(window, {
        mode: "read",
      })) as PickedDirectory;
    } catch (err) {
      // 用户取消选择时浏览器抛 AbortError，不当作失败提示
      if (err instanceof DOMException && err.name === "AbortError") return;
      setUploadToast({
        name: "文件夹上传",
        percent: 0,
        status: "error",
        message: "选择文件夹失败，请重试",
      });
      return;
    }
    try {
      const entries: UploadEntry[] = [];
      // 选中文件夹本身也作为一级目录带到知识库，目录结构与本地保持一致
      await collectPickedFiles(directory, directory.name, entries);
      if (entries.length === 0) {
        setUploadToast({
          name: directory.name,
          percent: 0,
          status: "error",
          message: "文件夹里没有可上传的文件",
        });
        return;
      }
      await uploadSelectedFiles(entries, directory.name);
    } catch (err) {
      setUploadToast({
        name: directory.name,
        percent: 0,
        status: "error",
        message: err instanceof Error ? err.message : "读取文件夹失败",
      });
    }
  }

  async function submitTopicRename() {
    if (!topicRename) return;
    const name = topicRename.name.trim();
    if (!name) {
      setTopicActionError("专题名不能为空");
      return;
    }
    setTopicBusy(true);
    setTopicActionError(null);
    try {
      const { topic } = await renameKnowledgeTopic(kbId, topicRename.topic.id, {
        name,
      });
      setTopics((current) =>
        current.map((item) => (item.id === topic.id ? topic : item)),
      );
      setTopicRename(null);
    } catch (err) {
      setTopicActionError(
        err instanceof ApiError ? err.message : "专题重命名失败",
      );
    } finally {
      setTopicBusy(false);
    }
  }

  async function submitTopicMerge() {
    if (mergeTopicIds.length < 2) {
      setTopicActionError("至少选择两个专题");
      return;
    }
    setTopicBusy(true);
    setTopicActionError(null);
    try {
      const { topic } = await mergeKnowledgeTopics(kbId, mergeTopicIds);
      setMergeOpen(false);
      setMergeTopicIds([]);
      setSelectedTopicId(topic.id);
      setTopicsRefreshTick((tick) => tick + 1);
    } catch (err) {
      setTopicActionError(
        err instanceof ApiError ? err.message : "合并专题失败",
      );
    } finally {
      setTopicBusy(false);
    }
  }

  async function submitTopicMove() {
    if (!movingTopicTask) return;
    setTopicBusy(true);
    setTopicActionError(null);
    try {
      await assignTaskTopic(
        kbId,
        movingTopicTask.task_id,
        moveTopicTarget ? Number(moveTopicTarget) : null,
      );
      setMovingTopicTask(null);
      setMoveTopicTarget("");
      setTopicsRefreshTick((tick) => tick + 1);
    } catch (err) {
      setTopicActionError(
        err instanceof ApiError ? err.message : "移动文档失败",
      );
    } finally {
      setTopicBusy(false);
    }
  }

  async function submitTopicRebuild() {
    setTopicBusy(true);
    setTopicActionError(null);
    try {
      const { job } = await rebuildKnowledgeTopics(kbId);
      topicFeedbackJobRef.current = job.id;
      setTopicNotice(null);
      setTopicJob(job);
      setRebuildOpen(false);
      setTopicsRefreshTick((tick) => tick + 1);
    } catch (err) {
      setTopicActionError(
        err instanceof ApiError ? err.message : "重新整理失败",
      );
    } finally {
      setTopicBusy(false);
    }
  }

  async function uploadSelectedFiles(entries: UploadEntry[], label?: string) {
    if (entries.length === 0) return;
    const list = entries;
    const name =
      label ??
      (list.length === 1 ? list[0].file.name : `${list.length} 个文件`);
    setUploadMenuOpen(false);
    setUploadToast({ name, percent: 0, status: "uploading" });
    // 文件夹上传不走向导，但增强能力与向导用同一套默认模型口径：
    // 有默认模型才开，没有就跳过，绝不影响文件本身的上传与解析
    let config: Record<string, unknown>;
    try {
      config = buildAutoEnhancementConfig(await resolveAutoModelDefaults());
    } catch {
      config = buildAutoEnhancementConfig({ vlm: null, llmModelId: null });
    }

    // 后端单次上限 200；文件夹按 200 一批提交，每批都带相对路径。
    const batchSize = 200;
    const allTasks: { task_id: string }[] = [];
    const allSkipped: { filename: string; reason: string }[] = [];
    let completed = 0;
    try {
      for (let offset = 0; offset < list.length; offset += batchSize) {
        const batch = list.slice(offset, offset + batchSize);
        const formData = new FormData();
        for (const entry of batch) {
          // 文件名只传 basename；目录层级通过 relative_paths 还原
          formData.append("files", entry.file, entry.file.name);
        }
        formData.append(
          "relative_paths",
          JSON.stringify(batch.map((entry) => entry.relativePath)),
        );
        formData.append("config", JSON.stringify(config));
        const response = await importKnowledge(kbId, formData, (percent) => {
          const overall = Math.round(
            ((completed + (percent / 100) * batch.length) / list.length) * 100,
          );
          setUploadToast((current) =>
            current
              ? { ...current, percent: Math.min(100, overall) }
              : current,
          );
        });
        completed += batch.length;
        allTasks.push(...response.tasks);
        allSkipped.push(...response.skipped);
      }

      const firstTaskId = allTasks[0]?.task_id;
      setUploadToast({
        name,
        percent: 100,
        status: "success",
        message:
          allSkipped.length > 0
            ? `${allSkipped.length} 个文件被跳过：${allSkipped[0]?.reason ?? ""}`
            : undefined,
        taskId: firstTaskId,
      });
      setListTick((tick) => tick + 1);
      setFoldersRefreshTick((tick) => tick + 1);
      setTopicsRefreshTick((tick) => tick + 1);
      if (firstTaskId && !topicViewRef.current) setSelectedId(firstTaskId);
    } catch (err) {
      if (completed > 0) {
        setListTick((tick) => tick + 1);
        setFoldersRefreshTick((tick) => tick + 1);
        setTopicsRefreshTick((tick) => tick + 1);
      }
      setUploadToast({
        name,
        percent: 0,
        status: "error",
        message:
          completed > 0
            ? `已上传 ${completed} 个文件，后续批次失败：${
                err instanceof ApiError ? err.message : "请重试"
              }`
            : err instanceof ApiError
              ? err.message
              : "上传失败，请重试",
      });
    }
  }

  /** 文件夹名输入框：Enter / 失焦保存，Esc 取消，空值失焦等于放弃 */
  function renderFolderNameInput() {
    return (
      <div className="min-w-0 flex-1">
        <input
          ref={folderInputRef}
          value={folderName}
          maxLength={128}
          disabled={folderBusy}
          placeholder="输入文件夹名称"
          aria-label="文件夹名称"
          onChange={(event) => {
            setFolderName(event.target.value);
            if (folderError) setFolderError(null);
          }}
          onBlur={() => {
            if (!folderName.trim()) {
              closeFolderEditor();
              return;
            }
            void submitFolderEditor();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void submitFolderEditor(true);
            } else if (event.key === "Escape") {
              event.preventDefault();
              closeFolderEditor();
            }
          }}
          className="h-8 w-full rounded-md border border-brand-300/80 bg-white px-2 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 dark:border-brand-500/40 dark:bg-white/10 dark:text-stone-200 dark:placeholder:text-stone-500"
        />
        {folderError && (
          <p className="mt-1 text-xs leading-snug text-rose-500">{folderError}</p>
        )}
      </div>
    );
  }

  /** 原地新建文件夹：根级放在根目录列表里，子级放在对应目录的末尾 */
  function renderInlineFolderInput(parentId: number | null, depth: number) {
    if (
      folderEditor?.mode !== "create" ||
      folderEditor.parentId !== parentId
    ) {
      return null;
    }
    return (
      <li>
        <div
          className="flex items-start gap-1 rounded-lg pr-1"
          style={{ paddingLeft: `${4 + depth * 14}px` }}
        >
          <span className="h-9 w-6 shrink-0" aria-hidden />
          <Folder className="mt-2 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
          {renderFolderNameInput()}
        </div>
      </li>
    );
  }

  function renderTask(task: ImportTask, depth: number) {
    const active = task.task_id === selectedId;
    return (
      <li key={task.task_id}>
        <div
          className={cn(
            "group/task flex w-full items-center gap-1 rounded-lg pr-1 text-sm transition-colors",
            active
              ? "bg-brand-100/80 text-brand-800 dark:bg-brand-500/20 dark:text-brand-200"
              : "text-slate-600 hover:bg-white/60 dark:text-stone-300 dark:hover:bg-white/10",
          )}
        >
          <button
            type="button"
            draggable={canWrite}
            onDragStart={(event) => {
              setDraggingTaskId(task.task_id);
              event.dataTransfer.effectAllowed = "move";
            }}
            onDragEnd={() => setDraggingTaskId(null)}
            onClick={() => setSelectedId(task.task_id)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left"
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            title={task.filename}
          >
            <TaskIcon filename={task.filename} />
            <span className="min-w-0 flex-1 truncate">
              {displayFileName(task.filename)}
            </span>
            <TaskStatusDot task={task} />
          </button>
          {/* 删除文件：内容写动作，只读成员不显示；hover 才出现，避免目录一直很杂 */}
          {canWrite && (
            <button
              type="button"
              onClick={() => setDeletingTask(task)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover/task:opacity-100 dark:hover:bg-red-500/10 dark:hover:text-red-400"
              aria-label={`删除文件 ${task.filename}`}
              title="删除文件"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
      </li>
    );
  }

  function renderFolder(folder: KnowledgeFolder, depth: number): React.ReactNode {
    const children = foldersByParent.get(folder.id) ?? [];
    const docs = tasksByFolder.get(folder.id) ?? [];
    const expanded = expandedFolders.has(folder.id);
    const editing =
      folderEditor?.mode === "edit" && folderEditor.folderId === folder.id;
    if (depth > 8) return null;
    return (
      <li key={`folder-${folder.id}`}>
        <div
          className="group flex items-center gap-1 rounded-lg pr-1 text-sm text-slate-600 dark:text-stone-300"
          style={{ paddingLeft: `${4 + depth * 14}px` }}
          onDragOver={(event) => {
            if (!draggingTaskId) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }}
          onDrop={(event) => {
            event.preventDefault();
            void dropTaskIntoFolder(folder.id);
          }}
        >
          <button
            type="button"
            onClick={() => toggleFolder(folder.id)}
            className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md hover:bg-white/60 dark:hover:bg-white/10"
            aria-label={expanded ? "收起文件夹" : "展开文件夹"}
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            )}
          </button>
          <Folder className="h-4 w-4 shrink-0 text-amber-500" aria-hidden />
          {editing ? (
            renderFolderNameInput()
          ) : (
            <span className="min-w-0 flex-1 truncate py-1.5">{folder.name}</span>
          )}
          {canWrite && !editing && (
            <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <button
                type="button"
                onClick={() => openCreateFolder(folder.id)}
                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-white/70 hover:text-brand-700 dark:hover:bg-white/10"
                aria-label="新建子文件夹"
                title="新建子文件夹"
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => startEditFolder(folder)}
                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-white/70 hover:text-brand-700 dark:hover:bg-white/10"
                aria-label="重命名文件夹"
                title="重命名"
              >
                <Pencil className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setDeletingFolder(folder)}
                className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                aria-label="删除文件夹"
                title="删除"
              >
                <Trash2 className="h-3 w-3" aria-hidden />
              </button>
            </span>
          )}
        </div>
        {expanded && (
          <ul className="space-y-0.5">
            {docs.map((task) => renderTask(task, depth + 1))}
            {children.map((child) => renderFolder(child, depth + 1))}
            {renderInlineFolderInput(folder.id, depth + 1)}
          </ul>
        )}
      </li>
    );
  }

  // 大纲直接从 Markdown 源码生成，只作为目录展示；没有标题时页面不渲染
  useEffect(() => {
    setOutline(markdown ? buildMarkdownOutline(markdown) : []);
  }, [markdown]);

  const canPreviewOriginal = Boolean(
    previewKind &&
      (sourceBlob || previewKind === "audio" || previewKind === "video"),
  );
  const knowledgeEnabled = selectedTask?.status === "success";
  const taskGraph = selectedTask?.result?.kg ?? null;
  const taskGraphGlobal = selectedTask?.result?.kg_global ?? null;
  const artifactReady = (kind: "summary" | "diagram" | "mindmap") =>
    detail?.artifacts?.[kind]?.status === "built";

  const panelTabs: { key: PanelTab; label: string; ready: boolean }[] = [
    { key: "overview", label: "概览", ready: Boolean(detail?.summary) },
    { key: "summary", label: "总结", ready: artifactReady("summary") },
    { key: "diagram", label: "图解", ready: artifactReady("diagram") },
    { key: "mindmap", label: "导图", ready: artifactReady("mindmap") },
    { key: "chat", label: "问 AI", ready: false },
  ];
  const panelTabTone: Record<PanelTab, string> = {
    overview: "text-amber-700 dark:text-amber-300",
    summary: "text-emerald-700 dark:text-emerald-300",
    diagram: "text-indigo-700 dark:text-indigo-300",
    mindmap: "text-rose-700 dark:text-rose-300",
    chat: "text-violet-700 dark:text-violet-300",
  };

  /** 在原文档预览里按标题文字定位；PDF/图片等无法定位时保持不动 */
  function jumpToOutline(item: MarkdownOutlineItem) {
    const root = previewScrollRef.current;
    if (!root) return;
    const target = Array.from(
      root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,p,li,td,span")
    ).find((node) => node.textContent?.trim() === item.title);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function downloadSource() {
    if (!selectedTask) return;
    setDownloadingSource(true);
    try {
      const blob = sourceBlob ?? (await fetchImportTaskSource(kbId, selectedTask.task_id));
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = selectedTask.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "下载原文件失败");
    } finally {
      setDownloadingSource(false);
    }
  }

  return (
    <div ref={workspaceRef} className="flex h-full min-h-0 flex-col gap-3 xl:flex-row">
      {/* 左栏：目录树 */}
      <aside
        className="glass-panel flex w-full shrink-0 flex-col overflow-hidden rounded-none xl:w-[var(--tree-width)]"
        style={{ "--tree-width": `${treeWidth}px` } as React.CSSProperties}
      >
        {sidebarHeader && (
          <div className="shrink-0 border-b border-brand-100/70 p-3 dark:border-white/10">
            {sidebarHeader}
          </div>
        )}
        <div className="border-b border-brand-100/70 p-3 dark:border-white/10">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder={viewMode === "topics" ? "搜索专题" : "搜索文档"}
              className="h-9 pl-7 text-sm"
            />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-0.5 rounded-lg bg-brand-50/70 p-0.5 dark:bg-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setViewMode("folders");
                setSelectedTopicId(null);
                setSelectedId(
                  tasks.find((task) => task.status === "success")?.task_id ??
                    tasks[0]?.task_id ??
                    null,
                );
              }}
              className={cn(
                "h-7 rounded-md text-xs transition-colors",
                viewMode === "folders"
                  ? "bg-white font-medium text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                  : "text-slate-500 hover:text-brand-700 dark:text-stone-400 dark:hover:text-brand-300",
              )}
            >
              目录
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("topics");
                setSelectedId(null);
              }}
              className={cn(
                "flex h-7 items-center justify-center gap-1 rounded-md text-xs transition-colors",
                viewMode === "topics"
                  ? "bg-white font-medium text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                  : "text-slate-500 hover:text-brand-700 dark:text-stone-400 dark:hover:text-brand-300",
              )}
            >
              <Sparkles className="h-3 w-3" aria-hidden />
              专题
            </button>
          </div>
          {canWrite && (
            <div className="mt-2 flex gap-1.5">
              <div className="relative flex-1">
                <Button
                  type="button"
                  size="sm"
                  className="w-full"
                  onClick={() => setUploadMenuOpen((open) => !open)}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  上传
                </Button>
                {uploadMenuOpen && (
                  <div className="absolute left-0 top-full z-20 mt-1 w-48 overflow-hidden rounded-xl border border-brand-100/80 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-[#1b2735]">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-white/10"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        onImport("file");
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden />
                      上传文件
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-white/10"
                      onClick={() => void pickUploadFolder()}
                    >
                      <FolderPlus className="h-3.5 w-3.5" aria-hidden />
                      上传文件夹
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-white/10"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        onImport("qa");
                      }}
                    >
                      <ListChecks className="h-3.5 w-3.5" aria-hidden />
                      上传问答对文档
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-600 hover:bg-brand-50 dark:text-stone-300 dark:hover:bg-white/10"
                      onClick={() => {
                        setUploadMenuOpen(false);
                        onImport("url");
                      }}
                    >
                      <Globe className="h-3.5 w-3.5" aria-hidden />
                      上传网页
                    </button>
                  </div>
                )}
                <input
                  ref={uploadFolderRef}
                  type="file"
                  multiple
                  className="hidden"
                  {...({ webkitdirectory: "" } as Record<string, string>)}
                  onChange={(event) => {
                    void uploadSelectedFiles(
                      fileListToUploadEntries(event.target.files),
                    );
                    event.target.value = "";
                  }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => openCreateFolder(null)}
              >
                <FolderPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                文件夹
              </Button>
            </div>
          )}
          {draggingTaskId && canWrite && (
            <div
              className="mt-2 rounded-lg border border-dashed border-brand-300 px-2 py-1.5 text-center text-xs text-brand-600 dark:border-brand-500/40 dark:text-brand-300"
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                event.preventDefault();
                void dropTaskIntoFolder(null);
              }}
            >
              拖到这里移到根目录
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {viewMode === "topics" ? (
            <>
              <div className="flex items-center justify-between px-2 pb-1 pt-1">
                <p className="text-sm font-medium text-slate-500 dark:text-stone-400">
                  专题
                </p>
                {topicJob &&
                  (topicJob.status === "queued" ||
                    topicJob.status === "running") && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-brand-600 dark:text-brand-300">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                      {topicJob.progress}%
                    </span>
                  )}
              </div>
              {topicsLoading ? (
                <div className="space-y-2 p-2">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div key={index} className="skeleton-block h-9 rounded-lg" />
                  ))}
                </div>
              ) : topicsError ? (
                <p className="p-3 text-sm text-rose-500">{topicsError}</p>
              ) : keyword.trim() && filteredTopics.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-sm text-slate-400 dark:text-stone-500">
                  <Sparkles className="h-6 w-6 opacity-50" aria-hidden />
                  没有匹配的专题
                </div>
              ) : filteredTopics.length === 0 && uncategorizedCount === 0 ? (
                <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-sm text-slate-400 dark:text-stone-500">
                  <Sparkles className="h-6 w-6 opacity-50" aria-hidden />
                  上传文档后自动整理专题
                </div>
              ) : (
                <ul className="space-y-0.5">
                  {filteredTopics.map((topic) => (
                    <li key={topic.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTopicId(topic.id);
                          setSelectedId(null);
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] transition-colors",
                          selectedTopicId === topic.id
                            ? "bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                            : "text-slate-600 hover:bg-white/60 dark:text-stone-300 dark:hover:bg-white/[0.06]",
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            selectedTopicId === topic.id
                              ? "bg-brand-500"
                              : "bg-slate-300 dark:bg-stone-600",
                          )}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {topic.name}
                        </span>
                        <span className="shrink-0 text-[10.5px] tabular-nums text-slate-400 dark:text-stone-500">
                          {topic.doc_count}
                        </span>
                      </button>
                    </li>
                  ))}
                  {!keyword.trim() && uncategorizedCount > 0 && (
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTopicId("uncategorized");
                          setSelectedId(null);
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] transition-colors",
                          selectedTopicId === "uncategorized"
                            ? "bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                            : "text-slate-500 hover:bg-white/60 dark:text-stone-400 dark:hover:bg-white/[0.06]",
                        )}
                      >
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300 dark:bg-stone-600" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">未归类</span>
                        <span className="shrink-0 text-[10.5px] tabular-nums text-slate-400 dark:text-stone-500">
                          {uncategorizedCount}
                        </span>
                      </button>
                    </li>
                  )}
                </ul>
              )}

              {topicNotice && (
                <div className="mx-2 mt-3 flex items-start gap-2 rounded-lg border border-amber-200/70 bg-amber-50/60 px-2.5 py-2 dark:border-amber-500/25 dark:bg-amber-500/10">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
                  <p className="min-w-0 flex-1 text-[10.5px] leading-relaxed text-amber-800 dark:text-amber-200">
                    {topicNotice}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTopicNotice(null)}
                    className="shrink-0 rounded p-0.5 text-amber-600/70 hover:bg-amber-100/70 dark:text-amber-300/70 dark:hover:bg-white/10"
                    aria-label="关闭整理提示"
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </div>
              )}
              {topicJob && topicJob.status === "running" && (
                <div className="mx-2 mt-3 rounded-lg border border-brand-100/70 bg-brand-50/60 px-2.5 py-2 dark:border-white/10 dark:bg-brand-500/10">
                  <div className="flex items-center justify-between text-[10.5px] text-brand-700 dark:text-brand-300">
                    <span>自动整理中</span>
                    <span className="tabular-nums">{topicJob.progress}%</span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-brand-100 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-brand-500 transition-[width]"
                      style={{ width: `${topicJob.progress}%` }}
                    />
                  </div>
                </div>
              )}
              {topicJob && topicJob.status === "failed" && (
                <p className="mx-2 mt-3 text-[10.5px] leading-relaxed text-rose-500">
                  专题整理失败：{topicJob.error_message || "请稍后重试"}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="px-2 pb-1 pt-1 text-sm font-medium text-slate-500 dark:text-stone-400">目录</p>
              {tasksLoading ? (
                <div className="space-y-2 p-2">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div key={index} className="skeleton-block h-9 rounded-lg" />
                  ))}
                </div>
              ) : tasksError ? (
                <p className="p-3 text-sm text-rose-500">{tasksError}</p>
              ) : keyword.trim() && filteredTasks.length === 0 && !folderEditor ? (
                <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-sm text-slate-400 dark:text-stone-500">
                  <ListTree className="h-6 w-6 opacity-50" aria-hidden />
                  没有匹配的文档
                </div>
              ) : tasks.length === 0 && folders.length === 0 && !folderEditor ? (
                <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-sm text-slate-400 dark:text-stone-500">
                  <ListTree className="h-6 w-6 opacity-50" aria-hidden />
                  暂无文档
                </div>
              ) : (
                <ul className="space-y-0.5">
                  {keyword.trim() ? (
                    <>
                      {filteredTasks.map((task) => renderTask(task, 0))}
                      {renderInlineFolderInput(null, 0)}
                    </>
                  ) : (
                    <>
                      {(tasksByFolder.get(null) ?? []).map((task) => renderTask(task, 0))}
                      {(foldersByParent.get(null) ?? []).map((folder) =>
                        renderFolder(folder, 0),
                      )}
                      {renderInlineFolderInput(null, 0)}
                    </>
                  )}
                </ul>
              )}
            </>
          )}
        </div>
      </aside>

      {/* 拖拽条：调整目录宽度，让长文件名能完整显示 */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整目录宽度"
        aria-valuenow={treeWidth}
        aria-valuemin={TREE_MIN_WIDTH}
        aria-valuemax={TREE_MAX_WIDTH}
        tabIndex={0}
        onPointerDown={handleTreeResizeStart}
        onPointerMove={handleTreeResizeMove}
        onPointerUp={handleTreeResizeEnd}
        onPointerCancel={handleTreeResizeEnd}
        className="-mx-2 hidden w-1.5 shrink-0 cursor-col-resize touch-none rounded-full bg-brand-200/50 transition-colors hover:bg-brand-300/70 focus-visible:bg-brand-300/70 focus-visible:outline-none xl:block dark:bg-brand-500/20 dark:hover:bg-brand-500/40"
      />

      {/* 中栏：原文档预览 */}
      <section className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none">
        {topicViewActive && !selectedTask ? (
          <TopicOverview
            topic={selectedTopic}
            documents={topicDocs}
            total={selectedTopicId === "uncategorized" ? uncategorizedCount : topicDocsTotal}
            loading={topicDocsLoading}
            canWrite={canWrite}
            job={topicJob}
            folderNames={folderNameById}
            onOpenTask={(task) => {
              setTasks((current) =>
                current.some((item) => item.task_id === task.task_id)
                  ? current
                  : [task, ...current],
              );
              setSelectedId(task.task_id);
            }}
            onMoveTask={(task) => {
              setTopicActionError(null);
              setMovingTopicTask(task);
              setMoveTopicTarget("");
            }}
            onRename={() => {
              if (selectedTopic) {
                setTopicActionError(null);
                setTopicRename({
                  topic: selectedTopic,
                  name: selectedTopic.name,
                });
              }
            }}
            onMerge={() => {
              setTopicActionError(null);
              setMergeTopicIds(
                selectedTopicId !== null && selectedTopicId !== "uncategorized"
                  ? [selectedTopicId]
                  : [],
              );
              setMergeOpen(true);
            }}
            onRebuild={() => {
              setTopicActionError(null);
              setRebuildOpen(true);
            }}
          />
        ) : !selectedTask ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-base text-slate-400 dark:text-stone-500">
            <FileText className="h-10 w-10 opacity-40" aria-hidden />
            选择左侧文档查看内容
          </div>
        ) : (
          <>
            <div className="shrink-0 border-b border-brand-100/70 px-4 py-3 dark:border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  {selectedTopicId !== null && (
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="mb-1 inline-flex items-center gap-1 text-[11px] text-brand-600 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200"
                    >
                      ← 返回专题
                    </button>
                  )}
                  <h2 className="truncate text-card-title font-semibold text-brand-900 dark:text-brand-100" title={selectedTask.filename}>
                    {selectedTask.filename}
                  </h2>
                  {(isImportTaskRunning(selectedTask.status) ||
                    selectedTask.status === "failed") && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400 dark:text-stone-500">
                      {isImportTaskRunning(selectedTask.status) && (
                        <span className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-300">
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                          {selectedTask.stage_message || "处理中"}
                        </span>
                      )}
                      {selectedTask.status === "failed" && (
                        <span className="inline-flex items-center gap-1 text-rose-500">
                          <AlertCircle className="h-3 w-3" aria-hidden />
                          导入失败
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Button type="button" variant="outline" size="sm" disabled={downloadingSource} onClick={() => void downloadSource()}>
                    {downloadingSource ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                    )}
                    原文件
                  </Button>
                  {taskGraph && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={taskGraph.status !== "built"}
                      onClick={() => setGraphOpen(true)}
                      title={
                        taskGraph.status === "built"
                          ? `知识图谱：${taskGraph.node_count ?? 0} 个实体 / ${taskGraph.edge_count ?? 0} 条关系`
                          : taskGraph.status === "failed"
                            ? "图谱构建失败，不影响文档导入与检索"
                            : taskGraph.status === "extracting"
                              ? "图谱抽取中，完成后可查看"
                              : "该任务未开启知识图谱"
                      }
                    >
                      <Network className="mr-1 h-3.5 w-3.5" aria-hidden />
                      图谱
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {loadError && (
              <div className="m-3 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/70 p-3 text-sm text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {loadError}
              </div>
            )}

            <div className="flex min-h-0 flex-1">
              {outline.length > 0 && (
                <>
                  <aside
                    className="hidden shrink-0 overflow-y-auto p-3 lg:block"
                    style={{ width: outlineWidth }}
                  >
                    <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-400 dark:text-stone-500">
                      <ListTree className="h-3.5 w-3.5" aria-hidden />
                      大纲
                    </p>
                    <ul className="space-y-0.5">
                      {outline.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => jumpToOutline(item)}
                            className="w-full truncate rounded-md py-1 pr-1 text-left text-xs text-slate-600 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-brand-300"
                            style={{ paddingLeft: `${Math.max(0, item.level - 1) * 10}px` }}
                            title={item.title}
                          >
                            {item.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </aside>
                  {/* 拖拽条：加宽大纲，长目录可以完整显示 */}
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="拖动调整大纲宽度"
                    aria-valuenow={outlineWidth}
                    aria-valuemin={OUTLINE_MIN_WIDTH}
                    aria-valuemax={OUTLINE_MAX_WIDTH}
                    tabIndex={0}
                    onPointerDown={handleOutlineResizeStart}
                    onPointerMove={handleOutlineResizeMove}
                    onPointerUp={handleOutlineResizeEnd}
                    onPointerCancel={handleOutlineResizeEnd}
                    className="hidden w-1.5 shrink-0 cursor-col-resize touch-none rounded-full bg-brand-200/50 transition-colors hover:bg-brand-300/70 focus-visible:bg-brand-300/70 focus-visible:outline-none lg:block dark:bg-brand-500/20 dark:hover:bg-brand-500/40"
                  />
                </>
              )}

              <div ref={previewScrollRef} className="min-w-0 flex-1 overflow-y-auto">
                {isImportTaskRunning(selectedTask.status) && !sourceBlob ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 py-16 text-center text-sm text-slate-400 dark:text-stone-500">
                    <Loader2 className="h-5 w-5 animate-spin text-brand-500" aria-hidden />
                    文档解析中，完成后可预览原文件
                  </div>
                ) : loading && !sourceBlob ? (
                  <div className="flex h-full items-center justify-center gap-2 py-16 text-sm text-slate-500 dark:text-stone-400">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    正在加载文档…
                  </div>
                ) : canPreviewOriginal ? (
                  previewKind === "audio" ? (
                    <MediaPreview
                      taskId={selectedTask.task_id}
                      filename={selectedTask.filename}
                      kind="audio"
                    />
                  ) : previewKind === "video" ? (
                    <MediaPreview
                      taskId={selectedTask.task_id}
                      filename={selectedTask.filename}
                      kind="video"
                    />
                  ) : previewKind === "pdf" && sourceUrl ? (
                    <iframe
                      src={sourceUrl}
                      title={selectedTask.filename}
                      className="h-full min-h-[600px] w-full border-0 bg-white"
                    />
                  ) : previewKind === "image" && sourceUrl ? (
                    <div className="flex h-full items-start justify-center overflow-auto bg-slate-100/70 p-4 dark:bg-black/20">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={sourceUrl} alt={selectedTask.filename} className="max-w-full rounded-lg bg-white shadow-sm" />
                    </div>
                  ) : previewKind === "docx" && sourceBlob ? (
                    <DocxPreview blob={sourceBlob} />
                  ) : previewKind === "pptx" && sourceBlob ? (
                    <PptxPreview blob={sourceBlob} />
                  ) : previewKind === "xlsx" && sourceBlob ? (
                    <XlsxPreview blob={sourceBlob} />
                  ) : previewKind === "text" && sourceText !== null ? (
                    <pre className="h-full overflow-auto whitespace-pre-wrap break-words p-5 font-mono text-sm leading-[1.8] text-slate-700 dark:text-stone-300">
                      {sourceText}
                    </pre>
                  ) : null
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 py-16 text-center text-sm text-slate-400 dark:text-stone-500">
                    <FileText className="h-8 w-8 opacity-40" aria-hidden />
                    该文档暂不支持在线预览，请下载原文件查看
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* 右栏：知识解读 / 问 AI */}
      {selectedTask && (
        <>
          {/* 拖拽条：向左拖动加宽概览，给知识内容更多空间 */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整概览宽度"
            aria-valuenow={panelWidth}
            aria-valuemin={PANEL_MIN_WIDTH}
            aria-valuemax={panelMaxWidth}
            tabIndex={0}
            title="向左拖动加宽概览"
            onPointerDown={handlePanelResizeStart}
            onPointerMove={handlePanelResizeMove}
            onPointerUp={handlePanelResizeEnd}
            onPointerCancel={handlePanelResizeEnd}
            onKeyDown={handlePanelResizeKey}
            className="group relative -mx-2.5 hidden w-2.5 shrink-0 cursor-col-resize touch-none focus-visible:outline-none xl:block"
          >
            <span
              aria-hidden
              className="absolute inset-y-2 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-brand-200/60 transition-all group-hover:w-1.5 group-hover:bg-brand-400/70 group-focus-visible:w-1.5 group-focus-visible:bg-brand-400/70 dark:bg-brand-500/20 dark:group-hover:bg-brand-500/50 dark:group-focus-visible:bg-brand-500/50"
            />
          </div>

          <aside
            className="glass-panel flex w-full shrink-0 flex-col overflow-hidden rounded-none xl:w-[var(--panel-width)]"
            style={{ "--panel-width": `${panelWidth}px` } as React.CSSProperties}
          >
            <div
              className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-brand-100/70 p-1.5 dark:border-white/10"
              role="tablist"
              aria-label="知识解读与文档问答"
            >
              {panelTabs.map((item) => {
                const active = panelTab === item.key;
                const disabled =
                  item.key === "chat" ? !chatReady : !knowledgeEnabled;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={disabled}
                    onClick={() => setPanelTab(item.key)}
                    title={
                      disabled
                        ? item.key === "chat"
                          ? chatUnavailableMessage || "文档尚未准备好，暂时无法提问"
                          : "导入成功后可查看"
                        : item.key === "chat"
                          ? "针对当前文档提问"
                          : `知识${item.label}`
                    }
                    className={cn(
                      "relative flex-1 whitespace-nowrap rounded-lg px-1.5 py-2 text-[13px] transition-colors",
                      panelTabTone[item.key],
                      active
                        ? "bg-brand-100/80 font-medium dark:bg-brand-500/20"
                        : "hover:bg-white/60 dark:hover:bg-white/10",
                      disabled &&
                        "cursor-not-allowed opacity-45 hover:bg-transparent dark:hover:bg-transparent",
                    )}
                  >
                    {item.key === "chat" && (
                      <MessageCircle className="mr-0.5 inline h-3 w-3" aria-hidden />
                    )}
                    {item.label}
                    {item.ready && (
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

            {panelTab === "chat" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div ref={chatScrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                  {chatMessages.length === 0 ? (
                    !chatReady ? (
                      <div className="rounded-lg border border-amber-200/70 bg-amber-50/60 p-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                        <p className="font-medium">暂时不能提问</p>
                        <p className="mt-1 text-xs leading-relaxed">
                          {chatUnavailableMessage || "文档尚未准备好，请稍后再试。"}
                        </p>
                      </div>
                    ) : chatHistoryLoading ? (
                      <p className="flex items-center gap-2 text-sm text-slate-400 dark:text-stone-500">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        正在加载历史会话…
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-sm text-slate-400 dark:text-stone-500">
                          基于当前文档提问
                        </p>
                        {suggestedQuestions.map((question) => (
                          <button
                            key={question}
                            type="button"
                            onClick={() => void sendChatMessage(question)}
                            className="w-full rounded-lg border border-brand-100/70 bg-white/50 px-3 py-2 text-left text-sm text-slate-600 transition-colors hover:border-brand-300 hover:bg-white/80 dark:border-white/10 dark:bg-white/5 dark:text-stone-300 dark:hover:border-brand-500/40"
                          >
                            {question}
                          </button>
                        ))}
                      </div>
                    )
                  ) : (
                    chatMessages.map((message, index) => (
                      <div
                        key={index}
                        className={cn(
                          "rounded-xl px-3 py-2 text-sm leading-relaxed",
                          message.role === "user"
                            ? "ml-6 bg-brand-600 text-white dark:bg-brand-500"
                            : "mr-2 bg-white/70 text-slate-700 dark:bg-white/10 dark:text-stone-200",
                        )}
                      >
                        {message.role === "assistant" ? (
                          <>
                            {!!message.plan?.length &&
                              !message.blocks?.some(
                                (block) => block.kind === "answer",
                              ) && <AgentPlanCard steps={message.plan} />}
                            {message.blocks?.length ? (
                              <AgentTimeline
                                blocks={message.blocks}
                                plan={message.plan}
                                sources={message.sources ?? []}
                                streaming={chatStreaming}
                                onOpenSource={openChatSource}
                              />
                            ) : (
                              <CitationMarkdown
                                content={
                                  message.content ||
                                  (chatStreaming
                                    ? chatStatus || "正在回答…"
                                    : "")
                                }
                                sources={message.sources ?? []}
                                actions={{ onOpenSource: openChatSource }}
                                className="text-sm leading-relaxed"
                              />
                            )}
                          </>
                        ) : (
                          <p className="whitespace-pre-wrap break-words">
                            {message.content}
                          </p>
                        )}
                        {!!message.sources?.length && (
                          <div className="mt-2 space-y-1 border-t border-brand-100/60 pt-2 dark:border-white/10">
                            {message.sources.map((source, sourceIndex) => (
                              <button
                                key={`${source.chunk_id}-${sourceIndex}`}
                                type="button"
                                onClick={() => openChatSource(sourceIndex + 1, source)}
                                className="line-clamp-2 block w-full text-left text-xs text-slate-400 transition-colors hover:text-brand-600 dark:text-stone-500 dark:hover:text-brand-300"
                                title={source.snippet}
                              >
                                <span className="mr-1 tabular-nums">
                                  [{sourceIndex + 1}]
                                </span>
                                {source.doc_name}
                                {source.section ? ` · ${source.section}` : ""}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
                {!chatReady && chatUnavailableMessage && (
                  <p className="shrink-0 px-3 pb-1 text-xs text-amber-600 dark:text-amber-300">
                    {chatUnavailableMessage}
                  </p>
                )}
                {chatStreaming &&
                  chatStatus &&
                  // 还没有任何内容时，阶段提示已经显示在回答气泡里，
                  // 这里不再重复一行。
                  !!(
                    chatMessages[chatMessages.length - 1]?.content ||
                    chatMessages[chatMessages.length - 1]?.blocks?.length
                  ) && (
                  <p className="shrink-0 px-3 pb-1 text-[11px] text-brand-600 dark:text-brand-300">
                    {chatStatus}
                  </p>
                )}
                {chatError && (
                  <p className="shrink-0 px-3 pb-1 text-xs text-rose-500">{chatError}</p>
                )}
                <div className="shrink-0 border-t border-brand-100/70 p-3 dark:border-white/10">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="shrink-0 text-[11px] text-slate-400 dark:text-stone-500">
                      模型
                    </span>
                    <Select
                      value={chatModelValue}
                      onValueChange={(value) =>
                        setChatModelId(value === "default" ? "" : value)
                      }
                      disabled={!chatReady || chatStreaming || chatModelsLoading}
                    >
                      <SelectTrigger className="h-7 w-auto min-w-[9rem] max-w-[16rem] rounded-lg border-brand-100/70 bg-white/50 px-2 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-stone-300">
                        <SelectValue
                          placeholder={
                            chatModelsLoading ? "模型加载中…" : "默认模型"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">默认模型</SelectItem>
                        {chatModels.map((model) => (
                          <SelectItem key={model.id} value={String(model.id)}>
                            {model.name?.trim() || model.model_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={chatInputRef}
                      rows={1}
                      value={chatInput}
                      onChange={(event) => setChatInput(event.target.value)}
                      placeholder={
                        !chatReady
                          ? "文档尚未准备好，暂时无法提问"
                          : chatHistoryLoading
                            ? "正在加载历史会话…"
                            : "针对当前文档提问…"
                      }
                      disabled={chatStreaming || chatHistoryLoading || !chatReady}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          void sendChatMessage();
                        }
                      }}
                      className="max-h-[132px] min-h-[40px] w-full resize-none rounded-xl border border-brand-200/70 bg-white/70 px-3 py-2 text-sm leading-5 text-slate-800 outline-none ring-offset-background transition-colors placeholder:text-slate-400 focus-visible:border-brand-500 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-brand-500/25 disabled:cursor-not-allowed disabled:opacity-50 dark:border-brand-500/30 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500 dark:focus-visible:border-brand-400 dark:focus-visible:bg-white/10"
                    />
                    {chatStreaming ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={stopChat}
                        aria-label="停止生成"
                        title="停止生成"
                      >
                        <Square className="h-4 w-4" aria-hidden />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={!chatInput.trim() || chatHistoryLoading || !chatReady}
                        onClick={() => void sendChatMessage()}
                        aria-label="发送"
                      >
                        <Send className="h-4 w-4" aria-hidden />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ) : !knowledgeEnabled ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-sm text-slate-400 dark:text-stone-500">
                <p>导入成功并完成向量化后，可查看知识概览、总结、图解、导图并针对文档提问</p>
              </div>
            ) : (
              <KnowledgePanel
                kbId={kbId}
                task={selectedTask}
                canWrite={canWrite}
                tab={panelTab}
                onTabChange={(next) => setPanelTab(next)}
                showTabs={false}
                compact
                footer={
                  panelTab === "overview" && taskGraph ? (
                    <TaskGraphSummary kg={taskGraph} kgGlobal={taskGraphGlobal} />
                  ) : null
                }
                className="min-h-0 flex-1"
              />
            )}
          </aside>
        </>
      )}

      {(hasRunning || uploadToast) && (
        <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col gap-2.5">
          {/* 处理进度：上传成功后常驻到任务结束，可收起 / 关闭 */}
          {hasRunning && (
            <div className="pointer-events-auto">
              <ImportProgressFloat tasks={tasks} onOpenRecords={onOpenRecords} />
            </div>
          )}

          {/* 文件夹上传的传输提示：与进度浮层同列，避免互相遮挡 */}
          {uploadToast && (
            <div className="pointer-events-auto w-full rounded-xl border border-brand-100/80 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#1b2735]">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0">
                  {uploadToast.status === "uploading" ? (
                    <Loader2 className="h-[18px] w-[18px] animate-spin text-brand-500" aria-hidden />
                  ) : uploadToast.status === "success" ? (
                    <CheckCircle2 className="h-[18px] w-[18px] text-emerald-500" aria-hidden />
                  ) : (
                    <AlertCircle className="h-[18px] w-[18px] text-rose-500" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-700 dark:text-stone-200">
                    {uploadToast.status === "uploading"
                      ? `正在上传 ${uploadToast.percent}%`
                      : uploadToast.status === "success"
                        ? "上传成功"
                        : "上传失败"}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-400 dark:text-stone-500">
                    {uploadToast.name}
                    {uploadToast.message ? ` · ${uploadToast.message}` : ""}
                  </p>
                  {uploadToast.status === "uploading" && (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-100 dark:bg-brand-500/15">
                      <div
                        className="h-full rounded-full bg-brand-500 transition-[width] duration-200"
                        style={{ width: `${uploadToast.percent}%` }}
                      />
                    </div>
                  )}
                  {uploadToast.status === "success" && uploadToast.taskId && (
                    <button
                      type="button"
                      className="mt-1.5 text-xs text-brand-600 underline underline-offset-2 dark:text-brand-300"
                      onClick={() => {
                        setSelectedId(uploadToast.taskId ?? null);
                        setUploadToast(null);
                      }}
                    >
                      查看
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                  onClick={() => setUploadToast(null)}
                  aria-label="关闭上传提示"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <Dialog
        open={topicRename !== null}
        onOpenChange={(open) => {
          if (!open) {
            setTopicRename(null);
            setTopicActionError(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>重命名专题</DialogTitle>
          </DialogHeader>
          <Input
            value={topicRename?.name ?? ""}
            onChange={(event) =>
              setTopicRename((current) =>
                current ? { ...current, name: event.target.value } : current,
              )
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") void submitTopicRename();
            }}
            autoFocus
          />
          {topicActionError && (
            <p className="text-xs text-rose-500">{topicActionError}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTopicRename(null)}
              disabled={topicBusy}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void submitTopicRename()}
              disabled={topicBusy}
            >
              {topicBusy ? "保存中…" : "保存"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={mergeOpen}
        onOpenChange={(open) => {
          setMergeOpen(open);
          if (!open) {
            setMergeTopicIds([]);
            setTopicActionError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>合并专题</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-400 dark:text-stone-500">
            选择两个或更多专题，文档会归入成员最多的专题。
          </p>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {topics.map((topic) => {
              const checked = mergeTopicIds.includes(topic.id);
              return (
                <label
                  key={topic.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                    checked
                      ? "border-brand-200 bg-brand-50/70 text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-200"
                      : "border-brand-100/70 text-slate-600 dark:border-white/10 dark:text-stone-300",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) =>
                      setMergeTopicIds((current) =>
                        event.target.checked
                          ? [...current, topic.id]
                          : current.filter((id) => id !== topic.id),
                      )
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">{topic.name}</span>
                  <span className="text-[10px] text-slate-400">
                    {topic.doc_count}
                  </span>
                </label>
              );
            })}
          </div>
          {topicActionError && (
            <p className="text-xs text-rose-500">{topicActionError}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMergeOpen(false)}
              disabled={topicBusy}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void submitTopicMerge()}
              disabled={topicBusy || mergeTopicIds.length < 2}
            >
              {topicBusy ? "合并中…" : `合并 ${mergeTopicIds.length || ""}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={movingTopicTask !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMovingTopicTask(null);
            setMoveTopicTarget("");
            setTopicActionError(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>移动到专题</DialogTitle>
          </DialogHeader>
          <p className="truncate text-xs text-slate-400 dark:text-stone-500">
            {movingTopicTask?.filename}
          </p>
          <select
            value={moveTopicTarget}
            onChange={(event) => setMoveTopicTarget(event.target.value)}
            className="h-10 w-full rounded-lg border border-brand-200/70 bg-white/80 px-3 text-sm text-slate-700 outline-none dark:border-white/10 dark:bg-[#1b2735] dark:text-stone-200"
          >
            <option value="">未归类</option>
            {topics.map((topic) => (
              <option key={topic.id} value={String(topic.id)}>
                {topic.name}
              </option>
            ))}
          </select>
          {topicActionError && (
            <p className="text-xs text-rose-500">{topicActionError}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMovingTopicTask(null)}
              disabled={topicBusy}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void submitTopicMove()}
              disabled={topicBusy}
            >
              {topicBusy ? "移动中…" : "移动"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={rebuildOpen}
        onOpenChange={(open) => {
          setRebuildOpen(open);
          if (!open) setTopicActionError(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>重新整理专题</DialogTitle>
          </DialogHeader>
          <p className="text-sm leading-relaxed text-slate-500 dark:text-stone-400">
            会重新根据文档内容归纳专题，保留人工改名和移动结果。
          </p>
          {topicActionError && (
            <p className="text-xs text-rose-500">{topicActionError}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRebuildOpen(false)}
              disabled={topicBusy}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void submitTopicRebuild()}
              disabled={topicBusy}
            >
              {topicBusy ? "提交中…" : "开始整理"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <TaskGraphPreviewDialog
        kbId={kbId}
        task={graphOpen ? selectedTask : null}
        onOpenChange={setGraphOpen}
      />
      <FolderDeleteDialog
        kbId={kbId}
        folder={deletingFolder}
        open={deletingFolder !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingFolder(null);
        }}
        onDeleted={(folderId) => {
          setFolders((current) => current.filter((item) => item.id !== folderId));
          setDeletingFolder(null);
        }}
      />

      <TaskDeleteDialog
        kbId={kbId}
        task={deletingTask}
        open={deletingTask !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingTask(null);
        }}
        onDeleted={(taskId) => {
          setTasks((current) => current.filter((item) => item.task_id !== taskId));
          // 删除的恰好是当前选中的文档，清空选中，右侧面板回到空态
          setSelectedId((current) => (current === taskId ? null : current));
          setDeletingTask(null);
          // 触发一次目录重新拉取，保证与服务端一致
          setListTick((tick) => tick + 1);
          setTopicsRefreshTick((tick) => tick + 1);
        }}
      />

      {/* 问 AI 的引用溯源：文本类看切片原文，音视频走播放器 */}
      {chatSource && (
        <aside className="fixed inset-y-0 right-0 z-50 flex w-[380px] max-w-[90vw] flex-col border-l border-brand-100 bg-white/95 shadow-2xl backdrop-blur dark:border-brand-500/30 dark:bg-[#131c28]/95">
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-brand-100/80 px-4 py-3 dark:border-brand-500/30">
            <div className="min-w-0">
              <p
                className="truncate text-sm font-semibold text-brand-800 dark:text-brand-200"
                title={chatSource.source.doc_name}
              >
                {chatSource.source.doc_name}
              </p>
              <p className="mt-0.5 text-xs text-slate-400 dark:text-stone-500">
                引用 [{chatSource.index}] · 相似度{" "}
                {(chatSource.source.score * 100).toFixed(0)}%
                {chatSource.source.section
                  ? ` · ${chatSource.source.section}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={closeChatSource}
              aria-label="关闭溯源侧栏"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white/60 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-stone-300"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {!chatFullChunk && chatSourceTruncated && (
              <div className="mb-3 rounded-lg border border-amber-200/70 bg-amber-50/60 p-2.5 text-[11px] leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <p>
                  {chatSource.source.table_rows != null
                    ? `表格共 ${chatSource.source.table_rows} 行，当前仅展示预览。`
                    : chatSource.source.total_chars != null
                      ? `内容共 ${chatSource.source.total_chars} 字，当前仅展示预览。`
                      : "内容较长，当前仅展示预览。"}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadFullChatChunk()}
                    disabled={
                      chatChunkLoading ||
                      (chatSource.source.chunk_index ??
                        chatSource.source.paragraph_index) == null
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-white/80 px-2 py-0.5 font-medium text-brand-700 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white/10 dark:text-brand-200"
                  >
                    {chatChunkLoading && (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                    )}
                    {chatChunkLoading ? "加载中…" : "查看完整切片"}
                  </button>
                  {chatChunkError && (
                    <span className="text-rose-600 dark:text-rose-300">
                      {chatChunkError}
                    </span>
                  )}
                </div>
              </div>
            )}

            {chatFullChunk && (
              <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-emerald-600 dark:text-emerald-300">
                <span>完整切片 · {chatFullChunk.content.length} 字</span>
                {!chatFullChunk.enabled && (
                  <span className="text-amber-600 dark:text-amber-300">
                    该切片当前已停用，仅作为历史引用展示
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setChatFullChunk(null)}
                  className="ml-auto text-slate-400 underline underline-offset-2 transition-colors hover:text-slate-600 dark:text-stone-500 dark:hover:text-stone-300"
                >
                  返回预览
                </button>
              </div>
            )}

            <div className="min-w-0 overflow-x-auto">
              <CitationMarkdown
                content={chatFullChunk?.content ?? chatSource.source.snippet}
                sources={[]}
                actions={{ onOpenSource: () => {} }}
                className="text-sm leading-relaxed text-slate-600 dark:text-stone-300"
              />
            </div>
          </div>
        </aside>
      )}

      <MediaPlayerDialog
        source={chatMediaSource}
        onOpenChange={(open) => {
          if (!open) setChatMediaSource(null);
        }}
      />
    </div>
  );
}

/** 删除文件夹确认框：与分类删除同一套弹窗样式，删除失败（非空）在框内提示 */
function FolderDeleteDialog({
  kbId,
  folder,
  open,
  onOpenChange,
  onDeleted,
}: {
  kbId: number;
  folder: KnowledgeFolder | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (folderId: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) setError(null);
  }, [open, folder?.id]);

  async function handleConfirm() {
    if (!folder) return;
    setError(null);
    setPending(true);
    try {
      await deleteKnowledgeFolder(kbId, folder.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除失败，请重试");
      setPending(false);
      return;
    }
    setPending(false);
    onDeleted(folder.id);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除文件夹</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={() => void handleConfirm()}
            >
              {pending ? "删除中…" : "删除"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 删除文件确认框：删除文档（导入任务）及其原文件与解析产物，不可恢复 */
function TaskDeleteDialog({
  kbId,
  task,
  open,
  onOpenChange,
  onDeleted,
}: {
  kbId: number;
  task: ImportTask | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (taskId: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) setError(null);
  }, [open, task?.task_id]);

  async function handleConfirm() {
    if (!task) return;
    setError(null);
    setPending(true);
    try {
      await deleteImportTask(kbId, task.task_id);
    } catch (err) {
      // 正在解析的任务后端会返回 409，直接展示它的提示
      setError(err instanceof ApiError ? err.message : "删除失败，请重试");
      setPending(false);
      return;
    }
    setPending(false);
    onDeleted(task.task_id);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除文件</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-sm text-slate-500 dark:text-stone-400">
            将删除「{task?.filename ?? ""}」以及上传的原文件和解析产物。此操作无法恢复。
          </p>
          {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={() => void handleConfirm()}
            >
              {pending ? "删除中…" : "删除"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
