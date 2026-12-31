"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  FileText,
  Folder,
  FolderPlus,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { ImportProgressFloat } from "@/components/knowledge/import-progress-float";
import {
  ApiError,
  createKnowledgeFolder,
  deleteImportTask,
  deleteKnowledgeFolder,
  fetchImportTaskMarkdown,
  fetchImportTaskSource,
  listImportTasks,
  listKnowledgeFolders,
  moveImportTask,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  ImportTask,
  ImportTaskResultDetail,
  KnowledgeFolder,
} from "@/types/knowledge";

const STAGE_TEXT: Record<string, string> = {
  queued: "排队中",
  parsing: "解析中",
  ocr: "识别图片文字",
  transcribing: "语音转写",
  extracting_frames: "抽取视频帧",
  understanding_images: "理解画面",
  success: "已完成",
  failed: "导入失败",
};

function isRunning(task: ImportTask) {
  return task.status === "pending" || task.status === "processing";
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
  /** 导入/刷新后自增，驱动目录树刷新 */
  refreshKey: number;
  /** 打开高级导入 */
  onImport: (mode?: "file" | "qa" | "url") => void;
  /** 打开「处理记录」弹窗 */
  onOpenRecords?: () => void;
  /** 左栏顶部：知识库名称、返回与工具入口 */
  sidebarHeader?: React.ReactNode;
}) {
  const [tasks, setTasks] = useState<ImportTask[]>([]);
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [folderFilter, setFolderFilter] = useState<number | "all" | "root">("all");
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [deletingTask, setDeletingTask] = useState<ImportTask | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<KnowledgeFolder | null>(null);
  const [busy, setBusy] = useState(false);
  const markdownBlobUrl = useRef<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextTasks, nextFolders] = await Promise.all([
        listImportTasks(kbId, { page_size: 200 }),
        listKnowledgeFolders(kbId),
      ]);
      setTasks(nextTasks.items);
      setFolders(nextFolders);
      setError(null);
      setSelectedId((current) => {
        if (current && nextTasks.items.some((item) => item.task_id === current)) return current;
        return nextTasks.items[0]?.task_id ?? null;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载知识库内容失败");
    } finally {
      setLoading(false);
    }
  }, [kbId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // 有导入任务在跑时轮询列表，完成后自动刷新
  const hasRunning = tasks.some(isRunning);
  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [hasRunning, load]);

  useEffect(() => {
    if (markdownBlobUrl.current) {
      URL.revokeObjectURL(markdownBlobUrl.current);
      markdownBlobUrl.current = null;
    }
    setMarkdown("");
    setPreviewError(null);
    const task = tasks.find((item) => item.task_id === selectedId);
    if (!task || task.status !== "success") return;
    let alive = true;
    setPreviewLoading(true);
    void fetchImportTaskMarkdown(kbId, task.task_id)
      .then((blob) => blob.text())
      .then((text) => {
        if (alive) setMarkdown(text);
      })
      .catch((err) => {
        if (alive) setPreviewError(err instanceof ApiError ? err.message : "读取解析内容失败");
      })
      .finally(() => {
        if (alive) setPreviewLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, selectedId, tasks]);

  const visibleTasks = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    return tasks.filter((task) => {
      if (folderFilter === "root" && task.folder_id != null) return false;
      if (typeof folderFilter === "number" && task.folder_id !== folderFilter) return false;
      if (key && !task.filename.toLowerCase().includes(key) && !task.task_id.toLowerCase().includes(key)) return false;
      return true;
    });
  }, [tasks, keyword, folderFilter]);

  const selectedTask = tasks.find((item) => item.task_id === selectedId) ?? null;

  async function createFolder() {
    const name = newFolderName.trim();
    if (!name || folderBusy) return;
    setFolderBusy(true);
    setFolderError(null);
    try {
      await createKnowledgeFolder(kbId, { name, parent_id: null });
      setNewFolderName("");
      await load();
    } catch (err) {
      setFolderError(err instanceof ApiError ? err.message : "新建文件夹失败");
    } finally {
      setFolderBusy(false);
    }
  }

  async function removeTask() {
    if (!deletingTask) return;
    setBusy(true);
    try {
      await deleteImportTask(kbId, deletingTask.task_id);
      setDeletingTask(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除资料失败");
    } finally {
      setBusy(false);
    }
  }

  async function removeFolder() {
    if (!deletingFolder) return;
    setBusy(true);
    try {
      await deleteKnowledgeFolder(kbId, deletingFolder.id);
      if (folderFilter === deletingFolder.id) setFolderFilter("all");
      setDeletingFolder(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除文件夹失败");
    } finally {
      setBusy(false);
    }
  }

  async function moveTask(taskId: string, folderId: number | null) {
    try {
      await moveImportTask(kbId, taskId, folderId);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "移动资料失败");
    }
  }

  async function downloadSource() {
    if (!selectedTask || downloading) return;
    setDownloading(true);
    try {
      const blob = await fetchImportTaskSource(kbId, selectedTask.task_id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = selectedTask.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPreviewError(err instanceof ApiError ? err.message : "下载原文件失败");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 xl:flex-row">
      <aside className="glass-panel flex w-full shrink-0 flex-col overflow-hidden rounded-none xl:w-[360px]">
        {sidebarHeader && (
          <div className="shrink-0 border-b border-brand-100/70 p-3 dark:border-white/10">
            {sidebarHeader}
          </div>
        )}

        <div className="shrink-0 space-y-2 border-b border-brand-100/70 p-3 dark:border-white/10">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
              <Input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="搜索资料"
                className="h-8 rounded-lg pl-8 text-xs"
              />
            </div>
            <Button type="button" variant="outline" size="sm" className="h-8 px-2" onClick={() => void load()} aria-label="刷新资料">
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden />
            </Button>
            {canWrite && (
              <Button type="button" size="sm" className="h-8 px-2.5" onClick={() => onImport("file")}>
                <Upload className="mr-1 h-3.5 w-3.5" aria-hidden />
                导入
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFolderFilter("all")}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                folderFilter === "all"
                  ? "border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-500/40 dark:bg-brand-500/20 dark:text-brand-200"
                  : "border-transparent text-slate-500 hover:bg-white/60 dark:text-stone-400 dark:hover:bg-white/10",
              )}
            >
              全部 {tasks.length}
            </button>
            <button
              type="button"
              onClick={() => setFolderFilter("root")}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                folderFilter === "root"
                  ? "border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-500/40 dark:bg-brand-500/20 dark:text-brand-200"
                  : "border-transparent text-slate-500 hover:bg-white/60 dark:text-stone-400 dark:hover:bg-white/10",
              )}
            >
              根目录
            </button>
            {folders.map((folder) => (
              <span key={folder.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => setFolderFilter(folder.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                    folderFilter === folder.id
                      ? "border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-500/40 dark:bg-brand-500/20 dark:text-brand-200"
                      : "border-transparent text-slate-500 hover:bg-white/60 dark:text-stone-400 dark:hover:bg-white/10",
                  )}
                >
                  {folder.name}
                </button>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => setDeletingFolder(folder)}
                    className="ml-0.5 rounded p-0.5 text-slate-300 hover:text-rose-500"
                    aria-label={`删除文件夹 ${folder.name}`}
                    title="删除空文件夹"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden />
                  </button>
                )}
              </span>
            ))}
          </div>

          {canWrite && (
            <div className="flex items-center gap-1.5">
              <Input
                value={newFolderName}
                onChange={(event) => setNewFolderName(event.target.value)}
                placeholder="新建文件夹名称"
                maxLength={60}
                className="h-7 rounded-lg text-xs"
                onKeyDown={(event) => {
                  if (event.key === "Enter") void createFolder();
                }}
              />
              <Button type="button" variant="outline" size="sm" className="h-7 px-2" disabled={!newFolderName.trim() || folderBusy} onClick={() => void createFolder()}>
                <FolderPlus className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
          )}
          {folderError && <p className="text-[11px] text-rose-500">{folderError}</p>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading && tasks.length === 0 ? (
            <p className="flex items-center gap-2 p-4 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              正在加载资料…
            </p>
          ) : error ? (
            <div className="m-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {error}
            </div>
          ) : visibleTasks.length === 0 ? (
            <p className="p-4 text-xs leading-relaxed text-slate-400 dark:text-stone-500">
              {tasks.length === 0 ? "还没有资料。点击「导入」上传文件或抓取网页。" : "没有匹配的资料。"}
            </p>
          ) : (
            <ul className="space-y-1">
              {visibleTasks.map((task) => (
                <li key={task.task_id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(task.task_id)}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors",
                      selectedId === task.task_id
                        ? "bg-brand-100/80 dark:bg-brand-500/20"
                        : "hover:bg-white/60 dark:hover:bg-white/[0.06]",
                    )}
                  >
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-brand-500 dark:text-brand-300" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-slate-700 dark:text-stone-200" title={task.filename}>
                        {task.filename}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-400 dark:text-stone-500">
                        {isRunning(task)
                          ? `${STAGE_TEXT[task.current_stage] ?? "处理中"}${task.progress ? ` · ${task.progress}%` : ""}`
                          : task.status === "failed"
                            ? "导入失败"
                            : task.current_stage === "success"
                              ? "已完成"
                              : STAGE_TEXT[task.current_stage] ?? task.current_stage}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <section className="glass-panel flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-none">
        {!selectedTask ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-slate-400 dark:text-stone-500">
            <FileText className="h-9 w-9 opacity-40" aria-hidden />
            <p className="text-sm">选择左侧资料查看解析内容</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-brand-100/70 px-4 py-3 dark:border-white/10">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-700 dark:text-stone-200" title={selectedTask.filename}>
                  {selectedTask.filename}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400 dark:text-stone-500">
                  {isRunning(selectedTask)
                    ? `${STAGE_TEXT[selectedTask.current_stage] ?? "处理中"}${selectedTask.progress ? ` · ${selectedTask.progress}%` : ""}`
                    : selectedTask.status === "failed"
                      ? selectedTask.error_message || "导入失败"
                      : "解析完成"}
                </p>
              </div>
              {canWrite && (
                <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-stone-400">
                  <Folder className="h-3.5 w-3.5" aria-hidden />
                  <select
                    value={selectedTask.folder_id ?? ""}
                    onChange={(event) =>
                      void moveTask(selectedTask.task_id, event.target.value ? Number(event.target.value) : null)
                    }
                    className="h-7 rounded-md border border-brand-100 bg-white/70 px-1.5 text-[11px] text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                    aria-label="移动到文件夹"
                  >
                    <option value="">根目录</option>
                    {folders.map((folder) => (
                      <option key={folder.id} value={folder.id}>{folder.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {selectedTask.status === "success" && (
                <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => void downloadSource()} disabled={downloading}>
                  {downloading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="mr-1 h-3.5 w-3.5" aria-hidden />}
                  原文件
                </Button>
              )}
              {canWrite && (
                <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 text-slate-400 hover:text-rose-500" onClick={() => setDeletingTask(selectedTask)} aria-label="删除资料" title="删除资料">
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {selectedTask.status === "failed" ? (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" role="alert">
                  {selectedTask.error_message || "资料解析失败，请删除后重新导入。"}
                </div>
              ) : selectedTask.status !== "success" ? (
                <div className="flex items-center gap-2 rounded-xl border border-brand-100 bg-white/50 p-4 text-sm text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {STAGE_TEXT[selectedTask.current_stage] ?? "正在处理"}…
                </div>
              ) : previewLoading ? (
                <p className="flex items-center gap-2 text-sm text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  正在读取解析内容…
                </p>
              ) : previewError ? (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" role="alert">
                  {previewError}
                </div>
              ) : markdown.trim() ? (
                <article className="prose prose-slate max-w-none text-sm leading-relaxed dark:prose-invert [&_table]:block [&_table]:overflow-x-auto">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
                </article>
              ) : (
                <p className="text-sm text-slate-400 dark:text-stone-500">该资料没有可展示的解析文本。</p>
              )}
            </div>
          </>
        )}

        <ImportProgressFloat tasks={tasks} onOpenRecords={onOpenRecords} />
      </section>

      <ConfirmDialog
        open={Boolean(deletingTask)}
        onOpenChange={(open) => { if (!open) setDeletingTask(null); }}
        title="删除这份资料？"
        description={deletingTask ? `将删除「${deletingTask.filename}」及其解析记录，无法恢复。` : undefined}
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => void removeTask()}
      />
      <ConfirmDialog
        open={Boolean(deletingFolder)}
        onOpenChange={(open) => { if (!open) setDeletingFolder(null); }}
        title="删除文件夹？"
        description={deletingFolder ? `将删除文件夹「${deletingFolder.name}」，仅空文件夹可以删除。` : undefined}
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => void removeFolder()}
      />
    </div>
  );
}
