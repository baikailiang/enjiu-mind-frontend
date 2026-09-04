"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Boxes,
  Cloud,
  Cpu,
  Eye,
  HardDrive,
  KeyRound,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ModelDialog } from "@/components/models/model-dialog";
import { ModalityBadge } from "@/components/models/modality-badge";
import {
  ApiError,
  deleteModel,
  getModelCatalog,
  listModels,
  setDefaultModel,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  AiModel,
  DeployType,
  Modality,
  ModelCatalog,
  ModelType,
  ModelTypeCatalog,
} from "@/types/model";

/** 三类用途的图标与配色，和知识库那边的风格保持一致 */
const TYPE_META: Record<
  ModelType,
  { icon: React.ReactNode; accent: string; chip: string }
> = {
  embedding: {
    icon: <Boxes className="h-4 w-4" />,
    accent: "from-blue-500 to-indigo-500",
    chip: "bg-blue-50 text-blue-700",
  },
  llm: {
    icon: <Sparkles className="h-4 w-4" />,
    accent: "from-violet-500 to-purple-500",
    chip: "bg-violet-50 text-violet-700",
  },
  vlm: {
    icon: <Eye className="h-4 w-4" />,
    accent: "from-emerald-500 to-teal-500",
    chip: "bg-emerald-50 text-emerald-700",
  },
};

const DEPLOY_LABELS: Record<DeployType, string> = {
  local: "私有模型",
  cloud: "公有模型",
};

// ── 模型卡片 ────────────────────────────────────────────────────────────────

function ModelCard({
  model,
  modality,
  onEdit,
  onDelete,
  onSetDefault,
  busy,
}: {
  model: AiModel;
  /** 向量模型才有：吃文本还是也吃图片。目录里查不到就不显示 */
  modality?: Modality;
  onEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
  busy: boolean;
}) {
  const meta = TYPE_META[model.model_type];
  return (
    <div
      className={cn(
        "glass-panel group relative overflow-hidden p-5 transition-all duration-200 hover:shadow-warm-lg",
        !model.enabled && "bg-white/45"
      )}
    >
      <span
        className={cn("absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r", meta.accent)}
        aria-hidden
      />

      {/* 图标占一角、操作按钮占另一角，名称与部署方式各自成段。
          维度和接口地址撤掉后卡片只剩两行内容，再让名称和按钮共用一行，
          整张卡就被压成一条扁横杠——分三段铺开才撑得起它的宽度 */}
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "inline-flex shrink-0 rounded-xl bg-gradient-to-br p-2.5 text-white",
            meta.accent
          )}
          aria-hidden
        >
          {meta.icon}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {!model.is_default && model.enabled && (
            <button
              type="button"
              title="设为默认"
              disabled={busy}
              onClick={onSetDefault}
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-amber-50 hover:text-amber-600 disabled:opacity-50"
            >
              <Star className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            title="编辑"
            disabled={busy}
            onClick={onEdit}
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-brand-100 hover:text-brand-700 disabled:opacity-50"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="删除"
            disabled={busy}
            onClick={onDelete}
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-4 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="truncate font-semibold text-slate-800">{model.name}</h3>
          {model.is_default && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              <Star className="h-3 w-3 fill-emerald-500 text-emerald-500" />
              默认
            </span>
          )}
          {!model.enabled && (
            <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-500">
              已停用
            </span>
          )}
        </div>
        <p className="mt-1 truncate font-mono text-xs text-slate-500">
          {model.model_name}
        </p>
      </div>

      {/* 部署方式与上面的名称之间拉一条细线：上半段说「这是哪个模型」，
          下半段说「怎么接入的」，有这道分隔两段内容才不像随手堆在一起 */}
      <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-brand-100/70 pt-3.5">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
            model.deploy_type === "cloud"
              ? "bg-sky-50 text-sky-700"
              : "bg-brand-50 text-brand-700"
          )}
        >
          {model.deploy_type === "cloud" ? (
            <Cloud className="h-3 w-3" />
          ) : (
            <HardDrive className="h-3 w-3" />
          )}
          {DEPLOY_LABELS[model.deploy_type]}
        </span>
        {/* 向量模型分「文本 / 多模态」，两者的集合互不通用，列表里要看得出来 */}
        {modality && <ModalityBadge modality={modality} />}
        {/* 没配密钥的（私有部署基本都是）不再占一枚「无密钥」徽标——那是条空信息；
            配了的才把掩码显示出来，方便核对填进去的是哪一把 */}
        {model.has_api_key && (
          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
            <KeyRound className="h-3 w-3" />
            {model.api_key_masked}
          </span>
        )}
      </div>

      {/* 维度、接口地址都从卡片上撤了：前者只有 embedding 有、后者又长又不影响判断，
          需要核对时点「编辑」看得到。卡片只留「这是哪个模型、什么部署方式、是否默认」 */}
      {model.remark && (
        <p className="mt-2 line-clamp-2 text-xs text-slate-500">{model.remark}</p>
      )}
    </div>
  );
}

