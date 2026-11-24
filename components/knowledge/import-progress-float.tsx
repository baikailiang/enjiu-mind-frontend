"use client";

/**
 * 知识库详情页右下角的处理进度浮层。
 *
 * 上传成功后用户往往停在详情页，不一定去开「处理记录」。这里把正在排队的
 * 任务进度直接贴到页面上，处理完自动消失；「处理记录」入口仍然保留，
 * 需要看失败原因或历史任务时再打开。
 */
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, X } from "lucide-react";

import {
  STAGE_LABELS,
  useSmoothProgress,
} from "@/components/knowledge/import-task-list";
import { cn } from "@/lib/utils";
import { isImportTaskRunning, type ImportTask } from "@/types/knowledge";

interface ImportProgressFloatProps {
  tasks: ImportTask[];
  /** 打开「处理记录」弹窗；不传则不显示该入口 */
  onOpenRecords?: () => void;
}

function ProgressRow({ task }: { task: ImportTask }) {
  const smooth = useSmoothProgress(task);
  const percent = Math.round(smooth);
  const label =
    task.stage_message || STAGE_LABELS[task.current_stage] || "导入中";

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <p
          className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700 dark:text-stone-200"
          title={task.filename}
        >
          {task.filename}
        </p>
        <span className="shrink-0 tabular-nums text-xs font-medium text-brand-600 dark:text-brand-300">
          {percent}%
        </span>
      </div>
      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-stone-400">
        {label}
      </p>
      <div
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-brand-100 dark:bg-brand-500/15"
        aria-label={`${task.filename} 进度 ${percent}%`}
      >
        <div
          className="h-full rounded-full bg-brand-500 transition-[width] duration-1000 ease-linear dark:bg-brand-400"
          style={{ width: `${smooth}%` }}
        />
      </div>
    </div>
  );
}

export function ImportProgressFloat({
  tasks,
  onOpenRecords,
}: ImportProgressFloatProps) {
  const running = tasks.filter((task) => isImportTaskRunning(task.status));
  const runningKey = running.map((task) => task.task_id).sort().join("|");
  const [collapsed, setCollapsed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const prevIdsRef = useRef<string[]>([]);

  // 只有「出现新任务」才重新展开：用户手动关掉后，旧任务完成一个不该把它弹回来
  useEffect(() => {
    const ids = runningKey ? runningKey.split("|") : [];
    const prev = prevIdsRef.current;
    if (ids.some((id) => !prev.includes(id))) setDismissed(false);
    prevIdsRef.current = ids;
  }, [runningKey]);

  if (running.length === 0 || dismissed) return null;

  const shown = running.slice(0, 5);

  return (
    <section className="w-full overflow-hidden rounded-2xl border border-brand-100/80 bg-white/95 shadow-warm-lg backdrop-blur-xl dark:border-white/10 dark:bg-[#1b2735]/95">
      <header className="flex items-center gap-2.5 px-4 py-3.5">
        <Loader2
          className="h-[18px] w-[18px] shrink-0 animate-spin text-brand-500 dark:text-brand-400"
          aria-hidden
        />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-700 dark:text-stone-200">
          正在处理 {running.length} 个文件
        </p>
        {onOpenRecords && (
          <button
            type="button"
            onClick={onOpenRecords}
            className="shrink-0 rounded-md px-2 py-1 text-xs text-brand-600 transition-colors hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-white/10"
          >
            处理记录
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-stone-400 dark:hover:bg-white/10"
          aria-label={collapsed ? "展开处理进度" : "收起处理进度"}
        >
          {collapsed ? (
            <ChevronUp className="h-4 w-4" aria-hidden />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden />
          )}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-stone-400 dark:hover:bg-white/10"
          aria-label="关闭处理进度"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </header>

      {!collapsed && (
        <div
          className={cn(
            "space-y-3.5 border-t border-brand-100/70 px-4 py-4 dark:border-white/10",
            running.length > 3 && "max-h-72 overflow-y-auto",
          )}
        >
          {shown.map((task) => (
            <ProgressRow key={task.task_id} task={task} />
          ))}
          {running.length > shown.length && (
            <p className="text-xs text-slate-500 dark:text-stone-400">
              还有 {running.length - shown.length} 个任务在排队…
            </p>
          )}
        </div>
      )}
    </section>
  );
}
