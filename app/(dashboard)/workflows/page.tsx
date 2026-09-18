"use client";

/**
 * 工作流列表页：卡片展示 + 新建对话框 + 删除。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2, Plus, Search, Sparkles, Workflow as WorkflowIcon, Trash2 } from "lucide-react";

import { createWorkflow, deleteWorkflow, listWorkflows } from "@/lib/api";
import { ApiError } from "@/lib/api";
import { emptyGraph } from "@/components/workflow/dsl";
import type { WorkflowSummary } from "@/types/workflow";
import { NODE_TYPE_MAP } from "@/components/workflow/constants";

/** 卡片图标的候选池 */
const ICON_PALETTE = ["🧩", "🤖", "📊", "📝", "🔍", "🧠", "⚙️", "📚", "🎯", "🔄", "💬", "📈"];

/** 后端没挑过图标时落库的那个默认值（见 app/schemas/workflow.py 的 WorkflowCreate） */
const DEFAULT_WORKFLOW_ICON = "🧩";

/**
 * 从候选池里挑一个当前用得最少的（并列取靠前的）。
 *
 * 为什么不是「按 id 取模」：候选池 12 个，8 条工作流按哈希分，
 * 生日问题摆在那儿——大概率出现两张一样的卡，「一眼区分」就白做了。
 * 按用量最少来分，只要条数不超过候选数就不会重复。
 */