// ── 页面 ────────────────────────────────────────────────────────────────────

export default function ModelsPage() {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [models, setModels] = useState<AiModel[]>([]);
  const [activeType, setActiveType] = useState<ModelType>("embedding");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AiModel | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AiModel | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      // 厂商目录只需要拿一次，但和列表一起拉更简单，也免得目录改了前端还拿旧的
      const [catalogData, listData] = await Promise.all([
        getModelCatalog(),
        listModels(),
      ]);
      setCatalog(catalogData);
      setModels(listData.items);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载失败，请刷新重试");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  const activeCatalog: ModelTypeCatalog | undefined = useMemo(
    () => catalog?.model_types.find((t) => t.value === activeType),
    [catalog, activeType]
  );

  const visibleModels = useMemo(
    () => models.filter((m) => m.model_type === activeType),
    [models, activeType]
  );

  /** 每个 Tab 上挂一个数量角标，不用切过去才知道配了几个 */
  const countByType = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of models) counts[m.model_type] = (counts[m.model_type] ?? 0) + 1;
    return counts;
  }, [models]);

  /**
   * 登记记录里没存「文本 / 多模态」，按模型名回目录里反查。
   * 手填的模型名目录里没有，那就不标——猜一个比不标更糟。
   */
  const modalityOf = useCallback(
    (model: AiModel): Modality | undefined => {
      const choices =
        model.deploy_type === "cloud"
          ? activeCatalog?.vendors.find((v) => v.value === model.vendor)?.models
          : activeCatalog?.local_models;
      return choices?.find((c) => c.value === model.model_name)?.modality;
    },
    [activeCatalog],
  );

  async function handleSetDefault(model: AiModel) {
    setBusyId(model.id);
    try {
      await setDefaultModel(model.id);
      await load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "设置默认失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!pendingDelete) return;
    setBusyId(pendingDelete.id);
    try {
      await deleteModel(pendingDelete.id);
      setPendingDelete(null);
      await load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  }
  return (
    <div className="flex flex-col gap-6">
      {/* 页头 + 用途切换：和参考稿一致，收进同一张玻璃卡片。
          Tab 切换的是下方列表，跟页头放在一起才看得出这层从属关系。 */}
      <div className="glass-panel flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-brand-800">
              <Cpu className="h-6 w-6 text-brand-600" />
              模型中心
            </h1>
            {/* 「默认」直接用卡片上那枚徽标的同一套形状内联进句子里：
                说明文字和它描述的那个 UI 元素长成一样，读者不用先猜「默认」指的是什么 */}
            <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-slate-500">
              每类可配多个，带
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                <Star className="h-3 w-3 fill-emerald-500 text-emerald-500" />
                默认
              </span>
              标记的会被优先调用
            </p>
          </div>
          <Button
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
            disabled={!activeCatalog}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            {/* 窄屏只留「新增」：Button 是 whitespace-nowrap 的，缩不下去，
                带上「向量模型」这一段整颗按钮有 146px，比侧栏挤剩的主区还宽。
                外面再包一层 span，两段文字才不会被 Button 自带的 gap-2 拉开 */}
            <span>
              新增
              <span className="hidden sm:inline">{activeCatalog?.label ?? "模型"}</span>
            </span>
          </Button>
        </div>

        {/* 三类用途的 Tab。窄屏改成横向滚动而不是硬挤：单个 Tab 光图标 + 一个字 + 角标
            就有 106px 的最小宽度，侧栏又不会在小屏收起，主区可能只剩 100px——
            这种「一项本身就比容器宽」的情况 flex-wrap 换行救不回来。sm 以上恢复换行 */}
        <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-x-visible sm:pb-0">
          {catalog?.model_types.map((type) => {
            const active = type.value === activeType;
            const meta = TYPE_META[type.value];
            return (
              <button
                key={type.value}
                type="button"
                onClick={() => setActiveType(type.value)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm transition-all duration-200",
                  active
                    ? "border-2 border-brand-500 bg-white/90 font-medium text-brand-800 shadow-warm"
                    : "border-brand-200/70 bg-white/60 text-slate-600 hover:border-brand-300 hover:bg-white/85"
                )}
              >
                <span
                  className={cn(
                    "inline-flex rounded-md bg-gradient-to-br p-1 text-white",
                    meta.accent
                  )}
                >
                  {meta.icon}
                </span>
                {type.label}
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[11px] font-medium",
                    active ? meta.chip : "bg-brand-50 text-slate-500"
                  )}
                >
                  {countByType[type.value] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
        {/* 只放后端给的那一句。部署方式（本地 / 云厂商）在新增弹窗里已经交代过，
            这里再补一段「仅支持云厂商接入」只是把这行撑长 */}
        {activeCatalog && (
          <p className="text-xs text-slate-400">{activeCatalog.description}</p>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200/80 bg-rose-50/70 p-3 backdrop-blur-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <p className="text-sm text-rose-600">{error}</p>
        </div>
      )}

      {/* 列表 */}
      {loading ? (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="skeleton-block h-48 rounded-xl"
            />
          ))}
        </div>
      ) : visibleModels.length > 0 ? (
        /* 列宽交给 auto-fill：卡片始终保持 260px 上下的宽度，屏幕越宽就多排一列，
           而不是把同样的内容摊成一条很宽的扁卡片。
           这里必须用 auto-fill 而不是 auto-fit——auto-fit 会在只配了一两个模型时
           让空轨道塌陷，剩下那张卡被拉满整行，正是要避开的样子。
           min(260px,100%) 是为窄屏兜底：侧栏不会在小屏收起，容器比 260px 还窄时
           固定下限会把整行顶出去，取 100% 就退回单列 */
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
          {visibleModels.map((model) => (
            <ModelCard
              key={model.id}
              model={model}
              modality={modalityOf(model)}
              busy={busyId === model.id}
              onEdit={() => {
                setEditing(model);
                setDialogOpen(true);
              }}
              onDelete={() => setPendingDelete(model)}
              onSetDefault={() => void handleSetDefault(model)}
            />
          ))}
        </div>
      ) : (
        <div className="glass-panel-dashed flex flex-col items-center justify-center px-6 py-14">
          <Cpu className="mb-3 h-10 w-10 text-brand-300" />
          <p className="text-sm font-medium text-slate-600">
            还没有配置{activeCatalog?.label ?? "模型"}
          </p>
          <Button
            variant="outline"
            className="mt-5"
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
            disabled={!activeCatalog}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            {/* 同页头那颗按钮，窄屏收成「新增」，理由见上面 */}
            <span>
              新增
              <span className="hidden sm:inline">{activeCatalog?.label ?? "模型"}</span>
            </span>
          </Button>
        </div>
      )}
      {/* 新增 / 编辑 */}
      {activeCatalog && (
        <ModelDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          catalog={activeCatalog}
          editing={editing}
          isFirstOfType={visibleModels.length === 0}
          currentDefaultName={visibleModels.find((m) => m.is_default)?.name}
          existing={visibleModels}
          onSaved={() => void load(true)}
        />
      )}

      {/* 删除确认 */}
      <Dialog
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删除模型</DialogTitle>
            <DialogDescription>
              确定要删除「{pendingDelete?.name}」吗？此操作不可恢复。
              {pendingDelete?.is_default &&
                "它当前是默认模型，删除后会由同类里剩余启用的一个顶上。"}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setPendingDelete(null)}
              disabled={busyId === pendingDelete?.id}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={busyId === pendingDelete?.id}
            >
              {busyId === pendingDelete?.id ? "删除中…" : "确认删除"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
