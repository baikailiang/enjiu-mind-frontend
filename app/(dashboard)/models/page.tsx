"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Boxes,
  Cpu,
  Eye,
  HardDrive,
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
import { ActiveBadge } from "@/components/models/active-badge";
import { VendorLogo } from "@/components/models/vendor-logo";
import {
  ApiError,
  deleteModel,
  getModelCatalog,
  listModels,
  setDefaultModel,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { cachedOrgContext, loadOrgContext, type OrgContext } from "@/lib/org-context";
import type {
  AiModel,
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
    chip: "bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400",
  },
  llm: {
    icon: <Sparkles className="h-4 w-4" />,
    accent: "from-violet-500 to-purple-500",
    chip: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-400",
  },
  vlm: {
    icon: <Eye className="h-4 w-4" />,
    accent: "from-emerald-500 to-teal-500",
    chip: "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
};

/**
 * 本地部署的模型没有云厂商（`vendor` 是空串），它在列表里也占一个分组：
 * 用「部署方式」而不是厂商名当标题，措辞与弹窗里那段一致。
 */
const LOCAL_VENDOR_LABEL = "本地部署";

// ── 列表的两层：模型卡 / 厂商格 ─────────────────────────────────────────────

/**
 * 一个模型在厂商格里的一张卡。
 *
 * 行列表那版（两行纯文字 + 细分割线）扫视时模型和模型串在一起，分不清
 * 哪段是哪条——模型名又是纯文字，和显示名糊在同一片字里。卡片化之后每个
 * 模型是一块有边界的独立单元，配 auto-fill 网格横向铺开，「这家厂商配了
 * 哪几个」一眼数得出来；卡片本身够小（一列 250px 上下），一屏照样装得下
 * 十几个，不会回到最早那种大卡片一屏三个的年代。
 *
 * 卡内三段，各答一个问题：
 * - 名称行——「叫什么 + 归谁 + 什么状态」（归属 / 默认 / 已停用徽标跟在名称后）；
 * - 模型名胶囊——「调接口时传什么」。等宽 + 浅底是当代 UI 标「技术标识符」
 *   的通用写法（GitHub 的 code chip 那一路）；之前行列表里不用等宽，理由是
 *   它和同一串字符的无衬线写法上下并排、两种字族叠在一起显脏——胶囊化之后
 *   它独立成块，等宽反而成了区分「这是标识符不是一句话」的信号；
 * - 底部行——「什么规格」+ 操作。向量模型标维度（建集合按它对齐，值得露出），
 *   备注缀在后；操作按钮常驻在底部行右侧（低对比度、悬停各自显色），
 *   不做悬停浮现：浮现要么遮内容、要么得给右上角留一大块空白，
 *   常驻 + 弱化对窄卡片最稳。
 *
 * 左侧那根类型色竖条沿用页签的 accent 渐变：同一页签同色，一排卡片靠它
 * 连成一个整体，也和页头的 Tab、类型图标用的是同一套语言。
 */
function ModelCard({
  model,
  accent,
  onEdit,
  onDelete,
  onSetDefault,
  canUpdate,
  canDelete,
  busy,
}: {
  model: AiModel;
  /** 该用途的渐变色（TYPE_META 的 accent），同一页签内的卡片同色 */
  accent: string;
  onEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
  /** 是否能改这一条：**权限码与归属都算过**（见 renderCard 的调用处） */
  canUpdate: boolean;
  /** 是否能删这一条 */
  canDelete: boolean;
  busy: boolean;
}) {
  const dimension =
    model.model_type === "embedding" && model.dimension
      ? `${model.dimension} 维`
      : "";
  return (
    <div className="group flex gap-3 rounded-xl border border-brand-100/80 bg-white/70 p-3 pr-2.5 transition-all duration-200 hover:border-brand-300/80 hover:bg-white hover:shadow-warm dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-brand-500/40 dark:hover:bg-white/[0.08]">
      <span
        className={cn(
          "w-1 shrink-0 self-stretch rounded-full bg-gradient-to-b",
          accent,
        )}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 名称 + 归属 + 状态徽标 */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* 平台级徽标。它说的是「这条不是本组织配的」，是一件会影响判断的
              事实（能不能改、密钥是谁的），所以放在名称这一行而不是折进备注 */}
          {model.scope === "platform" && (
            <span
              title="平台级：全平台所有组织都能看到并使用，只有平台超级管理员能修改"
              className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
            >
              平台共享
            </span>
          )}
          <span className="truncate text-sm font-medium text-slate-700 dark:text-stone-200">
            {model.name}
          </span>
          {model.is_default && <ActiveBadge />}
          {!model.enabled && (
            <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-white/10 dark:text-stone-400">
              已停用
            </span>
          )}
        </div>
        {/* 模型名：等宽 + 浅底胶囊，标识「这是调接口的标识符」 */}
        <span
          title={model.model_name}
          className="mt-2 inline-flex max-w-full items-center rounded-md bg-slate-100/90 px-1.5 py-1 font-mono text-xs text-slate-600 dark:bg-white/[0.06] dark:text-stone-300"
        >
          <span className="truncate">{model.model_name}</span>
        </span>
        {/* 规格 + 操作：维度（仅向量模型）· 备注，操作常驻右下 */}
        <div className="mt-auto flex items-end justify-between gap-2 pt-2.5">
          <p className="min-w-0 truncate text-xs text-slate-400 dark:text-stone-500">
            {dimension && <span>{dimension}</span>}
            {dimension && model.remark && <span> · </span>}
            {model.remark && <span>{model.remark}</span>}
          </p>
          <div className="flex shrink-0 items-center gap-0.5">
            {!model.is_default && model.enabled && canUpdate && (
              <button
                type="button"
                title="设为默认"
                disabled={busy}
                onClick={onSetDefault}
                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-amber-50 hover:text-amber-600 disabled:opacity-50 dark:text-stone-500 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
              >
                <Star className="h-3.5 w-3.5" />
              </button>
            )}
            {canUpdate && (
              <button
                type="button"
                title="编辑"
                disabled={busy}
                onClick={onEdit}
                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-brand-100 hover:text-brand-700 disabled:opacity-50 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                title="删除"
                disabled={busy}
                onClick={onDelete}
                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:text-stone-500 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * 一家厂商一格：段首是厂商 logo + 厂商名 + 这一家配了几个模型，下面是它的模型卡网格。
 *
 * 厂商做成一格而不是又一层标题——分组之间得有边界，用户才知道这一段到哪儿结束、
 * 下一段从哪儿开始。只靠标题 + 留白的话，厂商一多就糊成一片。
 *
 * 网格用 auto-fill 而不是断点列数：厂商格的宽度跟着主区走（侧栏收放、窗口
 * 缩放都会变），卡片按内容宽度（250px 上下）自动决定一行几个，窄的时候自然
 * 掉到单列，不用为「主区还剩多宽」这一页管不到的事设断点。
 */
function VendorPanel({
  vendor,
  children,
}: {
  vendor: { key: string; label: string; items: AiModel[] };
  children: React.ReactNode;
}) {
  return (
    <section className="glass-inset p-3">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          {vendor.key ? (
            <VendorLogo value={vendor.key} label={vendor.label} size="md" />
          ) : (
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-stone-400"
              aria-hidden
            >
              <HardDrive className="h-3.5 w-3.5" />
            </span>
          )}
          <h2 className="truncate text-sm font-semibold text-slate-700 dark:text-stone-200">
            {vendor.label}
          </h2>
        </div>
        {/* 这一家有几个模型，写在这儿比让人自己去数卡片强。
            它是正文标签不是徽标，所以走 text-xs（页面次级文字那一档），
            不跟着 11px 的徽标字号走 */}
        <span className="shrink-0 text-xs text-slate-400 dark:text-stone-500">
          {vendor.items.length} 个模型
        </span>
      </header>
      <div className="mt-2.5 grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr))]">
        {children}
      </div>
    </section>
  );
}

// ── 页面 ────────────────────────────────────────────────────────────────────

/** 三类用途的标识，与后端 model_catalog 的 value 一致（顺序即页签顺序） */
const MODEL_TYPES: ModelType[] = ["embedding", "llm", "vlm"];

/** `?type=` 认得出就返回，缺失或拼错返回 null（调用方自己决定回落成什么） */
function toModelType(value: string | null): ModelType | null {
  return MODEL_TYPES.includes(value as ModelType) ? (value as ModelType) : null;
}

/**
 * 地址栏里的 `?type=`，让页面外部能直接落到指定页签。
 *
 * 工作台的「平台就绪」里，深度思考 / 向量模型 / 视觉理解三行各自链到这里，
 * 点哪一行就该停在哪个页签上 —— 全都落在默认的向量模型，等于没跳。
 *
 * 认的是 `useSearchParams()` 的值，而不是 `window.location`：路由切换时
 * 前者先更新、后者滞后（点侧栏「模型中心」那一刻，地址栏已经清空了，
 * `window.location.search` 还留着上一个页签的参数，照它判断就会留在原地）。
 */
export default function ModelsPage() {
  /* `useSearchParams()` 必须包在 Suspense 里，否则 `next build` 静态预渲染
     这一页时会直接报错。外面这层只是给构建器看的，客户端不产生额外等待 */
  return (
    <Suspense fallback={null}>
      <ModelsPageContent />
    </Suspense>
  );
}

function ModelsPageContent() {
  /** 地址栏里的查询串，是「页签该停在哪」的准绳 */
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const urlType = toModelType(searchParams.get("type"));

  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [models, setModels] = useState<AiModel[]>([]);
  const [activeType, setActiveType] = useState<ModelType>(urlType ?? "embedding");
  /** 上一次对齐过的查询串，用来认出「地址栏换了」这件事 */
  const [syncedKey, setSyncedKey] = useState(searchKey);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AiModel | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AiModel | null>(null);

  /** 模型中心的权限门控：平台超管或持有 model.* 权限码才放行。
   *  权限码由 /org/context 下发（判定轴是本组织角色：owner/admin 全量、
   *  member 只读、未加入成员名单无权限）。用缓存同步起手，避免首帧闪一下 */
  const [orgCtx, setOrgCtx] = useState<OrgContext | null>(() => cachedOrgContext());
  const [ctxReady, setCtxReady] = useState(() => cachedOrgContext() !== null);
  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((ctx) => {
      if (alive) {
        setOrgCtx(ctx);
        setCtxReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  /**
   * 页签跟着地址栏走。
   *
   * 三种进入方式都要落在对的页签上：
   * - 硬刷新 / 直接粘链接：上面的初始值就读到了；
   * - 从工作台点「深度思考 / 视觉理解」：这个组件是在路由切过去之后才挂载的，
   *   初始值同样读得到；
   * - 从 `?type=vlm` 点侧栏「模型中心」：同一条路由只换了查询串，组件不重建，
   *   靠下面这段认出地址栏变了，并回落到默认的向量模型 —— 否则地址栏已经
   *   清干净了，视图还停在视觉理解，刷新一下又跳回去，两边对不上。
   *
   * 校正放在渲染期（而不是 `useEffect`）：这一帧直接算出正确页签，不会先画出
   * 错的那个再改，点侧栏时看不到闪一下。
   */
  if (searchKey !== syncedKey) {
    setSyncedKey(searchKey);
    setActiveType(urlType ?? "embedding");
  }

  const perms = useMemo(
    () => new Set(orgCtx?.model_permissions ?? []),
    [orgCtx]
  );
  const isSuper = Boolean(orgCtx?.is_superuser);
  const canRead = isSuper || perms.has("model.read");
  const canCreate = isSuper || perms.has("model.create");
  const canUpdate = isSuper || perms.has("model.update");
  const canDelete = isSuper || perms.has("model.delete");
  const canWrite = canCreate || canUpdate;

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

  // 没读权限就不发请求（省一次 403），等钥匙包就绪后再判定
  useEffect(() => {
    if (canRead) void load();
  }, [load, canRead]);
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
    for (const m of models) {
      counts[m.model_type] = (counts[m.model_type] ?? 0) + 1;
    }
    return counts;
  }, [models]);

  /**
   * 列表的骨架是「厂商」。厂商显示名取目录里那份（和弹窗的分组叫法一致），
   * 目录里查不到的手填厂商就显示标识本身；本地部署不是一家厂商，单独收在最后。
   */
  const vendorLabels = useMemo(
    () => new Map((activeCatalog?.vendors ?? []).map((v) => [v.value, v.label])),
    [activeCatalog]
  );

  const vendorLabelOf = useCallback(
    (vendor: string) => (vendor ? vendorLabels.get(vendor) ?? vendor : LOCAL_VENDOR_LABEL),
    [vendorLabels]
  );

  /**
   * 按厂商分组，顺序 = 目录里下发的顺序 → 目录里没有的（手填厂商）→ 本地部署。
   */
  const groupByVendor = useCallback(
    (items: AiModel[]) => {
      const buckets = new Map<string, AiModel[]>();
      for (const model of items) {
        const key = model.vendor || "";
        const list = buckets.get(key) ?? [];
        list.push(model);
        buckets.set(key, list);
      }
      const catalogOrder = (activeCatalog?.vendors ?? []).map((v) => v.value);
      const keys = Array.from(buckets.keys()).sort((a, b) => {
        if (a === "") return 1;
        if (b === "") return -1;
        const ia = catalogOrder.indexOf(a);
        const ib = catalogOrder.indexOf(b);
        if (ia === -1 || ib === -1) return ia === ib ? a.localeCompare(b) : ia === -1 ? 1 : -1;
        return ia - ib;
      });
      return keys.map((key) => ({ key, label: vendorLabelOf(key), items: buckets.get(key)! }));
    },
    [activeCatalog, vendorLabelOf]
  );

  /** 一级就是厂商 */
  const vendorGroups = useMemo(() => groupByVendor(visibleModels), [groupByVendor, visibleModels]);

  /**
   * 切页签，并把选择写回地址栏。
   *
   * 写回是为了「刷新 / 复制链接 / 从工作台再进来」都停在同一个页签；
   * 用 `history.replaceState` 而不是 `router.replace`：换页签只是换本地视图，
   * 没必要为它走一次路由渲染。Next 14.1 起原生 History API 与路由是打通的，
   * 这样改地址栏同样会同步到路由状态。它只替换当前记录，不新增历史条目。
   */
  function selectType(next: ModelType) {
    setActiveType(next);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("type", next);
    window.history.replaceState(null, "", url.toString());
  }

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

  /**
   * 卡片上的按钮要过**两道**：
   *
   * 1. 权限码（`canUpdate` / `canDelete`，来自本组织角色）—— 你在这个组织里
   *    有没有改模型的资格；
   * 2. 归属（`model.can_manage`，后端按记录的 tenant_id 与超管身份算好）—— 这
   *    一条**是不是你的**。平台级模型对所有组织可见（那是有意的），但只有超管
   *    能改，组织管理员点上去只会拿到 403。
   *
   * 原先只看第 1 道，于是组织管理员对平台级模型也会看到一颗能点的编辑按钮。
   * 后端那两道防线一直都在（改了也是 403 / 404），但把点不动的按钮亮给用户
   * 是纯粹的误导。
   */
  const renderCard = (model: AiModel) => (
    <ModelCard
      key={model.id}
      model={model}
      accent={TYPE_META[activeType].accent}
      busy={busyId === model.id}
      canUpdate={canUpdate && model.can_manage}
      canDelete={canDelete && model.can_manage}
      onEdit={() => {
        setEditing(model);
        setDialogOpen(true);
      }}
      onDelete={() => setPendingDelete(model)}
      onSetDefault={() => void handleSetDefault(model)}
    />
  );

  // 钥匙包就绪但没读权限：整页显示占位，不发请求也不渲染列表
  if (ctxReady && !canRead) {
    return (
      <div className="flex flex-col gap-6">
        <div className="glass-panel flex items-center gap-3 p-4 sm:p-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-warm ring-1 ring-inset ring-white/20">
            <Cpu className="h-6 w-6" />
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
            模型中心
          </h1>
        </div>
        <div className="glass-panel-dashed flex flex-col items-center justify-center px-6 py-14">
          <Cpu className="mb-3 h-10 w-10 text-brand-300 dark:text-brand-200" />
          <p className="text-sm font-medium text-slate-600 dark:text-stone-300">
            你没有查看模型中心的权限
          </p>
          <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
            请联系本组织管理员为你开通相应角色。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 页头 + 用途切换：和参考稿一致，收进同一张玻璃卡片。
          Tab 切换的是下方列表，跟页头放在一起才看得出这层从属关系。 */}
      <div className="glass-panel flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* 标题前的图标块，和工作流 / 智库空间页头同一款：饱和 brand 渐变底 +
                白色图标 + 内侧一圈白高光。原来是内联的 24px 描边图标，
                三个页里它最轻，统一成同一块 */}
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-warm ring-1 ring-inset ring-white/20">
              <Cpu className="h-6 w-6" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
              模型中心
            </h1>
          </div>
          {canCreate && (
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
          )}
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
                onClick={() => selectType(type.value)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm transition-all duration-200",
                  active
                    ? "border-2 border-brand-500 bg-white/90 dark:bg-white/10 font-medium text-brand-800 dark:text-brand-200 shadow-warm"
                    : "border-brand-200/70 dark:border-brand-500/30 bg-white/60 dark:bg-white/10 text-slate-600 dark:text-stone-300 hover:border-brand-300 dark:hover:border-brand-400/50 hover:bg-white/85 dark:hover:bg-white/10"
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
                    active ? meta.chip : "bg-brand-50 dark:bg-brand-500/15 text-slate-500 dark:text-stone-400"
                  )}
                >
                  {countByType[type.value] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
        {/* 当前页签的说明：一句话讲清这一类模型的定位，随页签切换 */}
        {activeCatalog && (
          <p className="text-xs text-slate-400 dark:text-stone-500">{activeCatalog.description}</p>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200/80 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/15 p-3 backdrop-blur-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
          <p className="text-sm text-rose-600 dark:text-rose-300">{error}</p>
        </div>
      )}

      {/* 列表 */}
      {loading ? (
        /* 骨架按真实结构搭（厂商格里放卡片网格），加载完成不跳版 */
        <div className="flex flex-col gap-2.5">
          {[0, 1].map((i) => (
            <div key={i} className="glass-inset p-3">
              <div className="skeleton-block h-5 w-44 rounded-md" />
              <div className="mt-3 grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr))]">
                {[0, 1, 2].map((j) => (
                  <div key={j} className="skeleton-block h-[124px] rounded-xl" />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : visibleModels.length > 0 ? (
        /* 两层结构：厂商 → 一格（段首是厂商 logo + 名称 + 模型数），
           模型 → 格子里的卡片网格。三类用途同一个排法。

           行列表那版模型之间只有一条细分割线，模型名又是纯文字，扫过去
           「哪家配了哪几个」数不清；卡片网格让每个模型独立成块，
           一行几个跟着宽度自动走。 */
        <div className="flex flex-col gap-3">
          {vendorGroups.map((vendor) => (
            <VendorPanel key={vendor.key || "local"} vendor={vendor}>
              {vendor.items.map(renderCard)}
            </VendorPanel>
          ))}
        </div>
      ) : (
        <div className="glass-panel-dashed flex flex-col items-center justify-center px-6 py-14">
          <Cpu className="mb-3 h-10 w-10 text-brand-300 dark:text-brand-200" />
          <p className="text-sm font-medium text-slate-600 dark:text-stone-300">
            还没有配置{activeCatalog?.label ?? "模型"}
          </p>
          {/* 归属是这一页最容易踩错的一点（配完发现「别的组织也能用」）。
              空状态是唯一一处能一句话说清的地方，所以写在这儿 */}
          <p className="mt-1 max-w-md text-center text-xs text-slate-400 dark:text-stone-500">
            新登记的模型默认只属于本组织，其他组织看不到、也用不到。
            {isSuper && "需要全平台共用时，可以在新增时勾选「共享给全平台所有组织」。"}
          </p>
          {canCreate && (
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
          )}
        </div>
      )}
      {/* 新增 / 编辑 */}
      {activeCatalog && canWrite && (
        <ModelDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          catalog={activeCatalog}
          editing={editing}
          isFirstOfType={visibleModels.length === 0}
          existing={visibleModels}
          isSuperuser={isSuper}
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
