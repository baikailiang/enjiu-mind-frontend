"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Blocks,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ApiError,
  createKnowledgeChunk,
  deleteKnowledgeChunk,
  listKnowledgeChunks,
  updateKnowledgeChunk,
} from "@/lib/api";
import type { ImportTask, KnowledgeChunk } from "@/types/knowledge";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

type Filter = "all" | "enabled" | "disabled";

function formatTimeRange(chunk: KnowledgeChunk): string | null {
  if (!chunk.start_ms && !chunk.end_ms) return null;
  const fmt = (ms: number) => {
    const sec = Math.floor(ms / 1000);
    return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  };
  return `${fmt(chunk.start_ms)} - ${fmt(chunk.end_ms)}`;
}

export function ChunkManagerDialog({
  kbId,
  task,
  canWrite,
  open,
  onOpenChange,
}: {
  kbId: number;
  task: ImportTask | null;
  canWrite: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [items, setItems] = useState<KnowledgeChunk[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [editable, setEditable] = useState(false);
  const [readOnlyReason, setReadOnlyReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [editor, setEditor] = useState<{
    mode: "create" | "edit";
    chunk: KnowledgeChunk | null;
    content: string;
    section: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setKeyword(keywordInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [keywordInput]);

  useEffect(() => {
    if (!open || !task) return;
    setKeywordInput("");
    setKeyword("");
    setFilter("all");
    setPage(1);
    setEditor(null);
    setEditorError(null);
    setError(null);
  }, [open, task]);

  const load = useCallback(async () => {
    if (!task) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listKnowledgeChunks(kbId, task.task_id, {
        page,
        page_size: PAGE_SIZE,
        keyword,
        enabled: filter === "all" ? undefined : filter === "enabled",
        source: undefined,
      });
      setItems(res.items);
      setTotal(res.total);
      setEditable(res.editable && canWrite);
      setReadOnlyReason(res.read_only_reason);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载分块失败，请重试");
    } finally {
      setLoading(false);
    }
  }, [canWrite, filter, kbId, keyword, page, task]);

  useEffect(() => {
    if (open && task) void load();
  }, [load, open, task]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function startEdit(chunk: KnowledgeChunk) {
    setEditor({
      mode: "edit",
      chunk,
      content: chunk.content,
      section: chunk.section ?? "",
    });
    setEditorError(null);
  }

  function startCreate() {
    setEditor({ mode: "create", chunk: null, content: "", section: "" });
    setEditorError(null);
  }

  async function saveEditor() {
    if (!task || !editor) return;
    setSaving(true);
    setEditorError(null);
    try {
      if (editor.mode === "create") {
        await createKnowledgeChunk(kbId, task.task_id, {
          content: editor.content,
          section: editor.section.trim() || null,
        });
      } else if (editor.chunk) {
        await updateKnowledgeChunk(kbId, task.task_id, editor.chunk.id, {
          content: editor.content,
          version: editor.chunk.version,
        });
      }
      setEditor(null);
      await load();
    } catch (err) {
      setEditorError(err instanceof ApiError ? err.message : "保存失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  async function toggleChunk(chunk: KnowledgeChunk) {
    if (!task) return;
    setBusyId(chunk.id);
    setError(null);
    try {
      await updateKnowledgeChunk(kbId, task.task_id, chunk.id, {
        enabled: !chunk.enabled,
        version: chunk.version,
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新分块状态失败，请重试");
    } finally {
      setBusyId(null);
    }
  }

  async function removeChunk(chunk: KnowledgeChunk) {
    if (!task) return;
    setBusyId(chunk.id);
    setError(null);
    try {
      await deleteKnowledgeChunk(kbId, task.task_id, chunk.id);
      setDeletingId(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除分块失败，请重试");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-brand-100/70 px-6 pb-3 pt-6 dark:border-white/10">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
              <Blocks className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-base">分块管理</DialogTitle>
              <DialogDescription className="truncate text-xs">
                {task?.filename ?? ""} · 共 {total} 块
              </DialogDescription>
            </div>
            {editable && (
              <Button type="button" size="sm" onClick={startCreate}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                新增分块
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {readOnlyReason && (
            <p className="mb-3 flex items-center gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-white/5 dark:text-stone-400">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              {readOnlyReason}
            </p>
          )}

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Input
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
              placeholder="搜索分块正文"
              className="h-9 w-full sm:w-64"
            />
            {(["all", "enabled", "disabled"] as const).map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={filter === value ? "default" : "outline"}
                onClick={() => {
                  setFilter(value);
                  setPage(1);
                }}
              >
                {value === "all" ? "全部" : value === "enabled" ? "已启用" : "已禁用"}
              </Button>
            ))}
          </div>

          {editor && (
            <div className="mb-4 space-y-3 rounded-xl border border-brand-100/80 bg-brand-50/40 p-4 dark:border-brand-500/25 dark:bg-brand-500/10">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-brand-800 dark:text-brand-200">
                  {editor.mode === "create" ? "新增分块" : `编辑分块 #${editor.chunk?.chunk_index ?? ""}`}
                </p>
                <button
                  type="button"
                  className="text-xs text-slate-500 hover:text-slate-700 dark:text-stone-400"
                  onClick={() => setEditor(null)}
                >
                  取消
                </button>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="chunk-section" className="text-xs">
                  所属标题（可选）
                </Label>
                <Input
                  id="chunk-section"
                  value={editor.section}
                  onChange={(event) =>
                    setEditor({ ...editor, section: event.target.value })
                  }
                  placeholder="例如：第 3 章 > 3.2 传动方案"
                  className="h-9"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="chunk-content" className="text-xs">
                  分块正文
                </Label>
                <textarea
                  id="chunk-content"
                  value={editor.content}
                  onChange={(event) =>
                    setEditor({ ...editor, content: event.target.value })
                  }
                  rows={8}
                  className="w-full rounded-lg border border-brand-100 bg-white px-3 py-2 text-sm leading-relaxed text-slate-700 outline-none focus:border-brand-400 dark:border-white/10 dark:bg-black/20 dark:text-stone-200"
                />
                <p className="text-[11px] text-slate-400 dark:text-stone-500">
                  保存后会重新生成向量；禁用状态下编辑不会立即生成向量。
                </p>
              </div>
              {editorError && (
                <p className="text-xs text-red-500 dark:text-red-400">{editorError}</p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setEditor(null)}>
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={saving || !editor.content.trim()}
                  onClick={() => void saveEditor()}
                >
                  {saving ? "保存中…" : "保存"}
                </Button>
              </div>
            </div>
          )}

          {error && (
            <p className="mb-3 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-300">
              <AlertCircle className="h-3.5 w-3.5" aria-hidden />
              {error}
            </p>
          )}

          {loading && items.length === 0 ? (
            <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在加载分块…
            </p>
          ) : items.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400 dark:text-stone-500">
              没有分块记录。旧任务需要重新导入后才会生成可管理的分块。
            </p>
          ) : (
            <div className="space-y-2.5">
              {items.map((chunk) => {
                const range = formatTimeRange(chunk);
                const busy = busyId === chunk.id;
                return (
                  <div
                    key={chunk.id}
                    className={cn(
                      "rounded-xl border p-3.5 transition-colors",
                      chunk.enabled
                        ? "border-brand-100/80 bg-white/60 dark:border-brand-500/20 dark:bg-white/5"
                        : "border-slate-200 bg-slate-50/70 opacity-80 dark:border-white/10 dark:bg-white/5",
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-stone-400">
                          <span className="font-medium text-slate-700 dark:text-stone-200">
                            #{chunk.chunk_index}
                          </span>
                          {chunk.section && <span className="truncate">{chunk.section}</span>}
                          {range && <span className="tabular-nums">{range}</span>}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] dark:bg-white/10">
                            {chunk.source === "manual" ? "自定义" : "自动"}
                          </span>
                          {!chunk.enabled && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-white/10 dark:text-stone-300">
                              已禁用
                            </span>
                          )}
                        </p>
                        <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600 dark:text-stone-300">
                          {chunk.content}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400 dark:text-stone-500">
                          {chunk.content.length} 字
                        </p>
                      </div>
                      {editable && (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => startEdit(chunk)}
                            disabled={busy}
                          >
                            <Pencil className="mr-1 h-3 w-3" aria-hidden />
                            编辑
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => void toggleChunk(chunk)}
                            disabled={busy}
                          >
                            {chunk.enabled ? (
                              <PowerOff className="mr-1 h-3 w-3" aria-hidden />
                            ) : (
                              <Power className="mr-1 h-3 w-3" aria-hidden />
                            )}
                            {chunk.enabled ? "禁用" : "启用"}
                          </Button>
                          {deletingId === chunk.id ? (
                            <>
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => void removeChunk(chunk)}
                                disabled={busy}
                              >
                                确认删除
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => setDeletingId(null)}
                                disabled={busy}
                              >
                                取消
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-red-500 hover:text-red-600"
                              onClick={() => setDeletingId(chunk.id)}
                              disabled={busy}
                            >
                              <Trash2 className="mr-1 h-3 w-3" aria-hidden />
                              删除
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-brand-100/70 px-6 py-3.5 dark:border-white/10">
          <span className="text-xs text-slate-400 dark:text-stone-500">
            {total > 0 ? `第 ${page} / ${totalPages} 页` : ""}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            >
              下一页
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