function leastUsedIcon(used: Map<string, number>): string {
  let best = ICON_PALETTE[0];
  let bestCount = Number.POSITIVE_INFINITY;
  for (const candidate of ICON_PALETTE) {
    const count = used.get(candidate) ?? 0;
    if (count < bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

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

  /**
   * 每张卡显示哪个图标。
   *
   * 库里 icon 的默认值是统一的 🧩（后端 WorkflowCreate 的默认），而创建时前端没传，
   * 所以列表里每张卡长得一样。这里在**展示层**给没挑过图标的工作流补一个不重复的：
   * 按 id 顺序（不跟列表排序、编辑走——编辑只改 updated_at，不该换图标）逐个从候选池
   * 取用得最少的那个。以后用户/后端挑过的（值不是默认 🧩）一律原样用它的。
   */
  const iconOf = useMemo(() => {
    const used = new Map<string, number>();
    const assigned = new Map<number, string>();
    for (const wf of [...list].sort((a, b) => a.id - b.id)) {
      const stored = (wf.icon ?? "").trim();
      const icon = stored && stored !== DEFAULT_WORKFLOW_ICON ? stored : leastUsedIcon(used);
      used.set(icon, (used.get(icon) ?? 0) + 1);
      assigned.set(wf.id, icon);
    }
    return assigned;
  }, [list]);

  /** 新建时顺手把图标也落库：分一个还没被用到的，这条工作流从此有自己的标记 */
  const nextIcon = useMemo(() => {
    const used = new Map<string, number>();
    for (const icon of iconOf.values()) used.set(icon, (used.get(icon) ?? 0) + 1);
    return leastUsedIcon(used);
  }, [iconOf]);

  const onCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const wf = await createWorkflow({
        name: newName.trim(),
        description: newDesc.trim(),
        icon: nextIcon,
        graph_dsl: defaultGraph(),
      });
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

  /* 页头的壳按 App 里既有的那一套来（工作台/智库空间/智能体/系统设置都是这么写的）：
     glass-panel 包一层 + 标题走 text-2xl font-bold brand-800 + 图标内联。
     原来这里是「悬空标题 + 紧贴下面的一行长副标题」，既没跟其它页对齐，
     那行副标题又长又密（"LLM、代码、HTTP、条件分支自由组合"），所以换成一句
     能力胶囊——和模型中心那颗「每类可配置多个模型」同一个样式，跟标题横向并排，
     既短又有视觉锚点，也不会再和标题挤在一起。
     外层用 flex flex-col gap-6 排块（副标题那层 mb-6、页脚 mt-4 随之去掉，
     免得和 gap 叠成双倍间距）。 */
  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* 图标从「裸的小图标」换成品牌徽标块：裸图标（上一版是 24px 描边图标）在
              24px 粗体标题旁边太单薄，撑不起页头的视觉锚点。形状沿用智库空间那套
              「图标块 + 标题」的排法（h-11 圆角块 + h-6 图标 + 3 间距），
              块本身用 App 里已有的 brand 渐变（模型中心的类型图标、向导的胶囊都是这套）：
              from-brand-500 → brand-700 的暖陶土渐变 + 白色图标，再压一道内侧白环当高光，
              配站内统一那层暖阴影。深色下不再单独换色——饱和渐变在两种主题下都立得住。
              图标仍用 Workflow（和左侧导航同一个字形，模块 ↔ 导航对得上） */}
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-warm ring-1 ring-inset ring-white/20">
            <WorkflowIcon className="h-6 w-6" />
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
            工作流
          </h1>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200/60 bg-white/70 px-3 py-1 text-xs font-medium text-slate-500 shadow-sm dark:border-brand-500/30 dark:bg-white/10 dark:text-stone-400">
            <Sparkles className="h-3.5 w-3.5 text-brand-500 dark:text-brand-400" aria-hidden />
            可视化编排 AI 流程
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-stone-500"
              aria-hidden
            />
            <input
              className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/10 py-2 pl-9 pr-3 text-sm outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:focus:ring-brand-400/40"
              placeholder="搜索工作流…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 dark:bg-brand-700 px-4 py-2 text-sm font-medium text-white shadow-warm transition hover:bg-brand-700 dark:hover:bg-brand-600"
          >
            <Plus className="h-4 w-4" />
            新建工作流
          </button>
        </div>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-600 dark:bg-red-500/15 dark:text-red-300">{error}</p>}

      {loading ? (
        <div className="flex items-center justify-center py-24 text-slate-400 dark:text-stone-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> 加载中…
        </div>
      ) : list.length === 0 ? (
        <div className="glass-panel-dashed flex flex-col items-center justify-center rounded-2xl py-24 text-center">
          <WorkflowIcon className="mb-3 h-10 w-10 text-slate-300 dark:text-stone-600" />
          <p className="text-sm font-medium text-slate-600 dark:text-stone-300">{keyword ? "没有匹配的工作流" : "还没有工作流"}</p>
          <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">点击右上角「新建工作流」，开始你的第一次可视化编排</p>
        </div>
      ) : (
        /* 列数跟着可用宽度走，而不是死钉在 3 列：主区宽了就多排一列，窄到放不下就退回单列。
           固定 lg:grid-cols-3 的话，1920 屏上三张卡被拉开成很宽的一条，或者像改之前那样
           靠外层 max-w 硬压住——两种都不是想要的。
           min(340px,100%) 里那个 100% 是给窄屏兜底（侧栏不会在小屏收起，
           容器比 340px 还窄时固定下限会把整行顶出去） */
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr))]">
          {list.map((wf) => {
            const meta = NODE_TYPE_MAP["code"];
            const Icon = meta.icon;
            void Icon;
            return (
              <div
                key={wf.id}
                /* 悬停用 App 里那张公共的「可点击卡片」样式（抬一点 + 描边变色 + 阴影），
                   不再各页自己写一套 hover:shadow —— 卡片的手感在整站才是一致的 */
                className="glass-panel glass-panel-hover group cursor-pointer p-4"
                onClick={() => router.push(`/workflows/${wf.id}`)}
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 dark:bg-brand-500/15 text-lg ring-1 ring-inset ring-brand-100/80 dark:ring-brand-500/20">{iconOf.get(wf.id) ?? wf.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800 dark:text-stone-200">{wf.name}</p>
                    <p className="mt-0.5 line-clamp-2 min-h-8 text-xs leading-4 text-slate-500 dark:text-stone-400">{wf.description || "暂无描述"}</p>
                  </div>
                  <button
                    type="button"
                    title="删除"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDelete(wf);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 dark:text-stone-600 opacity-0 transition hover:bg-red-50 dark:hover:bg-red-500/15 hover:text-red-500 dark:hover:text-red-400 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-3 flex items-center gap-2 text-[11px]">
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      wf.is_published ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400" : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-stone-400"
                    }`}
                  >
                    {wf.is_published ? `已发布 v${wf.version}` : "草稿"}
                  </span>
                  {/* 时间只到分钟：toLocaleString 默认会把秒也带上（09:30:00），
                      卡片里这一行是次要信息，多那 3 位只是噪音 */}
                  <span className="text-slate-400 dark:text-stone-500">
                    更新于{" "}
                    {new Date(wf.updated_at).toLocaleString("zh-CN", {
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-right text-[11px] text-slate-400 dark:text-stone-500">共 {total} 个工作流</p>

      {/* 新建对话框 */}
      <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 dark:bg-black/60 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white dark:bg-[#1e1815] p-5 shadow-2xl outline-none">
            <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">新建工作流</Dialog.Title>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300">名称 *</label>
                <input
                  autoFocus
                  className="w-full rounded-xl border border-slate-200 dark:border-white/10 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:focus:ring-brand-400/40"
                  value={newName}
                  placeholder="例如：客服工单智能分类"
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void onCreate()}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300">描述</label>
                <textarea
                  className="w-full rounded-xl border border-slate-200 dark:border-white/10 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:focus:ring-brand-400/40"
                  rows={3}
                  value={newDesc}
                  placeholder="这个工作流用来做什么？"
                  onChange={(e) => setNewDesc(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-white/10 dark:text-stone-300" onClick={() => setCreateOpen(false)}>
                取消
              </button>
              <button
                type="button"
                disabled={creating || !newName.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-brand-600 dark:bg-brand-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-brand-700 dark:hover:bg-brand-600 disabled:opacity-50"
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
