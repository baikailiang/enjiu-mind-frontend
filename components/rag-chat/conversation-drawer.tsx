"use client";

import { useRef, useState } from "react";
import { Check, MessagesSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { RagConversation } from "./types";

interface ConversationDrawerProps {
  open: boolean;
  conversations: RagConversation[];
  activeId: number | null;
  streaming: boolean;
  loadError: boolean;
  onClose: () => void;
  onSelect: (id: number) => void | Promise<void>;
  onNew: () => void;
  onRename: (id: number, title: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}

function formatTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ConversationDrawer({
  open,
  conversations,
  activeId,
  streaming,
  loadError,
  onClose,
  onSelect,
  onNew,
  onRename,
  onDelete,
}: ConversationDrawerProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Enter 保存会先触发 input 的 blur，再执行按钮点击；用同步 ref 挡住重复请求
  const savingRef = useRef(false);

  if (!open) return null;

  const startRename = (conversation: RagConversation) => {
    setEditingId(conversation.id);
    setDraftTitle(conversation.title || "新会话");
    setError(null);
  };

  const saveRename = async (id: number) => {
    if (savingRef.current) return;
    const title = draftTitle.trim();
    if (!title) {
      setError("会话标题不能为空");
      return;
    }
    savingRef.current = true;
    setBusyId(id);
    try {
      await onRename(id, title);
      setEditingId(null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重命名失败");
    } finally {
      savingRef.current = false;
      setBusyId(null);
    }
  };

  const removeConversation = async (conversation: RagConversation) => {
    const label = conversation.title || "新会话";
    if (!window.confirm(`删除会话「${label}」？该会话的聊天记录将不再显示。`)) {
      return;
    }
    setBusyId(conversation.id);
    try {
      await onDelete(conversation.id);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label="关闭会话列表"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-slate-900/30 backdrop-blur-[1px]"
      />
      <aside
        className="fixed inset-y-0 left-0 z-50 flex w-[320px] max-w-[92vw] flex-col border-r border-brand-100 bg-white/95 shadow-2xl backdrop-blur dark:border-brand-500/30 dark:bg-[#131c28]/95"
        aria-label="会话列表"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-brand-100/80 px-4 py-3 dark:border-brand-500/30">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
              <MessagesSquare className="h-4 w-4" aria-hidden />
            </span>
            <h2 className="text-sm font-semibold text-brand-800 dark:text-brand-200">
              会话
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              className="h-8"
              onClick={() => {
                onNew();
                onClose();
              }}
            >
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
              新会话
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭会话列表"
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-white/60 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-stone-300"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>

        {(error || loadError) && (
          <p className="mx-3 mt-3 rounded-lg border border-amber-200/80 bg-amber-50/80 px-2.5 py-1.5 text-xs text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
            {error ?? "会话列表加载失败，请刷新页面重试"}
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {conversations.length === 0 ? (
            <p className="px-3 py-10 text-center text-sm text-slate-400 dark:text-stone-500">
              还没有会话，发送第一条问题即可开始
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((conversation) => {
                const active = conversation.id === activeId;
                const busy = busyId === conversation.id || (streaming && active);
                return (
                  <li key={conversation.id}>
                    <div
                      className={cn(
                        "group flex items-start gap-2 rounded-xl px-2.5 py-2 transition-colors",
                        active
                          ? "bg-brand-50 text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"
                          : "text-slate-600 hover:bg-slate-50 dark:text-stone-300 dark:hover:bg-white/5"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (active) {
                            onClose();
                            return;
                          }
                          void onSelect(conversation.id);
                          onClose();
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        {editingId === conversation.id ? (
                          <input
                            value={draftTitle}
                            autoFocus
                            onChange={(event) => setDraftTitle(event.target.value)}
                            onClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void saveRename(conversation.id);
                              } else if (event.key === "Escape") {
                                setEditingId(null);
                              }
                            }}
                            onBlur={() => {
                              if (editingId === conversation.id) {
                                void saveRename(conversation.id);
                              }
                            }}
                            className="w-full rounded-md border border-brand-200 bg-white px-1.5 py-0.5 text-sm outline-none focus:ring-2 focus:ring-brand-300 dark:border-brand-500/40 dark:bg-white/10"
                          />
                        ) : (
                          <p className="truncate text-sm font-medium">
                            {conversation.title || "新会话"}
                          </p>
                        )}
                        <p className="mt-0.5 truncate text-[11px] text-slate-400 dark:text-stone-500">
                          {conversation.kb_name || "全部知识库"} · {conversation.turn_count} 轮
                          {conversation.last_message_at
                            ? ` · ${formatTime(conversation.last_message_at)}`
                            : ""}
                        </p>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {editingId === conversation.id ? (
                          <button
                            type="button"
                            aria-label="保存标题"
                            disabled={busy}
                            onClick={() => void saveRename(conversation.id)}
                            className="rounded p-1 text-emerald-600 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label="重命名会话"
                            disabled={busy}
                            onClick={(event) => {
                              event.stopPropagation();
                              startRename(conversation);
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-white/60 hover:text-brand-600 disabled:opacity-40 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-brand-300"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="删除会话"
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation();
                            void removeConversation(conversation);
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:text-stone-500 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}
