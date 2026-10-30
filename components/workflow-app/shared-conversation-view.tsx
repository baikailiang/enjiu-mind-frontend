"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { ApiError, fetchSharedConversation } from "@/lib/api";
import { AgentLogoMark } from "@/components/shared/agent-marks";
import type { SharedConversation } from "@/types/workflow-app";

function safeColor(value: string): string {
  const text = (value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(text) ? text : "#0f766e";
}

export function SharedConversationView({ token }: { token: string }) {
  const [data, setData] = useState<SharedConversation | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchSharedConversation(token)
      .then((value) => {
        if (!cancelled) setData(value);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : "分享链接不存在或已失效",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const en = data?.app.locale === "en-US";

  if (error) {
    return (
      <div className="mx-auto mt-16 w-full max-w-md rounded-2xl border border-slate-200 bg-white/90 px-5 py-6 text-center shadow-warm dark:border-white/10 dark:bg-[#131c28]">
        <p className="text-sm font-semibold text-slate-700 dark:text-stone-200">
          {en ? "Unable to open this conversation" : "无法打开这段对话"}
        </p>
        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
          {error}
        </p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400 dark:text-stone-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {en ? "Loading conversation…" : "加载对话…"}
      </div>
    );
  }

  const app = data.app;
  const statusText: Record<string, string> = en
    ? { running: "Running", succeeded: "Completed", failed: "Failed", stopped: "Stopped" }
    : { running: "运行中", succeeded: "已完成", failed: "运行失败", stopped: "已停止" };
  const labels = en
    ? {
        thinking: "Thinking",
        sources: "Sources",
        execution: "Execution details",
        empty: "This conversation is empty.",
        readonly: "Read-only share · content provided by the conversation starter",
        validUntil: "valid until",
      }
    : {
        thinking: "思考过程",
        sources: "知识来源",
        execution: "执行详情",
        empty: "这段对话还没有内容。",
        readonly: "只读分享 · 内容由对话发起者提供",
        validUntil: "前有效",
      };
  const theme = safeColor(app.theme_color);
  const titleColor = /^#[0-9a-f]{6}$/i.test(app.header_text_color || "")
    ? app.header_text_color
    : "#ffffff";

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
      <header
        className="flex items-center gap-2.5 rounded-2xl px-4 py-3 text-white shadow-warm"
        style={{ background: `linear-gradient(90deg, ${theme}, ${theme}b3)` }}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/20 text-lg">
          {app.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={app.logo_url} alt="" className="h-full w-full object-cover" />
          ) : app.icon && app.icon !== "🧩" ? (
            app.icon
          ) : (
            <AgentLogoMark className="h-full w-full" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-sm font-semibold"
            style={{ color: titleColor }}
          >
            {app.name}
          </p>
          <p className="truncate text-[11px] opacity-80">
            {app.description || "对话记录（只读）"}
          </p>
        </div>
      </header>

      <main className="mt-4 space-y-3">
        {data.messages.map((message, index) =>
          message.role === "user" ? (
            <div key={`u-${index}`} className="flex justify-end">
              <div
                className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md px-3.5 py-2.5 text-sm leading-6 text-white"
                style={{ backgroundColor: theme }}
              >
                {message.content}
              </div>
            </div>
          ) : (
            <div key={`a-${index}`} className="flex justify-start">
              <div className="max-w-[92%] rounded-2xl rounded-tl-md border border-slate-200 bg-white/90 px-3.5 py-2.5 shadow-warm dark:border-white/10 dark:bg-[#131c28]">
                {message.reasoning_content && (
                  <details className="mb-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/5">
                    <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 dark:text-stone-400">
                      {labels.thinking}（{message.reasoning_content.length}）
                    </summary>
                    <pre className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                      {message.reasoning_content}
                    </pre>
                  </details>
                )}
                <div className="rag-markdown text-sm leading-6 text-slate-800 dark:text-stone-100">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {message.content}
                  </ReactMarkdown>
                </div>
                {message.knowledge_sources && message.knowledge_sources.length > 0 && (
                  <details className="mt-2 rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/5">
                    <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 dark:text-stone-400">
                      {labels.sources}（{message.knowledge_sources.length}）
                    </summary>
                    <div className="mt-1.5 space-y-2">
                      {message.knowledge_sources.map((source, sourceIndex) => (
                        <div key={`${source.filename || "source"}-${sourceIndex}`}>
                          <p className="text-[11px] font-medium text-slate-600 dark:text-stone-300">
                            {source.filename || `来源 ${sourceIndex + 1}`}
                          </p>
                          <p className="mt-0.5 line-clamp-4 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                            {source.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {message.execution_steps && message.execution_steps.length > 0 && (
                  <details className="mt-2 rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/5">
                    <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 dark:text-stone-400">
                      {labels.execution}（{message.execution_steps.length}）
                    </summary>
                    <ol className="mt-1.5 space-y-1">
                      {message.execution_steps.map((step, stepIndex) => (
                        <li
                          key={`${step.title}-${stepIndex}`}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="min-w-0 truncate text-slate-600 dark:text-stone-300">
                            {step.title}
                          </span>
                          <span className="shrink-0 text-slate-400 dark:text-stone-500">
                            {statusText[step.status] || step.status} · {step.elapsed_ms}ms
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            </div>
          ),
        )}
        {data.messages.length === 0 && (
          <p className="py-10 text-center text-sm text-slate-400 dark:text-stone-500">
            {labels.empty}
          </p>
        )}
      </main>

      {app.disclaimer_text && (
        <p className="mt-6 px-2 text-center text-[11px] leading-5 text-slate-400 dark:text-stone-500">
          {app.disclaimer_text}
        </p>
      )}
      <p className="mt-3 px-2 text-center text-[11px] text-slate-400 dark:text-stone-500">
        {labels.readonly}
        {data.expires_at
          ? ` · ${new Date(data.expires_at).toLocaleDateString()} ${labels.validUntil}`
          : ""}
      </p>
    </div>
  );
}
