import type { RagSource } from "@/lib/api";

export type RagMessageStatus =
  | "streaming"
  | "completed"
  | "empty"
  | "failed"
  | "stopped";

/** 一条对话消息；id 在服务端 meta 到达前是前端临时 id，之后换成 serverId */
export interface RagChatMessage {
  id: string | number;
  serverId?: number;
  role: "user" | "assistant";
  content: string;
  /** assistant 消息的引用源（服务端 sources 事件/历史消息） */
  sources?: RagSource[];
  /** 仍在流式接收中 */
  streaming?: boolean;
  status?: RagMessageStatus;
  /** 本轮生成失败的提示（正文可能已有部分内容） */
  error?: string | null;
  /** done 事件的统计 */
  elapsedMs?: number | null;
  createdAt: number;
}

export interface RagConversation {
  id: number;
  title: string;
  kb_id: number | null;
  kb_name: string;
  turn_count: number;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
}

export function messageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 旧版本把整段消息存在这里；新版本只存最后会话 id，旧键在首次加载时清理。 */
export const LEGACY_SESSION_STORAGE_KEY = "enjiu_rag_chat_session_v1";

export function lastConversationKey(tenantId: number, userId: number): string {
  return `enjiu_rag_last_conversation_v1:${tenantId}:${userId}`;
}
