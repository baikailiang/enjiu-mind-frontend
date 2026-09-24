import { MessagesSquare } from "lucide-react";
import { RagChatView } from "@/components/rag-chat/chat-view";

/**
 * 智能问答（多模态 RAG）：整页高度交给聊天视图（消息流内滚），
 * 不用普通页面的 glass-panel 卡片堆叠布局。
 */
export default function Page() {
  return (
    <div className="glass-panel flex h-full min-h-0 flex-col overflow-hidden p-0">
      <div className="flex shrink-0 items-center gap-2 border-b border-brand-100/80 dark:border-brand-500/30 px-5 py-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-100 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300">
          <MessagesSquare className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-brand-800 dark:text-brand-200">智能问答</h1>
          <p className="text-xs text-slate-400 dark:text-stone-500">
            基于知识库的多模态检索问答，支持音视频片段定位与原文溯源
          </p>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <RagChatView />
      </div>
    </div>
  );
}
