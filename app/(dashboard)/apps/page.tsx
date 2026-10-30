"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  LayoutGrid,
  Loader2,
  Plus,
  Share2,
  Sparkles,
  Workflow as WorkflowIcon,
} from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";

import {
  ApiError,
  createWorkflowApp,
  listWorkflowApps,
  listWorkflows,
  updateWorkflowApp,
} from "@/lib/api";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { AppShareDialog } from "@/components/workflow-app/app-share-dialog";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { WorkflowApp } from "@/types/workflow-app";
import type { WorkflowSummary } from "@/types/workflow";

export default function AppsPage() {
  const router = useRouter();
  const initialCtx = cachedOrgContext();
  const [canManage, setCanManage] = useState(
    Boolean(initialCtx?.is_superuser) ||
      initialCtx?.tenant_role === "owner" ||
      initialCtx?.tenant_role === "admin",
  );

  useEffect(() => {
    void loadOrgContext().then((ctx) => {
      setCanManage(
        Boolean(ctx?.is_superuser) ||
          ctx?.tenant_role === "owner" ||
          ctx?.tenant_role === "admin",
      );
    });
  }, []);

  const [apps, setApps] = useState<WorkflowApp[] | null>(null);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [workflows, setWorkflows] = useState<WorkflowSummary[] | null>(null);
  const [workflowId, setWorkflowId] = useState("");
  const [appName, setAppName] = useState("");
  const [appDescription, setAppDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [shareApp, setShareApp] = useState<WorkflowApp | null>(null);

  const load = useCallback(async () => {
    try {
      setError("");
      setApps(await listWorkflowApps(canManage));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载智能体失败，请刷新重试");
    }
  }, [canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const published = useMemo(
    () => (workflows ?? []).filter((wf) => wf.is_published),
    [workflows],
  );

  // 一个工作流只能创建一个智能体：已创建过的从下拉列表里移除。
  const usedWorkflowIds = useMemo(
    () =>
      new Set(
        (apps ?? [])
          .map((app) => app.workflow_id)
          .filter((id): id is number => typeof id === "number"),
      ),
    [apps],
  );
  const availablePublished = useMemo(
    () => published.filter((wf) => !usedWorkflowIds.has(wf.id)),
    [published, usedWorkflowIds],
  );

  // 列表接口在后端旧版本上没有 workflow_name，用工作流列表按 id 兜底；
  // 只有管理员能拿到 app.workflow_id，所以只给管理员拉一次。
  useEffect(() => {
    if (!canManage || workflows !== null) return;
    let cancelled = false;
    listWorkflows({ page_size: 100 })
      .then((res) => {
        if (!cancelled) setWorkflows(res.items);
      })
      .catch(() => {
        /* 兜底失败就不显示来源，不影响列表本身 */
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, workflows]);

  const workflowNameOf = (app: WorkflowApp): string | undefined =>
    app.workflow_name ||
    (workflows ?? []).find((wf) => wf.id === app.workflow_id)?.name;

  const openCreate = async () => {
    setCreateOpen(true);
    if (workflows !== null) return;
    try {
      const res = await listWorkflows({ page_size: 100 });
      setWorkflows(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载已发布工作流失败");
    }
  };

  const create = async () => {
    const id = Number(workflowId);
    if (!id || creating) return;
    setCreating(true);
    try {
      const app = await createWorkflowApp({
        workflow_id: id,
        name: appName.trim() || undefined,
        description: appDescription.trim() || undefined,
      });
      setCreateOpen(false);
      setWorkflowId("");
      setAppName("");
      setAppDescription("");
      await load();
      router.push(`/apps/${app.slug}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "创建智能体失败");
    } finally {
      setCreating(false);
    }
  };

  const syncVersion = async (app: WorkflowApp) => {
    setBusyId(app.id);
    try {
      await updateWorkflowApp(app.id, { refresh_version: true });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "同步版本失败");
    } finally {
      setBusyId(null);
    }
  };

  const toggleEnabled = async (app: WorkflowApp) => {
    setBusyId(app.id);
    try {
      await updateWorkflowApp(app.id, { is_enabled: !app.is_enabled });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新智能体状态失败");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
        <div className="w-fit">
          {/* 去掉原先的「工作流应用」眉标：标题本身就是「应用」，副标题那行属于重复。
              现在只剩「图标 + 标题」一行，图标与文字垂直居中，视觉重心落回标题上。 */}
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-warm ring-1 ring-inset ring-white/20">
              <LayoutGrid className="h-6 w-6" />
            </span>
            <h1 className="text-2xl font-bold leading-tight tracking-tight text-brand-800 dark:text-brand-200">
              智能体
            </h1>
          </div>
          <div className="mt-4">
            <span className="flex w-full items-center justify-center gap-2 rounded-full border border-brand-200/60 bg-white/70 px-4 py-1.5 text-xs font-medium tracking-wide text-slate-500 shadow-sm dark:border-brand-500/30 dark:bg-white/10 dark:text-stone-400">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand-500 dark:text-brand-400" aria-hidden />
              把已发布的工作流变成独立智能体：版本固定、可单独分享
            </span>
          </div>
        </div>
        {canManage && (
          <Button
            type="button"
            onClick={() => void openCreate()}
            className="h-10 shrink-0 px-4"
          >
            <Plus className="mr-1.5 h-4 w-4" /> 创建智能体
          </Button>
        )}
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-600 dark:bg-red-500/15 dark:text-red-300">
          {error}
        </p>
      )}

      {apps === null && !error && (
        <div className="flex items-center justify-center py-24 text-slate-400 dark:text-stone-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> 加载中…
        </div>
      )}
      {apps?.length === 0 && (
        <div className="glass-panel-dashed flex flex-col items-center justify-center py-20 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 dark:bg-brand-500/15">
            <LayoutGrid className="h-7 w-7 text-brand-600 dark:text-brand-300" />
          </div>
          <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
            还没有可用的智能体。
          </p>
          {canManage && (
            <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
              先发布一个工作流，再创建一个智能体。
            </p>
          )}
        </div>
      )}

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr))]">
        {apps?.map((app) => (
          <div
            key={app.id}
            className="glass-panel glass-panel-hover group relative flex flex-col p-4"
          >
            <Link
              href={`/apps/${app.slug}`}
              className="flex min-w-0 flex-1 flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              <div className="flex items-start gap-3.5">
                <IconTile icon={app.icon} name={app.name} />
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate text-base font-semibold leading-6 text-slate-800 dark:text-stone-100"
                    title={app.name}
                  >
                    {app.name}
                  </span>
                  <span
                    className={`mt-1 line-clamp-2 block text-xs leading-relaxed ${
                      app.description
                        ? "text-slate-500 dark:text-stone-400"
                        : "italic text-slate-400 dark:text-stone-500"
                    }`}
                    title={app.description || undefined}
                  >
                    {app.description || "未填写智能体说明"}
                  </span>
                  {workflowNameOf(app) ? (
                    <span
                      className="mt-2 inline-flex max-w-full items-center gap-1 rounded-md bg-slate-100/80 px-1.5 py-[3px] text-[11px] leading-4 text-slate-600 dark:bg-white/[0.07] dark:text-stone-200"
                      title={`来源工作流：${workflowNameOf(app)}`}
                    >
                      <WorkflowIcon className="h-3 w-3 shrink-0 text-slate-400 dark:text-stone-500" aria-hidden />
                      <span className="truncate">{workflowNameOf(app)}</span>
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="mt-auto pt-4">
                <div className="border-t border-slate-900/[0.07] dark:border-white/[0.07]" />
                <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <span className="truncate text-[11px] tabular-nums text-slate-400 dark:text-stone-500">
                    固定版本 v{app.version}
                  </span>
                  {!app.is_enabled && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2 py-[3px] text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-200/90 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      已停用
                    </span>
                  )}
                  {app.is_enabled && app.access_mode === "token" && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-[3px] text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      可公开访问
                    </span>
                  )}
                  <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-brand-600 dark:text-brand-300">
                    打开
                    <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </span>
                </div>
              </div>
            </Link>

            {canManage && (
              <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={busyId === app.id}
                  onClick={() => void syncVersion(app)}
                  className="rounded-lg px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-200"
                >
                  同步最新版本
                </button>
                <button
                  type="button"
                  disabled={busyId === app.id}
                  onClick={() => void toggleEnabled(app)}
                  className="rounded-lg px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-200"
                >
                  {app.is_enabled ? "停用" : "启用"}
                </button>
                <button
                  type="button"
                  onClick={() => setShareApp(app)}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 transition-colors hover:bg-brand-100 dark:bg-brand-500/15 dark:text-brand-300 dark:hover:bg-brand-500/25"
                >
                  <Share2 className="h-3.5 w-3.5" /> 分享与接入
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px]" />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>创建智能体</DialogTitle>
              <DialogDescription>
                智能体会固定当前已发布版本，编辑工作流不会影响它；发布新版本后可手动同步。
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300">
                  已发布工作流
                </label>
                <select
                  value={workflowId}
                  onChange={(e) => setWorkflowId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                >
                  <option value="">请选择工作流</option>
                  {availablePublished.map((wf) => (
                    <option key={wf.id} value={String(wf.id)}>
                      {wf.name}（v{wf.version}）
                    </option>
                  ))}
                </select>
                {workflows !== null && published.length === 0 && (
                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-300">
                    还没有已发布的工作流，请先在编辑器中发布。
                  </p>
                )}
                {workflows !== null &&
                  published.length > 0 &&
                  availablePublished.length === 0 && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-stone-400">
                      已发布的工作流都已创建过智能体，每个工作流只能创建一个。
                    </p>
                  )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300">
                  智能体名称 <span className="text-slate-400">（可选）</span>
                </label>
                <input
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="例如：销售数据助手"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300">
                  智能体说明 <span className="text-slate-400">（可选）</span>
                </label>
                <textarea
                  rows={3}
                  maxLength={200}
                  value={appDescription}
                  onChange={(e) => setAppDescription(e.target.value)}
                  placeholder="一句话说明这个智能体解决什么问题，例如：把客户反馈整理成工单摘要"
                  className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm leading-6 outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button
                type="button"
                disabled={!workflowId || creating}
                onClick={() => void create()}
              >
                {creating && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                创建
              </Button>
            </div>
          </DialogContent>
        </Dialog.Portal>
      </Dialog.Root>

      <AppShareDialog
        app={shareApp}
        open={Boolean(shareApp)}
        onOpenChange={(next) => {
          if (!next) setShareApp(null);
        }}
        onChanged={(updated?: WorkflowApp) => {
          if (updated) setShareApp(updated);
          return load();
        }}
      />
    </div>
  );
}
