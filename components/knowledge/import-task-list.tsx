"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  FileText,
  Loader2,
  Network,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ImportTaskDetailDialog } from "@/components/knowledge/import-task-detail";
import { KnowledgeDialog } from "@/components/knowledge/knowledge-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError, deleteImportTask, listImportTasks } from "@/lib/api";
import { formatFileSize } from "@/components/knowledge/add-data-wizard/utils";
import { cn } from "@/lib/utils";
import {
  isImportTaskRunning,
  type ImportTask,
  type ImportTaskStage,
  type KgResultSummary,
} from "@/types/knowledge";

const PAGE_SIZE = 10;
/** 存在未完成任务时的轮询间隔（毫秒） */
const POLL_INTERVAL = 3000;

/**
 * 表头和数据行共用同一份列定义，否则两边各写一套 col-span 迟早对不齐。
 *
 * 两条约束决定了下面这组比例和「全部左对齐」：
 *
 * 1. 四个内容列都按 fr 分配，不用固定 px。固定宽度吸不了多余空间，容器一宽，
 *    余量就全灌进「文件」列，后面几列挤在最右边。只有「操作」列固定宽——
 *    它装的是按钮，不该跟着容器变。
 * 2. 每一列都左对齐，包括「大小」。右对齐会把这一列的内容顶到自己的右边界，
 *    于是它离左边的「文件」最远、离右边的「状态」最近——「文件 … 大小状态」
 *    这种一边空一大片、一边挤成一团的观感就是这么来的。统一左对齐后，每列
 *    的留白方向一致，标签之间的间距才均匀。
 *
 * 窄屏只留「文件 / 状态 / 操作」三列，大小和提交时间整列隐藏——
 * 隐藏的单元格不占轨道，所以两个断点的轨道数量分别是 3 和 5。
 */
const GRID_COLS =
  "grid items-center gap-3 grid-cols-[minmax(0,1fr)_112px_96px] md:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,1.3fr)_96px]";

/** 只在 md 以上出现的列 */
const MD_ONLY = "hidden md:block";

