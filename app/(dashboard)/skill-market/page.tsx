"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  FileArchive,
  Loader2,
  PackageSearch,
  RefreshCw,
  Search,
  Upload,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  downloadSkillMarketBundle,
  getSkillMarketConfig,
  getSkillMarketItem,
  listSkillMarket,
  publishSkillMarketPackage,
} from "@/lib/api";
import type {
  SkillMarketConfig,
  SkillMarketDetail,
  SkillMarketItem,
  SkillMarketSort,
  SkillMarketVisibility,
} from "@/types/skill-market";
import {
  SKILL_MARKET_STATUS_LABELS,
  SKILL_VISIBILITY_LABELS,
} from "@/types/skill-market";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import {
  Chip,
  type ChipTone,
  EmptyState,
  Panel,
  PanelToolbar,
  Sheet,
  SheetField,
  SheetSection,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/settings/section-ui";

const PAGE_SIZE = 20;

const SORT_OPTIONS: { value: SkillMarketSort; label: string }[] = [
  { value: "updated", label: "最近更新" },
  { value: "installs", label: "安装量" },
  { value: "name", label: "名称" },
];

const STATUS_TONE: Record<string, ChipTone> = {
  published: "green",
  disabled: "gray",
};

/** Radix Select 的 Item value 不能是空串，用哨兵表示「全部分类」 */
const ALL_CATEGORIES = "__all__";

function formatTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * 技能市场（独立管理页）。
 *
 * 这里的「技能」指符合 Agent Skills 开放标准的 ZIP 包（根目录 `SKILL.md`），
 * 与「技能」页里的业务技能包（`/skill-packs`）是**两套独立数据**，互不影响。
 *
 * 读接口对所有登录用户开放（市场目录）；发布是管理员动作 ——
 * 口径与后端 `OrgAdminDep` 一致：平台超管 或 本组织 owner/admin。
 * 平台公共技能（visibility=public）后端只放行平台超管，这里同步收紧下拉项。
 */
export default function SkillMarketPage() {
  const [ctx, setCtx] = useState<{ is_superuser: boolean; tenant_role: string | null } | null>(() => {
    const cached = cachedOrgContext();
    return cached
      ? { is_superuser: Boolean(cached.is_superuser), tenant_role: cached.tenant_role ?? null }
      : null;
  });
  const [items, setItems] = useState<SkillMarketItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [sort, setSort] = useState<SkillMarketSort>("updated");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [config, setConfig] = useState<SkillMarketConfig | null>(null);
  /** 发布成功后递增，触发列表重新加载（比直接调 load() 更稳：不会和 setPage 抢） */
  const [refreshKey, setRefreshKey] = useState(0);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailSlug, setDetailSlug] = useState<string | null>(null);
  const [detail, setDetail] = useState<SkillMarketDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const detailToken = useRef(0);

  const [publishOpen, setPublishOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((loaded) => {
      if (!alive) return;
      setCtx(
        loaded
          ? { is_superuser: Boolean(loaded.is_superuser), tenant_role: loaded.tenant_role ?? null }
          : { is_superuser: false, tenant_role: null },
      );
    });
    return () => {
      alive = false;
    };
  }, []);

  const isSuperuser = Boolean(ctx?.is_superuser);
  const canManage = isSuperuser || ctx?.tenant_role === "owner" || ctx?.tenant_role === "admin";

  /** 目录容量上限用于发布表单提示；失败不影响主流程 */
  useEffect(() => {
    let alive = true;
    void getSkillMarketConfig()
      .then((value) => {
        if (alive) setConfig(value);
      })
      .catch(() => {
        if (alive) setConfig(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 关键词防抖：输入停顿 300ms 再请求，避免每敲一个字打一次接口
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedQ(keyword.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [keyword]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listSkillMarket({
        q: appliedQ,
        category,
        sort,
        page,
        page_size: PAGE_SIZE,
      });
      setItems(res.items);
      setTotal(res.total);
      setLoadError(null);
      // 分类下拉没有独立的「分类列表」接口，从已加载的数据里累积，
      // 这样翻页/切换筛选后已见过的分类不会从下拉里消失
      setCategories((prev) =>
        Array.from(
          new Set([...prev, ...res.items.map((item) => item.category).filter(Boolean)]),
        ).sort((a, b) => a.localeCompare(b, "zh-CN")),
      );
    } catch (err) {
      setItems([]);
      setTotal(0);
      setLoadError(err instanceof ApiError ? err.message : "加载技能市场失败");
    } finally {
      setLoading(false);
    }
    // refreshKey 只用来触发重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedQ, category, sort, page, refreshKey]);

  useEffect(() => {
    void load();
  }, [load]);

  // 数据变少时（如筛选后当前页越界）回落到最后一页，避免停在空白页
  useEffect(() => {
    if (loading || total <= 0) return;
    const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (page > lastPage) setPage(lastPage);
  }, [loading, total, page]);

  const openDetail = useCallback(async (slug: string) => {
    const token = ++detailToken.current;
    setDetailSlug(slug);
    setDetail(null);
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const value = await getSkillMarketItem(slug);
      if (detailToken.current === token) setDetail(value);
    } catch (err) {
      if (detailToken.current === token) {
        toast.error(err instanceof ApiError ? err.message : "加载技能详情失败");
      }
    } finally {
      if (detailToken.current === token) setDetailLoading(false);
    }
  }, []);

  async function downloadBundle(item: SkillMarketItem, version?: string) {
    const key = version ? `${item.slug}@${version}` : item.slug;
    setBusyKey(key);
    try {
      await downloadSkillMarketBundle(item.slug, version);
      toast.success(`已开始下载「${item.name || item.slug}」${version ? ` v${version}` : ""}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "下载失败");
    } finally {
      setBusyKey(null);
    }
  }

  const disabledSlugs = config?.disabled ?? [];
  const hasFilter = Boolean(appliedQ || category);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const isDisabled = (slug: string) => disabledSlugs.includes(slug);

  if (ctx === null) {
    return (
      <div className="glass-panel flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-300 border-t-brand-600" aria-hidden />
        加载中
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel p-4 sm:p-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
          <PackageSearch className="h-6 w-6 text-brand-600 dark:text-brand-300" />
          技能市场
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-stone-400">
          面向桌面端分发的技能包（ZIP，根目录 SKILL.md）：浏览目录、查看版本与发布新技能
        </p>
      </div>

      {loadError ? (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {loadError}
        </p>
      ) : null}

      <Panel>
        <PanelToolbar>
          <div className="relative w-full max-w-xs">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-stone-500"
              aria-hidden
            />
            <input
              value={keyword}
              maxLength={100}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索名称、描述或标识"
              aria-label="搜索技能"
              className="w-full rounded-lg border border-brand-200/70 bg-white/70 py-1.5 pl-8 pr-3 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            />
          </div>

          <Select
            value={category || ALL_CATEGORIES}
            onValueChange={(value) => {
              setCategory(value === ALL_CATEGORIES ? "" : value);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-[140px] text-[13px]" aria-label="按分类筛选">
              <SelectValue placeholder="全部分类" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CATEGORIES}>全部分类</SelectItem>
              {categories.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={sort}
            onValueChange={(value) => {
              setSort(value as SkillMarketSort);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-[130px] text-[13px]" aria-label="排序方式">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={loading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} aria-hidden />
              刷新
            </Button>
            {canManage ? (
              <Button size="sm" onClick={() => setPublishOpen(true)}>
                <Upload className="h-3.5 w-3.5" aria-hidden />
                发布技能包
              </Button>
            ) : (
              <span className="text-[12px] text-slate-400 dark:text-stone-500">仅管理员可发布</span>
            )}
          </div>
        </PanelToolbar>

        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : items.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<FileArchive className="h-5 w-5" aria-hidden />}
              title={hasFilter ? "没有匹配的技能" : "技能市场还没有技能"}
              description={
                hasFilter
                  ? "换个关键词或分类试试。"
                  : canManage
                    ? "上传一个根目录含 SKILL.md 的 ZIP 就能把它发布到市场。"
                    : "还没有技能包。需要时请联系组织管理员发布。"
              }
              action={
                !hasFilter && canManage ? (
                  <Button type="button" size="sm" onClick={() => setPublishOpen(true)}>
                    <Upload className="h-3.5 w-3.5" aria-hidden />
                    发布技能包
                  </Button>
                ) : null
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>技能</th>
                  <th className={thClass}>分类</th>
                  <th className={thClass}>版本</th>
                  <th className={thClass}>安装量</th>
                  <th className={thClass}>发布者</th>
                  <th className={thClass}>状态</th>
                  <th className={thClass}>更新时间</th>
                  <th className={thClass}></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className={`${trClass} cursor-pointer`}
                    onClick={() => void openDetail(item.slug)}
                  >
                    <td className={tdClass}>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-slate-800 dark:text-stone-100">
                          {item.name || item.slug}
                        </span>
                        {isDisabled(item.slug) ? <Chip tone="rose">市场已停用</Chip> : null}
                      </div>
                      <div className="text-[12px] text-slate-400 dark:text-stone-500">{item.slug}</div>
                      <div
                        className="mt-0.5 max-w-md truncate text-[12px] text-slate-500 dark:text-stone-400"
                        title={item.description}
                      >
                        {item.description || "—"}
                      </div>
                    </td>
                    <td className={tdClass}>
                      <div className="flex max-w-[180px] flex-wrap items-center gap-1">
                        {item.category ? <Chip tone="brand">{item.category}</Chip> : <span className="text-xs text-slate-400">—</span>}
                        {item.tags.slice(0, 2).map((tag) => (
                          <Chip key={tag} tone="gray">
                            {tag}
                          </Chip>
                        ))}
                      </div>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap font-mono text-[13px]`}>
                      {item.latest_version ? `v${item.latest_version}` : "—"}
                    </td>
                    <td className={tdClass}>{item.install_count}</td>
                    <td className={`${tdClass} whitespace-nowrap text-[13px]`}>
                      {item.publisher_name ? (
                        <span className="inline-flex items-center gap-1">
                          <UserRound className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                          {item.publisher_name}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={tdClass}>
                      <Chip tone={STATUS_TONE[item.status] ?? "gray"}>
                        {SKILL_MARKET_STATUS_LABELS[item.status] ?? item.status}
                      </Chip>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-[12px] text-slate-500 dark:text-stone-400`}>
                      {formatTime(item.updated_at)}
                    </td>
                    <td className={tdClass} onClick={(event) => event.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!item.latest_version || busyKey === item.slug}
                          onClick={() => void downloadBundle(item)}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden />
                          下载
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void openDetail(item.slug)}>
                          详情
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-slate-100/80 px-3.5 py-3 dark:border-white/10">
          <Pagination
            page={page}
            totalPages={totalPages}
            onPageChange={setPage}
            summary={`共 ${total} 个技能`}
          />
        </div>
      </Panel>

      <Sheet
        open={detailOpen}
        onOpenChange={(open) => {
          setDetailOpen(open);
          if (!open) {
            detailToken.current += 1;
            setDetail(null);
          }
        }}
        className="sm:w-[560px]"
        title={detail?.name || detailSlug || "技能详情"}
        subtitle={
          detail
            ? `${detail.slug}${detail.category ? ` · ${detail.category}` : ""}`
            : detailSlug ?? undefined
        }
        headerExtra={
          detail ? (
            <Chip tone={STATUS_TONE[detail.status] ?? "gray"}>
              {SKILL_MARKET_STATUS_LABELS[detail.status] ?? detail.status}
            </Chip>
          ) : undefined
        }
      >
        {detailLoading && !detail ? (
          <div className="flex items-center gap-2 py-6 text-[13px] text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : !detail ? (
          <p className="py-6 text-[13px] text-slate-400 dark:text-stone-500">没有拿到技能详情，请重试。</p>
        ) : (
          <div className="space-y-5">
            <SheetSection title="用途说明">
              <p className="text-[14px] leading-6 text-slate-700 dark:text-stone-200">
                {detail.description || "—"}
              </p>
            </SheetSection>

            {detail.tags.length > 0 ? (
              <SheetSection title="标签">
                <div className="flex flex-wrap gap-1.5">
                  {detail.tags.map((tag) => (
                    <Chip key={tag} tone="gray">
                      {tag}
                    </Chip>
                  ))}
                </div>
              </SheetSection>
            ) : null}

            <SheetSection title="概览">
              <SheetField label="发布者">{detail.publisher_name || "—"}</SheetField>
              <SheetField label="安装量">{detail.install_count}</SheetField>
              <SheetField label="最新版本">
                {detail.latest_version ? `v${detail.latest_version}` : "—"}
              </SheetField>
              <SheetField label="可见性">
                {SKILL_VISIBILITY_LABELS[detail.visibility ?? ""] ?? detail.visibility ?? "—"}
              </SheetField>
              <SheetField label="更新时间">{formatTime(detail.updated_at)}</SheetField>
              {isDisabled(detail.slug) ? (
                <SheetField label="市场开关">
                  <Chip tone="rose">已停用</Chip>
                </SheetField>
              ) : null}
            </SheetSection>

            <SheetSection title="操作">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!detail.latest_version || busyKey === detail.slug}
                onClick={() => void downloadBundle(detail)}
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                下载最新版本
              </Button>
            </SheetSection>

            <SheetSection title={`版本（${detail.versions.length}）`}>
              {detail.versions.length === 0 ? (
                <p className="text-[12.5px] text-slate-400 dark:text-stone-500">还没有可用版本。</p>
              ) : (
                <div className="space-y-2.5">
                  {detail.versions.map((version) => (
                    <div
                      key={version.semver}
                      className="rounded-xl border border-slate-200/70 bg-white/60 p-3 dark:border-white/10 dark:bg-white/[0.04]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="font-mono text-[13px] font-semibold text-slate-800 dark:text-stone-100">
                            v{version.semver}
                          </span>
                          {version.semver === detail.latest_version ? (
                            <Chip tone="brand">最新</Chip>
                          ) : null}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busyKey === `${detail.slug}@${version.semver}`}
                          onClick={() => void downloadBundle(detail, version.semver)}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden />
                          下载
                        </Button>
                      </div>

                      <p className="mt-1 text-[11.5px] text-slate-400 dark:text-stone-500">
                        发布于 {formatTime(version.published_at)} · {formatSize(version.size)} ·{" "}
                        {version.file_count} 个文件 · {version.prompt_chars} 字
                      </p>

                      <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-5 text-slate-600 dark:text-stone-300">
                        {version.changelog || "（无版本说明）"}
                      </p>

                      <div className="mt-2">
                        <p className="text-[11px] font-semibold tracking-wide text-slate-400 dark:text-stone-500">
                          allowed_tools
                        </p>
                        {version.allowed_tools.length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {version.allowed_tools.map((tool) => (
                              <Chip key={tool} tone="sky">
                                {tool}
                              </Chip>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-0.5 text-[12px] text-slate-400 dark:text-stone-500">未声明</p>
                        )}
                      </div>

                      {version.sha256 ? (
                        <p
                          className="mt-2 break-all font-mono text-[10.5px] text-slate-300 dark:text-stone-600"
                          title={version.sha256}
                        >
                          sha256 {version.sha256.slice(0, 24)}…
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </SheetSection>
          </div>
        )}
      </Sheet>

      <PublishSkillDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        canPublishPublic={isSuperuser}
        config={config}
        onPublished={() => {
          // 回第一页（默认按更新时间排序，新发布的技能在最前），再拉一次列表
          setPage(1);
          setRefreshKey((key) => key + 1);
        }}
      />
    </div>
  );
}

/**
 * 发布技能包弹窗。
 *
 * 后端从 ZIP 里的 SKILL.md 解析 slug/name/description/version/tags/allowed-tools，
 * 所以表单只需要文件 + 版本说明 + 可见性 + 分类；分类留空时用 SKILL.md 里声明的。
 */
function PublishSkillDialog({
  open,
  onOpenChange,
  canPublishPublic,
  config,
  onPublished,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canPublishPublic: boolean;
  config: SkillMarketConfig | null;
  onPublished: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [changelog, setChangelog] = useState("");
  const [visibility, setVisibility] = useState<SkillMarketVisibility>("tenant");
  const [category, setCategory] = useState("");
  const [slug, setSlug] = useState("");
  const [version, setVersion] = useState("1.0.0");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // 每次打开都清空：上次选的文件/填的内容不应该带到下一次发布
  useEffect(() => {
    if (!open) return;
    setFile(null);
    setChangelog("");
    setVisibility("tenant");
    setCategory("");
    setSlug("");
    setVersion("1.0.0");
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
  }, [open]);

  async function submit() {
    if (!file) {
      toast.error("请选择技能包 ZIP");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".zip")) {
      toast.error("技能包必须是 ZIP 文件");
      return;
    }
    const cleanSlug = slug.trim();
    const cleanVersion = version.trim();
    if (cleanSlug && (!/^[a-z][a-z0-9-]{2,48}$/.test(cleanSlug) || cleanSlug.endsWith("-"))) {
      toast.error("技能标识只能是小写字母、数字和连字符，3–49 位，且不能以连字符结尾");
      return;
    }
    if (cleanVersion && !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(cleanVersion)) {
      toast.error("版本必须是 x.y.z，例如 1.0.1");
      return;
    }
    setBusy(true);
    try {
      const result = await publishSkillMarketPackage({
        file,
        changelog: changelog.trim(),
        visibility,
        category: category.trim(),
        slug: cleanSlug,
        version: cleanVersion,
      });
      if (result.repeated) {
        toast.info(`「${result.item.name}」v${result.version.semver} 已存在且内容一致，未重复发布`);
      } else {
        toast.success(
          `${result.created ? "已发布新技能" : "已发布新版本"}「${result.item.name}」v${result.version.semver}`,
        );
      }
      onOpenChange(false);
      onPublished();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "发布失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>发布技能包</DialogTitle>
          <DialogDescription>
            上传根目录含 SKILL.md 的 ZIP；填写技能标识和版本可覆盖 SKILL.md 里的值。同一标识发布更高版本时，会追加为新版本。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="skill-market-package">技能包 ZIP（不超过 24 MiB）</Label>
            <input
              id="skill-market-package"
              ref={fileRef}
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="block w-full text-[13px] text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-100 file:px-3 file:py-1.5 file:text-[13px] file:text-brand-800 dark:text-stone-300 dark:file:bg-brand-500/20 dark:file:text-brand-200"
            />
            {file ? (
              <p className="text-[12px] text-slate-400 dark:text-stone-500">
                {file.name} · {formatSize(file.size)}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="skill-market-slug">技能标识 slug</Label>
              <Input
                id="skill-market-slug"
                value={slug}
                maxLength={49}
                placeholder="例如 quote-check"
                onChange={(event) => setSlug(event.target.value.toLowerCase())}
              />
              <p className="text-[11.5px] text-slate-400 dark:text-stone-500">
                小写字母/数字/连字符；中文名称建议在这里填稳定标识，留空则用 SKILL.md 的 slug 或 name。
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="skill-market-version">版本</Label>
              <Input
                id="skill-market-version"
                value={version}
                maxLength={32}
                placeholder="1.0.0"
                onChange={(event) => setVersion(event.target.value)}
              />
              <p className="text-[11.5px] text-slate-400 dark:text-stone-500">
                必须是 x.y.z；同一标识发布更高版本会追加为新版本。
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>可见性</Label>
              <Select
                value={visibility}
                onValueChange={(value) => setVisibility(value as SkillMarketVisibility)}
              >
                <SelectTrigger aria-label="可见性">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tenant">本组织</SelectItem>
                  <SelectItem value="public" disabled={!canPublishPublic}>
                    平台公共
                  </SelectItem>
                </SelectContent>
              </Select>
              {!canPublishPublic ? (
                <p className="text-[11.5px] text-slate-400 dark:text-stone-500">
                  平台公共技能只有平台管理员可以发布。
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="skill-market-category">分类（可选）</Label>
              <Input
                id="skill-market-category"
                value={category}
                maxLength={40}
                placeholder="留空时用 SKILL.md 声明的分类"
                onChange={(event) => setCategory(event.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="skill-market-changelog">版本说明（可选）</Label>
            <textarea
              id="skill-market-changelog"
              value={changelog}
              maxLength={2000}
              rows={3}
              placeholder="这一版改了什么，会展示在技能详情里"
              onChange={(event) => setChangelog(event.target.value)}
              className="min-h-[80px] w-full rounded-xl border border-slate-200 bg-white/80 p-3 text-sm outline-none focus:border-brand-300 dark:border-white/10 dark:bg-white/5"
            />
          </div>

          {config ? (
            <p className="text-[11.5px] text-slate-400 dark:text-stone-500">
              目录限制：技能描述 {config.catalog.max_description} 字、总量 {config.catalog.max_total} 字。
            </p>
          ) : null}
        </div>

        <DialogFooter className="mt-5">
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button disabled={busy || !file} onClick={() => void submit()}>
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Upload className="h-4 w-4" aria-hidden />
            )}
            发布
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
