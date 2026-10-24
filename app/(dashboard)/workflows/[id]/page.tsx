"use client";

/**
 * 工作流编辑器页：加载工作流详情并进入全屏编辑器。
 */
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import WorkflowEditor from "@/components/workflow/WorkflowEditor";
import { getCopilotSession, getWorkflow } from "@/lib/api";
import { ApiError } from "@/lib/api";
import type { CopilotSession, WorkflowDetail } from "@/types/workflow";

export default function WorkflowEditorPage({ params }: { params: { id: string } }) {
  const id = params.id;
  const [workflow, setWorkflow] = useState<WorkflowDetail | null>(null);
  const [copilotSession, setCopilotSession] = useState<CopilotSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getWorkflow(id)
      .then((wf) => {
        if (!cancelled) setWorkflow(wf);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "加载工作流失败");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get("copilot");
    if (!sessionId) return;
    let cancelled = false;
    getCopilotSession(sessionId)
      .then((session) => {
        if (!cancelled) setCopilotSession(session);
      })
      .catch(() => {
        // 会话查不到不阻塞编辑器；用户可以继续编辑骨架草稿
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-2">
        <p className="text-sm text-red-500 dark:text-red-400">{error}</p>
        <a href="/workflows" className="text-xs text-brand-600 dark:text-brand-300 hover:underline">
          返回工作流列表
        </a>
      </div>
    );
  }

  if (!workflow) {
    return (
    <div className="flex h-screen items-center justify-center text-slate-400 dark:text-stone-500">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" /> 加载工作流…
    </div>
    );
  }

  return <WorkflowEditor initialWorkflow={workflow} copilotSession={copilotSession} />;
}
