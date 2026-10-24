"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteRagConversation,
  getRagConversation,
  listRagConversations,
  listRagMessages,
  regenerateRagMessage,
  renameRagConversation,
  streamRagMessage,
  type RagConversationOut,
  type RagMessageOut,
  type RagSource,
} from "@/lib/api";
import { cachedOrgContext } from "@/lib/org-context";
import {
  LEGACY_SESSION_STORAGE_KEY,
  lastConversationKey,
  messageId,
  type RagChatMessage,
  type RagConversation,
  type RagMessageStatus,
} from "@/components/rag-chat/types";

/**
 * RAG 问答会话状态：服务端是唯一事实来源。
 *
 * localStorage 只保存「当前用户 + 当前租户最后打开的会话 id」；消息正文、引用源
 * 全部从服务端加载，避免刷新丢会话、换账号串会话和多标签互相覆盖。
 */

function conversationStorageKey(): string | null {
  if (typeof window === "undefined") return null;
  const context = cachedOrgContext();
  if (!context) return null;
  return lastConversationKey(context.tenant_id, context.user_id);
}

function readLastConversationId(): number | null {
  const key = conversationStorageKey();
  if (!key) return null;
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeLastConversationId(conversationId: number): void {
  const key = conversationStorageKey();
  if (!key) return;
  try {
    window.localStorage.setItem(key, String(conversationId));
  } catch {
    // 存储满 / 隐私模式：不影响服务端会话使用
  }
}

function clearLastConversationId(): void {
  const key = conversationStorageKey();
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 忽略
  }
}

function mapServerMessage(message: RagMessageOut): RagChatMessage {
  const createdAt = Date.parse(message.created_at);
  return {
    id: message.id,
    serverId: message.id,
    role: message.role,
    content: message.content,
    sources: message.sources ?? [],
    streaming: message.status === "streaming",
    status: message.status,
    error: message.error,
    elapsedMs: message.elapsed_ms,
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
  };
}

function mapServerConversation(conversation: RagConversationOut): RagConversation {
  return conversation;
}

