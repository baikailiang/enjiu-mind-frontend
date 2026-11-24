"use client";

/**
 * 工作流列表页：卡片展示 + 新建对话框 + 删除。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, FileJson, Loader2, Play, Plus, Power, Search, Share2, Sparkles, Workflow as WorkflowIcon, Trash2 } from "lucide-react";

import { createCopilotSession, createWorkflow, deleteWorkflow, getWorkflowApp, listWorkflows, updateWorkflowApp } from "@/lib/api";
import { ApiError } from "@/lib/api";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { emptyGraph } from "@/components/workflow/dsl";
import { MaxKBMigrationDialog } from "@/components/workflow/maxkb-migration-dialog";
import { AppShareDialog } from "@/components/workflow-app/app-share-dialog";
import type { WorkflowSummary } from "@/types/workflow";
import type { WorkflowApp } from "@/types/workflow-app";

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
      // trigger: null = 「还没选触发方式」的新建初始态（语义见 constants.tsx 的
      // startTriggerOf 注释）：卡片上显示「从右侧面板选择开始节点」的引导，
      // 在右侧面板选定触发方式后才补上默认输入参数、变成一个正常的开始节点。
      // 不预置 variables：选择动作本身就承载「给节点一个起点」的语义。
      data: { trigger: null, variables: [] },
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

/**
 * 删除确认弹窗：与知识库列表页的删除确认同款（ui/dialog + destructive 按钮）。
 *
 * 原先这里用 window.confirm —— 浏览器原生弹窗和站内弹窗完全两个观感，
 * 且无法展示删除失败的具体原因。现在换应用统一弹窗：
 * - 失败原因直接显示在弹窗里（弹窗遮罩会盖住页顶的错误横幅，出弹窗里才看得见）；
 * - 每次打开时清掉上一次的错误，避免残留；
 * - 删除中禁用两个按钮，防重复提交。
 */
