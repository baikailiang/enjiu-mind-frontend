"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Globe,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  ApiError,
  fetchUrlPageSnapshot,
  listUrlPages,
  listUrlSources,
  updateUrlSource,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type { UrlPage, UrlSource } from "@/types/knowledge";

const PAGE_SIZE = 20;

const SYNC_FREQUENCY_LABELS: Record<UrlSource["sync_frequency"], string> = {
  manual: "手动",
  daily: "每天",
  weekly: "每周",
  monthly: "每月",
};

/** 来源同步状态：来源行右上角的状态徽标 */
const SYNC_STATUS_LABELS: Record<string, string> = {
  idle: "空闲",
  queued: "排队中",
  running: "同步中",
  failed: "同步失败",
};

const SYNC_STATUS_STYLES: Record<string, string> = {
  idle: "text-slate-400 dark:text-stone-500",
  queued: "text-brand-600 dark:text-brand-300",
  running: "text-brand-600 dark:text-brand-300",
  failed: "text-rose-500 dark:text-rose-400",
};

/** 页面抓取/导入状态，取值来自 url_crawler 对 UrlPage.status 的写入 */
const PAGE_STATUS_LABELS: Record<string, string> = {
  pending: "待抓取",
  queued: "已排队",
  success: "已导入",
  failed: "抓取失败",
  skipped: "已跳过",
  unchanged: "无变化",
  redirected: "已重定向",
};

