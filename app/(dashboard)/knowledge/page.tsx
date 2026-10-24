"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  BookOpen,
  FileText,
  Lock,
  Sparkles,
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
import {
  VisibilityPicker,
  VISIBILITY_LABELS,
  VISIBILITY_PUBLIC,
  VISIBILITY_SCOPE,
} from "@/components/knowledge/add-data-wizard/visibility-picker";
import {
  ApiError,
  createKnowledgeBase,
  deleteKnowledgeBase,
  getKnowledgeBaseStats,
  listKnowledgeBases,
  listModels,
  reindexKnowledgeBase,
  updateKnowledgeBase,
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
} from "@/types/knowledge";

/** 每页 12 个，正好铺满 2/3/4 列的栅格 */
const PAGE_SIZE = 12;
/** 搜索输入防抖，避免每敲一个字就打一次接口 */
const SEARCH_DEBOUNCE = 300;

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

function iconTheme(icon?: string): string {
  return (icon && ICON_THEME[icon]) || "bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300";
}

// ── 新建 / 编辑弹窗 ───────────────────────────────────────────────────────────

interface KbFormDialogProps {
  /** null 表示新建，否则编辑这一个 */
  kb: KnowledgeBase | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** 新建成功回调（参数为空）；编辑成功时带上更新后的知识库 */
  onSaved: (updated?: KnowledgeBase) => void;
}

function KbFormDialog({ kb, open, onOpenChange, onSaved }: KbFormDialogProps) {
  const isEdit = kb !== null;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState<KnowledgeBaseIcon | null>(null);
  const [embeddingModelId, setEmbeddingModelId] = useState<number | null>(null);
  const [embeddingModels, setEmbeddingModels] = useState<AiModel[]>([]);
  // 可见范围：以前只有「导入向导」能设，知识库本身没有入口 —— 于是界面上建出来的库
  // 全是「全校公开」，用户没有任何办法控制"谁能访问这个库"。这里补上库级入口。
  // 空串 = **还没选**（建库时必选，见 handleSubmit 的校验）；编辑态是只读回显，一定有值。
  const [visibility, setVisibility] = useState<string>("");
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
    setIcon(kb?.icon ?? null);
    // 可见范围回填：编辑态按库里存的值显示（存量数据 visibility 为 null 时按「全校公开」
    // 显示，与后端判定一致）；**新建态留空 = 未选择**，必须用户自己挑一个再提交。
    setVisibility(kb ? (kb.visibility ?? VISIBILITY_PUBLIC) : "");
    setVisibilityScopeId(kb?.scope_id ?? null);
    setVisibilityScopeType(kb?.scope_type ?? undefined);
    setEmbeddingModelId(null);
    setEmbeddingModels([]);
    setError(null);
    setPickerOpen(false);
    setReindexPrompt(null);
    setTimeout(() => nameRef.current?.focus(), 50);
  }, [open, kb]);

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
    // 可见范围**新建和编辑都必选**：没有默认值（以前默认「全校公开」，用户不碰就建出
    // 一个全校可见的库）。这里挡一道，必须主动挑一个再提交。编辑态虽是只读回显、回填后
    // 必定有值，但仍统一校验，确保「必选」在两种模式下语义一致。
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
          <DialogDescription>
            {isEdit
              ? "修改名称、描述、图标和向量模型。换向量模型后需要重建索引，否则已有文档的检索会失效。"
              : "填写基本信息后即可创建，文档可在知识库内上传。"}
          </DialogDescription>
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
            <p className="pt-1.5 text-xs leading-relaxed text-slate-400 dark:text-stone-500">
              候选为模型中心登记的向量模型，其中标了默认的那个是预选项；标「平台共享」的是
              全平台共用的模型。
            </p>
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

/** 可见性徽标：PRIVATE / SCOPE 点名出来，公开不占地方（默认态不额外标注） */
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
  return null;
}

// ── 知识库卡片 ────────────────────────────────────────────────────────────────