interface ImportTaskListProps {
  kbId: number;
  /** 每次自增触发一次强制刷新（导入向导提交成功后使用） */
  refreshKey: number;
  /** 一条任务都没有时展示的内容 */
  emptyState: React.ReactNode;
  /** 删除成功后通知外层，让上方统计卡片跟着刷新 */
  onTasksChanged?: () => void;
  /**
   * 该库的内容写权限（后端的 can_write）。
   *
   * 决定两件事：**删除导入记录**按钮是否显示、知识解读弹窗里能否生成产物。
   * 用 can_write 而不是 can_manage：编辑者（editor）能上传就能清理，属于同一档
   * 内容写权限；viewer 只读，两者都不该看到。后端对这两个动作的判定与此一致。
   */
  canWrite: boolean;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 状态用「图标 + 文字」而不是填充胶囊：胶囊自带左内边距，文字会比表头「状态」
 * 往右偏一截，那正是之前看着别扭的地方。图标顶在单元格左边缘，和表头严格对齐。
 * 颜色也从不单独承载含义，始终配图标和文字。
 */
const STAGE_LABELS: Record<ImportTaskStage, string> = {
  queued: "排队中",
  parsing: "解析中",
  ocr: "识别图片文字",
  transcribing: "语音转写",
  extracting_frames: "抽取视频帧",
  understanding_images: "理解画面",
  chunking: "切分内容",
  embedding: "生成向量",
  indexing: "写入索引",
  summarizing: "生成知识概览",
  graph_building: "构建知识图谱",
  success: "已完成",
  failed: "导入失败",
};

/**
 * 知识图谱状态小标识：只在任务结束时跟在「已完成」旁边显示。
 * - built：图谱已构建（悬停可看节点/关系数）
 * - failed：图谱构建失败（悬停看原因）；导入本身仍是成功的，用中性色而非红色
 * - disabled：服务端关闭了图谱构建，只在悬停详情里说明，不占行内空间
 */
function KgTag({ kg }: { kg: KgResultSummary }) {
  if (kg.status === "built") {
    return (
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
        title={`知识图谱已构建：${kg.node_count ?? 0} 个实体、${kg.edge_count ?? 0} 条关系`}
      >
        <Network className="h-3 w-3" aria-hidden />
        图谱
      </span>
    );
  }
  if (kg.status === "failed") {
    return (
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
        title={kg.error ?? "知识图谱构建失败"}
      >
        <Network className="h-3 w-3" aria-hidden />
        图谱失败
      </span>
    );
  }
  return null;
}

/**
 * 服务端错误信息 -> 用户友好的原因摘要 + 建议动作。
 *
 * 后端 error_message 常带异常类名与堆栈细节（如
 * "MilvusException: <MilvusException: (code=2, message=Fail connecting...)"），
 * 直接展示对使用者是噪声。按特征归类成一句人话 + 该怎么办；
 * 特征都匹配不上时做「首行 + 去异常类名」的保守清洗，不编造原因。
 */
const FAILURE_PATTERNS: {test: RegExp; title: string; hint: string}[] = [
  {
    test: /milvus|向量库|Fail connecting to server/i,
    title: "向量数据库连接失败",
    hint: "正文解析与切分已完成；请联系管理员检查 Milvus 服务后重试导入。",
  },
  {
    test: /embedding|向量化服务|EMBEDDING_/i,
    title: "向量化服务不可用",
    hint: "请联系管理员检查向量模型服务状态，或稍后重新导入。",
  },
  {
    test: /模型中心|大语言模型|没有可用的大模型/i,
    title: "AI 模型未配置",
    hint: "请到「模型中心 → 深度思考」登记并启用一个模型后重试。",
  },
  {
    test: /解析超时|SoftTimeLimit/i,
    title: "文件解析超时",
    hint: "文件较大或内容复杂，请尝试拆分后分批导入。",
  },
  {
    test: /问答对|qa pairs|无法识别问答/i,
    title: "问答对文档格式有误",
    hint: "请检查问答对模板格式后重新导入。",
  },
  {
    test: /Password authentication|password|认证失败/i,
    title: "存储服务认证失败",
    hint: "请联系管理员检查存储服务配置。",
  },
  {
    test: /No such file|文件不存在|原始文件不存在/i,
    title: "原文件已丢失",
    hint: "请删除本条记录后重新上传。",
  },
  {
    test: /GPU|out of memory|CUDA/i,
    title: "解析资源不足",
    hint: "服务器资源紧张，请稍后重试或拆小文件。",
  },
  {
    // 本地模型缓存缺失且无法联网下载（docling 布局/公式模型走 HuggingFace Hub）
    test: /LocalEntryNotFoundError|cannot find the requested files|local cache/i,
    title: "解析模型未就绪",
    hint: "服务器本地缺少解析模型且无法联网下载；请检查服务器网络后重试，或联系管理员预下载模型。",
  },
  {
    test: /huggingface|hf_endpoint|couldn't connect|connection error.*hub/i,
    title: "模型下载网络异常",
    hint: "服务器无法访问模型仓库；请检查网络或联系管理员配置镜像。",
  },
  {
    // 裸 TypeError（如内部参数不匹配）：系统程序错误，非用户可操作
    test: /\bTypeError\b/,
    title: "系统内部处理异常",
    hint: "导入过程中程序出现内部错误；请重新导入一次，若仍失败请联系管理员并提供文件名。",
  },
];

/** 保守清洗：去掉异常类名前缀、压缩空白、截首行 */
function sanitizeRawError(message: string): string {
  const firstLine = (message || "").split("\n")[0].trim();
  return (
    firstLine
      .replace(/^[\w.]+(?:Error|Exception)[::]\s*/g, "")
      .replace(/^<[^>]+>[:]?\s*/, "")
      .slice(0, 120) || "未知错误"
  );
}

function classifyFailure(message: string): {title: string; hint: string} {
  for (const pattern of FAILURE_PATTERNS) {
    if (pattern.test.test(message)) {
      return {title: pattern.title, hint: pattern.hint};
    }
  }
  return {title: "导入失败", hint: sanitizeRawError(message)};
}

/**
 * 运行中任务的平滑进度显示。
 *
 * 后端只在阶段边界上报（10→15→35→…跳变），两次上报之间前端做本地插值，
 * 让数字与进度条连续增长：
 * - 落后服务端目标时快速追赶（每秒走完差距的一半，约 2 秒收敛）；
 * - 追平后向「目标 +18、封顶 95」的软上限缓慢爬行（每秒约 3% 差距），
 *   服务端长时间不更新就停在软上限等待——绝不虚报到 100；
 * - 服务端目标回退（任务重试）时立即贴回真实值。
 */
function useSmoothProgress(task: ImportTask): number {
  const target = Math.max(0, Math.min(100, task.progress));
  const [displayed, setDisplayed] = useState(target);

  useEffect(() => {
    // 目标变化：后跳（重试）立即回贴；前跳交给定时器渐进追赶
    setDisplayed((prev) => (target < prev ? target : prev));
  }, [target]);

  useEffect(() => {
    if (!isImportTaskRunning(task.status)) return;
    const timer = setInterval(() => {
      setDisplayed((prev) => {
        if (prev < target) {
          const next = prev + (target - prev) * 0.5;
          return next >= target ? target : next;
        }
        const ceiling = Math.min(target + 18, 95);
        if (prev >= ceiling) return prev;
        const next = prev + Math.max(0.15, (ceiling - prev) * 0.03);
        return Math.min(next, ceiling);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [target, task.status]);

  // 已结束的任务直接显示真实值
  return isImportTaskRunning(task.status) ? displayed : target;
}

function StatusCell({ task }: { task: ImportTask }) {
  const smoothProgress = useSmoothProgress(task);
  if (isImportTaskRunning(task.status)) {
    const progress = Math.round(smoothProgress);
    const label = task.stage_message || STAGE_LABELS[task.current_stage] || "导入中";
    return (
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-1.5 text-sm text-brand-700 dark:text-brand-300">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
          <span className="truncate">{label}</span>
          <span className="shrink-0 tabular-nums text-xs text-brand-500 dark:text-brand-400">{progress}%</span>
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-brand-100 dark:bg-brand-500/15" aria-label={`进度 ${progress}%`}>
          <div
            className="h-full rounded-full bg-brand-500 transition-[width] duration-1000 ease-linear"
            style={{ width: `${smoothProgress}%` }}
          />
        </div>
      </div>
    );
  }
  if (task.status === "success") {
    const kg = task.result?.kg;
    // 解析成功 ≠ 内容进了向量库：没进的时候要标出来，别让用户以为「完全成功」
    // （旧任务的 result 里没有 indexed 字段，只有明确为 false 才提示）
    if (task.result?.indexed === false) {
      return (
        <span
          className="flex items-center gap-1.5 text-sm text-amber-700 dark:text-amber-300"
          title={task.result.warning ?? "未向量化：正文没有写进向量库，检索时不会命中"}
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden />
          已完成 · 未向量化
          {kg && <KgTag kg={kg} />}
        </span>
      );
    }
    return (
      <span className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-stone-200">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        已完成
        {kg && <KgTag kg={kg} />}
      </span>
    );
  }
  // 失败：展示归类后的人话原因与建议动作；原始技术错误收进详情弹窗
  const reason = classifyFailure(task.error_message || "");
  return (
    <span
      className="flex min-w-0 items-center gap-1.5 text-sm text-rose-600 dark:text-rose-300"
      title={reason.hint}
    >
      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">{reason.title}</span>
    </span>
  );
}

/* ── 删除确认 ─────────────────────────────────────────────────────────────── */

function DeleteTaskDialog({
  kbId,
  task,
  onOpenChange,
  onDeleted,
}: {
  kbId: number;
  task: ImportTask | null;
  onOpenChange: (v: boolean) => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (task) setError(null);
  }, [task]);

  function handleConfirm() {
    if (!task) return;
    setError(null);
    startTransition(async () => {
      try {
        await deleteImportTask(kbId, task.task_id);
      } catch (err) {
        // 正在解析的任务后端会返回 409，直接展示它的提示
        setError(err instanceof ApiError ? err.message : "删除失败，请重试");
        return;
      }
      onDeleted();
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={task !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除导入记录</DialogTitle>
          <DialogDescription>
            将删除「{task?.filename ?? ""}」的导入记录，以及上传的原文件和解析产物。此操作无法恢复。
          </DialogDescription>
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
              onClick={handleConfirm}
            >
              {pending ? "删除中…" : "删除"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ImportTaskList({
  kbId,
  refreshKey,
  emptyState,
  onTasksChanged,
  canWrite,
}: ImportTaskListProps) {
  const [items, setItems] = useState<ImportTask[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingTask, setDeletingTask] = useState<ImportTask | null>(null);
  const [detailTask, setDetailTask] = useState<ImportTask | null>(null);
  /** 知识解读弹窗（独立于结果详情）：概览 + 按需生成的知识总结/图解/导图 */
  const [summaryTask, setSummaryTask] = useState<ImportTask | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // 新提交的任务在第一页，回到首页再刷新
  useEffect(() => {
    if (refreshKey > 0) setPage(1);
  }, [refreshKey]);

  // silent=true 用于轮询，避免列表反复闪烁成骨架屏
  const load = useCallback(
    async (silent: boolean) => {
      if (!silent) setLoading(true);
      try {
        const res = await listImportTasks(kbId, { page, page_size: PAGE_SIZE });
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "加载导入任务失败");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [kbId, page]
  );

  useEffect(() => {
    void load(false);
  }, [load, refreshKey, reloadKey]);

  // 还有未完成的任务时才轮询，全部结束后自动停止
  const hasRunning = items.some((t) => isImportTaskRunning(t.status));
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => void load(true), POLL_INTERVAL);
    return () => clearInterval(timer);
  }, [hasRunning, load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // 删除/翻页后当前页可能越界，回退到最后一页
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function handleDeleted() {
    setReloadKey((k) => k + 1);
    onTasksChanged?.();
  }

  if (loading && items.length === 0) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="skeleton-block h-12 rounded-xl" />
        ))}
      </div>
    );
  }

  if (error && items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
        <AlertCircle className="h-8 w-8 text-rose-400" />
        <p className="text-sm text-slate-600 dark:text-stone-300">{error}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void load(false)}>
          重新加载
        </Button>
      </div>
    );
  }

  if (total === 0) {
    return <>{emptyState}</>;
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-brand-800 dark:text-brand-200">导入任务</h3>
        <span className="text-xs text-slate-400 dark:text-stone-500">共 {total} 条</span>
      </div>

      {/* 表头：每一列的对齐方式必须和下面的数据单元格逐一对应 */}
      <div
        className={cn(
          GRID_COLS,
          "border-b border-brand-100/80 dark:border-brand-500/30 px-3 pb-2.5 text-xs font-medium text-slate-400 dark:text-stone-500"
        )}
      >
        <span>文件</span>
        <span className={MD_ONLY}>大小</span>
        <span>状态</span>
        <span className={MD_ONLY}>提交时间</span>
        <span className="text-right">操作</span>
      </div>

      <ul className="divide-y divide-brand-100/70 dark:divide-brand-500/30">
        {items.map((task) => (
          <li
            key={task.task_id}
            className={cn(GRID_COLS, "group/row cursor-pointer px-3 py-2.5 transition-colors hover:bg-white/60 dark:hover:bg-white/10")}
            onClick={() => {
              // 点击条目即看详情（知识概览 / 产物清单）；操作列按钮
              // 的 onClick 已 stopPropagation，不会冒泡到这里重复触发
              if (!isImportTaskRunning(task.status)) setDetailTask(task);
            }}
            role="button"
            tabIndex={0}
            aria-label={`查看 ${task.filename} 的详情`}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                if (!isImportTaskRunning(task.status)) setDetailTask(task);
              }
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-slate-400 dark:text-stone-500" />
              <div className="min-w-0">
                <p className="truncate text-sm text-slate-700 dark:text-stone-200" title={task.filename}>
                  {task.filename}
                </p>
                {task.status === "failed" && task.error_message && (
                  <p
                    className="truncate text-xs text-slate-400 dark:text-stone-500"
                    title={classifyFailure(task.error_message).hint}
                  >
                    {classifyFailure(task.error_message).hint}
                  </p>
                )}
              </div>
            </div>

            {/* 等宽数字：左对齐时数字起点一致，列宽也不会随内容跳动。
                不右对齐的原因见 GRID_COLS 上方的注释。 */}
            <span className={cn(MD_ONLY, "text-sm tabular-nums text-slate-500 dark:text-stone-400")}>
              {formatFileSize(task.file_size)}
            </span>

            <StatusCell task={task} />

            <span className={cn(MD_ONLY, "text-sm tabular-nums text-slate-500 dark:text-stone-400")}>
              {formatDateTime(task.created_at)}
            </span>

            {/* 操作列：统一 28px 图标按钮组（icon-only 杜绝窄列折行）。
                三个动作同一几何语言、各自带语义色软底——知识解读 amber /
                详情 brand / 删除 red，视觉分量一致；按压有缩放反馈，
                按钮语义由 aria-label + Tooltip 承载。 */}
            <div className="flex items-center justify-end gap-1">
              <TooltipProvider delayDuration={200}>
                {/* 只要导入成功就给入口：知识总结 / 图解 / 导图是按需生成的，
                    不依赖概览是否生成成功，所以这里不再要求 task.summary */}
                {task.status === "success" && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSummaryTask(task);
                        }}
                        aria-label={`查看 ${task.filename} 的知识解读`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100/90 text-amber-700 transition-all duration-150 hover:bg-amber-200 hover:shadow-sm active:scale-[0.92] dark:bg-amber-500/20 dark:text-amber-300 dark:hover:bg-amber-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                      >
                        <BookMarked className="h-4 w-4" aria-hidden />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top">知识解读</TooltipContent>
                  </Tooltip>
                )}
                {!isImportTaskRunning(task.status) && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDetailTask(task);
                        }}
                        aria-label={`查看 ${task.filename} 的解析结果`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 transition-all duration-150 hover:bg-brand-100 active:scale-[0.92] dark:bg-brand-500/15 dark:text-brand-300 dark:hover:bg-brand-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                      >
                        <FileSearch className="h-4 w-4" aria-hidden />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top">解析结果</TooltipContent>
                  </Tooltip>
                )}
                {/* 删除导入记录：内容写动作，只读成员不显示（后端同样判定，
                    否则点了才 403） */}
                {canWrite && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDeletingTask(task);
                        }}
                        aria-label={`删除 ${task.filename}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 text-red-500 transition-all duration-150 hover:bg-red-100 active:scale-[0.92] dark:bg-red-500/15 dark:text-red-300 dark:hover:bg-red-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top">删除导入记录</TooltipContent>
                  </Tooltip>
                )}
              </TooltipProvider>
            </div>
          </li>
        ))}
      </ul>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-brand-100/80 dark:border-brand-500/30 pt-4">
          <span className="mr-1 text-xs text-slate-400 dark:text-stone-500">
            第 {page} / {totalPages} 页
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            aria-label="上一页"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            aria-label="下一页"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      <DeleteTaskDialog
        kbId={kbId}
        task={deletingTask}
        onOpenChange={(v) => {
          if (!v) setDeletingTask(null);
        }}
        onDeleted={handleDeleted}
      />

      <ImportTaskDetailDialog
        kbId={kbId}
        task={detailTask}
        onOpenChange={(v) => {
          if (!v) setDetailTask(null);
        }}
      />

      <KnowledgeDialog
        kbId={kbId}
        task={summaryTask}
        canWrite={canWrite}
        onOpenChange={(v) => {
          if (!v) setSummaryTask(null);
        }}
      />
    </div>
  );
}



