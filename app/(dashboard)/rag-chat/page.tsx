import { MessagesSquare } from "lucide-react";
import { RagChatView } from "@/components/rag-chat/chat-view";

/**
 * 智能问答（多模态 RAG）：整页高度交给聊天视图（消息流内滚），
 * 不用普通页面的 glass-panel 卡片堆叠布局。
 */
export default function Page() {
  return (
    <div className="glass-panel flex h-full min-h-0 flex-col overflow-hidden p-0">
      <div className="flex shrink-0 items-center gap-2 border-b border-brand-100/80 px-3 py-3 sm:px-5 dark:border-brand-500/30">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
          <MessagesSquare className="h-5 w-5" />
        </div>
        {/* min-w-0 让下面的副标题能真的截断，而不是把这一行撑宽 */}
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
            知识库问答
          </h1>
          <p className="mt-1.5 truncate text-sm text-slate-500 dark:text-stone-400">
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