function KbCard({
  kb,
  onEdit,
  onDelete,
}: {
  kb: KnowledgeBase;
  onEdit: (kb: KnowledgeBase) => void;
  onDelete: (kb: KnowledgeBase) => void;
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
      className="glass-panel glass-panel-hover group relative flex flex-col gap-4 p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
    >
      {/* 编辑 / 删除是**库管理动作**（can_manage）：没有管理权就整个不渲染。
          「可见范围」只给读，写 / 管理必须等被授予成员角色。
          （原先保留占位并禁用，等于给只读者摆了两个永远点不动的按钮 ——
          与详情页「成员管理 / 重建索引」直接隐藏的口径也自相矛盾。） */}
      {kb.can_manage && (
        <div className="absolute right-2.5 top-2.5 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            onClick={actionHandler(onEdit)}
            aria-label={`编辑 ${kb.name}`}
            title="编辑"
            className="rounded-md p-1.5 text-slate-400 dark:text-stone-500 transition-colors hover:bg-brand-100 dark:hover:bg-brand-500/15 hover:text-brand-700 dark:hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={actionHandler(onDelete)}
            aria-label={`删除 ${kb.name}`}
            title="删除"
            className="rounded-md p-1.5 text-slate-400 dark:text-stone-500 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 右侧留白只在有操作按钮时才需要，否则标题白白少 56px 宽 */}
      <div className={cn("flex items-start gap-3", kb.can_manage && "pr-14")}>
        <KbIconDisplay
          icon={kb.icon}
          name={kb.name}
          className={cn("shrink-0 rounded-xl", iconTheme(kb.icon))}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-800 dark:text-stone-100 transition-colors group-hover:text-brand-700 dark:group-hover:text-brand-300">
            {kb.name}
          </p>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-stone-400">
            {kb.description || "暂无描述"}
          </p>
        </div>
      </div>

      <div className="mt-auto flex items-center justify-between border-t border-brand-100/80 dark:border-brand-500/30 pt-3 text-xs text-slate-500 dark:text-stone-400">
        <span className="flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5 text-slate-400 dark:text-stone-500" />
          {formatCompact(kb.doc_count)} 个文档
        </span>
        <span className="flex items-center gap-1.5">
          <VisibilityBadge visibility={kb.visibility} />
          <span className="text-slate-400 dark:text-stone-500">{formatDate(kb.updated_at)}</span>
        </span>
      </div>
    </Link>
  );
}

// ── 空状态 / 骨架屏 ───────────────────────────────────────────────────────────

function EmptyState({ onCreateClick }: { onCreateClick: () => void }) {
  return (
    <div className="glass-panel-dashed flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 dark:bg-brand-500/15">
        <BookOpen className="h-7 w-7 text-brand-600 dark:text-brand-300" />
      </div>
      <p className="text-sm font-medium text-slate-700 dark:text-stone-200">还没有知识库</p>
      <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">创建第一个知识库，开始构建专属 AI 知识体系</p>
      <Button size="sm" onClick={onCreateClick} className="mt-5">
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        创建知识库
      </Button>
    </div>
  );
}

function NoResults({ keyword, onClear }: { keyword: string; onClear: () => void }) {
  return (
    <div className="glass-panel-dashed flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 dark:bg-brand-500/15">
        <Search className="h-6 w-6 text-brand-400 dark:text-brand-300" />
      </div>
      <p className="text-sm text-slate-600 dark:text-stone-300">
        未找到与「<span className="font-medium text-slate-800 dark:text-stone-100">{keyword}</span>」相关的知识库
      </p>
      <Button variant="outline" size="sm" onClick={onClear} className="mt-5">
        清除搜索
      </Button>
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="skeleton-block h-[148px]" />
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
  const [stats, setStats] = useState<KnowledgeBaseStats | null>(null);
  const [listLoaded, setListLoaded] = useState(false);
  const [listBusy, setListBusy] = useState(false);
  const [statsBusy, setStatsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingKb, setEditingKb] = useState<KnowledgeBase | null>(null);
  const [deletingKb, setDeletingKb] = useState<KnowledgeBase | null>(null);
  /** 自增一次强制重新拉取（增删之后用） */
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setKeyword(keywordInput.trim()), SEARCH_DEBOUNCE);
    return () => clearTimeout(timer);
  }, [keywordInput]);

  // 换关键词后旧页码没有意义
  useEffect(() => {
    setPage(1);
  }, [keyword]);

  const loadList = useCallback(async () => {
    setListBusy(true);
    try {
      const res = await listKnowledgeBases({
        keyword: keyword || undefined,
        page,
        page_size: PAGE_SIZE,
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
  }, [keyword, page, reloadKey]);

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

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // 删掉最后一条后当前页会空掉，回退到有内容的那一页
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  /** 新建成功：清掉搜索并回到第一页，新知识库排在最前面所以一定看得见 */
  function handleCreated() {
    setKeywordInput("");
    setKeyword("");
    setPage(1);
    setReloadKey((k) => k + 1);
  }

  /** 删除成功：留在当前筛选和页码上重新拉一次，让后面的数据补上来 */
  function handleDeleted() {
    if (deletingKb) invalidateKnowledgeBase(deletingKb.id);
    setReloadKey((k) => k + 1);
  }

  /** 编辑成功：刷新缓存里的详情，列表和概览（最近更新会变）一起重拉 */
  function handleUpdated(updated?: KnowledgeBase) {
    if (updated) setCachedKnowledgeBase(updated.id, updated);
    setReloadKey((k) => k + 1);
  }

  return (
    <div className="flex h-full flex-col gap-6">
      {/* 标题 + 筛选行：和参考稿一致，整条工具栏收进一张玻璃卡片里，
          标题在左、作用于下方列表的筛选控件在右，不直接浮在渐变背景上 */}
      <div className="glass-panel flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between lg:p-5">
        <div className="w-fit">
          {/* 第一行：图标块 + 标题（和工作流页头同一款：饱和 brand 渐变底 +
              白色图标 + 内侧高光） */}
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-warm ring-1 ring-inset ring-white/20">
              <BookOpen className="h-6 w-6" />
            </div>
            <h1 className="whitespace-nowrap text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
              智库空间
            </h1>
          </div>
          {/* 副标题胶囊：位于「图标 + 标题」整行下方（mt-4）。
              外层块 w-fit 收缩到「图标 + 标题」的内容宽，胶囊 flex w-full
            拉满该宽——左缘对齐图标块、右缘对齐「智库空间」文字，
              内容居中，与上方标题区形成同宽的稳定矩形 */}
          <div className="mt-4">
            <span className="flex w-full items-center justify-center gap-2 rounded-full border border-brand-200/60 bg-white/70 px-4 py-1.5 text-xs font-medium tracking-wide text-slate-500 shadow-sm dark:border-brand-500/30 dark:bg-white/10 dark:text-stone-400">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand-500 dark:text-brand-400" aria-hidden />
              多模态知识沉淀
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-stone-500" />
            {/* 用 text 而不是 search：否则浏览器会再画一个自带的清除按钮 */}
            <input
              type="text"
              placeholder="搜索知识库…"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              className="h-10 w-full rounded-xl border border-brand-200/70 dark:border-brand-500/30 bg-white/70 dark:bg-white/5 pl-9 pr-9 text-sm text-slate-800 dark:text-stone-200 outline-none transition placeholder:text-slate-400 dark:placeholder:text-stone-500 focus:border-brand-500 focus:bg-white dark:focus:bg-white/10 focus:ring-2 focus:ring-brand-500/25"
            />
            {keywordInput && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => setKeywordInput("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 dark:text-stone-500 transition-colors hover:bg-brand-100 dark:hover:bg-brand-500/15 hover:text-brand-700 dark:hover:text-brand-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Button
            size="sm"
            onClick={() => setDialogOpen(true)}
            className="h-10 shrink-0 px-4"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            创建知识库
          </Button>
        </div>
      </div>

      {/* 概览：数字来自聚合接口，覆盖全量而不是当前页 */}
      <KbStats stats={stats} refreshing={statsBusy} />

      {/* 列表 */}
      <div className="flex flex-1 flex-col gap-4">
        {!listLoaded ? (
          <GridSkeleton />
        ) : error ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200/80 dark:border-rose-500/30 bg-rose-50/50 dark:bg-rose-500/15 py-20 text-center backdrop-blur-sm">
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
            <EmptyState onCreateClick={() => setDialogOpen(true)} />
          )
        ) : (
          <>
            {/* 翻页时保留上一页内容并降透明度，不闪骨架屏、不跳布局 */}
            <div
              className={cn(
                "grid gap-4 transition-opacity [grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr))]",
                listBusy && "pointer-events-none opacity-60"
              )}
            >
              {items.map((kb) => (
                <KbCard
                  key={kb.id}
                  kb={kb}
                  onEdit={setEditingKb}
                  onDelete={setDeletingKb}
                />
              ))}
            </div>

            <Pagination
              page={page}
              totalPages={totalPages}
              onPageChange={setPage}
              summary={`共 ${total} 个知识库`}
              className="pt-2"
            />
          </>
        )}
      </div>

      <KbFormDialog
        kb={null}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSaved={handleCreated}
      />

      <KbFormDialog
        kb={editingKb}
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
    </div>
  );
}







