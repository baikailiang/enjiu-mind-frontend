"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  Loader2,
  MessagesSquare,
  Plus,
  RefreshCw,
  Send,
  Square,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { listKnowledgeBases, type RagSource } from "@/lib/api";
import type { KnowledgeBase } from "@/types/knowledge";
import { cn } from "@/lib/utils";
import { CitationMarkdown } from "./citation";
import { ConversationDrawer } from "./conversation-drawer";
import { MediaPlayerDialog } from "./media-player-dialog";
import { SourcesPanel } from "./sources-panel";
import { useRagChat } from "./use-rag-chat";

/**
 * 多模态 RAG 问答主界面：服务端会话 + 消息流 + 引用角标联动 +
 * 音视频播放器弹窗 + 文本溯源侧栏。
 */
export function RagChatView() {
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  // 列表加载中 / 加载失败：用来区分「还在拉」和「真的没有库」——
  // 两者都为空，但前者不该禁用提问，后者必须禁用（见下方 noKb）
  const [kbsLoading, setKbsLoading] = useState(true);
  const [kbLoadError, setKbLoadError] = useState(false);
  const [kbId, setKbId] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | number | null>(null);
  const [mediaSource, setMediaSource] = useState<RagSource | null>(null);
  const [textSource, setTextSource] = useState<{ index: number; source: RagSource } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // undefined=没有待确认的切换；null=待切换到「全部知识库」
  const [pendingKbId, setPendingKbId] = useState<number | null | undefined>(undefined);

  const {
    conversations,
    conversation,
    conversationId,
    messages,
    streaming,
    ready,
    listError,
    hasMore,
    loadingOlder,
    send,
    stop,
    regenerate,
    newConversation,
    selectConversation,
    renameConversation,
    deleteConversation,
    loadOlder,
  } = useRagChat(kbId);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // 用户是否手动改过选择：自动选中只发生在「初次加载且用户没选过」时，
  // 否则会把用户主动选的「全部知识库」覆盖掉
  const kbManuallyChosenRef = useRef(false);
  // 向上翻页时记录滚动锚点，避免 prepend 后视口跳回底部
  const prependAnchorRef = useRef<{ height: number; top: number } | null>(null);

  // 列表为空 / 加载失败时不允许提问：此时 kbId 还是 null，发出去就是「全部」，
  // 必然踩到漏检（甚至后端旧逻辑直接报错），不如在入口挡住
  const noKb = !kbsLoading && kbs.length === 0;
  const blockHint = kbLoadError ? "知识库列表加载失败，请刷新页面重试" : "请先创建并导入知识库";

  // 知识库列表：选定后检索范围收窄到该库
  useEffect(() => {
    let alive = true;
    listKnowledgeBases({ page_size: 100 })
      .then((res) => {
        if (!alive) return;
        setKbs(res.items);
        // 默认落到第一个具体知识库而不是「全部」：不同库可能登记不同向量模型，
        // 按租户默认模型算出的查询向量只能命中同模型的空间，「全部」会静默漏检。
        // 只在用户没手动选过时自动选；函数式更新再挡一层，避免竞态冲掉已有选择。
        if (!kbManuallyChosenRef.current && res.items.length > 0) {
          setKbId((prev) => (prev === null ? res.items[0].id : prev));
        }
      })
      .catch(() => {
        if (!alive) return;
        // 拉不到列表不能按「全库检索」放行（见 noKb），改为提示刷新重试
        setKbs([]);
        setKbLoadError(true);
      })
      .finally(() => {
        if (alive) setKbsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 恢复历史会话时，知识库选择跟着会话固定的范围走
  useEffect(() => {
    if (!conversation) return;
    kbManuallyChosenRef.current = true;
    setKbId(conversation.kb_id);
  }, [conversation?.id, conversation?.kb_id]);

  // 新消息 / 流式增量时滚到底部（用户没有向上翻页时才自动跟随）
  const followRef = useRef(true);
  useEffect(() => {
    if (followRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages]);

  // prepend 历史消息后恢复原来的滚动位置
  useEffect(() => {
    const el = scrollRef.current;
    const anchor = prependAnchorRef.current;
    if (!el || !anchor) return;
    el.scrollTop = el.scrollHeight - anchor.height + anchor.top;
    prependAnchorRef.current = null;
  }, [messages]);

  const citationActions = useMemo(
    () => ({
      onOpenSource: (index: number, source: RagSource) => {
        if (source.doc_type === "audio" || source.doc_type === "video") {
          setMediaSource(source);
        } else {
          setTextSource({ index, source });
        }
      },
    }),
    []
  );

  const latestAssistantId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role === "assistant" && typeof message.serverId === "number") {
        return message.serverId;
      }
    }
    return null;
  }, [messages]);

  async function handleCopy(content: string, id: string | number) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // 剪贴板权限被拒：静默失败（浏览器老/嵌入式 webview）
    }
  }

  function handleSend() {
    const text = input.trim();
    if (!text || streaming || noKb || !ready) return;
    setInput("");
    followRef.current = true;
    void send(text);
    textareaRef.current?.focus();
  }

  function handleNewChat() {
    if (streaming && !window.confirm("当前回答正在生成，开始新会话会停止生成。")) {
      return;
    }
    followRef.current = true;
    newConversation();
  }

  async function handleSelectConversation(id: number) {
    if (id === conversationId) return;
    if (streaming && !window.confirm("当前回答正在生成，切换会话会停止生成。")) {
      return;
    }
    followRef.current = true;
    await selectConversation(id);
  }

  async function handleLoadOlder() {
    const el = scrollRef.current;
    if (el) {
      prependAnchorRef.current = { height: el.scrollHeight, top: el.scrollTop };
    }
    followRef.current = false;
    await loadOlder();
  }

  function handleKbChange(value: string) {
    const next = value === "all" ? null : Number(value);
    if (next === kbId) return;
    if (messages.length > 0 && !streaming) {
      setPendingKbId(next);
      return;
    }
    kbManuallyChosenRef.current = true;
    setKbId(next);
  }

  function handleConfirmKbChange() {
    const next = pendingKbId;
    if (next === undefined) return;
    setPendingKbId(undefined);
    followRef.current = true;
    newConversation();
    kbManuallyChosenRef.current = true;
    setKbId(next);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 顶栏：会话列表 + 当前会话 + 知识库选择 */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-brand-100/80 bg-white/50 px-4 py-2.5 dark:border-brand-500/30 dark:bg-white/5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8"
          onClick={() => setDrawerOpen(true)}
        >
          <MessagesSquare className="mr-1 h-3.5 w-3.5" aria-hidden />
          会话
        </Button>
        <div className="min-w-0 max-w-[260px]">
          <p
            className="truncate text-sm font-medium text-brand-800 dark:text-brand-200"
            title={conversation?.title || "新会话"}
          >
            {conversation?.title || "新会话"}
          </p>
          <p
            className={cn(
              "truncate text-[11px]",
              noKb
                ? "text-amber-600 dark:text-amber-400"
                : "text-slate-400 dark:text-stone-500"
            )}
          >
            {noKb ? blockHint : "回答基于知识库检索生成，引用角标可点击溯源"}
          </p>
        </div>
        <Select value={kbId === null ? "all" : String(kbId)} onValueChange={handleKbChange} disabled={streaming}>
          <SelectTrigger className="h-8 w-48 text-sm" aria-label="检索范围">
            <SelectValue placeholder="选择知识库" />
          </SelectTrigger>
          <SelectContent>
            {/* 保留「全部」，但注明代价：跨库检索按同一查询向量算，其他向量模型的库会漏检 */}
            <SelectItem value="all">全部知识库（可能漏检）</SelectItem>
            {kbs.map((kb) => (
              <SelectItem key={kb.id} value={String(kb.id)}>
                {kb.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto h-8"
          onClick={handleNewChat}
        >
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
          新会话
        </Button>
      </div>

      {/* 消息流 */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-5"
        onScroll={(event) => {
          const el = event.currentTarget;
          followRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
      >
        <div className="mx-auto max-w-3xl space-y-5">
          {!ready ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-brand-600 dark:text-brand-300">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在加载会话…
            </div>
          ) : messages.length === 0 ? (
            <EmptyHint />
          ) : null}

          {ready && hasMore && (
            <div className="flex justify-center pb-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleLoadOlder()}
                disabled={loadingOlder}
              >
                {loadingOlder && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
                加载更早
              </Button>
            </div>
          )}

          {messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[80%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-600 px-4 py-2.5 text-sm leading-relaxed text-white shadow-sm dark:bg-brand-600">
                  {message.content}
                </div>
              </div>
            ) : (
              <div key={message.id} className="flex gap-2.5">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                  <BookOpen className="h-4 w-4" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  {message.content ? (
                    <CitationMarkdown
                      content={message.content}
                      sources={message.sources ?? []}
                      actions={citationActions}
                      className="rounded-2xl rounded-tl-md border border-brand-100/80 bg-white/70 px-4 py-3 text-sm leading-relaxed text-slate-700 dark:border-brand-500/25 dark:bg-white/5 dark:text-stone-200"
                    />
                  ) : message.streaming ? (
                    <p className="flex items-center gap-1.5 px-1 py-2 text-sm text-brand-600 dark:text-brand-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      正在检索与生成…
                    </p>
                  ) : null}

                  {/* 光标：流式接收中在正文后闪动 */}
                  {message.streaming && message.content && (
                    <span className="ml-1 inline-block h-3.5 w-[2px] animate-pulse bg-brand-500 align-[-2px]" />
                  )}

                  {message.error && (
                    <p className="mt-1.5 rounded-lg border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5 text-xs text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                      {message.error}
                    </p>
                  )}

                  <SourcesPanel
                    sources={message.sources ?? []}
                    onPlay={(source) => setMediaSource(source)}
                  />

                  {/* 消息操作条：结束后展示；失败/停止但没有正文时也要能重试 */}
                  {!message.streaming &&
                    (message.content ||
                      message.error ||
                      message.status === "stopped" ||
                      message.status === "failed") && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {message.content && (
                          <button
                            type="button"
                            onClick={() => void handleCopy(message.content, message.id)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-400 transition-colors hover:bg-white/60 hover:text-brand-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-brand-300"
                          >
                            {copiedId === message.id ? (
                              <>
                                <Check className="h-3 w-3" aria-hidden /> 已复制
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" aria-hidden /> 复制
                              </>
                            )}
                          </button>
                        )}
                        {message.status === "stopped" && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500 dark:bg-white/10 dark:text-stone-400">
                            已停止
                          </span>
                        )}
                        {message.status === "failed" && !message.error && (
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                            生成失败
                          </span>
                        )}
                        {typeof message.serverId === "number" &&
                          message.serverId === latestAssistantId &&
                          !streaming && (
                            <button
                              type="button"
                              onClick={() => void regenerate(message.serverId as number)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-400 transition-colors hover:bg-white/60 hover:text-brand-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-brand-300"
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden /> 重新生成
                            </button>
                          )}
                        {typeof message.elapsedMs === "number" && (
                          <span className="ml-1 text-[11px] tabular-nums text-slate-300 dark:text-stone-600">
                            {(message.elapsedMs / 1000).toFixed(1)}s
                          </span>
                        )}
                      </div>
                    )}
                </div>
              </div>
            )
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* 输入区 */}
      <div className="shrink-0 border-t border-brand-100/80 bg-white/60 px-4 py-3 dark:border-brand-500/30 dark:bg-white/5">
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              // Enter 发送 / Shift+Enter 换行
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                handleSend();
              }
            }}
            rows={Math.min(4, Math.max(1, input.split("\n").length))}
            placeholder={
              noKb
                ? blockHint
                : !ready
                  ? "正在加载会话…"
                  : "问点什么，例如：这门课的实训项目对应哪些岗位技能？"
            }
            disabled={noKb || !ready}
            className="min-h-[40px] flex-1 resize-none rounded-xl border border-brand-200/70 bg-white/80 px-3 py-2 text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-300 disabled:cursor-not-allowed disabled:opacity-60 dark:border-brand-500/30 dark:bg-white/10 dark:text-stone-200 dark:focus:ring-brand-400/40"
          />
          {streaming ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 shrink-0"
              onClick={stop}
            >
              <Square className="mr-1 h-3.5 w-3.5" aria-hidden />
              停止
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="h-10 shrink-0"
              onClick={handleSend}
              disabled={!input.trim() || noKb || !ready}
            >
              <Send className="mr-1 h-3.5 w-3.5" aria-hidden />
              发送
            </Button>
          )}
        </div>
      </div>

      <ConversationDrawer
        open={drawerOpen}
        conversations={conversations}
        activeId={conversationId}
        streaming={streaming}
        loadError={listError}
        onClose={() => setDrawerOpen(false)}
        onSelect={handleSelectConversation}
        onNew={handleNewChat}
        onRename={renameConversation}
        onDelete={deleteConversation}
      />

      <ConfirmDialog
        open={pendingKbId !== undefined}
        onOpenChange={(open) => {
          if (!open) setPendingKbId(undefined);
        }}
        title="切换知识库？"
        description="切换知识库会开启新会话，当前会话会保留在列表中。"
        confirmText="继续切换"
        cancelText="取消"
        onConfirm={handleConfirmKbChange}
      />

      {/* 文本引用侧栏：切片原文 / 页码段落 / 相似度 */}
      {textSource && (
        <aside className="fixed inset-y-0 right-0 z-50 flex w-[380px] max-w-[90vw] flex-col border-l border-brand-100 bg-white/95 shadow-2xl backdrop-blur dark:border-brand-500/30 dark:bg-[#131c28]/95">
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-brand-100/80 px-4 py-3 dark:border-brand-500/30">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-brand-800 dark:text-brand-200" title={textSource.source.doc_name}>
                {textSource.source.doc_name}
              </p>
              <p className="mt-0.5 text-xs text-slate-400 dark:text-stone-500">
                引用 [{textSource.index}] · 相似度 {(textSource.source.score * 100).toFixed(0)}%
                {textSource.source.page_number
                  ? ` · 第 ${textSource.source.page_number} 页`
                  : typeof textSource.source.paragraph_index === "number"
                    ? ` · 第 ${textSource.source.paragraph_index + 1} 段`
                    : ""}
                {textSource.source.section ? ` · ${textSource.source.section}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTextSource(null)}
              aria-label="关闭溯源侧栏"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white/60 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-stone-300"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600 dark:text-stone-300">
              {textSource.source.snippet}
            </p>
          </div>
        </aside>
      )}

      {/* 音视频播放器弹窗 */}
      <MediaPlayerDialog
        source={mediaSource}
        onOpenChange={(open) => {
          if (!open) setMediaSource(null);
        }}
      />
    </div>
  );
}

function EmptyHint() {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
        <BookOpen className="h-6 w-6" aria-hidden />
      </div>
      <p className="mt-1 text-sm font-medium text-slate-600 dark:text-stone-300">
        向知识库提问
      </p>
      <p className="text-xs text-slate-400 dark:text-stone-500">
        发送第一条问题即可开始新会话
      </p>
    </div>
  );
}
