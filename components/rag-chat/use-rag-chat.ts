"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { streamRagChat, type RagSource } from "@/lib/api";
import {
  messageId,
  SESSION_STORAGE_KEY,
  type RagChatMessage,
} from "@/components/rag-chat/types";

/**
 * RAG 问答会话状态：消息流、停止生成、重新生成、清空与 localStorage 持久化。
 * 会话只存前端——后端不建会话表（零破坏约束），历史作为上下文随请求回传。
 */

function loadSession(): RagChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw) as RagChatMessage[];
    if (!Array.isArray(data)) return [];
    // 恢复时不可能还挂着流：历史里 streaming 的消息按中断处理
    return data.map((message) =>
      message.streaming ? { ...message, streaming: false } : message
    );
  } catch {
    return [];
  }
}

export function useRagChat(kbId: number | null) {
  const [messages, setMessages] = useState<RagChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  // send / regenerate 里要读「当前消息」拼上下文，但不能依赖 state 闭包
  // （回调可能在批更新间隙触发），用 ref 镜像一份
  const messagesRef = useRef<RagChatMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // 持久化（跳过仍在流式中的空壳）
  useEffect(() => {
    try {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // 存储满 / 隐私模式：会话不持久化也能正常用
    }
  }, [messages]);

  const patchMessage = useCallback(
    (id: string, patch: Partial<RagChatMessage> | ((m: RagChatMessage) => Partial<RagChatMessage>)) => {
      setMessages((prev) =>
        prev.map((message) =>
          message.id === id
            ? { ...message, ...(typeof patch === "function" ? patch(message) : patch) }
            : message
        )
      );
    },
    []
  );

  /** 发起一轮问答：history 只带已结束的轮次（本轮 user 消息不计入） */
  const run = useCallback(
    async (query: string, historyForContext: RagChatMessage[]) => {
      const assistantId = messageId();
      setStreaming(true);
      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          streaming: true,
          error: null,
          createdAt: Date.now(),
        },
      ]);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        await streamRagChat(
          {
            query,
            kb_id: kbId,
            history: historyForContext
              .filter((m) => !m.streaming && m.content && !m.error)
              .slice(-12)
              .map((m) => ({ role: m.role, content: m.content })),
          },
          {
            onSources: (sources: RagSource[]) =>
              patchMessage(assistantId, { sources }),
            onDelta: (delta: string) =>
              patchMessage(assistantId, (m) => ({ content: m.content + delta })),
            onDone: (stats) =>
              patchMessage(assistantId, {
                streaming: false,
                elapsedMs: stats.elapsed_ms ?? null,
                empty: Boolean(stats.empty),
              }),
            onError: (message, detail) =>
              patchMessage(assistantId, (m) => ({
                error: m.error ?? `${message}${detail ? `（${detail}）` : ""}`,
                streaming: false,
              })),
          },
          controller.signal
        );
      } catch (err) {
        // streamSSE 对中断（AbortError）走 onDone；这里是其余异常的兜底
        patchMessage(assistantId, (m) => ({
          error: m.error ?? (err instanceof Error ? err.message : "连接中断"),
          streaming: false,
        }));
      } finally {
        // 连接自然结束或被中断：消息统一按「已结束」收尾
        patchMessage(assistantId, { streaming: false });
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [kbId, patchMessage]
  );

  const send = useCallback(
    (query: string) => {
      const text = query.trim();
      if (!text || streaming) return;
      const historyForContext = messagesRef.current;
      const userMessage: RagChatMessage = {
        id: messageId(),
        role: "user",
        content: text,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, userMessage]);
      void run(text, historyForContext);
    },
    [run, streaming]
  );

  /** 停止生成：断开 SSE，消息保留已生成的部分并标记中断 */
  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /** 重新生成：删掉最后一条 assistant 回答，用同一个问题再问一轮 */
  const regenerate = useCallback(() => {
    if (streaming) return;
    const current = messagesRef.current;
    const lastAssistantIndex = current.map((m) => m.role).lastIndexOf("assistant");
    if (lastAssistantIndex === -1) return;
    const lastUser = [...current.slice(0, lastAssistantIndex)]
      .reverse()
      .find((m) => m.role === "user");
    if (!lastUser) return;
    const remaining = current.slice(0, lastAssistantIndex);
    setMessages(remaining);
    void run(lastUser.content, remaining);
  }, [run, streaming]);

  const clear = useCallback(() => {
    if (streaming) abortRef.current?.abort();
    setMessages([]);
    try {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // 忽略
    }
  }, [streaming]);

  // 组件卸载时断开在途连接
  useEffect(() => () => abortRef.current?.abort(), []);

  // 首次挂载恢复历史会话
  useEffect(() => {
    setMessages(loadSession());
  }, []);

  return { messages, streaming, send, stop, regenerate, clear };
}