function DeleteWorkflowDialog({
  wf,
  open,
  onOpenChange,
  onDeleted,
}: {
  wf: WorkflowSummary | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const handleConfirm = async () => {
    if (!wf) return;
    setError(null);
    setPending(true);
    try {
      await deleteWorkflow(wf.id);
      onDeleted();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除失败，请重试");
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除工作流</DialogTitle>
          <DialogDescription>
            确定要删除「{wf?.name ?? ""}」吗？它的全部运行记录也会一并删除，删除后无法恢复。
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={pending}>
            取消
          </Button>
          <Button type="button" variant="destructive" size="sm" disabled={pending} onClick={() => void handleConfirm()}>
            {pending ? "删除中…" : "删除"}
          </Button>
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}

export default function WorkflowsPage() {
  const router = useRouter();
  const [list, setList] = useState<WorkflowSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [debouncedKeyword, setDebouncedKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  // 「分享与接入」是管理员动作（后端同样 403）：普通成员的卡片只保留「打开应用」
  const [canManage, setCanManage] = useState(() => {
    const ctx = cachedOrgContext();
    return (
      Boolean(ctx?.is_superuser) ||
      ctx?.tenant_role === "owner" ||
      ctx?.tenant_role === "admin"
    );
  });
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiCreating, setAiCreating] = useState(false);
  const [aiError, setAiError] = useState("");
  const [maxkbOpen, setMaxkbOpen] = useState(false);
  /** 待删除的工作流（非 null 即删除确认弹窗打开） */
  const [deleteTarget, setDeleteTarget] = useState<WorkflowSummary | null>(null);
  /** 正在停用/启用的应用 id（防重复点击；按钮转圈） */
  const [appBusyId, setAppBusyId] = useState<number | null>(null);
  /** 分享与接入弹窗：点卡片上的分享按钮后就地打开（先拉完整应用配置） */
  const [shareApp, setShareApp] = useState<WorkflowApp | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoadingId, setShareLoadingId] = useState<number | null>(null);

  const openShare = async (wf: WorkflowSummary) => {
    const app = wf.app;
    if (!app || shareLoadingId !== null) return;
    setShareLoadingId(app.id);
    try {
      const full = await getWorkflowApp(app.slug);
      setShareApp(full);
      setShareOpen(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载应用配置失败");
    } finally {
      setShareLoadingId(null);
    }
  };

  /** 停用/启用应用：停用后分享链接立即不可用（后端 409），重新启用即恢复 */
  const toggleAppEnabled = async (wf: WorkflowSummary) => {
    const app = wf.app;
    if (!app || appBusyId !== null) return;
    setAppBusyId(app.id);
    try {
      const updated = await updateWorkflowApp(app.id, {
        is_enabled: !app.is_enabled,
      });
      setList((prev) =>
        prev.map((item) =>
          item.id === wf.id && item.app
            ? { ...item, app: { ...item.app, is_enabled: updated.is_enabled } }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "操作失败，请重试");
    } finally {
      setAppBusyId(null);
    }
  };

  const load = useCallback(async (kw: string, pg: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await listWorkflows({ keyword: kw || undefined, page: pg, page_size: pageSize });
      setList(data.items);
      setTotal(data.total);
      setTotalPages(Math.max(1, Math.ceil(data.total / pageSize)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载工作流失败，请刷新重试");
    } finally {
      setLoading(false);
    }
  }, [pageSize]);

  // 搜索防抖（审计 C1）：每个字符都发请求会打爆后端，300ms 静默后再查，关键词变化回到第一页
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedKeyword(keyword);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [keyword]);

  useEffect(() => {
    void load(debouncedKeyword, page);
  }, [load, debouncedKeyword, page]);

  useEffect(() => {
    void loadOrgContext().then((ctx) => {
      setCanManage(
        Boolean(ctx?.is_superuser) ||
          ctx?.tenant_role === "owner" ||
          ctx?.tenant_role === "admin",
      );
    });
  }, []);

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
      // MaxKB 迁移过来的应用会把 icon 存成 "./favicon.ico" 之类的路径，
      // 不能当字符图标渲染，按「没挑过图标」处理，分一个候选池里的 emoji。
      const looksLikePath =
        stored.startsWith(".") ||
        stored.startsWith("/") ||
        stored.startsWith("http") ||
        stored.includes("://");
      const icon =
        stored && stored !== DEFAULT_WORKFLOW_ICON && !looksLikePath
          ? stored
          : leastUsedIcon(used);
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

  const onAiCreate = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt || aiCreating) return;
    setAiCreating(true);
    setAiError("");
    try {
      const clientId =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const session = await createCopilotSession(prompt, clientId);
      router.push(`/workflows/${session.workflow_id}?copilot=${session.id}`);
    } catch (err) {
      setAiError(err instanceof ApiError ? err.message : "AI 编排启动失败，请重试");
      setAiCreating(false);
    }
  };

  /* 删除走确认弹窗（DeleteWorkflowDialog）：点卡片上的删除按钮只负责
     记下「要删谁」，真正的删除请求在用户于弹窗里确认后才发出。 */

  /* 页头的壳按 App 里既有的那一套来（工作台/智库空间/智能体/系统设置都是这么写的）：
     glass-panel 包一层 + 标题走 text-2xl font-bold brand-800 + 图标内联。
     原来这里是「悬空标题 + 紧贴下面的一行长副标题」，既没跟其它页对齐，
     那行副标题又长又密（"LLM、代码、HTTP、条件分支自由组合"），所以换成一句
     能力胶囊。
     胶囊的位置**与智库空间对齐**：不再和标题横向并排，而是落到标题下方留一段距离
     （mt-4）。横向并排时，标题右边突然多出一颗胶囊，视觉重心是偏的；
     竖排之后「图标 + 标题」是一行、能力说明是下一行，读起来是「是什么 → 能做什么」。
     外层用 flex flex-col gap-6 排块（副标题那层 mb-6、页脚 mt-4 随之去掉，
     免得和 gap 叠成双倍间距）。 */
  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
        {/* 左边整块用 w-fit 收缩到「图标 + 标题」那一行的内容宽，
            下面的胶囊再 flex w-full 拉满这个宽度 —— 左缘对齐图标块、
            右缘对齐「工作流」文字，和智库空间页头同一套排法。 */}
        <div className="w-fit">
          <div className="flex items-center gap-3">
            {/* 图标从「裸的小图标」换成品牌徽标块：裸图标（上一版是 24px 描边图标）在
                24px 粗体标题旁边太单薄，撑不起页头的视觉锚点。形状沿用智库空间那套
                「图标块 + 标题」的排法（h-11 圆角块 + h-6 图标 + 3 间距），
                块本身用 App 里已有的 brand 渐变（模型中心的类型图标、向导的胶囊都是这套）：
                from-brand-500 → brand-700 的学院蓝渐变 + 白色图标，再压一道内侧白环当高光，
                配站内统一那层墨蓝阴影。深色下不再单独换色——饱和渐变在两种主题下都立得住。
                图标仍用 Workflow（和左侧导航同一个字形，模块 ↔ 导航对得上） */}
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-warm ring-1 ring-inset ring-white/20">
              <WorkflowIcon className="h-6 w-6" />
            </span>
            <h1 className="whitespace-nowrap text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
              工作流
            </h1>
          </div>
          {/* 能力胶囊移到标题下方（mt-4 留出距离），不再和标题挤在同一行 ——
              与智库空间的「多模态知识沉淀」完全同款：内容居中、同宽的稳定矩形 */}
          <div className="mt-4">
            <span className="flex w-full items-center justify-center gap-2 rounded-full border border-brand-200/60 bg-white/70 px-4 py-1.5 text-xs font-medium tracking-wide text-slate-500 shadow-sm dark:border-brand-500/30 dark:bg-white/10 dark:text-stone-400">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand-500 dark:text-brand-400" aria-hidden />
              {/* 文案覆盖三条能力：AI 生成初稿、AI 修改已有流程（编辑器里的「AI 修改」）、
                  以及随时在画布上手工精调。只说「生成」会漏掉改流程这条最常用的路径。 */}
              AI 生成、AI 修改，可视化精调
            </span>
          </div>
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
            onClick={() => {
              setAiError("");
              setAiOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-700 shadow-sm transition hover:bg-brand-100 dark:border-brand-400/30 dark:bg-brand-500/10 dark:text-brand-300 dark:hover:bg-brand-500/20"
          >
            <Sparkles className="h-4 w-4" />
            AI 生成
          </button>
          <button
            type="button"
            onClick={() => setMaxkbOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-4 py-2 text-sm font-medium text-slate-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50/60 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-stone-300 dark:hover:border-brand-400/40 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
          >
            <FileJson className="h-4 w-4" />
            从 MaxKB 迁移
          </button>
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
        /* 空态与智库空间对齐：图标放进带品牌色的圆角磁贴（原来是 40px 裸灰图标，
           在白底虚线上太轻，撑不起这一屏的视觉重心），并补一个直接可点的动作按钮 ——
           原来只有一句「点击右上角…」，用户得自己把视线挪到页头去找。
           `glass-panel-dashed` 本身已含 rounded-2xl，这里不再重复写。 */
        <div className="glass-panel-dashed flex flex-col items-center justify-center py-20 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 dark:bg-brand-500/15">
            <WorkflowIcon className="h-7 w-7 text-brand-600 dark:text-brand-300" />
          </div>
          <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
            {keyword ? "没有匹配的工作流" : "还没有工作流"}
          </p>
          <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
            {keyword ? `未找到与「${keyword}」相关的工作流` : "创建第一个工作流，开始你的第一次可视化编排"}
          </p>
          {keyword ? (
            <Button variant="outline" size="sm" onClick={() => setKeyword("")} className="mt-5">
              清除搜索
            </Button>
          ) : (
            <Button size="sm" onClick={() => setCreateOpen(true)} className="mt-5">
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              新建工作流
            </Button>
          )}
        </div>
      ) : (
        /* 列数跟着可用宽度走，而不是死钉在 3 列：主区宽了就多排一列，窄到放不下就退回单列。
           固定 lg:grid-cols-3 的话，1920 屏上三张卡被拉开成很宽的一条，或者像改之前那样
           靠外层 max-w 硬压住——两种都不是想要的。
           min(340px,100%) 里那个 100% 是给窄屏兜底（侧栏不会在小屏收起，
           容器比 340px 还窄时固定下限会把整行顶出去） */
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr))]">
          {list.map((wf) => {
            return (
              <Link
                key={wf.id}
                href={`/workflows/${wf.id}`}
                /* 悬停沿用全站那张公共的「可点击卡片」样式（抬 2px + 描边变色 + 阴影），
                   卡片内部再补自己的 hover 细节（图标块微亮、右侧箭头滑出）。
                   用 <Link> 而不是 <div onClick>：div 不可聚焦，键盘用户根本打不开工作流；
                   focus-visible 焦点环与智库空间卡片同一套。 */
                className="glass-panel glass-panel-hover group relative flex cursor-pointer flex-col p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                {/* 已发布的工作流同时是一个可运行、可分享的应用：
                    常显给出「打开应用 / 分享 / 停用」入口（分享、停用仅管理员可见），
                    不额外占一行，也不改变「点卡片进编辑器」的主路径。 */}
                <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-0.5">
                  {wf.is_published && wf.app ? (
                    <>
                      <button
                        type="button"
                        title="打开应用"
                        aria-label={`打开 ${wf.name} 的应用`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          router.push(`/workflows/${wf.id}/app`);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-brand-50 hover:text-brand-600 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            title="分享与接入"
                            aria-label={`分享 ${wf.name} 的应用`}
                            disabled={shareLoadingId === wf.app.id}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              void openShare(wf);
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-brand-50 hover:text-brand-600 disabled:cursor-wait disabled:opacity-50 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                          >
                            {shareLoadingId === wf.app.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Share2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            title={
                              wf.app.is_enabled
                                ? "停用应用：分享链接立即不可用，重新启用即恢复"
                                : "启用应用：恢复分享链接"
                            }
                            aria-label={`${wf.app.is_enabled ? "停用" : "启用"} ${wf.name} 的应用`}
                            disabled={appBusyId === wf.app.id}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              void toggleAppEnabled(wf);
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-amber-50 hover:text-amber-600 disabled:cursor-wait disabled:opacity-50 dark:text-stone-500 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
                          >
                            {appBusyId === wf.app.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Power className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </>
                      )}
                    </>
                  ) : null}
                  <button
                    type="button"
                    title="删除"
                    aria-label={`删除 ${wf.name}`}
                    onClick={(e) => {
                      // 卡片本身是链接：不 preventDefault 的话，点删除会顺带跳进编辑器
                      e.preventDefault();
                      e.stopPropagation();
                      setDeleteTarget(wf);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-500 dark:text-stone-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* ① 门面：图标磁贴 + 标题 + 描述
                    图标块从「纯色小方块」升级成有厚度感的渐变磁贴（渐变 + 内高光 + 内描边 + 落影），
                    尺寸 40→52px、emoji 18→24px，卡片一眼有主体。 */}
                <div className="flex items-start gap-3.5">
                  <IconTile icon={iconOf.get(wf.id) ?? wf.icon} />
                  {/* 右上角的操作按钮常显：标题按按钮数量留白，避免长标题被按钮盖住。
                      管理员已发布 = 4 个按钮（应用/分享/停用/删除），普通成员已发布 = 2 个，
                      未发布只有删除 1 个。 */}
                  <div
                    className={`min-w-0 flex-1 ${
                      wf.is_published && wf.app
                        ? canManage
                          ? "pr-[132px]"
                          : "pr-[72px]"
                        : "pr-[42px]"
                    }`}
                  >
                    {/* 字号/字距/行高与全站卡片（知识库等）同款：标题不加 tracking-tight
                        （中文字形会被压紧），描述用 text-xs + leading-relaxed，
                        长描述两行也留足行距，不再发闷。
                        「暂无描述」用斜体浅色，与真描述区分。
                        两者都带 title，悬停可看被截断的全文。 */}
                    <h3
                      className="truncate text-base font-semibold leading-6 text-slate-800 dark:text-stone-100"
                      title={wf.name}
                    >
                      {wf.name}
                    </h3>
                    <p
                      className={`mt-1 line-clamp-2 text-xs leading-relaxed ${
                        wf.description
                          ? "text-slate-500 dark:text-stone-400"
                          : "italic text-slate-400 dark:text-stone-500"
                      }`}
                      title={wf.description || undefined}
                    >
                      {wf.description || "暂无描述"}
                    </p>
                  </div>
                </div>

                {/* ② 分隔线 + ③ 底部信息条：两者一起吸在卡片底部（mt-auto），
                    描述一行/两行的卡片、分隔线与底部那行都会对齐，不会上下错位。 */}
                <div className="mt-auto pt-4">
                  <div className="border-t border-slate-900/[0.07] dark:border-white/[0.07]" />
                  <div className="mt-3 flex items-center gap-2">
                    {/* 状态做成「小圆点 + 文字」的胶囊：一眼看出发布态。
                        已发布但草稿又改过时转琥珀色 —— 线上跑的还是上一次发布的版本。
                        应用被停用时显示灰色「已停用」—— 分享链接此刻不可用。 */}
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-[3px] text-[11px] font-medium ${
                        wf.app && !wf.app.is_enabled
                          ? "bg-slate-200 text-slate-500 dark:bg-white/[0.09] dark:text-stone-400"
                          : !wf.is_published
                          ? "bg-slate-100 text-slate-600 dark:bg-white/[0.07] dark:text-stone-300"
                          : wf.has_unpublished_changes
                            ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                            : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          wf.app && !wf.app.is_enabled
                            ? "bg-slate-400"
                            : !wf.is_published
                            ? "bg-slate-400"
                            : wf.has_unpublished_changes
                              ? "bg-amber-500"
                              : "bg-emerald-500"
                        }`}
                      />
                      {wf.app && !wf.app.is_enabled
                        ? `已停用 · v${wf.version}`
                        : wf.is_published
                        ? `已发布 v${wf.version}${wf.has_unpublished_changes ? " · 有新改动" : ""}`
                        : "草稿"}
                    </span>
                    {/* 时间只到分钟（多那 3 位秒是噪音）；tabular-nums 让各卡片数字等宽对齐 */}
                    <span className="ml-auto truncate text-[11px] tabular-nums text-slate-400 dark:text-stone-500">
                      更新于{" "}
                      {new Date(wf.updated_at).toLocaleString("zh-CN", {
                        year: "numeric",
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {/* hover 才滑出的方向箭头：只做位移/透明度，不挤占布局 */}
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 -translate-x-1 text-brand-500 opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 dark:text-brand-400" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
      <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-stone-500">
        <span>共 {total} 个工作流</span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            上一页
          </Button>
          <span className="tabular-nums">第 {page} / {totalPages} 页</span>
          <Button type="button" variant="outline" size="sm" disabled={page >= totalPages || loading} onClick={() => setPage((p) => p + 1)}>
            下一页
          </Button>
        </div>
      </div>

      {/* AI 生成对话框 */}
      <Dialog.Root
        open={aiOpen}
        onOpenChange={(open) => {
          if (!aiCreating) setAiOpen(open);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 dark:bg-black/60 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-[#131c28]">
            <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">
              AI 生成工作流
            </Dialog.Title>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
              描述你希望工作流完成什么。生成时会自动打开编辑器，并把节点实时画到画布上。
            </p>
            <textarea
              autoFocus
              rows={5}
              maxLength={4000}
              className="mt-3 w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/40"
              placeholder="例如：用户输入一个问题，先检索产品知识库，再让大模型基于检索结果回答，最后输出答案。"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void onAiCreate();
              }}
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400 dark:text-stone-500">
              <span>最多 4000 字，Ctrl+Enter 生成</span>
              <span>{aiPrompt.length}/4000</span>
            </div>
            {aiError && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-600 dark:bg-red-500/15 dark:text-red-300">
                {aiError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={aiCreating}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 disabled:opacity-50 dark:border-white/10 dark:text-stone-300"
                onClick={() => setAiOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={aiCreating || !aiPrompt.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50 dark:bg-brand-700 dark:hover:bg-brand-600"
                onClick={() => void onAiCreate()}
              >
                {aiCreating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                {aiCreating ? "启动中…" : "生成并打开编辑器"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* 新建对话框 */}
      <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 dark:bg-black/60 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(400px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white dark:bg-[#131c28] p-5 shadow-2xl outline-none">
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

      {/* 删除确认弹窗（应用统一风格，替代原先的浏览器原生 confirm） */}
      <MaxKBMigrationDialog
        open={maxkbOpen}
        onOpenChange={setMaxkbOpen}
        onImported={(workflowId) => router.push(`/workflows/${workflowId}`)}
      />

      <DeleteWorkflowDialog
        wf={deleteTarget}
        open={deleteTarget !== null}
        onOpenChange={(v) => {
          if (!v) setDeleteTarget(null);
        }}
        onDeleted={() => void load(debouncedKeyword, page)}
      />

      {/* 分享与接入：从卡片就地打开（链接/嵌入/渠道/配额/外观/反馈/运行记录） */}
      <AppShareDialog
        app={shareApp}
        open={shareOpen}
        onOpenChange={(v) => {
          setShareOpen(v);
          if (!v) setShareApp(null);
        }}
        onChanged={(updated) => {
          if (!updated) return;
          setShareApp(updated);
          setList((prev) =>
            prev.map((item) =>
              item.app && item.app.id === updated.id
                ? {
                    ...item,
                    app: {
                      ...item.app,
                      is_enabled: updated.is_enabled,
                      has_token: updated.access_mode === "token",
                    },
                  }
                : item,
            ),
          );
        }}
      />
    </div>
  );
}
