import type { RagSource } from "@/lib/api";

/** 一条对话消息（会话只存前端，不上传后端） */
export interface RagChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** assistant 消息的引用源（sources 事件到达后填充） */
  sources?: RagSource[];
  /** 仍在流式接收中 */
  streaming?: boolean;
  /** 本轮生成失败的提示（正文可能已有部分内容） */
  error?: string | null;
  /** done 事件的统计 */
  elapsedMs?: number | null;
  /** 本轮检索为空（兜底话术） */
  empty?: boolean;
  createdAt: number;
}

export function messageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 会话持久化的 localStorage 键 */
export const SESSION_STORAGE_KEY = "enjiu_rag_chat_session_v1";
