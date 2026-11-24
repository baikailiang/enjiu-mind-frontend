"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Brain,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  ApiError,
  deletePlatformMemory,
  getMyMemoryPrivacy,
  listPlatformMemories,
  resolvePlatformMemory,
  updateMyMemoryPrivacy,
  updatePlatformMemory,
  type MemoryPrivacySettings,
  type PlatformMemory,
} from "@/lib/api";
import { cn } from "@/lib/utils";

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

const SOURCE_LABELS: Record<string, string> = {
  workflow: "工作流",
  task_agent: "任务智能体",
  document_agent: "文档智能体",
  super_agent: "超级智能体",
};

const SOURCE_TONE: Record<string, string> = {
  workflow: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
  task_agent: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
  document_agent: "bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300",
  super_agent: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
};

function inferSource(memory: PlatformMemory): string {
  if (memory.source_type) return memory.source_type;
  if (memory.task_id.startsWith("workflow:")) return "workflow";
  if (memory.task_id.startsWith("task:")) return "task_agent";
  if (memory.task_id.startsWith("document:")) return "document_agent";
  if (memory.task_id.startsWith("session:")) return "super_agent";
  return "";
}

function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] || "其他来源";
}

function scopeLabel(memory: PlatformMemory): string {
  if (memory.scope === "user") return "平台共享";
  if (memory.scope === "task") return "仅当前来源";
  return memory.scope || "平台共享";
}

