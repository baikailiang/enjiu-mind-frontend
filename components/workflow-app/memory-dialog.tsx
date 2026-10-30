"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Brain, Loader2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  deleteWorkflowAppMemory,
  listWorkflowAppMemories,
  resolveWorkflowAppMemoryConflict,
  updateWorkflowAppMemory,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import type { WorkflowAppMemory } from "@/types/workflow-app";

/** 类别徽标配色。类别码来自后端，认不出时走 slate 中性色。 */
const TYPE_TONE: Record<string, string> = {
  constraint: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  task: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  conclusion: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  knowledge_gap: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  knowledge: "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  entity: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  preference: "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300",
  profile: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-stone-300",
  event: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-stone-300",
  other: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-stone-300",
};

function formatTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * 「我的记忆」管理弹窗：查看系统沉淀的上下文，删除错误的，或直接改正文。
 *
 * 记忆按「用户 + 当前应用的工作流」取；编辑采用「删旧写新」，保存后重新拉取，
 * 避免前端猜新 id。后端只返回当前登录用户自己的记忆。
 */
export function MemoryDialog({
  appId,
  open,
  onOpenChange,
}: {
  appId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [memories, setMemories] = useState<WorkflowAppMemory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [deleteTarget, setDeleteTarget] = useState<WorkflowAppMemory | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setMemories(await listWorkflowAppMemories(appId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载记忆失败，请稍后重试");
      setMemories([]);
    } finally {
      setLoading(false);
    }
  }, [appId]);

  useEffect(() => {
    if (!open) return;
    setEditingId("");
    setDraft("");
    setFilter("all");
    setDeleteTarget(null);
    void reload();
  }, [open, reload]);

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of memories) {
      if (!seen.has(item.type)) seen.set(item.type, item.type_label);
    }
    return Array.from(seen, ([value, label]) => ({ value, label }));
  }, [memories]);

  const visible = useMemo(
    () => (filter === "all" ? memories : memories.filter((item) => item.type === filter)),
    [memories, filter],
  );

  useEffect(() => {
    // 删掉某类最后一条后，筛选条上的该类按钮会消失；回到「全部」避免空列表误导。
    if (filter !== "all" && !categories.some((item) => item.value === filter)) {
      setFilter("all");
    }
  }, [categories, filter]);

  function startEdit(memory: WorkflowAppMemory) {
    setEditingId(memory.id);
    setDraft(memory.content);
    setError("");
  }

  async function saveEdit() {
    const content = draft.trim();
    if (!content || !editingId) return;
    setBusy(true);
    setError("");
    try {
      await updateWorkflowAppMemory(appId, editingId, content);
      setEditingId("");
      setDraft("");
      toast.success("记忆已更新");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "修改记忆失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function resolveConflict(memory: WorkflowAppMemory) {
    setBusy(true);
    setError("");
    try {
      await resolveWorkflowAppMemoryConflict(appId, memory.id);
      toast.success("已采用这条记忆");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "处理冲突失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    try {
      await deleteWorkflowAppMemory(appId, deleteTarget.id);
      setDeleteTarget(null);
      toast.success("记忆已删除");
      await reload();
    } catch (err) {
      setDeleteTarget(null);
      setError(err instanceof ApiError ? err.message : "删除记忆失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-3xl">
        <DialogHeader className="mb-4">
          <DialogTitle className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-brand-600 dark:text-brand-300" aria-hidden />
            我的记忆
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-xl border border-brand-200/70 bg-brand-50/60 px-3 py-2.5 text-xs leading-5 text-slate-600 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-stone-300">
            系统只使用与当前问题相关的记忆。标有
            <span className="mx-0.5 font-semibold text-amber-700 dark:text-amber-300">
              「待确认」
            </span>
            的条目仅作参考；标有
            <span className="mx-0.5 font-semibold text-rose-700 dark:text-rose-300">
              「冲突」
            </span>
            的条目表示同一信息存在多个版本，可点「采用此条」确认；标记
            <span className="mx-0.5 font-semibold text-indigo-700 dark:text-indigo-300">
              「跨应用」
            </span>
            的记忆会在同一组织的其他智能体里沿用。这里看不到其他用户的记忆。
          </div>

          {error && (
            <p className="rounded-xl border border-red-200/70 bg-red-50/70 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {memories.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                    filter === "all"
                      ? "bg-brand-600 text-white dark:bg-brand-500"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/10 dark:text-stone-300 dark:hover:bg-white/15"
                  }`}
                >
                  全部（{memories.length}）
                </button>
              )}
              {categories.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setFilter(item.value)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                    filter === item.value
                      ? "bg-brand-600 text-white dark:bg-brand-500"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/10 dark:text-stone-300 dark:hover:bg-white/15"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || busy}
              onClick={() => void reload()}
            >
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              刷新
            </Button>
          </div>

          {loading && memories.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-sm text-slate-400 dark:text-stone-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 加载记忆…
            </div>
          ) : !error && memories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center dark:border-white/10">
              <Brain className="mx-auto h-8 w-8 text-slate-300 dark:text-stone-600" aria-hidden />
              <p className="mt-2 text-sm font-medium text-slate-600 dark:text-stone-300">
                还没有沉淀记忆
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-400 dark:text-stone-500">
                当对话中出现你的身份、偏好、任务约束或已确认结论时，会出现在这里。
              </p>
            </div>
          ) : memories.length > 0 ? (
            <ul className="space-y-2">
              {visible.map((memory) => (
                <li
                  key={memory.id}
                  className="rounded-xl border border-slate-200/80 bg-white/70 p-3 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        TYPE_TONE[memory.type] ?? TYPE_TONE.other
                      }`}
                    >
                      {memory.type_label}
                    </span>
                    {memory.uncertain && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        待确认
                      </span>
                    )}
                    {memory.conflict && (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30">
                        冲突
                      </span>
                    )}
                    {memory.scope === "user" && (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30">
                        跨应用
                      </span>
                    )}
                    {memory.entity && (
                      <span className="min-w-0 truncate text-[11px] text-slate-400 dark:text-stone-500">
                        实体：{memory.entity}
                      </span>
                    )}
                    {memory.created_at && (
                      <span className="ml-auto text-[11px] text-slate-400 dark:text-stone-500">
                        {formatTime(memory.created_at)}
                      </span>
                    )}
                  </div>

                  {editingId === memory.id ? (
                    <div className="mt-2 space-y-2">
                      <textarea
                        value={draft}
                        autoFocus
                        rows={3}
                        maxLength={2000}
                        onChange={(event) => setDraft(event.target.value)}
                        className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-800 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:focus:ring-brand-400/30"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <span className="mr-auto text-[11px] text-slate-400 dark:text-stone-500">
                          {draft.length}/2000
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setEditingId("");
                            setDraft("");
                          }}
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy || !draft.trim()}
                          onClick={() => void saveEdit()}
                        >
                          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                          保存
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex items-start gap-2">
                      <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-stone-200">
                        {memory.content}
                      </p>
                      <div className="flex shrink-0 items-center gap-1">
                        {memory.conflict && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void resolveConflict(memory)}
                          >
                            采用此条
                          </Button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => startEdit(memory)}
                          aria-label={`修改记忆：${memory.content}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 disabled:opacity-40 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDeleteTarget(memory)}
                          aria-label={`删除记忆：${memory.content}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:text-stone-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
              {visible.length === 0 && (
                <li className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400 dark:border-white/10 dark:text-stone-500">
                  这个类别下还没有记忆
                </li>
              )}
            </ul>
          ) : null}
        </div>
      </DialogContent>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        title="删除这条记忆？"
        description="删除后，下一轮对话不会再使用它；需要时可以重新告诉智能体。"
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => void confirmDelete()}
      />
    </Dialog>
  );
}
