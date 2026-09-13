"use client";

/**
 * 工作流列表页：卡片展示 + 新建对话框 + 删除。
 */
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2, Plus, Workflow as WorkflowIcon, Trash2 } from "lucide-react";

import { createWorkflow, deleteWorkflow, listWorkflows } from "@/lib/api";
import { ApiError } from "@/lib/api";
import { emptyGraph } from "@/components/workflow/dsl";
import type { WorkflowSummary } from "@/types/workflow";
import { NODE_TYPE_MAP } from "@/components/workflow/constants";

function defaultGraph() {
  const graph = emptyGraph();
  graph.nodes = [
    {
      id: "start_1",
      type: "start",
      title: "开始",
      position: { x: 120, y: 220 },
      data: { variables: [{ name: "query", type: "string", required: true, description: "用户输入" }] },
    },
    {
      id: "end_1",
      type: "end",
      title: "结束",
      position: { x: 560, y: 220 },
      data: { outputs: [{ name: "result", value: "" }] },
    },
  ];
  graph.edges = [
    { id: "edge_start_1_end_1", source: "start_1", target: "end_1", sourceHandle: null },
  ];
  return graph;
}

export default function WorkflowsPage() {
  const router = useRouter();
  const [list, setList] = useState<WorkflowSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (kw: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await listWorkflows({ keyword: kw || undefined });
      setList(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载工作流失败，请刷新重试");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(keyword);
  }, [load, keyword]);

  const onCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const wf = await createWorkflow({ name: newName.trim(), description: newDesc.trim(), graph_dsl: defaultGraph() });
      router.push(`/workflows/${wf.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "创建失败");
      setCreating(false);
    }
  };

  const onDelete = async (wf: WorkflowSummary) => {
    if (!window.confirm(`确定删除工作流「${wf.name}」及其全部运行记录吗？`)) return;
    try {
      await deleteWorkflow(wf.id);
      void load(keyword);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除失败");
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
          <WorkflowIcon className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-bold text-slate-800">工作流</h1>
          <p className="text-xs text-slate-500">可视化编排 AI 工作流：LLM、代码、HTTP、条件分支自由组合</p>
        </div>
        <div className="flex-1" />
        <input
          className="w-56 rounded-xl border border-slate-200 bg-white/70 px-3 py-2 text-sm outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          placeholder="搜索工作流…"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-warm transition hover:bg-brand-700"
        >
          <Plus className="h-4 w-4" />
          新建工作流
        </button>
      </header>

      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-2 text-sm text-red-600">{error}</p>}

      {loading ? (
        <div className="flex items-center justify-center py-24 text-slate-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> 加载中…
        </div>
      ) : list.length === 0 ? (
        <div className="glass-panel-dashed flex flex-col items-center justify-center rounded-2xl py-24 text-center">
          <WorkflowIcon className="mb-3 h-10 w-10 text-slate-300" />
          <p className="text-sm font-medium text-slate-600">{keyword ? "没有匹配的工作流" : "还没有工作流"}</p>
          <p className="mt-1 text-xs text-slate-400">点击右上角「新建工作流」，开始你的第一次可视化编排</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((wf) => {
            const meta = NODE_TYPE_MAP["code"];
            const Icon = meta.icon;
            void Icon;
            return (
              <div
                key={wf.id}
                className="glass-panel group cursor-pointer rounded-2xl p-4 transition hover:shadow-warm-lg"
                onClick={() => router.push(`/workflows/${wf.id}`)}
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-lg">{wf.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800">{wf.name}</p>
                    <p className="mt-0.5 line-clamp-2 min-h-8 text-xs leading-4 text-slate-500">{wf.description || "暂无描述"}</p>
                  </div>
                  <button
                    type="button"
                    title="删除"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDelete(wf);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 opacity-0 transition hover:bg-red-50 hover:text-red-500 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-3 flex items-center gap-2 text-[11px]">
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      wf.is_published ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {wf.is_published ? `已发布 v${wf.version}` : "草稿"}
                  </span>
                  <span className="text-slate-400">更新于 {new Date(wf.updated_at).toLocaleString("zh-CN")}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-right text-[11px] text-slate-400">共 {total} 个工作流</p>

      {/* 新建对话框 */}
      <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none">
            <Dialog.Title className="text-sm font-semibold text-slate-800">新建工作流</Dialog.Title>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">名称 *</label>
                <input
                  autoFocus
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                  value={newName}
                  placeholder="例如：客服工单智能分类"
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void onCreate()}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">描述</label>
                <textarea
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                  rows={3}
                  value={newDesc}
                  placeholder="这个工作流用来做什么？"
                  onChange={(e) => setNewDesc(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600" onClick={() => setCreateOpen(false)}>
                取消
              </button>
              <button
                type="button"
                disabled={creating || !newName.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                onClick={() => void onCreate()}
              >
                {creating && <Loader2 className="h-3 w-3 animate-spin" />}
                创建并进入编辑器
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