/** 解析来源的抓取配置。脏数据当空配置处理，别让一条坏 JSON 拖垮整个面板 */
function parseSourceConfig(source: UrlSource): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(source.config || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 下载文件名取页面标题，去掉文件系统不允许的字符 */
function snapshotFilename(page: UrlPage): string {
  const base = page.title || page.canonical_url.replace(/^https?:\/\//, "");
  const safe = base.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60).trim();
  return safe || `snapshot-${page.id}`;
}

export function UrlSourcePanel({
  kbId,
  canWrite,
}: {
  kbId: number;
  /** 该库的内容写权限（后端的 can_write）：只读成员不能改抓取配置 */
  canWrite: boolean;
}) {
  const [sources, setSources] = useState<UrlSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listUrlSources(kbId);
      setSources(items);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载网页来源失败");
    } finally {
      setLoading(false);
    }
  }, [kbId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  /** 翻转「引用溯源快照」：PATCH 收完整 config，其余抓取参数原样保留 */
  async function handleToggleSnapshot(source: UrlSource, next: boolean) {
    setTogglingId(source.id);
    try {
      const config = { ...parseSourceConfig(source), archivedSnapshot: next };
      const updated = await updateUrlSource(kbId, source.id, {
        config: JSON.stringify(config),
      });
      setSources((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新快照配置失败");
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="glass-panel mb-6 p-6">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-brand-800 dark:text-brand-200">网页来源</h3>
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          aria-label="刷新网页来源"
          title="刷新"
          className="rounded-md p-1.5 text-slate-300 dark:text-stone-600 transition-colors hover:bg-brand-50 dark:hover:bg-brand-500/15 hover:text-brand-600 dark:hover:text-brand-300"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </button>
      </div>

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-200/80 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/15 p-3">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
          <p className="text-sm text-red-600 dark:text-red-300">{error}</p>
        </div>
      )}

      {loading && sources.length === 0 ? (
        <div className="space-y-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="skeleton-block h-14 rounded-xl" />
          ))}
        </div>
      ) : sources.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-400 dark:text-stone-500">
          暂无网页来源。通过「导入知识 → 网页链接」添加后，可在这里查看同步状态并溯源快照。
        </p>
      ) : (
        <ul className="divide-y divide-brand-100/70 dark:divide-white/10">
          {sources.map((source) => {
            const snapshotOn = Boolean(parseSourceConfig(source).archivedSnapshot);
            const expanded = expandedId === source.id;
            return (
              <li key={source.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : source.id)}
                    aria-expanded={expanded}
                    aria-label={`${expanded ? "收起" : "展开"} ${source.root_url} 的页面列表`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-500/15 text-brand-600 dark:text-brand-300 transition-colors hover:bg-brand-100 dark:hover:bg-brand-500/15"
                  >
                    <Globe className="h-5 w-5" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-700 dark:text-stone-200" title={source.root_url}>
                      {source.root_url}
                    </p>
                    <p className="text-xs text-slate-400 dark:text-stone-500">
                      {SYNC_FREQUENCY_LABELS[source.sync_frequency]}同步 · 上次{" "}
                      {formatDateTime(source.last_sync_at)} · 导入 {source.last_sync_imported} 页
                      {source.last_sync_failed > 0 ? ` · 失败 ${source.last_sync_failed}` : ""}
                    </p>
                  </div>

                  <span
                    className={cn(
                      "shrink-0 text-xs font-medium",
                      SYNC_STATUS_STYLES[source.sync_status] ?? "text-slate-400 dark:text-stone-500"
                    )}
                  >
                    {SYNC_STATUS_LABELS[source.sync_status] ?? source.sync_status}
                  </span>

                  {/* 溯源快照开关：开启后的同步才保存原始 HTML，已有页面不回溯补存。
                      它是写动作（PATCH 抓取配置），只读成员连开关都不显示 */}
                  {canWrite && (
                    <label className="hidden shrink-0 items-center gap-2 sm:flex">
                      <span className="text-xs text-slate-500 dark:text-stone-400">溯源快照</span>
                      <Switch
                        checked={snapshotOn}
                        disabled={togglingId === source.id}
                        onCheckedChange={(v) => void handleToggleSnapshot(source, v)}
                      />
                    </label>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setExpandedId(expanded ? null : source.id)}
                  >
                    {expanded ? (
                      <>
                        收起
                        <ChevronUp className="ml-1 h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        查看页面
                        <ChevronDown className="ml-1 h-3.5 w-3.5" />
                      </>
                    )}
                  </Button>
                </div>

                {source.sync_status === "failed" && source.last_error && (
                  <p className="ml-12 mt-1.5 truncate text-xs text-rose-500 dark:text-rose-400" title={source.last_error}>
                    {source.last_error}
                  </p>
                )}

                {expanded && <SourcePages kbId={kbId} source={source} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** 单个来源展开后的页面清单：抓取状态 + 快照溯源操作 */
function SourcePages({ kbId, source }: { kbId: number; source: UrlSource }) {
  const [items, setItems] = useState<UrlPage[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ page: UrlPage; url: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listUrlPages(kbId, source.id, { page, page_size: PAGE_SIZE });
      setItems(res.items);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载页面失败");
    } finally {
      setLoading(false);
    }
  }, [kbId, source.id, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // 翻页/来源删除后当前页可能越界，回退到最后一页
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  /** 快照内容来自第三方网站：预览必须关进 sandbox iframe，下载走附件，绝不写进本站 document */
  async function openPreview(page: UrlPage) {
    setBusyId(page.id);
    try {
      const blob = await fetchUrlPageSnapshot(kbId, source.id, page.id);
      const url = URL.createObjectURL(new Blob([blob], { type: "text/html" }));
      setPreview({ page, url });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载快照失败");
    } finally {
      setBusyId(null);
    }
  }

  function closePreview() {
    setPreview((cur) => {
      if (cur) URL.revokeObjectURL(cur.url);
      return null;
    });
  }

  async function downloadSnapshot(page: UrlPage) {
    setBusyId(page.id);
    try {
      const blob = await fetchUrlPageSnapshot(kbId, source.id, page.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${snapshotFilename(page)}.html`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "下载快照失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-brand-100/80 dark:border-brand-500/30 bg-white/50 dark:bg-white/10 p-3">
      {error && <p className="mb-2 text-xs text-red-500 dark:text-red-400">{error}</p>}

      {loading && items.length === 0 ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton-block h-10 rounded-lg" />
          ))}
        </div>
      ) : total === 0 ? (
        <p className="py-4 text-center text-xs text-slate-400 dark:text-stone-500">该来源还没有抓取到页面</p>
      ) : (
        <>
          <ul className="divide-y divide-brand-100/60 dark:divide-white/10">
            {items.map((page) => (
              <li key={page.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-700 dark:text-stone-200" title={page.title ?? page.canonical_url}>
                    {page.title || page.canonical_url}
                  </p>
                  <p className="truncate text-xs text-slate-400 dark:text-stone-500" title={page.canonical_url}>
                    深度 {page.depth} · {formatDateTime(page.updated_at)}
                    {page.status === "failed" && page.last_error ? ` · ${page.last_error}` : ""}
                  </p>
                </div>

                <span
                  className={cn(
                    "shrink-0 text-xs font-medium",
                    page.status === "success"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : page.status === "failed"
                        ? "text-rose-500 dark:text-rose-400"
                        : "text-slate-400 dark:text-stone-500"
                  )}
                >
                  {PAGE_STATUS_LABELS[page.status] ?? page.status}
                </span>

                {/* 溯源操作列：有快照才可查看/下载，否则给一个明确的占位 */}
                {page.has_snapshot ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyId === page.id}
                      onClick={() => void openPreview(page)}
                    >
                      {busyId === page.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      查看
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyId === page.id}
                      onClick={() => void downloadSnapshot(page)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      下载
                    </Button>
                  </div>
                ) : (
                  <span
                    className="w-[104px] shrink-0 text-right text-xs text-slate-300 dark:text-stone-600"
                    title="开启「溯源快照」后，之后的同步才会保存该页快照"
                  >
                    —
                  </span>
                )}
              </li>
            ))}
          </ul>

          {totalPages > 1 && (
            <div className="mt-3 flex items-center justify-end gap-2 border-t border-brand-100/60 dark:border-brand-500/30 pt-3">
              <span className="mr-1 text-xs text-slate-400 dark:text-stone-500">
                第 {page} / {totalPages} 页 · 共 {total} 页
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                aria-label="上一页"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronUp className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                aria-label="下一页"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <ChevronDown className="h-4 w-4" />
              </Button>
            </div>
          )}
        </>
      )}

      <Dialog
        open={preview !== null}
        onOpenChange={(v) => {
          if (!v) closePreview();
        }}
      >
        <DialogContent className="flex max-w-4xl flex-col">
          <DialogHeader>
            <DialogTitle>快照预览</DialogTitle>
            <DialogDescription className="truncate">
              {preview?.page.canonical_url}
            </DialogDescription>
          </DialogHeader>

          {preview && (
            <iframe
              sandbox=""
              src={preview.url}
              title="快照预览"
              className="h-[60vh] w-full rounded-lg border border-brand-100 dark:border-brand-500/30 bg-white dark:bg-white/10"
            />
          )}

          <p className="text-xs text-slate-400 dark:text-stone-500">
            快照是抓取当时保存的原始 HTML，仅用于溯源比对：预览不会执行页面脚本，页内引用的图片等资源可能已失效。
          </p>

          <div className="flex justify-end gap-2">
            {preview && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void downloadSnapshot(preview.page)}
              >
                <Download className="mr-1 h-3.5 w-3.5" />
                下载快照
              </Button>
            )}
            <Button type="button" size="sm" onClick={closePreview}>
              关闭
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