export function useRagChat(kbId: number | null) {
  const [conversations, setConversations] = useState<RagConversation[]>([]);
  const [conversation, setConversation] = useState<RagConversation | null>(null);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<RagChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [ready, setReady] = useState(false);
  const [listError, setListError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const messagesRef = useRef<RagChatMessage[]>([]);
  const conversationIdRef = useRef<number | null>(null);
  const conversationsRef = useRef<RagConversation[]>([]);
  const streamingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const draftConversationIdRef = useRef<string | null>(null);
  const activeAssistantRef = useRef<string | number | null>(null);
  // 切换会话/新建会话/停止时递增；旧流晚到的回调不得再改当前界面
  const streamEpochRef = useRef(0);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    conversationIdRef.current = conversationId;
  }, [conversationId]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);
  useEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  const patchMessage = useCallback(
    (
      id: string | number,
      patch:
        | Partial<RagChatMessage>
        | ((message: RagChatMessage) => Partial<RagChatMessage>)
    ) => {
      setMessages((prev) =>
        prev.map((message) =>
          message.id === id
            ? {
                ...message,
                ...(typeof patch === "function" ? patch(message) : patch),
              }
            : message
        )
      );
    },
    []
  );

  const refreshConversations = useCallback(async (): Promise<RagConversation[]> => {
    const page = await listRagConversations({ page: 1, pageSize: 50 });
    const items = page.items.map(mapServerConversation);
    conversationsRef.current = items;
    setConversations(items);
    setListError(false);
    setConversation((prev) =>
      prev ? items.find((item) => item.id === prev.id) ?? prev : prev
    );
    return items;
  }, []);

  const loadMessages = useCallback(async (id: number): Promise<void> => {
    const page = await listRagMessages(id, { limit: 50 });
    setMessages(page.items.map(mapServerMessage));
    setHasMore(page.has_more);
    setNextBeforeId(page.next_before_id);
  }, []);

  const resetConversationState = useCallback(() => {
    conversationIdRef.current = null;
    setConversationId(null);
    setConversation(null);
    setMessages([]);
    setHasMore(false);
    setNextBeforeId(null);
    draftConversationIdRef.current = null;
    activeAssistantRef.current = null;
  }, []);

  const loadConversation = useCallback(
    async (id: number): Promise<void> => {
      streamEpochRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      streamingRef.current = false;
      setStreaming(false);
      setMessages([]);
      setHasMore(false);
      setNextBeforeId(null);
      const [detail, page] = await Promise.all([
        getRagConversation(id),
        listRagMessages(id, { limit: 50 }),
      ]);
      conversationIdRef.current = detail.id;
      setConversationId(detail.id);
      setConversation(mapServerConversation(detail));
      setMessages(page.items.map(mapServerMessage));
      setHasMore(page.has_more);
      setNextBeforeId(page.next_before_id);
      draftConversationIdRef.current = null;
      activeAssistantRef.current = null;
      writeLastConversationId(detail.id);
      setReady(true);
    },
    []
  );

  const refreshCurrent = useCallback(async (): Promise<void> => {
    const id = conversationIdRef.current;
    if (!id || streamingRef.current) return;
    try {
      const detail = await getRagConversation(id);
      setConversation(mapServerConversation(detail));
      await loadMessages(id);
    } catch {
      // 会话被删 / 网络抖动：保留当前界面，等用户手动刷新或切换
    }
  }, [loadMessages]);

  // 首次加载：清理旧版消息缓存，恢复最后打开的会话；没有则落到最近一个
  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
    } catch {
      // 忽略
    }
    let alive = true;
    void (async () => {
      try {
        const items = await refreshConversations();
        if (!alive) return;
        const wanted = readLastConversationId();
        const target = items.find((item) => item.id === wanted) ?? items[0];
        if (target) {
          await loadConversation(target.id);
        } else if (alive) {
          setReady(true);
        }
      } catch {
        if (alive) {
          setListError(true);
          setReady(true);
        }
      }
    })();
    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, [loadConversation, refreshConversations]);

  // 另一个窗口在生成 / 页面刷新时留下的 streaming 消息：轮询到服务端收尾
  const hasStreamingMessage = messages.some((message) => message.streaming);
  useEffect(() => {
    const id = conversationId;
    if (!id || streaming || !hasStreamingMessage) return;
    const timer = window.setInterval(() => {
      if (!streamingRef.current) void loadMessages(id);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [conversationId, streaming, hasStreamingMessage, loadMessages]);

  // 多标签 / 切回页面：服务端是事实来源，重新拉一次列表与当前会话
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === "hidden" || streamingRef.current) return;
      void refreshConversations().catch(() => {});
      void refreshCurrent();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [refreshConversations, refreshCurrent]);

  const finishStreaming = useCallback(() => {
    streamingRef.current = false;
    setStreaming(false);
    abortRef.current = null;
    activeAssistantRef.current = null;
  }, []);

  const send = useCallback(
    async (rawQuery: string): Promise<void> => {
      const query = rawQuery.trim();
      if (!query || streamingRef.current) return;
      const currentId = conversationIdRef.current;
      const isNew = currentId == null;
      if (isNew && !draftConversationIdRef.current) {
        draftConversationIdRef.current = messageId();
      }
      const draftId = draftConversationIdRef.current;
      const clientMessageId = messageId();
      const userTempId = messageId();
      const assistantTempId = messageId();
      let assistantKey: string | number = assistantTempId;
      activeAssistantRef.current = assistantTempId;

      const userMessage: RagChatMessage = {
        id: userTempId,
        role: "user",
        content: query,
        status: "completed",
        createdAt: Date.now(),
      };
      const assistantMessage: RagChatMessage = {
        id: assistantTempId,
        role: "assistant",
        content: "",
        sources: [],
        streaming: true,
        status: "streaming",
        error: null,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, userMessage, assistantMessage]);
      streamingRef.current = true;
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;
      const epoch = ++streamEpochRef.current;

      const reloadAfterError = () => {
        const id = conversationIdRef.current;
        if (!id) {
          void refreshConversations().catch(() => {});
          return;
        }
        window.setTimeout(() => {
          if (!streamingRef.current) {
            void loadMessages(id).catch(() => {});
          }
        }, 400);
      };

      try {
        await streamRagMessage(
          {
            ...(isNew
              ? { client_conversation_id: draftId ?? undefined, kb_id: kbId }
              : { conversation_id: currentId }),
            query,
            client_message_id: clientMessageId,
          },
          {
            onMeta: (meta) => {
              if (streamEpochRef.current !== epoch) return;
              assistantKey = meta.assistant_message_id;
              activeAssistantRef.current = meta.assistant_message_id;
              if (isNew) {
                draftConversationIdRef.current = null;
                conversationIdRef.current = meta.conversation_id;
                setConversationId(meta.conversation_id);
                writeLastConversationId(meta.conversation_id);
              }
              setMessages((prev) =>
                prev.map((message) => {
                  if (message.id === userTempId) {
                    return {
                      ...message,
                      id: meta.user_message_id,
                      serverId: meta.user_message_id,
                    };
                  }
                  if (message.id === assistantTempId) {
                    return {
                      ...message,
                      id: meta.assistant_message_id,
                      serverId: meta.assistant_message_id,
                    };
                  }
                  return message;
                })
              );
              void refreshConversations()
                .then((items) => {
                  if (streamEpochRef.current !== epoch) return;
                  const next = items.find((item) => item.id === meta.conversation_id);
                  if (next) setConversation(next);
                  else {
                    void getRagConversation(meta.conversation_id)
                      .then((detail) => {
                        if (streamEpochRef.current === epoch) {
                          setConversation(mapServerConversation(detail));
                        }
                      })
                      .catch(() => {});
                  }
                })
                .catch(() => {});
            },
            onSources: (sources: RagSource[]) => {
              if (streamEpochRef.current === epoch) patchMessage(assistantKey, { sources });
            },
            onDelta: (delta) => {
              if (streamEpochRef.current !== epoch) return;
              patchMessage(assistantKey, (message) => ({
                content: message.content + delta,
                streaming: true,
                status: "streaming",
              }));
            },
            onDone: (stats) => {
              if (streamEpochRef.current !== epoch) return;
              const status =
                (stats.status as RagMessageStatus | undefined) ??
                (stats.empty ? "empty" : stats.error ? "failed" : "completed");
              patchMessage(assistantKey, {
                streaming: false,
                status,
                elapsedMs: stats.elapsed_ms ?? null,
              });
              finishStreaming();
              void refreshConversations().catch(() => {});
            },
            onError: (message, detail) => {
              if (streamEpochRef.current !== epoch) return;
              patchMessage(assistantKey, (current) => ({
                error: current.error ?? `${message}${detail ? `（${detail}）` : ""}`,
                streaming: false,
                status: "failed",
              }));
              finishStreaming();
              reloadAfterError();
            },
          },
          controller.signal
        );
      } catch (error) {
        if (streamEpochRef.current === epoch) {
          patchMessage(assistantKey, (message) => ({
            error:
              message.error ??
              (error instanceof Error ? error.message : "连接中断"),
            streaming: false,
            status: "failed",
          }));
          finishStreaming();
          reloadAfterError();
        }
      } finally {
        if (streamEpochRef.current === epoch) {
          patchMessage(assistantKey, { streaming: false });
          finishStreaming();
        }
      }
    },
    [
      finishStreaming,
      kbId,
      loadMessages,
      patchMessage,
      refreshConversations,
    ]
  );

  const stop = useCallback(() => {
    const assistantId = activeAssistantRef.current;
    streamEpochRef.current += 1;
    abortRef.current?.abort();
    if (assistantId != null) {
      patchMessage(assistantId, { streaming: false, status: "stopped" });
    }
    finishStreaming();
    const id = conversationIdRef.current;
    if (id) {
      window.setTimeout(() => {
        if (!streamingRef.current) void loadMessages(id).catch(() => {});
      }, 800);
    }
  }, [finishStreaming, loadMessages, patchMessage]);

  const regenerate = useCallback(
    async (assistantId: number): Promise<void> => {
      const id = conversationIdRef.current;
      if (!id || streamingRef.current) return;
      const target = messagesRef.current.find(
        (message) => message.role === "assistant" && message.serverId === assistantId
      );
      if (!target) return;

      activeAssistantRef.current = assistantId;
      patchMessage(assistantId, {
        content: "",
        sources: [],
        streaming: true,
        status: "streaming",
        error: null,
        elapsedMs: null,
      });
      streamingRef.current = true;
      setStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;
      const epoch = ++streamEpochRef.current;

      const reloadWithNotice = (notice: string) => {
        window.setTimeout(() => {
          if (streamingRef.current) return;
          void (async () => {
            try {
              const page = await listRagMessages(id, { limit: 50 });
              const next = page.items.map(mapServerMessage);
              const index = next.findIndex((message) => message.serverId === assistantId);
              if (index >= 0 && next[index].content) {
                next[index] = { ...next[index], error: notice };
              }
              setMessages(next);
              setHasMore(page.has_more);
              setNextBeforeId(page.next_before_id);
            } catch {
              // 恢复失败时保留当前错误提示
            }
          })();
        }, 500);
      };

      try {
        await regenerateRagMessage(
          id,
          assistantId,
          {
            onMeta: () => {
              if (streamEpochRef.current !== epoch) return;
              void refreshConversations().catch(() => {});
            },
            onSources: (sources: RagSource[]) => {
              if (streamEpochRef.current === epoch) {
                patchMessage(assistantId, { sources });
              }
            },
            onDelta: (delta) => {
              if (streamEpochRef.current !== epoch) return;
              patchMessage(assistantId, (message) => ({
                content: message.content + delta,
                streaming: true,
                status: "streaming",
              }));
            },
            onDone: (stats) => {
              if (streamEpochRef.current !== epoch) return;
              const status =
                (stats.status as RagMessageStatus | undefined) ??
                (stats.empty ? "empty" : stats.error ? "failed" : "completed");
              patchMessage(assistantId, {
                streaming: false,
                status,
                elapsedMs: stats.elapsed_ms ?? null,
              });
              finishStreaming();
              void refreshConversations().catch(() => {});
            },
            onError: (message, detail) => {
              if (streamEpochRef.current !== epoch) return;
              const notice = `${message}${detail ? `（${detail}）` : ""}`;
              patchMessage(assistantId, (current) => ({
                error: current.error ?? notice,
                streaming: false,
                status: "failed",
              }));
              finishStreaming();
              reloadWithNotice(notice);
            },
          },
          controller.signal
        );
      } catch (error) {
        if (streamEpochRef.current === epoch) {
          const notice = error instanceof Error ? error.message : "重新生成中断";
          patchMessage(assistantId, {
            error: notice,
            streaming: false,
            status: "failed",
          });
          finishStreaming();
          reloadWithNotice(notice);
        }
      } finally {
        if (streamEpochRef.current === epoch) {
          patchMessage(assistantId, { streaming: false });
          finishStreaming();
        }
      }
    },
    [finishStreaming, patchMessage, refreshConversations]
  );

  const newConversation = useCallback(() => {
    streamEpochRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    streamingRef.current = false;
    setStreaming(false);
    resetConversationState();
  }, [resetConversationState]);

  const selectConversation = useCallback(
    async (id: number): Promise<void> => {
      if (conversationIdRef.current === id && !streamingRef.current) return;
      await loadConversation(id);
    },
    [loadConversation]
  );

  const renameConversation = useCallback(
    async (id: number, title: string): Promise<void> => {
      const updated = await renameRagConversation(id, title);
      const next = mapServerConversation(updated);
      conversationsRef.current = conversationsRef.current.map((item) =>
        item.id === id ? next : item
      );
      setConversations(conversationsRef.current);
      setConversation((prev) => (prev?.id === id ? next : prev));
    },
    []
  );

  const deleteConversation = useCallback(
    async (id: number): Promise<void> => {
      await deleteRagConversation(id);
      const items = await refreshConversations();
      if (conversationIdRef.current !== id) return;
      if (items.length > 0) {
        await loadConversation(items[0].id);
      } else {
        resetConversationState();
        clearLastConversationId();
        setReady(true);
      }
    },
    [loadConversation, refreshConversations, resetConversationState]
  );

  const loadOlder = useCallback(async (): Promise<void> => {
    const id = conversationIdRef.current;
    if (!id || nextBeforeId == null || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await listRagMessages(id, {
        beforeId: nextBeforeId,
        limit: 50,
      });
      const older = page.items.map(mapServerMessage);
      setMessages((prev) => {
        const seen = new Set(prev.map((message) => message.id));
        return [...older.filter((message) => !seen.has(message.id)), ...prev];
      });
      setHasMore(page.has_more);
      setNextBeforeId(page.next_before_id);
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, nextBeforeId]);

  return {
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
  };
}