function formatTime(value: string | null): string {
  if (!value) return "";
  const numeric = Number(value);
  const date = new Date(
    Number.isFinite(numeric) && numeric > 0
      ? numeric > 1e12
        ? numeric
        : numeric * 1000
      : value,
  );
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const PAGE_SIZE = 20;

export function MemoryCenter() {
  const [memories, setMemories] = useState<PlatformMemory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [source, setSource] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PlatformMemory | null>(null);
  const [privacy, setPrivacy] = useState<MemoryPrivacySettings | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);

  useEffect(() => {
    void getMyMemoryPrivacy()
      .then(setPrivacy)
      .catch(() => setPrivacy(null));
  }, []);

  async function togglePrivacy(key: "recall" | "capture", value: boolean) {
    if (!privacy) return;
    const previous = privacy;
    const next = { ...privacy, [key]: value };
    setPrivacy(next);
    setPrivacyBusy(true);
    try {
      await updateMyMemoryPrivacy(next);
      toast.success("记忆隐私设置已保存");
    } catch (err) {
      setPrivacy(previous);
      toast.error(err instanceof ApiError ? err.message : "保存失败");
    } finally {
      setPrivacyBusy(false);
    }
  }

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await listPlatformMemories({ limit: 500 });
      setMemories(response.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载记忆失败，请稍后重试");
      setMemories([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const types = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of memories) {
      if (!seen.has(item.type)) seen.set(item.type, item.type_label);
    }
    return Array.from(seen, ([value, label]) => ({ value, label }));
  }, [memories]);

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return memories.filter((memory) => {
      const memorySource = inferSource(memory);
      if (source !== "all" && memorySource !== source) return false;
      if (typeFilter !== "all" && memory.type !== typeFilter) return false;
      if (query && !memory.content.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [memories, keyword, source, typeFilter]);

  useEffect(() => {
    setPage(1);
  }, [keyword, source, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const platformCount = memories.filter((item) => item.scope === "user").length;
  const sourceCount = new Set(memories.map(inferSource).filter(Boolean)).size;

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function startEdit(memory: PlatformMemory) {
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
      await updatePlatformMemory(editingId, content);
      setEditingId("");
      setDraft("");
      toast.success("记忆已更新");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "修改记忆失败");
    } finally {
      setBusy(false);
    }
  }

  async function resolveConflict(memory: PlatformMemory) {
    setBusy(true);
    setError("");
    try {
      await resolvePlatformMemory(memory.id);
      toast.success("已采用这条记忆");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "处理冲突失败");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    try {
      await deletePlatformMemory(deleteTarget.id);
      setDeleteTarget(null);
      toast.success("记忆已删除");
      await reload();
    } catch (err) {
      setDeleteTarget(null);
      setError(err instanceof ApiError ? err.message : "删除记忆失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
            <Brain className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
              记忆中心
            </h2>
            <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-slate-400 dark:text-stone-500">
              平台会从工作流、任务等对话中沉淀长期记忆。平台共享记忆跨应用使用；来源记忆只在对应工作流、任务或会话中召回。
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatChip label="全部记忆" value={memories.length} />
          <StatChip label="平台共享" value={platformCount} tone="emerald" />
          <StatChip label="来源数量" value={sourceCount} tone="violet" />
        </div>
      </div>

      {privacy ? (
        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-brand-100/60 bg-white/50 px-3.5 py-3 text-[12.5px] text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-300">
          <span className="font-medium text-slate-700 dark:text-stone-200">个人隐私</span>
          <label className="inline-flex items-center gap-1.5">
            <Switch
              checked={privacy.recall}
              disabled={privacyBusy}
              onCheckedChange={(next) => void togglePrivacy("recall", next)}
            />
            召回长期记忆
          </label>
          <label className="inline-flex items-center gap-1.5">
            <Switch
              checked={privacy.capture}
              disabled={privacyBusy}
              onCheckedChange={(next) => void togglePrivacy("capture", next)}
            />
            沉淀长期记忆
          </label>
          <span className="text-[11.5px] text-slate-400 dark:text-stone-500">
            关闭后，新运行会取「个人设置 + 租户策略」中最严格的设置
          </span>
        </div>
      ) : null}

      <div className="mt-5 flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索记忆内容"
              className="h-9 pl-9"
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void reload()}
          >
            <RefreshCw
              className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")}
              aria-hidden
            />
            刷新
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <FilterChip active={source === "all"} onClick={() => setSource("all")}>
            全部来源
          </FilterChip>
          {Object.entries(SOURCE_LABELS).map(([value, label]) => (
            <FilterChip
              key={value}
              active={source === value}
              onClick={() => setSource(value)}
            >
              {label}
            </FilterChip>
          ))}
        </div>

        {types.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip
              active={typeFilter === "all"}
              onClick={() => setTypeFilter("all")}
            >
              全部类型
            </FilterChip>
            {types.map((item) => (
              <FilterChip
                key={item.value}
                active={typeFilter === item.value}
                onClick={() => setTypeFilter(item.value)}
              >
                {item.label}
              </FilterChip>
            ))}
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      {loading && memories.length === 0 ? (
        <div className="mt-5 flex items-center justify-center gap-2 rounded-xl border border-dashed border-brand-100/70 py-14 text-caption text-slate-400 dark:border-white/10 dark:text-stone-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在加载平台记忆…
        </div>
      ) : visible.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-brand-100/70 py-14 text-center dark:border-white/10">
          <Brain
            className="mx-auto h-8 w-8 text-brand-200 dark:text-brand-500/40"
            aria-hidden
          />
          <p className="mt-2 text-caption font-medium text-slate-500 dark:text-stone-400">
            {memories.length === 0 ? "还没有沉淀长期记忆" : "没有匹配的记忆"}
          </p>
          <p className="mt-1 text-micro text-slate-400 dark:text-stone-500">
            {memories.length === 0
              ? "在工作流或任务对话中出现的偏好、约束和结论会自动出现在这里。"
              : "换一个关键词、来源或类型试试。"}
          </p>
        </div>
      ) : (
        <ul className="mt-5 space-y-2">
          {visible.map((memory) => {
            const memorySource = inferSource(memory);
            return (
              <li
                key={memory.id}
                className="rounded-xl border border-brand-100/60 bg-white/55 p-3.5 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      TYPE_TONE[memory.type] ?? TYPE_TONE.other,
                    )}
                  >
                    {memory.type_label}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      SOURCE_TONE[memorySource] ??
                        "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-stone-300",
                    )}
                  >
                    {sourceLabel(memorySource)}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-white/10 dark:text-stone-400">
                    {scopeLabel(memory)}
                  </span>
                  {memory.uncertain ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                      待确认
                    </span>
                  ) : null}
                  {memory.conflict ? (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30">
                      冲突
                    </span>
                  ) : null}
                  {memory.source_id ? (
                    <span className="min-w-0 truncate text-[11px] text-slate-400 dark:text-stone-500">
                      来源：{memory.source_id}
                    </span>
                  ) : null}
                  {memory.created_at ? (
                    <span className="ml-auto text-[11px] text-slate-400 dark:text-stone-500">
                      {formatTime(memory.created_at)}
                    </span>
                  ) : null}
                </div>

                {editingId === memory.id ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      value={draft}
                      autoFocus
                      rows={3}
                      maxLength={2000}
                      onChange={(event) => setDraft(event.target.value)}
                      className="w-full resize-y rounded-xl border border-brand-100/80 bg-white px-3 py-2 text-body-sm leading-6 text-slate-700 outline-none focus:border-brand-300 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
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
                        {busy ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                        ) : null}
                        保存
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex items-start gap-2">
                    <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-body-sm leading-6 text-slate-700 dark:text-stone-200">
                      {memory.content}
                    </p>
                    <div className="flex shrink-0 items-center gap-1">
                      {memory.conflict ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void resolveConflict(memory)}
                        >
                          采用此条
                        </Button>
                      ) : null}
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
            );
          })}
        </ul>
      )}

      {filtered.length > PAGE_SIZE ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-brand-100/60 pt-3 dark:border-white/10">
          <p className="text-caption text-slate-400 dark:text-stone-500">
            共 {filtered.length} 条 · 第 {page}/{totalPages} 页
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden />
              上一页
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
            >
              下一页
              <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        title="删除这条记忆？"
        description="删除后，所有来源都不会再召回它；需要时可以重新补充。"
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function StatChip({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: number;
  tone?: "slate" | "emerald" | "violet";
}) {
  const toneClass = {
    slate: "border-brand-100/70 bg-white/60 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400",
    emerald: "border-emerald-200/70 bg-emerald-50/70 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
    violet: "border-violet-200/70 bg-violet-50/70 text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300",
  }[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-micro",
        toneClass,
      )}
    >
      <Star className="h-3 w-3" aria-hidden />
      {label} {value}
    </span>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-2.5 py-1 text-micro transition-colors",
        active
          ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-400/60 dark:bg-brand-500/15 dark:text-brand-200"
          : "border-brand-100/80 bg-white/50 text-slate-500 hover:border-brand-300 dark:border-white/10 dark:bg-white/5 dark:text-stone-400 dark:hover:border-brand-500/30",
      )}
    >
      {children}
    </button>
  );
}
