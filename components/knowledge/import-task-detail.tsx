"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { detectFileType, formatFileSize } from "@/components/knowledge/add-data-wizard/utils";
import {
  ApiError,
  fetchImportTaskImage,
  fetchImportTaskMarkdown,
  fetchImportTaskSource,
  getImportTaskResult,
} from "@/lib/api";
import type { ImportTask, ImportTaskResultDetail } from "@/types/knowledge";

/** 缩略图最多展示几张：几百张图的文档全铺会拖垮弹窗 */
const MAX_IMAGE_THUMBS = 12;

function formatDuration(
  startIso: string | null,
  endIso: string | null
): string | null {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  const seconds = Math.max(1, Math.round((end - start) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
}

function taskTypeLabel(task: ImportTask): string {
  if (task.task_type === "url_page") return "网页";
  if (task.task_type === "url_attachment") return "网页附件";
  switch (detectFileType(task.filename)) {
    case "audio":
      return "音频";
    case "video":
      return "视频";
    case "image":
      return "图片";
    default:
      return "文档";
  }
}

/**
 * 弹窗内的分区：统一的分隔线 + 小节标题，让「原文件 / 正文 / 图片 / OCR /
 * 模型」各块一眼可分，而不是一堆长得一样的文字堆在一起。
 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-slate-100 dark:border-white/10 pt-4">
      <h4 className="mb-2 text-sm font-medium text-slate-500 dark:text-stone-400">{title}</h4>
      {children}
    </section>
  );
}

function EmptyHint({ text = "无" }: { text?: string }) {
  return <p className="text-sm text-slate-300 dark:text-stone-600">{text}</p>;
}

function LoadingHint({ text = "加载中…" }: { text?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-sm text-slate-400 dark:text-stone-500">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      {text}
    </p>
  );
}

/** 概览数据卡。底部占位行固定存在，缺 hint 时不改变卡片高度 */
function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string | null;
}) {
  return (
    <div className="rounded-xl border border-brand-100/80 dark:border-brand-500/30 bg-brand-50/50 dark:bg-brand-500/15 px-3 py-2.5 text-center">
      <p className="text-xs text-slate-500 dark:text-stone-400">{label}</p>
      <p className="mt-0.5 text-lg font-semibold leading-6 text-brand-800 dark:text-brand-200">{value}</p>
      <p
        className={cn(
          "text-xs",
          hint ? "text-slate-400 dark:text-stone-500" : "text-transparent"
        )}
      >
        {hint ?? "·"}
      </p>
    </div>
  );
}

