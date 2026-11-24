"use client";

import { Fragment, useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { ICONS, KbIconDisplay } from "@/components/knowledge/kb-icon";
import { KbStats, formatCompact } from "@/components/knowledge/kb-stats";
import { PlazaPublishDialog } from "@/components/knowledge/plaza-publish-dialog";
import {
  VisibilityPicker,
  VISIBILITY_LABELS,
  VISIBILITY_PUBLIC,
  VISIBILITY_SCOPE,
} from "@/components/knowledge/add-data-wizard/visibility-picker";
import {
  ApiError,
  createKnowledgeBase,
  createKnowledgeCategory,
  deleteKnowledgeBase,
  deleteKnowledgeCategory,
  getKnowledgeBaseStats,
  listKnowledgeBases,
  listKnowledgeCategories,
  listModels,
  reindexKnowledgeBase,
  updateKnowledgeBase,
  updateKnowledgeCategory,
} from "@/lib/api";
import {
  invalidateKnowledgeBase,
  prefetchKnowledgeBase,
  setCachedKnowledgeBase,
} from "@/lib/kb-cache";
import { cn } from "@/lib/utils";
import type { AiModel } from "@/types/model";
import type {
  KnowledgeBase,
  KnowledgeBaseCreate,
  KnowledgeBaseIcon,
  KnowledgeBaseStats,
  KnowledgeCategory,
} from "@/types/knowledge";

/** 每页 12 个，正好铺满 2/3/4 列的栅格 */
const PAGE_SIZE = 12;
/** 搜索输入防抖，避免每敲一个字就打一次接口 */
const SEARCH_DEBOUNCE = 300;
/** 分类筛选：全部 / 具体分类节点 id */
const FILTER_ALL = "all";
type CategoryFilter = typeof FILTER_ALL | number;

// ── 工具函数 ──────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

/** 图标决定卡片配色：颜色跟着知识库这个实体走，不跟它在列表里的位置走。
    色相取自整屏渐变背景里出现的那几种（雾蓝 / 青绿 / 紫 / 天蓝），并统一压到 50/100 一档，
    这样一排卡片摆在一起既能区分，又不会有哪一个跳出去。 */
const ICON_THEME: Record<string, string> = {
  Book: "bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300",
  GraduationCap: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
  Factory: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
  TrendingUp: "bg-rose-50 text-rose-500 dark:bg-rose-500/15 dark:text-rose-400",
  Link: "bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400",
  FileText: "bg-violet-50 text-violet-500 dark:bg-violet-500/15 dark:text-violet-400",
  Globe: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
};

/**
 * 没有选图标时，卡片用的是名称首字。
 *
 * 首字方块如果统一走 brand-100，一屏里七八个都是同一块浅蓝，等于没有配色，
 * 只能靠字形去认。这里按知识库 id 稳定取一个色：同一个库每次进来颜色不变，
 * 相邻的库又能彼此区分，视觉密度和「有图标」那批卡片保持一致。
 */
const LETTER_THEMES = [
  "bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200",
  "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  "bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
  "bg-rose-50 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300",
  "bg-teal-50 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300",
  "bg-violet-50 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300",
  "bg-sky-50 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
];

function iconTheme(icon: string | undefined | null, seed = 0): string {
  if (icon && ICON_THEME[icon]) return ICON_THEME[icon];
  return LETTER_THEMES[Math.abs(seed) % LETTER_THEMES.length];
}

function flattenCategories(
  categories: KnowledgeCategory[],
): { id: number; name: string; depth: number }[] {
  const byParent = new Map<number | null, KnowledgeCategory[]>();
  for (const category of categories) {
    byParent.set(category.parent_id, [
      ...(byParent.get(category.parent_id) ?? []),
      category,
    ]);
  }
  const result: { id: number; name: string; depth: number }[] = [];
  const walk = (parentId: number | null, depth: number) => {
    if (depth > 8) return;
    for (const category of byParent.get(parentId) ?? []) {
      result.push({ id: category.id, name: category.name, depth });
      walk(category.id, depth + 1);
    }
  };
  walk(null, 0);
  return result;
}

// ── 新建 / 编辑弹窗 ───────────────────────────────────────────────────────────

interface KbFormDialogProps {
  /** null 表示新建，否则编辑这一个 */
  kb: KnowledgeBase | null;
  categories: KnowledgeCategory[];
  /** 从某个分类目录点「添加知识库」时，默认选中这个分类 */
  presetCategoryId?: number | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** 新建成功回调（参数为空）；编辑成功时带上更新后的知识库 */
  onSaved: (updated?: KnowledgeBase) => void;
}

function KbFormDialog({
  kb,
  categories,
  presetCategoryId = null,
  open,
  onOpenChange,
  onSaved,
}: KbFormDialogProps) {
  const isEdit = kb !== null;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [icon, setIcon] = useState<KnowledgeBaseIcon | null>(null);
  const [embeddingModelId, setEmbeddingModelId] = useState<number | null>(null);
  const [embeddingModels, setEmbeddingModels] = useState<AiModel[]>([]);
  // 可见范围：新建时默认「全校公开」，编辑态只读回显库里的当前值。
  const [visibility, setVisibility] = useState<string>(VISIBILITY_PUBLIC);
  const [visibilityScopeId, setVisibilityScopeId] = useState<number | null>(null);
  const [visibilityScopeType, setVisibilityScopeType] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  // 改绑向量模型后「需要重建索引」的确认提示。停在这里让用户自己决定：
  // 不重建的话新旧向量不在同一空间、检索会失效（同维度换模型时是**静默**失效）。
  const [reindexPrompt, setReindexPrompt] = useState<{
    kbId: number;
    running: boolean;
    done: boolean;
    skippedMedia: number;
    error: string | null;
  } | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  // 每次打开都按当前模式重置：编辑时回填，新建时清空。
  // 向量模型的选中值不在这儿设——候选列表是异步拉的，预选得等列表到了再定
  useEffect(() => {
    if (!open) return;
    setName(kb?.name ?? "");
    setDescription(kb?.description ?? "");
    setCategoryId(kb?.category_id ?? presetCategoryId ?? null);
    setIcon(kb?.icon ?? null);
    // 可见范围回填：编辑态按库里存的值显示（存量数据 visibility 为 null 时按「全校公开」
    // 显示，与后端判定一致）；新建态默认「全校公开」。
    setVisibility(kb ? (kb.visibility ?? VISIBILITY_PUBLIC) : VISIBILITY_PUBLIC);
    setVisibilityScopeId(kb?.scope_id ?? null);
    setVisibilityScopeType(kb?.scope_type ?? undefined);
    setEmbeddingModelId(null);
    setEmbeddingModels([]);
    setError(null);
    setPickerOpen(false);
    setReindexPrompt(null);
    setTimeout(() => nameRef.current?.focus(), 50);
  }, [open, kb, presetCategoryId]);

  // 新建时必须选分类；分类列表异步到达后，默认落到第一个分类
  useEffect(() => {
    if (!open || kb || presetCategoryId != null) return;
    if (categoryId === null && categories.length > 0) {
      setCategoryId(categories[0].id);
    }
  }, [open, kb, presetCategoryId, categoryId, categories]);

  // 向量模型候选来自模型中心登记、启用中的向量模型，直接平铺在下拉里
  // （没有「默认（跟随模型中心）」那一项）。预选值等列表到了统一决定：
  // 编辑的配置还可用就用它；否则选当前默认的向量模型，没有默认选第一个。
  // 存量「跟随模型中心」的知识库（embedding_model_id 为空）经这一步就固化成
  // 具体模型——保存后模型中心换默认不再影响它，这正是去掉「跟随」选项的语义。
  // 列表拉不到或为空时保持 null：提交不带 embedding_model_id，由后端兜底
  useEffect(() => {
    if (!open) return;
    let alive = true;
    listModels("embedding")
      .then((res) => {
        if (!alive) return;
        const items = res.items.filter((m) => m.enabled);
        setEmbeddingModels(items);
        const configured = kb?.embedding_model_id
          ? items.find((m) => m.id === kb.embedding_model_id)
          : undefined;
        const preferred =
          configured ?? items.find((m) => m.is_default) ?? items[0];
        setEmbeddingModelId(preferred ? preferred.id : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, kb]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    }
    if (pickerOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [pickerOpen]);

  /** 立即重建：后端整库一次性受理，进度到知识库详情页看 */
  async function handleReindex() {
    if (!reindexPrompt) return;
    setReindexPrompt({ ...reindexPrompt, running: true, error: null });
    try {
      const res = await reindexKnowledgeBase(reindexPrompt.kbId);
      setReindexPrompt({
        ...reindexPrompt,
        running: false,
        done: true,
        skippedMedia: res.skipped_media,
      });
    } catch (err) {
      setReindexPrompt({
        ...reindexPrompt,
        running: false,
        error: err instanceof ApiError ? err.message : "重建失败，请稍后重试",
      });
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    if (!trimmedName) {
      setError("请输入知识库名称");
      return;
    }
    if (!trimmedDesc) {
      setError("请输入知识库描述");
      return;
    }
    if (categoryId === null) {
      setError(categories.length === 0 ? "请先创建知识库分类" : "请选择知识库分类");
      return;
    }
    // 向量模型必选（后端同样强制）。没选只可能是候选列表还没到、或模型中心
    // 一个可用的向量模型都没有——后者把话说明白，别让人对着空下拉发呆
    if (embeddingModelId === null) {
      setError(
        embeddingModels.length === 0
          ? "请先在模型中心配置可用的向量模型"
          : "请选择向量模型",
      );
      return;
    }
    // 可见范围统一校验：新建默认「全校公开」，编辑态是只读回显，回填后必定有值。
    if (!visibility) {
      setError("请选择可见范围");
      return;
    }
    // 「指定组织」必须选到具体组织：后端会 400，前端先挡住并给出可操作提示。
    // 只对**建库**生效 —— 编辑时范围不可改，而存量库可能是"SCOPE 但 scope_id 为空"
    // 的脏数据，拿这条去拦会把编辑本身也挡死。
    if (!kb && visibility === VISIBILITY_SCOPE && !visibilityScopeId) {
      setError("选择「指定组织」后，还需要选择具体的部门 / 班级");
      return;
    }
    setError(null);
    // 可见范围三件套：**只有建库时才提交**（编辑时后端也不接受这三个字段）。
    // 非 SCOPE 时显式把 scope 清空 —— 否则从「指定组织」切回「全校公开」会残留
    // 旧的 scope_id，库里留着一个用不上的组织引用
    const scopeFields = kb
      ? {}
      : visibility === VISIBILITY_SCOPE
        ? {
            visibility,
            scope_type: visibilityScopeType ?? "department",
            scope_id: visibilityScopeId,
          }
        : { visibility, scope_type: null, scope_id: null };
    startTransition(async () => {
      try {
        if (kb) {
          const updated = await updateKnowledgeBase(kb.id, {
            name: trimmedName,
            description: trimmedDesc,
            category_id: categoryId,
            icon,
            embedding_model_id: embeddingModelId,
            ...scopeFields,
          });
          onSaved(updated);
          // 换了向量模型且库内已有文档：不重建的话新旧向量不在同一空间，
          // 检索会失效（同维度换模型时还是静默失效）。停在这里让用户决定 ——
          // 既不替他做主「偷偷重建」，也不默默关掉弹窗让他以为没事。
          if (updated.needs_reindex) {
            setReindexPrompt({
              kbId: updated.id,
              running: false,
              done: false,
              skippedMedia: 0,
              error: null,
            });
            return;
          }
        } else {
          const payload: KnowledgeBaseCreate = {
            name: trimmedName,
            description: trimmedDesc,
            category_id: categoryId,
            ...(icon ? { icon } : {}),
            ...(embeddingModelId ? { embedding_model_id: embeddingModelId } : {}),
            ...scopeFields,
          };
          await createKnowledgeBase(payload);
          onSaved();
        }
      } catch (err) {
        // 重名由后端返回 409，message 就是「已存在同名知识库「x」」，直接展示。
        // 失败必须让用户看见：分页列表里塞一条本地假数据只会更迷惑。
        setError(
          err instanceof ApiError ? err.message : isEdit ? "保存失败，请重试" : "创建失败，请重试"
        );
        return;
      }
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑知识库" : "创建知识库"}</DialogTitle>
          {isEdit ? (
            <DialogDescription>
              修改名称、描述、分类、图标和向量模型。换向量模型后需要重建索引，否则已有文档的检索会失效。
            </DialogDescription>
          ) : (
            <DialogDescription className="sr-only">创建知识库</DialogDescription>
          )}
        </DialogHeader>

        {reindexPrompt && (
          <div className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <p className="text-sm font-medium">
              {reindexPrompt.done ? "已开始重建索引" : "向量模型已切换，需要重建索引"}
            </p>
            {reindexPrompt.done ? (
              <p>
                已受理，正在后台重新向量化，可到知识库详情页查看进度。
                {reindexPrompt.skippedMedia > 0
                  ? ` 有 ${reindexPrompt.skippedMedia} 个音视频文件未纳入：音视频资料需重新上传或等待二期支持。`
                  : ""}
              </p>
            ) : (
              <>
                <p>
                  不重建的话，已有文档的向量与新模型不在同一空间，
                  <span className="font-medium">检索会失效</span>
                  （同类模型之间切换时甚至不会报错）。
                </p>
                <p>
                  重建按<span className="font-medium">整库一次性</span>执行，
                  期间该知识库的检索结果不完整，完成后自动恢复。
                </p>
                <p>音视频资料需重新上传或等待二期支持 —— 本次重建不包含它们。</p>
              </>
            )}
            {reindexPrompt.error && (
              <p className="text-red-600 dark:text-red-400">{reindexPrompt.error}</p>
            )}
            <div className="flex gap-2 pt-1">
              {reindexPrompt.done ? (
                <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
                  完成
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={reindexPrompt.running}
                    onClick={handleReindex}
                  >
                    {reindexPrompt.running ? "正在受理…" : "立即重建"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={reindexPrompt.running}
                    onClick={() => onOpenChange(false)}
                  >
                    稍后
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="kb-name">
              名称 <span className="text-red-500 dark:text-red-400">*</span>
            </Label>
            <div className="flex items-center gap-3">
              <div className="relative" ref={pickerRef}>
                <button
                  type="button"
                  onClick={() => setPickerOpen((v) => !v)}
                  aria-label="选择图标"
                  className="rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                >
                  <KbIconDisplay icon={icon ?? undefined} name={name} />
                </button>
                {pickerOpen && (
                  <div className="absolute left-0 top-full z-50 mt-2 w-48 rounded-xl border border-white/70 dark:border-white/10 bg-[#fffdfa]/97 dark:bg-[#131c28]/97 p-2 shadow-warm backdrop-blur-xl">
                    <div className="grid grid-cols-4 gap-1">
                      {ICONS.map(({ name: iconName, Icon }) => (
                        <button
                          key={iconName}
                          type="button"
                          onClick={() => {
                            setIcon(iconName);
                            setPickerOpen(false);
                          }}
                          className={cn(
                            "flex h-9 w-9 items-center justify-center rounded-md transition-colors",
                            icon === iconName
                              ? "bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                              : "text-slate-500 hover:bg-white/80 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-white/15 dark:hover:text-brand-300"
                          )}
                          title={iconName}
                        >
                          <Icon className="h-4 w-4" />
                        </button>
                      ))}
                    </div>
                    {icon && (
                      <button
                        type="button"
                        onClick={() => {
                          setIcon(null);
                          setPickerOpen(false);
                        }}
                        className="mt-2 w-full rounded-md border-t border-brand-100 dark:border-brand-500/30 pt-2 text-xs text-slate-500 dark:text-stone-400 transition-colors hover:text-brand-700 dark:hover:text-brand-300"
                      >
                        不用图标，用名称首字
                      </button>
                    )}
                  </div>
                )}
              </div>
              <Input
                ref={nameRef}
                id="kb-name"
                placeholder="例如：客服知识库"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                className="h-10 flex-1"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="kb-desc">
              描述 <span className="text-red-500 dark:text-red-400">*</span>
            </Label>
            <textarea
              id="kb-desc"
              rows={2}
              placeholder="简短描述这个知识库的用途"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setError(null);
              }}
              className="w-full resize-none rounded-xl border border-brand-200/70 dark:border-brand-500/30 bg-white/70 dark:bg-white/5 px-3 py-2 text-sm text-slate-800 dark:text-stone-200 transition-colors placeholder:text-slate-400 dark:placeholder:text-stone-500 focus:border-brand-500 focus:bg-white dark:focus:bg-white/10 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="kb-category">
              分类 <span className="text-red-500 dark:text-red-400">*</span>
            </Label>
            <Select
              value={categoryId === null ? undefined : String(categoryId)}
              onValueChange={(value) => {
                if (value) setCategoryId(Number(value));
              }}
            >
              <SelectTrigger
                id="kb-category"
                aria-required
                className="h-10 w-full text-sm"
              >
                <SelectValue placeholder="请选择分类" />
              </SelectTrigger>
              <SelectContent>
                {categories.length === 0 && (
                  <p className="px-2 py-1.5 text-xs text-slate-400 dark:text-stone-500">
                    暂无分类，请先在左侧新建分类
                  </p>
                )}
                {flattenCategories(categories).map((item) => (
                  <SelectItem key={item.id} value={String(item.id)}>
                    {"　".repeat(item.depth)}
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 可见范围：**只在建库时可设，之后不可修改**。
              向量 / 图谱的权限标签是导入那一刻的快照，把库改窄**收不回**已经入库
              内容的可检索范围（"我明明改成仅自己了，别人在智能问答里还搜得到"）。
              所以编辑时只回显当前值，不给改 —— 少一个入口就少一类"看到的范围
              和实际生效的范围不一致"。 */}
          {kb ? (
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-700 dark:text-stone-200">
                可见范围 <span className="text-red-500 dark:text-red-400">*</span>
              </Label>
              <p className="rounded-xl border border-brand-100/80 bg-white/60 px-3 py-2.5 text-sm text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-stone-300">
                {VISIBILITY_LABELS[visibility] ?? visibility}
                <span className="ml-1.5 text-[11px] text-slate-400 dark:text-stone-500">
                  建库后不可修改
                </span>
              </p>
            </div>
          ) : (
            <VisibilityPicker
              value={visibility}
              scopeId={visibilityScopeId}
              onChange={(next, scopeId, scopeType) => {
                setVisibility(next);
                setVisibilityScopeId(scopeId);
                setVisibilityScopeType(scopeType);
                setError(null);
              }}
            />
          )}

          <div className="space-y-1.5">
            <Label htmlFor="kb-embedding">
              向量模型 <span className="text-red-500 dark:text-red-400">*</span>
              {isEdit && (
                <span className="ml-1.5 text-[11px] font-normal text-slate-400 dark:text-stone-500">
                  建库后不可修改
                </span>
              )}
            </Label>
            <Select
              // 编辑时只读回显：库已入库的向量是按建库时选的模型算的，
              // 换模型等于把新旧向量放进两个空间（检索静默失效），
              // 所以这里不给改 —— 真要换得走「重建索引」那条明确的路径。
              disabled={isEdit}
              value={embeddingModelId === null ? undefined : String(embeddingModelId)}
              onValueChange={(v) => {
                // Radix 偶发回调空值，Number("") 会把状态打成 0 ——
                // 0 是 falsy，会让「选中的模型」在保存时整个丢失、下拉显示空白
                if (!v) return;
                setEmbeddingModelId(Number(v));
              }}
            >
              <SelectTrigger id="kb-embedding" className="h-10 w-full text-sm">
                <SelectValue placeholder="请选择向量模型" />
              </SelectTrigger>
              <SelectContent>
                {embeddingModels.length === 0 && (
                  <p className="px-2 py-1.5 text-xs text-slate-400 dark:text-stone-500">
                    暂无可用的向量模型，请先在模型中心配置
                  </p>
                )}
                {embeddingModels.map((model) => (
                  <SelectItem key={model.id} value={String(model.id)}>
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span>
                        {model.name}（{model.model_name}）
                      </span>
                      {/* 平台级向量模型不是本组织配的：标出来用户才知道它的
                          密钥归平台管，自己改不了（详见模型中心） */}
                      {model.scope === "platform" && (
                        <span
                          title="平台级：全平台所有组织共用，只有平台超级管理员能修改"
                          className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                        >
                          平台共享
                        </span>
                      )}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              取消
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? (isEdit ? "保存中…" : "创建中…") : isEdit ? "保存" : "创建"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── 删除确认弹窗 ──────────────────────────────────────────────────────────────

interface DeleteDialogProps {
  kb: KnowledgeBase | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDeleted: () => void;
}

function DeleteDialog({ kb, open, onOpenChange, onDeleted }: DeleteDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  function handleConfirm() {
    if (!kb) return;
    setError(null);
    startTransition(async () => {
      try {
        await deleteKnowledgeBase(kb.id);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "删除失败，请重试");
        return;
      }
      onDeleted();
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除知识库</DialogTitle>
          <DialogDescription>
            确定要删除「{kb?.name ?? ""}」吗？删除后无法恢复。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={handleConfirm}
            >
              {pending ? "删除中…" : "删除"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 删除分类确认框：与知识库删除同一套弹窗样式，删除失败（非空/并发）就在框内提示 */
function CategoryDeleteDialog({
  category,
  open,
  onOpenChange,
  onDeleted,
}: {
  category: KnowledgeCategory | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (open) setError(null);
  }, [open, category?.id]);

  function handleConfirm() {
    if (!category) return;
    setError(null);
    startTransition(async () => {
      try {
        await deleteKnowledgeCategory(category.id);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "删除失败，请重试");
        return;
      }
      onDeleted();
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除分类</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={handleConfirm}
            >
              {pending ? "删除中…" : "删除"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 可见性徽标：三种状态都点名，公开不再省略（存量空值按公开处理） */
function VisibilityBadge({ visibility }: { visibility?: string | null }) {
  if (visibility === "PRIVATE") {
    return (
      <span
        title="仅所有者可见"
        className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
      >
        <Lock className="h-2.5 w-2.5" aria-hidden /> 仅自己
      </span>
    );
  }
  if (visibility === "SCOPE") {
    return (
      <span
        title="组织范围内可见"
        className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
      >
        <Users className="h-2.5 w-2.5" aria-hidden /> 组织内
      </span>
    );
  }
  if (!visibility || visibility === VISIBILITY_PUBLIC) {
    return (
      <span
        title="组织内所有成员可见"
        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
      >
        <Eye className="h-2.5 w-2.5" aria-hidden /> 公开
      </span>
    );
  }
  return null;
}

// ── 知识库卡片 ────────────────────────────────────────────────────────────────

function KbCard({
  kb,
  busy,
  onEdit,
  onDelete,
  onPlazaToggle,
}: {
  kb: KnowledgeBase;
  busy?: boolean;
  onEdit: (kb: KnowledgeBase) => void;
  onDelete: (kb: KnowledgeBase) => void;
  onPlazaToggle: (kb: KnowledgeBase) => void;
}) {
  /** 卡片整体是个链接，所以按钮必须自己吞掉点击，否则会跳详情页 */
  function actionHandler(action: (kb: KnowledgeBase) => void) {
    return (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      action(kb);
    };
  }

  return (
    <Link
      href={`/knowledge/${kb.id}`}
      prefetch
      onMouseEnter={() => prefetchKnowledgeBase(kb.id)}
      onFocus={() => prefetchKnowledgeBase(kb.id)}
      className="group relative flex flex-col gap-2.5 rounded-[14px] border border-brand-100/70 bg-[#fffdfa]/95 p-4 shadow-[0_1px_2px_rgba(20,30,50,0.04),0_10px_28px_-18px_rgba(20,30,50,0.25)] transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-brand-300/70 hover:shadow-[0_2px_4px_rgba(20,30,50,0.05),0_16px_34px_-20px_rgba(20,30,50,0.40)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:border-white/10 dark:bg-[#131c28]/90 dark:hover:border-brand-500/40"
    >
      {/* 编辑 / 删除是**库管理动作**（can_manage）：没有管理权就整个不渲染。
          「可见范围」只给读，写 / 管理必须等被授予成员角色。
          （原先保留占位并禁用，等于给只读者摆了两个永远点不动的按钮 ——
          与详情页「成员管理 / 重建索引」直接隐藏的口径也自相矛盾。） */}
      {kb.can_manage && (
        <div className="absolute right-2 top-2 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {(!kb.visibility || kb.visibility === VISIBILITY_PUBLIC) && (
            <button
              type="button"
              disabled={busy}
              onClick={actionHandler(onPlazaToggle)}
              aria-label={kb.plaza_status === "published" ? `从广场下架 ${kb.name}` : `发布到知识广场 ${kb.name}`}
              title={kb.plaza_status === "published" ? "从知识广场下架" : "发布到知识广场"}
              className={cn(
                "rounded-md p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-40",
                kb.plaza_status === "published"
                  ? "text-brand-600 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/15"
                  : "text-slate-400 hover:bg-brand-50 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300",
              )}
            >
              <Globe className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={actionHandler(onEdit)}
            aria-label={`编辑 ${kb.name}`}
            title="编辑"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={actionHandler(onDelete)}
            aria-label={`删除 ${kb.name}`}
            title="删除"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 dark:text-stone-500 dark:hover:bg-red-500/10 dark:hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 右侧留白只在有操作按钮时才需要，否则标题白白少 56px 宽 */}
      <div className={cn("flex items-start gap-2.5", kb.can_manage && "pr-16")}>
        <KbIconDisplay
          icon={kb.icon}
          name={kb.name}
          className={cn("shrink-0 rounded-xl", iconTheme(kb.icon, kb.id))}
        />
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[14.5px] font-semibold leading-snug tracking-[-0.1px] text-slate-800 transition-colors group-hover:text-brand-700 dark:text-stone-100 dark:group-hover:text-brand-300"
            title={kb.name}
          >
            {kb.name}
          </p>
          {kb.category && (
            <span className="mt-1 inline-flex rounded border border-brand-100 px-1.5 py-px text-[10px] text-slate-500 dark:border-white/15 dark:text-stone-400">
              {kb.category}
            </span>
          )}
        </div>
      </div>

      <p className="line-clamp-2 min-h-[38px] text-xs leading-relaxed text-slate-500 dark:text-stone-400">
        {kb.description || "暂无描述"}
      </p>

      <div className="mt-auto flex items-center gap-3 border-t border-brand-100/80 pt-2.5 text-[11px] text-slate-400 dark:border-white/10 dark:text-stone-500">
        <span className="flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5" aria-hidden />
          <span className="tabular-nums font-medium text-slate-500 dark:text-stone-400">
            {formatCompact(kb.doc_count)}
          </span>
          个文档
        </span>
        <span className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" aria-hidden />
          {formatDate(kb.updated_at)}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <VisibilityBadge visibility={kb.visibility} />
        </span>
      </div>
    </Link>
  );
}

// ── 列表视图（表格） ──────────────────────────────────────────────────────────

function KbTable({
  items,
  busyKbId,
  onEdit,
  onDelete,
  onPlazaToggle,
}: {
  items: KnowledgeBase[];
  busyKbId?: number | null;
  onEdit: (kb: KnowledgeBase) => void;
  onDelete: (kb: KnowledgeBase) => void;
  onPlazaToggle: (kb: KnowledgeBase) => void;
}) {
  function actionHandler(action: (kb: KnowledgeBase) => void) {
    return (e: React.MouseEvent, kb: KnowledgeBase) => {
      e.preventDefault();
      e.stopPropagation();
      action(kb);
    };
  }

  return (
    <div className="overflow-hidden rounded-[14px] border border-brand-100/70 bg-[#fffdfa]/95 shadow-[0_1px_2px_rgba(20,30,50,0.04),0_10px_28px_-18px_rgba(20,30,50,0.25)] dark:border-white/10 dark:bg-[#131c28]/90">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-brand-100/80 bg-brand-50/40 text-left text-[11.5px] font-medium text-slate-400 dark:border-white/10 dark:bg-white/5 dark:text-stone-500">
              <th className="px-4 py-2.5 font-medium">名称</th>
              <th className="px-4 py-2.5 font-medium">分类</th>
              <th className="px-4 py-2.5 text-right font-medium">文档</th>
              <th className="px-4 py-2.5 font-medium">更新时间</th>
              <th className="px-4 py-2.5 font-medium">可见范围</th>
              <th className="px-4 py-2.5 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((kb) => (
              <tr
                key={kb.id}
                className="border-b border-brand-100/60 transition-colors last:border-b-0 hover:bg-brand-50/40 dark:border-white/10 dark:hover:bg-white/5"
              >
                <td className="px-4 py-2.5">
                  <Link
                    href={`/knowledge/${kb.id}`}
                    prefetch
                    onMouseEnter={() => prefetchKnowledgeBase(kb.id)}
                    onFocus={() => prefetchKnowledgeBase(kb.id)}
                    className="flex min-w-0 items-center gap-2.5"
                  >
                    <KbIconDisplay
                      icon={kb.icon}
                      name={kb.name}
                      size="sm"
                      className={cn("shrink-0", iconTheme(kb.icon, kb.id))}
                    />
                    <span
                      className="truncate font-medium text-slate-800 transition-colors hover:text-brand-700 dark:text-stone-100 dark:hover:text-brand-300"
                      title={kb.name}
                    >
                      {kb.name}
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-2.5 text-slate-500 dark:text-stone-400">
                  {kb.category ?? "—"}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums font-medium text-slate-600 dark:text-stone-300">
                  {formatCompact(kb.doc_count)}
                </td>
                <td className="px-4 py-2.5 text-slate-500 dark:text-stone-400">
                  {formatDate(kb.updated_at)}
                </td>
                <td className="px-4 py-2.5">
                  <VisibilityBadge visibility={kb.visibility} />
                </td>
                <td className="px-4 py-2.5">
                  {kb.can_manage ? (
                    <div className="flex items-center justify-end gap-0.5">
                      {(!kb.visibility || kb.visibility === VISIBILITY_PUBLIC) && (
                        <button
                          type="button"
                          disabled={busyKbId === kb.id}
                          onClick={(e) => actionHandler(onPlazaToggle)(e, kb)}
                          aria-label={
                            kb.plaza_status === "published"
                              ? `从广场下架 ${kb.name}`
                              : `发布到知识广场 ${kb.name}`
                          }
                          title={
                            kb.plaza_status === "published"
                              ? "从知识广场下架"
                              : "发布到知识广场"
                          }
                          className={cn(
                            "rounded-md p-1.5 transition-colors disabled:opacity-40",
                            kb.plaza_status === "published"
                              ? "text-brand-600 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/15"
                              : "text-slate-400 hover:bg-brand-50 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300",
                          )}
                        >
                          <Globe className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => actionHandler(onEdit)(e, kb)}
                        aria-label={`编辑 ${kb.name}`}
                        title="编辑"
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => actionHandler(onDelete)(e, kb)}
                        aria-label={`删除 ${kb.name}`}
                        title="删除"
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:text-stone-500 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="block text-right text-slate-300 dark:text-stone-600">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── 空状态 / 骨架屏 ───────────────────────────────────────────────────────────

function EmptyState({ onCreateClick }: { onCreateClick: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-brand-200/70 bg-white/55 py-20 text-center backdrop-blur-sm dark:border-brand-500/30 dark:bg-white/5">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 dark:bg-brand-500/15">
        <BookOpen className="h-6 w-6 text-brand-600 dark:text-brand-300" />
      </div>
      <p className="text-[13px] font-medium text-slate-700 dark:text-stone-200">还没有知识库</p>
      <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
        创建第一个知识库，开始沉淀文档、问答对与网页内容
      </p>
      <Button size="sm" onClick={onCreateClick} className="mt-5 rounded-[10px]">
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        创建知识库
      </Button>
    </div>
  );
}

function NoResults({ keyword, onClear }: { keyword: string; onClear: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-brand-200/70 bg-white/55 py-20 text-center backdrop-blur-sm dark:border-brand-500/30 dark:bg-white/5">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 dark:bg-brand-500/15">
        <Search className="h-5 w-5 text-brand-400 dark:text-brand-300" />
      </div>
      <p className="text-[13px] text-slate-600 dark:text-stone-300">
        未找到与「<span className="font-medium text-slate-800 dark:text-stone-100">{keyword}</span>」相关的知识库
      </p>
      <Button variant="outline" size="sm" onClick={onClear} className="mt-5 rounded-[10px]">
        清除搜索
      </Button>
    </div>
  );
}

function GridSkeleton({ view = "card" }: { view?: "card" | "list" }) {
  if (view === "list") {
    return (
      <div className="space-y-2 rounded-[14px] border border-brand-100/70 bg-[#fffdfa]/95 p-3 dark:border-white/10 dark:bg-[#131c28]/90">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="skeleton-block h-10 rounded-lg" />
        ))}
      </div>
    );
  }
  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))]">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="skeleton-block h-[176px] rounded-[14px]" />
      ))}
    </div>
  );
}

// ── 主页面 ────────────────────────────────────────────────────────────────────

export default function KnowledgePage() {
  const [items, setItems] = useState<KnowledgeBase[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  /** 输入框里的原始值 */
  const [keywordInput, setKeywordInput] = useState("");
  /** 防抖后真正发给接口的值 */
  const [keyword, setKeyword] = useState("");
  /** 分类筛选：全部 / 具体分类节点 */
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>(FILTER_ALL);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [expandedCategories, setExpandedCategories] = useState<Set<number>>(new Set());
  /** 分类编辑器的位置：原地新建（挂在某个父级下）或原地重命名；null 表示没在编辑 */
  const [categoryEditor, setCategoryEditor] = useState<
    | { mode: "create"; parentId: number | null }
    | { mode: "edit"; categoryId: number }
    | null
  >(null);
  const [categoryName, setCategoryName] = useState("");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const categoryInputRef = useRef<HTMLInputElement | null>(null);
  const categorySubmittingRef = useRef(false);
  const [deletingCategory, setDeletingCategory] = useState<KnowledgeCategory | null>(null);
  const [stats, setStats] = useState<KnowledgeBaseStats | null>(null);
  const [listLoaded, setListLoaded] = useState(false);
  const [listBusy, setListBusy] = useState(false);
  const [statsBusy, setStatsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [createPresetCategoryId, setCreatePresetCategoryId] = useState<number | null>(null);
  const [editingKb, setEditingKb] = useState<KnowledgeBase | null>(null);
  const [deletingKb, setDeletingKb] = useState<KnowledgeBase | null>(null);
  const [plazaTarget, setPlazaTarget] = useState<KnowledgeBase | null>(null);
  const [plazaDialogOpen, setPlazaDialogOpen] = useState(false);
  /** 自增一次强制重新拉取（增删之后用） */
  const [reloadKey, setReloadKey] = useState(0);
  /** 排序：updated 最近更新 / name 名称 / docs 文档数（交给接口，跨页有效） */
  const [sortBy, setSortBy] = useState<"updated" | "name" | "docs">("updated");
  /** 视图：卡片 / 列表；偏好写入 localStorage，刷新后保持 */
  const [view, setView] = useState<"card" | "list">("card");

  // 视图偏好在挂载后读取，避免首屏 SSR 与客户端不一致
  useEffect(() => {
    const saved = window.localStorage.getItem("kb:view");
    if (saved === "card" || saved === "list") setView(saved);
  }, []);

  function changeView(next: "card" | "list") {
    setView(next);
    window.localStorage.setItem("kb:view", next);
  }

  // 换排序后旧页码没有意义
  useEffect(() => {
    setPage(1);
  }, [sortBy]);

  // 原地新建 / 重命名时把焦点交给输入框：点完「+」或「铅笔」就能直接打字
  useEffect(() => {
    if (!categoryEditor) return;
    categoryInputRef.current?.focus();
    categoryInputRef.current?.select();
  }, [categoryEditor]);

  useEffect(() => {
    const timer = setTimeout(() => setKeyword(keywordInput.trim()), SEARCH_DEBOUNCE);
    return () => clearTimeout(timer);
  }, [keywordInput]);

  // 换关键词或分类后旧页码没有意义
  useEffect(() => {
    setPage(1);
  }, [keyword, categoryFilter]);

  const loadList = useCallback(async () => {
    setListBusy(true);
    try {
      const res = await listKnowledgeBases({
        keyword: keyword || undefined,
        category_id: categoryFilter === FILTER_ALL ? undefined : categoryFilter,
        page,
        page_size: PAGE_SIZE,
        sort: sortBy,
      });
      setItems(res.items);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setItems([]);
      setTotal(0);
      setError(err instanceof ApiError ? err.message : "加载知识库列表失败");
    } finally {
      setListBusy(false);
      setListLoaded(true);
    }
    // reloadKey 只用来触发重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword, categoryFilter, page, sortBy, reloadKey]);

  const loadStats = useCallback(async () => {
    setStatsBusy(true);
    try {
      setStats(await getKnowledgeBaseStats());
    } catch {
      // 概览拉不到不该挡住列表，保持上一次的数字
    } finally {
      setStatsBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const loadCategories = useCallback(async () => {
    try {
      const rows = await listKnowledgeCategories();
      setCategories(rows);
      setExpandedCategories((current) => {
        const next = new Set(current);
        rows.forEach((row) => next.add(row.id));
        return next;
      });
    } catch {
      // 分类拉不到不影响知识库列表
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories, reloadKey]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // 删掉最后一条后当前页会空掉，回退到有内容的那一页
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  /**
   * 打开新建弹窗。不传分类时沿用左侧当前选中的分类目录；
   * 从某个分类行点「添加知识库」则显式传入该分类。
   */
  function openCreateKb(categoryId?: number | null) {
    setCreatePresetCategoryId(
      categoryId !== undefined
        ? categoryId
        : typeof categoryFilter === "number"
          ? categoryFilter
          : null
    );
    setDialogOpen(true);
  }

  function handleCreated() {
    setKeywordInput("");
    setKeyword("");
    setCategoryFilter(createPresetCategoryId ?? FILTER_ALL);
    setCreatePresetCategoryId(null);
    setPage(1);
    setReloadKey((k) => k + 1);
  }

  function openPlazaDialog(kb: KnowledgeBase) {
    setPlazaTarget(kb);
    setPlazaDialogOpen(true);
  }

  /** 删除成功：留在当前筛选和页码上重新拉一次，让后面的数据补上来 */
  function handleDeleted() {
    if (deletingKb) invalidateKnowledgeBase(deletingKb.id);
    setReloadKey((k) => k + 1);
  }

  /** 删除成功：如果当前正筛选这个分类，回到「全部」 */
  function handleCategoryDeleted() {
    if (deletingCategory && categoryFilter === deletingCategory.id) {
      setCategoryFilter(FILTER_ALL);
      setPage(1);
    }
    void loadCategories();
    setReloadKey((k) => k + 1);
    setDeletingCategory(null);
  }

  /** 编辑成功：刷新缓存里的详情，列表和概览（最近更新会变）一起重拉 */
  function handleUpdated(updated?: KnowledgeBase) {
    if (updated) setCachedKnowledgeBase(updated.id, updated);
    setReloadKey((k) => k + 1);
  }

  function openCreateCategory(parentId: number | null) {
    setCategoryEditor({ mode: "create", parentId });
    setCategoryName("");
    setCategoryError(null);
    if (parentId !== null) {
      setExpandedCategories((current) => new Set(current).add(parentId));
    }
  }

  function startEditCategory(category: KnowledgeCategory) {
    setCategoryEditor({ mode: "edit", categoryId: category.id });
    setCategoryName(category.name);
    setCategoryError(null);
  }

  function closeCategoryEditor() {
    setCategoryEditor(null);
    setCategoryName("");
    setCategoryError(null);
  }

  async function submitCategoryEditor(refocusOnError = false) {
    if (!categoryEditor || categorySubmittingRef.current) return;
    const name = categoryName.trim();
    const editingId =
      categoryEditor.mode === "edit" ? categoryEditor.categoryId : null;
    if (!name) {
      setCategoryError("请输入分类名称");
      if (refocusOnError) categoryInputRef.current?.focus();
      return;
    }
    // 后端按租户内全局唯一校验，这里先拦一遍，省一次往返
    if (
      categories.some(
        (category) =>
          category.id !== editingId &&
          category.name.trim().toLowerCase() === name.toLowerCase()
      )
    ) {
      // 新建时鼠标离开：直接把无效输入框收掉，别留一个永远存不进去的分类
      if (!refocusOnError && categoryEditor.mode === "create") {
        closeCategoryEditor();
        return;
      }
      setCategoryError("分类名称已存在");
      if (refocusOnError) categoryInputRef.current?.focus();
      return;
    }
    if (editingId !== null) {
      const current = categories.find((category) => category.id === editingId);
      // 名字没改，直接退出，不发一次无意义的 PATCH
      if (current && current.name === name) {
        closeCategoryEditor();
        return;
      }
    }
    categorySubmittingRef.current = true;
    setCategoryBusy(true);
    setCategoryError(null);
    try {
      if (categoryEditor.mode === "edit") {
        await updateKnowledgeCategory(categoryEditor.categoryId, { name });
        await loadCategories();
        setReloadKey((k) => k + 1);
        closeCategoryEditor();
      } else {
        const category = await createKnowledgeCategory({
          name,
          parent_id: categoryEditor.parentId,
        });
        setCategories((current) => [...current, category]);
        if (category.parent_id != null) {
          setExpandedCategories((current) =>
            new Set(current).add(category.parent_id!)
          );
        }
        closeCategoryEditor();
        setCategoryFilter(category.id);
        setPage(1);
        setReloadKey((k) => k + 1);
      }
    } catch (err) {
      // 失焦时后端也判定重名（如并发创建）：同样收起输入框
      if (
        !refocusOnError &&
        categoryEditor.mode === "create" &&
        err instanceof ApiError &&
        err.status === 409
      ) {
        closeCategoryEditor();
        return;
      }
      setCategoryError(
        err instanceof ApiError
          ? err.message
          : categoryEditor.mode === "edit"
            ? "重命名分类失败"
            : "新建分类失败"
      );
      // 失焦触发的保存不再抢回焦点，否则用户想点别处会被一直拽回来
      if (refocusOnError) categoryInputRef.current?.focus();
    } finally {
      categorySubmittingRef.current = false;
      setCategoryBusy(false);
    }
  }

  function toggleCategory(categoryId: number) {
    setExpandedCategories((current) => {
      const next = new Set(current);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  }

  /** 分类名输入框：Enter / 失焦保存，Esc 取消，空值失焦等于放弃 */
  function renderCategoryNameInput() {
    return (
      <div className="min-w-0 flex-1">
        <input
          ref={categoryInputRef}
          value={categoryName}
          maxLength={64}
          disabled={categoryBusy}
          placeholder="输入分类名称"
          aria-label="分类名称"
          onChange={(event) => {
            setCategoryName(event.target.value);
            if (categoryError) setCategoryError(null);
          }}
          onBlur={() => {
            // 空着离开等于放弃，不弹错误打断用户
            if (!categoryName.trim()) {
              closeCategoryEditor();
              return;
            }
            void submitCategoryEditor();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void submitCategoryEditor(true);
            } else if (event.key === "Escape") {
              event.preventDefault();
              closeCategoryEditor();
            }
          }}
          className="h-8 w-full rounded-md border border-brand-300/80 bg-white px-2 text-base text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 dark:border-brand-500/40 dark:bg-white/10 dark:text-stone-200 dark:placeholder:text-stone-500"
        />
        {categoryError && (
          <p className="mt-1 text-xs leading-snug text-rose-500">{categoryError}</p>
        )}
      </div>
    );
  }

  /** 原地新建分类：输入框做成一颗「胶囊」，跟在该父级的分类后面 */
  function renderInlineCategoryInput(parentId: number | null) {
    if (
      categoryEditor?.mode !== "create" ||
      categoryEditor.parentId !== parentId
    ) {
      return null;
    }
    return (
      <div className="flex items-center gap-1.5 rounded-full border border-brand-300/80 bg-white px-2 py-1 dark:border-brand-500/40 dark:bg-white/10">
        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden />
        <div className="w-40">{renderCategoryNameInput()}</div>
      </div>
    );
  }

  /** 分类胶囊：横向排列；子分类展开后作为同级胶囊跟在后面 */
  function renderCategoryChip(
    category: KnowledgeCategory,
    depth: number,
  ): React.ReactNode {
    const children = categories.filter((item) => item.parent_id === category.id);
    const expanded = expandedCategories.has(category.id);
    const active = categoryFilter === category.id;
    const editing =
      categoryEditor?.mode === "edit" && categoryEditor.categoryId === category.id;
    if (depth > 8) return null;
    return (
      <Fragment key={category.id}>
        <div className="group/chip relative flex items-center">
          <div
            className={cn(
              "flex items-center gap-1 rounded-full border py-1 pl-1.5 pr-2.5 text-[13px] transition-colors",
              active
                ? "border-brand-300/70 bg-brand-50 font-medium text-brand-800 dark:border-brand-500/40 dark:bg-brand-500/20 dark:text-brand-200"
                : "border-brand-100/80 bg-white/70 text-slate-600 hover:border-brand-200 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:text-stone-300 dark:hover:bg-white/10",
            )}
          >
            {children.length > 0 ? (
              <button
                type="button"
                onClick={() => toggleCategory(category.id)}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white hover:text-brand-700 dark:hover:bg-white/10 dark:hover:text-brand-300"
                aria-label={expanded ? "收起子分类" : "展开子分类"}
              >
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
            ) : (
              <span className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center">
                <Folder className="h-3.5 w-3.5 text-amber-500" aria-hidden />
              </span>
            )}

            {editing ? (
              <div className="w-36">{renderCategoryNameInput()}</div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter(category.id);
                  setPage(1);
                }}
                className="flex min-w-0 items-center gap-1.5"
                title={category.name}
              >
                {children.length > 0 && (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden />
                )}
                <span className="max-w-[9rem] truncate">{category.name}</span>
                <span className="shrink-0 tabular-nums text-[11px] text-slate-400 dark:text-stone-500">
                  {category.kb_count}
                </span>
              </button>
            )}
          </div>

          {!editing && (
            <span className="absolute left-0 top-full z-30 hidden w-max min-w-full pt-1 group-hover/chip:block group-focus-within/chip:block">
              <span className="flex items-center gap-1 rounded-lg border border-brand-100/80 bg-white/95 px-1.5 py-1 shadow-sm dark:border-white/10 dark:bg-[#1b2735]">
                <button
                  type="button"
                  onClick={() => openCreateKb(category.id)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/70 hover:text-brand-700 dark:hover:bg-white/10"
                  aria-label="在此分类下添加知识库"
                  title="添加知识库"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => openCreateCategory(category.id)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/70 hover:text-brand-700 dark:hover:bg-white/10"
                  aria-label="新建子分类"
                  title="新建子分类"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => startEditCategory(category)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/70 hover:text-brand-700 dark:hover:bg-white/10"
                  aria-label="重命名分类"
                  title="重命名"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={category.kb_count > 0 || children.length > 0}
                  onClick={() => setDeletingCategory(category)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400 dark:hover:bg-red-500/10"
                  aria-label="删除分类"
                  title={
                    category.kb_count > 0 || children.length > 0
                      ? "请先删除该分类下的知识库和子分类"
                      : "删除分类"
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </span>
            </span>
          )}
        </div>

        {expanded &&
          children.map((child) => renderCategoryChip(child, depth + 1))}
        {renderInlineCategoryInput(category.id)}
      </Fragment>
    );
  }

  return (
    <div className="flex h-full flex-col gap-5">
      {/* 标题 + 筛选行：标题与副标题直接落在页面上，右侧只放作用于列表的控件 */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-[0_6px_16px_-8px_rgba(40,83,162,0.75)] dark:bg-brand-700">
            <BookOpen className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-[22px] font-semibold leading-tight tracking-[-0.3px] text-brand-800 dark:text-brand-200">
              智库空间
            </h1>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-stone-400">
              多模态知识沉淀 · 统一管理你的知识资产
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-stone-500" />
            {/* 用 text 而不是 search：否则浏览器会再画一个自带的清除按钮 */}
            <input
              type="text"
              placeholder="搜索知识库…"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              className="h-9 w-full rounded-[10px] border border-brand-200/70 bg-white/80 pl-9 pr-9 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-brand-400 focus:bg-white focus:ring-2 focus:ring-brand-500/15 dark:border-brand-500/30 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500 dark:focus:bg-white/10"
            />
            {keywordInput && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => setKeywordInput("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Link
            href="/knowledge/plaza"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-brand-200/70 bg-white/80 px-3 text-[13px] font-medium text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50 dark:border-white/10 dark:bg-white/5 dark:text-brand-300 dark:hover:bg-white/10"
          >
            <Globe className="h-4 w-4" aria-hidden />
            知识广场
          </Link>
          <Button
            size="sm"
            onClick={() => openCreateKb()}
            className="h-9 shrink-0 rounded-[10px] px-4"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            创建知识库
          </Button>
        </div>
      </div>

      {/* 概览：数字来自聚合接口，覆盖全量而不是当前页 */}
      <KbStats stats={stats} refreshing={statsBusy} categoryCount={categories.filter((category) => category.parent_id == null).length} />

      {/* 分类目录 + 列表 */}
      <div className="flex flex-1 min-h-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-brand-100/70 bg-white/75 px-2.5 py-2 shadow-[0_1px_2px_rgba(20,30,50,0.04),0_10px_28px_-18px_rgba(20,30,50,0.30)] backdrop-blur-xl dark:border-white/10 dark:bg-[#131c28]/85">
          <button
            type="button"
            onClick={() => {
              setCategoryFilter(FILTER_ALL);
              setPage(1);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-full border py-1 pl-2 pr-2.5 text-[13px] transition-colors",
              categoryFilter === FILTER_ALL
                ? "border-brand-300/70 bg-brand-50 font-medium text-brand-800 dark:border-brand-500/40 dark:bg-brand-500/20 dark:text-brand-200"
                : "border-brand-100/80 bg-white/70 text-slate-600 hover:border-brand-200 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:text-stone-300 dark:hover:bg-white/10",
            )}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">全部知识库</span>
            {stats && (
              <span className="shrink-0 tabular-nums text-[11px] text-slate-400 dark:text-stone-500">
                {formatCompact(stats.kb_total)}
              </span>
            )}
          </button>

          {renderInlineCategoryInput(null)}
          {categories
            .filter((category) => category.parent_id == null)
            .map((category) => renderCategoryChip(category, 0))}

          <button
            type="button"
            onClick={() => openCreateCategory(null)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-dashed border-brand-200/80 text-slate-400 transition-colors hover:border-brand-400 hover:text-brand-700 dark:border-white/15 dark:text-stone-500 dark:hover:border-brand-500/50 dark:hover:text-brand-300"
            aria-label="新建分类"
            title="新建分类"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
        {listLoaded && !error && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
            <div className="flex min-w-0 items-baseline gap-2">
              <h2 className="truncate text-[15px] font-semibold tracking-[-0.1px] text-slate-800 dark:text-stone-100">
                {categoryFilter === FILTER_ALL
                  ? "全部知识库"
                  : (categories.find((category) => category.id === categoryFilter)?.name ??
                    "全部知识库")}
              </h2>
              <span className="shrink-0 tabular-nums text-[11.5px] text-slate-400 dark:text-stone-500">
                {total} 个
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Select
                value={sortBy}
                onValueChange={(value) => setSortBy(value as "updated" | "name" | "docs")}
              >
                <SelectTrigger
                  aria-label="排序方式"
                  className="h-8 w-[122px] rounded-[9px] border-brand-200/70 bg-white/80 text-[12.5px] text-slate-600 dark:border-white/15 dark:bg-white/5 dark:text-stone-300"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="updated">最近更新</SelectItem>
                  <SelectItem value="name">按名称</SelectItem>
                  <SelectItem value="docs">按文档数</SelectItem>
                </SelectContent>
              </Select>

              <div
                role="group"
                aria-label="视图切换"
                className="inline-flex items-center rounded-[9px] border border-brand-200/70 bg-white/80 p-0.5 dark:border-white/15 dark:bg-white/5"
              >
                <button
                  type="button"
                  onClick={() => changeView("card")}
                  aria-pressed={view === "card"}
                  aria-label="卡片视图"
                  title="卡片视图"
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-[7px] transition-colors",
                    view === "card"
                      ? "bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300"
                      : "text-slate-400 hover:text-slate-600 dark:text-stone-500 dark:hover:text-stone-300",
                  )}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => changeView("list")}
                  aria-pressed={view === "list"}
                  aria-label="列表视图"
                  title="列表视图"
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-[7px] transition-colors",
                    view === "list"
                      ? "bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300"
                      : "text-slate-400 hover:text-slate-600 dark:text-stone-500 dark:hover:text-stone-300",
                  )}
                >
                  <ListIcon className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </div>
          </div>
        )}
        {!listLoaded ? (
          <GridSkeleton view={view} />
        ) : error ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200/80 bg-rose-50/50 py-20 text-center backdrop-blur-sm dark:border-rose-500/30 dark:bg-rose-500/15">
            <p className="text-sm text-slate-700 dark:text-stone-200">{error}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-5"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              重新加载
            </Button>
          </div>
        ) : total === 0 ? (
          keyword ? (
            <NoResults keyword={keyword} onClear={() => setKeywordInput("")} />
          ) : (
            <EmptyState onCreateClick={() => openCreateKb()} />
          )
        ) : (
          <>
            {/* 翻页时保留上一页内容并降透明度，不闪骨架屏、不跳布局 */}
            <div className={cn("transition-opacity", listBusy && "pointer-events-none opacity-60")}>
              {view === "card" ? (
                <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))]">
                  {items.map((kb) => (
                    <KbCard
                      key={kb.id}
                      kb={kb}
                      onEdit={setEditingKb}
                      onDelete={setDeletingKb}
                      onPlazaToggle={openPlazaDialog}
                    />
                  ))}
                </div>
              ) : (
                <KbTable
                  items={items}
                  onEdit={setEditingKb}
                  onDelete={setDeletingKb}
                  onPlazaToggle={openPlazaDialog}
                />
              )}
            </div>

            <Pagination
              page={page}
              totalPages={totalPages}
              onPageChange={setPage}
              summary={`共 ${total} 个知识库`}
              className="pt-1"
            />
          </>
        )}
        </div>
      </div>

      <KbFormDialog
        kb={null}
        categories={categories}
        presetCategoryId={createPresetCategoryId}
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setCreatePresetCategoryId(null);
        }}
        onSaved={handleCreated}
      />

      <KbFormDialog
        kb={editingKb}
        categories={categories}
        open={editingKb !== null}
        onOpenChange={(v) => {
          if (!v) setEditingKb(null);
        }}
        onSaved={handleUpdated}
      />

      <DeleteDialog
        kb={deletingKb}
        open={deletingKb !== null}
        onOpenChange={(v) => {
          if (!v) setDeletingKb(null);
        }}
        onDeleted={handleDeleted}
      />

      <CategoryDeleteDialog
        category={deletingCategory}
        open={deletingCategory !== null}
        onOpenChange={(v) => {
          if (!v) setDeletingCategory(null);
        }}
        onDeleted={handleCategoryDeleted}
      />

      <PlazaPublishDialog
        kb={plazaTarget}
        open={plazaDialogOpen}
        onOpenChange={(open) => {
          setPlazaDialogOpen(open);
          if (!open) setPlazaTarget(null);
        }}
        onSaved={() => {
          setReloadKey((current) => current + 1);
        }}
      />
    </div>
  );
}







