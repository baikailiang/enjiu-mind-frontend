"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  FileText,
  Loader2,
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError, deleteImportTask, listImportTasks } from "@/lib/api";
import { formatFileSize } from "@/components/knowledge/add-data-wizard/utils";
import { cn } from "@/lib/utils";
import { isImportTaskRunning, type ImportTask, type ImportTaskStage } from "@/types/knowledge";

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
  success: "已完成",
  failed: "导入失败",
};

function StatusCell({ task }: { task: ImportTask }) {
  if (isImportTaskRunning(task.status)) {
    const progress = Math.max(0, Math.min(100, task.progress));
    const label = task.stage_message || STAGE_LABELS[task.current_stage] || "导入中";
    return (
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-1.5 text-sm text-brand-700 dark:text-brand-300">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
          <span className="truncate">{label}</span>
          <span className="shrink-0 tabular-nums text-xs text-brand-500 dark:text-brand-400">{progress}%</span>
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-brand-100 dark:bg-brand-500/15" aria-label={`进度 ${progress}%`}>
          <div className="h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      </div>
    );
  }
  if (task.status === "success") {
    return (
      <span className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-stone-200">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        已完成
      </span>
    );
  }
  return (
      <span className="flex items-center gap-1.5 text-sm text-rose-600 dark:text-rose-300">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
        导入失败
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
}: ImportTaskListProps) {
  const [items, setItems] = useState<ImportTask[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingTask, setDeletingTask] = useState<ImportTask | null>(null);
  const [detailTask, setDetailTask] = useState<ImportTask | null>(null);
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
            className={cn(GRID_COLS, "group/row px-3 py-2.5 transition-colors hover:bg-white/60 dark:hover:bg-white/10")}
          >
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-slate-400 dark:text-stone-500" />
              <div className="min-w-0">
                <p className="truncate text-sm text-slate-700 dark:text-stone-200" title={task.filename}>
                  {task.filename}
                </p>
                {task.status === "failed" && task.error_message && (
                  <p className="truncate text-xs text-rose-500 dark:text-rose-400" title={task.error_message}>
                    {task.error_message}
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

            {/* 操作列：后面加操作往这里追加按钮即可，列宽跟着 GRID_COLS 调。
                这一列有表头，所以按钮常显（只是压低对比度），不做 hover 才出现——
                否则没悬停的行下面会是一片空白。图标含义用 Tooltip 提示。 */}
            <div className="flex items-center justify-end gap-0.5">
              <TooltipProvider delayDuration={200}>
                {/* 结果详情只对已结束的任务开放：在途任务没有可展示的产物 */}
                {!isImportTaskRunning(task.status) && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => setDetailTask(task)}
                        aria-label={`查看 ${task.filename} 的结果详情`}
                        className="rounded-md p-1.5 text-slate-300 dark:text-stone-600 transition-colors hover:bg-brand-50 dark:hover:bg-brand-500/15 hover:text-brand-600 dark:hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 dark:focus-visible:ring-brand-400/40 group-hover/row:text-slate-400 dark:group-hover/row:text-stone-500"
                      >
                        <FileSearch className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top">查看结果详情</TooltipContent>
                  </Tooltip>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setDeletingTask(task)}
                      aria-label={`删除 ${task.filename}`}
                      className="rounded-md p-1.5 text-slate-300 dark:text-stone-600 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 group-hover/row:text-slate-400 dark:group-hover/row:text-stone-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">删除导入记录</TooltipContent>
                </Tooltip>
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
    </div>
  );
}