export function ImportTaskDetailDialog({
  kbId,
  task,
  onOpenChange,
}: {
  kbId: number;
  task: ImportTask | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [detail, setDetail] = useState<ImportTaskResultDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<{ index: number; url: string }[]>([]);
  const [downloadingSource, setDownloadingSource] = useState(false);
  /** 灯箱当前展示的缩略图；zoomed 表示按原始尺寸查看，否则适应屏幕 */
  const [lightbox, setLightbox] = useState<{ index: number; url: string } | null>(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);

  const open = task !== null;
  const failed = task?.status === "failed";

  useEffect(() => {
    if (!task) {
      setDetail(null);
      setMarkdown(null);
      setThumbs([]);
      setLightbox(null);
      setError(null);
      return;
    }
    let alive = true;
    const createdUrls: string[] = [];

    setDetail(null);
    setMarkdown(null);
    setThumbs([]);
    setLightbox(null);
    setError(null);
    setLoading(true);

    getImportTaskResult(kbId, task.task_id)
      .then(async (res) => {
        if (!alive) return;
        setDetail(res);
        // 正文与缩略图并行渐进加载：先到先显示，个别失败不阻塞其余部分
        if (res.has_markdown) {
          try {
            const blob = await fetchImportTaskMarkdown(kbId, task.task_id);
            const text = await blob.text();
            if (alive) setMarkdown(text);
          } catch {
            if (alive) setMarkdown(null);
          }
        }
        const count = Math.min(res.images.length, MAX_IMAGE_THUMBS);
        const loaded: { index: number; url: string }[] = [];
        for (let index = 0; index < count; index += 1) {
          try {
            const blob = await fetchImportTaskImage(kbId, task.task_id, index);
            const url = URL.createObjectURL(blob);
            createdUrls.push(url);
            loaded.push({ index, url });
          } catch {
            break;
          }
          if (alive) setThumbs([...loaded]);
        }
      })
      .catch((err) => {
        if (alive) setError(err instanceof ApiError ? err.message : "加载结果详情失败");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [kbId, task]);

  /** 下载原始文件：带鉴权取回 Blob 后交给浏览器的下载行为，保留原文件名 */
  async function downloadSource() {
    if (!task) return;
    setDownloadingSource(true);
    try {
      const blob = await fetchImportTaskSource(kbId, task.task_id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = task.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "下载原文件失败");
    } finally {
      setDownloadingSource(false);
    }
  }

  function openLightbox(thumb: { index: number; url: string }) {
    setLightbox(thumb);
    setLightboxZoomed(false);
  }

  /** 在已加载的缩略图之间循环切换（按 thumbs 里的位置，而不是图片序号） */
  function stepLightbox(delta: number) {
    if (thumbs.length === 0) return;
    const at = lightbox
      ? thumbs.findIndex((thumb) => thumb.index === lightbox.index)
      : -1;
    const next = thumbs[((at === -1 ? 0 : at) + delta + thumbs.length) % thumbs.length];
    setLightbox(next);
    setLightboxZoomed(false);
  }

  // 灯箱打开时支持 ← → 键翻页；不设依赖数组，每次渲染重挂监听，避免闭包过期
  useEffect(() => {
    if (!lightbox || thumbs.length <= 1) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "ArrowLeft") stepLightbox(-1);
      if (event.key === "ArrowRight") stepLightbox(1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const isTranscript = detail?.is_transcript ?? false;
  const duration = task ? formatDuration(task.started_at, task.finished_at) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-slate-100 dark:border-white/10 px-6 pb-4 pr-12 pt-5">
          <DialogTitle>结果详情</DialogTitle>
          <DialogDescription asChild>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span
                className="max-w-[320px] truncate text-sm font-medium text-slate-700 dark:text-stone-200"
                title={task?.filename ?? undefined}
              >
                {task?.filename ?? ""}
              </span>
              {task && (
                <>
                  <span className="rounded-full bg-slate-100 dark:bg-white/5 px-2 py-0.5 text-xs text-slate-500 dark:text-stone-400">
                    {taskTypeLabel(task)} · {formatFileSize(task.file_size)}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                      failed
                        ? "bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-300"
                        : "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    )}
                  >
                    {failed ? (
                      <AlertCircle className="h-3 w-3" aria-hidden />
                    ) : (
                      <CheckCircle2 className="h-3 w-3" aria-hidden />
                    )}
                    {failed ? "导入失败" : "已完成"}
                  </span>
                </>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        {/* 可滚动正文：失败原因再长也只在这一段里滚，不会顶到下方固定的关闭按钮 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {loading && !detail && (
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            正在加载结果详情…
          </p>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200/80 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/15 p-3">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
            <p className="text-sm text-red-600 dark:text-red-300">{error}</p>
          </div>
        )}

        {task && detail && (
          <div className="space-y-4">
            {/* 概览：分块 / 向量 / 耗时 */}
            <div className="grid grid-cols-3 gap-2">
              <StatCard
                label="分块数量"
                value={detail.chunk_count ?? "—"}
                hint={detail.chunk_count == null ? "未向量化" : null}
              />
              <StatCard
                label="向量数量"
                value={detail.vector_count ?? "—"}
                hint={detail.vector_count == null ? "未向量化" : null}
              />
              <StatCard label="耗时" value={duration ?? "—"} />
            </div>

            {/* 原文件 */}
            <Section title="原文件">
              <div className="flex items-center gap-3 rounded-xl bg-slate-50/80 dark:bg-white/5 px-3 py-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white dark:bg-white/10 text-brand-600 dark:text-brand-300 shadow-sm">
                  <FileText className="h-4 w-4" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-sm font-medium text-slate-700 dark:text-stone-200"
                    title={task.filename}
                  >
                    {task.filename}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-stone-500">
                    {taskTypeLabel(task)} · {formatFileSize(task.file_size)}
                  </p>
                </div>
                {detail.has_source && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={downloadingSource}
                    onClick={() => void downloadSource()}
                  >
                    {downloadingSource ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                    )}
                    下载
                  </Button>
                )}
                {task.source_url && (
                  <a
                    href={task.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-brand-200/70 dark:border-brand-500/30 bg-white dark:bg-white/10 px-2.5 py-1.5 text-sm text-brand-600 dark:text-brand-300 transition-colors hover:text-brand-800 dark:hover:text-brand-200"
                  >
                    原始页面
                    <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                )}
              </div>
            </Section>

            {/* 解析后的 Markdown / 转写文本 */}
            <Section title={isTranscript ? "转写文本" : "解析后的 Markdown"}>
              {detail.has_markdown ? (
                markdown !== null ? (
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-100 dark:border-white/10 bg-slate-50/80 dark:bg-white/5 p-3 font-mono text-xs leading-relaxed text-slate-700 dark:text-stone-200">
                    {markdown}
                  </pre>
                ) : (
                  <LoadingHint text="正文加载中…" />
                )
              ) : (
                <EmptyHint text="该任务没有解析产物" />
              )}
            </Section>

            {/* 提取出的图片 */}
            <Section title={`提取出的图片（${detail.images.length}）`}>
              {detail.images.length === 0 ? (
                <EmptyHint />
              ) : thumbs.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  {thumbs.map((thumb) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={thumb.index}
                      src={thumb.url}
                      alt={detail.images[thumb.index]}
                      title={detail.images[thumb.index]}
                      onClick={() => openLightbox(thumb)}
                      className="h-24 w-24 cursor-zoom-in rounded-lg border border-slate-100 dark:border-white/10 bg-white dark:bg-white/10 object-cover transition-opacity hover:opacity-90"
                    />
                  ))}
                  {detail.images.length > thumbs.length && (
                    <span className="text-xs text-slate-400 dark:text-stone-500">
                      仅展示前 {thumbs.length} 张，共 {detail.images.length} 张
                    </span>
                  )}
                </div>
              ) : (
                <LoadingHint text="图片加载中…" />
              )}
            </Section>

            {/* OCR 内容 */}
            <Section title="OCR 内容">
              {detail.ocr_items.length === 0 ? (
                <EmptyHint text="无配图文字" />
              ) : (
                <ul className="space-y-2">
                  {detail.ocr_items.map((item, index) => (
                    <li
                      key={`${item.image}-${index}`}
                      className="rounded-xl bg-slate-50/80 dark:bg-white/5 px-3 py-2"
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <span className="rounded bg-brand-100/80 dark:bg-brand-500/15 px-1.5 py-0.5 text-xs font-medium text-brand-700 dark:text-brand-300">
                          {item.label}
                        </span>
                        {item.image && (
                          <span className="truncate text-xs text-slate-400 dark:text-stone-500">
                            {item.image}
                          </span>
                        )}
                      </div>
                      <p className="text-sm leading-relaxed text-slate-600 dark:text-stone-300">{item.text}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* 使用的模型 */}
            <Section title="使用的模型">
              {detail.models.length === 0 ? (
                <EmptyHint text="无记录" />
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-white/10 rounded-xl border border-slate-100 dark:border-white/10">
                  {detail.models.map((model, index) => (
                    <li
                      key={`${model.purpose}-${index}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <span className="text-slate-500 dark:text-stone-400">{model.purpose}</span>
                      <span className="font-mono font-medium text-slate-700 dark:text-stone-200">
                        {model.model}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* 失败原因 */}
            {failed && (
              <Section title="失败原因">
                <div className="flex items-start gap-2 rounded-xl border border-red-200/80 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/15 p-3">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" aria-hidden />
                  <p className="text-sm leading-relaxed text-red-600 dark:text-red-300 [overflow-wrap:anywhere]">
                    {task.error_message ?? "未记录失败原因"}
                  </p>
                </div>
              </Section>
            )}
          </div>
        )}

        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-100 dark:border-white/10 bg-white/40 dark:bg-white/5 px-6 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            关闭
          </Button>
        </div>

        {/* 图片灯箱：顶栏（文件名 / 计数 / 视图切换 / 关闭）+ 居中大图 + 左右翻页 */}
        {lightbox && detail && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[60] flex flex-col bg-black/90 dark:bg-black/70"
            onClick={() => setLightbox(null)}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="max-w-[280px] truncate rounded-full bg-white/10 dark:bg-white/5 px-3 py-1 text-sm text-white/90"
                  title={detail.images[lightbox.index]}
                >
                  {detail.images[lightbox.index]}
                </span>
                {thumbs.length > 1 && (
                  <span className="shrink-0 text-sm text-white/60">
                    第 {thumbs.findIndex((t) => t.index === lightbox.index) + 1} /{" "}
                    {thumbs.length} 张
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLightboxZoomed((z) => !z)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 dark:bg-white/5 px-3 text-sm text-white transition-colors hover:bg-white/20 dark:hover:bg-white/5"
                >
                  {lightboxZoomed ? (
                    <Minimize2 className="h-4 w-4" aria-hidden />
                  ) : (
                    <Maximize2 className="h-4 w-4" aria-hidden />
                  )}
                  {lightboxZoomed ? "适应屏幕" : "原始尺寸"}
                </button>
                <button
                  type="button"
                  aria-label="关闭灯箱"
                  onClick={() => setLightbox(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 dark:bg-white/5 text-white transition-colors hover:bg-white/20 dark:hover:bg-white/5"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>

            <div
              className="relative flex min-h-0 w-full flex-1 overflow-auto p-4"
              onClick={() => setLightbox(null)}
            >
              {/* m-auto 居中：图片小于容器时居中显示，放大后也不裁切、可滚动到边 */}
              <div className="m-auto">
                <motion.img
                  key={lightbox.url}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.15 }}
                  src={lightbox.url}
                  alt={detail.images[lightbox.index]}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxZoomed((z) => !z);
                  }}
                  className={cn(
                    "rounded-lg shadow-2xl",
                    lightboxZoomed
                      ? "max-h-none max-w-none cursor-zoom-out"
                      : "max-h-[calc(100vh-11rem)] max-w-full cursor-zoom-in object-contain"
                  )}
                />
              </div>

              {thumbs.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="上一张"
                    onClick={(e) => {
                      e.stopPropagation();
                      stepLightbox(-1);
                    }}
                    className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 dark:bg-white/5 text-white transition-colors hover:bg-white/20 dark:hover:bg-white/5"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label="下一张"
                    onClick={(e) => {
                      e.stopPropagation();
                      stepLightbox(1);
                    }}
                    className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 dark:bg-white/5 text-white transition-colors hover:bg-white/20 dark:hover:bg-white/5"
                  >
                    <ChevronRight className="h-5 w-5" aria-hidden />
                  </button>
                </>
              )}
            </div>

            <div
              className="shrink-0 pb-3 pt-1 text-center text-xs text-white/50"
              onClick={(e) => e.stopPropagation()}
            >
              点击图片或顶部按钮切换 适应屏幕 / 原始尺寸
              {thumbs.length > 1 ? "，← → 键或两侧箭头切换图片" : ""}
              ，点击空白处关闭
            </div>
          </motion.div>
        )}
      </DialogContent>
    </Dialog>
  );
}
