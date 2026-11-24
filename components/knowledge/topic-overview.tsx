"use client";

import { ArrowRight, FileText, Loader2, MoveRight, Pencil, Sparkles } from "lucide-react";

import type { ImportTask, KnowledgeTopic, KnowledgeTopicJob } from "@/types/knowledge";

function relativeTime(iso?: string | null): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor((Date.now() - then) / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  const d = new Date(then);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

function documentTone(filename: string): { label: string; className: string } {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf")) return { label: "P", className: "bg-rose-50 text-rose-600" };
  if (lower.endsWith(".pptx") || lower.endsWith(".ppt"))
    return { label: "S", className: "bg-amber-50 text-amber-700" };
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".csv"))
    return { label: "X", className: "bg-emerald-50 text-emerald-700" };
  if (lower.endsWith(".md") || lower.endsWith(".txt"))
    return { label: "T", className: "bg-slate-100 text-slate-600" };
  return { label: "W", className: "bg-brand-50 text-brand-700" };
}

export function TopicOverview({
  topic,
  documents,
  total,
  loading,
  canWrite,
  job,
  folderNames,
  onOpenTask,
  onMoveTask,
  onRename,
  onMerge,
  onRebuild,
}: {
  topic: KnowledgeTopic | null;
  documents: ImportTask[];
  total: number;
  loading: boolean;
  canWrite: boolean;
  job?: KnowledgeTopicJob | null;
  folderNames: Map<number, string>;
  onOpenTask: (task: ImportTask) => void;
  onMoveTask: (task: ImportTask) => void;
  onRename: () => void;
  onMerge: () => void;
  onRebuild: () => void;
}) {
  const isUncategorized = topic === null;
  const title = isUncategorized ? "未归类" : topic.name;
  const running = job && (job.status === "queued" || job.status === "running");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-brand-100/70 px-4 py-4 dark:border-white/10">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {!isUncategorized && (
              <p className="text-[10px] uppercase tracking-[0.18em] text-slate-400 dark:text-stone-500">
                专题
              </p>
            )}
            <div
              className={
                isUncategorized
                  ? "flex flex-wrap items-center gap-2"
                  : "mt-1 flex flex-wrap items-center gap-2"
              }
            >
              <h2 className="truncate text-card-title font-semibold text-brand-900 dark:text-brand-100">
                {title}
              </h2>
              {!isUncategorized && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/70 bg-emerald-50/70 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <span className="h-1 w-1 rounded-full bg-emerald-500" aria-hidden />
                  自动归纳
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-slate-400 dark:text-stone-500">
              {total} 份文档
              {topic?.updated_at ? ` · ${relativeTime(topic.updated_at)}更新` : ""}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {canWrite && !isUncategorized && (
              <>
                <button
                  type="button"
                  onClick={onRename}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-100/80 bg-white/65 px-2.5 text-xs text-slate-600 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                >
                  <Pencil className="h-3 w-3" aria-hidden />
                  重命名
                </button>
                <button
                  type="button"
                  onClick={onMerge}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-100/80 bg-white/65 px-2.5 text-xs text-slate-600 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                >
                  <ArrowRight className="h-3 w-3" aria-hidden />
                  合并
                </button>
              </>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={onRebuild}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-medium text-white transition-colors hover:bg-brand-700 dark:bg-brand-500 dark:hover:bg-brand-400"
              >
                <Sparkles className="h-3 w-3" aria-hidden />
                重新整理
              </button>
            )}
          </div>
        </div>

        {!!topic?.keywords?.length && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {topic.keywords.slice(0, 6).map((keyword) => (
              <span
                key={keyword}
                className="rounded-md border border-brand-100/70 bg-white/55 px-2 py-0.5 text-[10.5px] text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400"
              >
                {keyword}
              </span>
            ))}
          </div>
        )}

        {running && (
          <div className="mt-3 flex items-center gap-2 text-[11px] text-brand-600 dark:text-brand-300">
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
            {job?.mode === "rebuild" ? "正在重新整理专题" : "正在归纳新文档"}
            <span className="tabular-nums text-slate-400">{job?.progress ?? 0}%</span>
          </div>
        )}
        {job?.status === "failed" && (
          <p className="mt-2 text-[11px] text-rose-500">
            整理失败：{job.error_message || "请稍后重试"}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="skeleton-block h-14 rounded-xl" />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-slate-400 dark:text-stone-500">
            <FileText className="h-8 w-8 opacity-40" aria-hidden />
            {isUncategorized ? "所有文档都已归入专题" : "这个专题暂时没有文档"}
          </div>
        ) : (
          <ul className="divide-y divide-brand-100/60 dark:divide-white/[0.07]">
            {documents.map((task) => {
              const tone = documentTone(task.filename);
              const folder =
                task.folder_id != null ? folderNames.get(task.folder_id) : null;
              return (
                <li key={task.task_id}>
                  <div className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-white/55 dark:hover:bg-white/[0.04]">
                    <button
                      type="button"
                      onClick={() => onOpenTask(task)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold ${tone.className}`}
                        aria-hidden
                      >
                        {tone.label}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-slate-700 dark:text-stone-200">
                          {task.filename}
                        </span>
                        <span className="mt-0.5 flex items-center gap-2 text-[10.5px] text-slate-400 dark:text-stone-500">
                          {folder && (
                            <span className="rounded bg-brand-50/80 px-1.5 py-0.5 text-brand-700/80 dark:bg-brand-500/10 dark:text-brand-300">
                              {folder}
                            </span>
                          )}
                          <span>{relativeTime(task.updated_at)}</span>
                        </span>
                      </span>
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => onMoveTask(task)}
                        className="flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] text-slate-400 opacity-0 transition-all hover:bg-white hover:text-brand-700 group-hover:opacity-100 dark:hover:bg-white/10 dark:hover:text-brand-300"
                        aria-label={`移动 ${task.filename}`}
                      >
                        <MoveRight className="h-3 w-3" aria-hidden />
                        移动
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
