"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Binary,
  Blocks,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Network,
  ScanText,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { detectFileType, formatFileSize } from "@/components/knowledge/add-data-wizard/utils";
import { TaskGraphPreviewDialog } from "@/components/knowledge/task-graph-preview";
import { ChunkManagerDialog } from "@/components/knowledge/chunk-manager-dialog";
import {
  EmptyHint,
  ImageGrid,
  MarkdownViewer,
  OcrList,
  Section,
  StatStrip,
  TaskDetailHeader,
  type Thumb,
} from "@/components/knowledge/import-task-detail-parts";
import {
  ApiError,
  fetchImportTaskImage,
  fetchImportTaskMarkdown,
  fetchImportTaskSource,
  getImportTaskResult,
} from "@/lib/api";
import type {
  ImportTask,
  ImportTaskResultDetail,
  KgGlobalResultSummary,
} from "@/types/knowledge";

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

function extractTranscriptBody(markdown: string): string {
  const heading = markdown.match(/^##\s*(?:转写正文|语音转写)\s*$/m);
  let body = "";
  if (heading && heading.index !== undefined) {
    const rest = markdown.slice(heading.index + heading[0].length);
    const nextHeading = rest.search(/^##\s+/m);
    body = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;
  } else {
    const lines = markdown.split("\n");
    const start = lines.findIndex((line) => /^\[[0-9:.]+\]/.test(line));
    const slice = start >= 0 ? lines.slice(start) : lines;
    const next = slice.findIndex(
      (line, index) => index > 0 && line.startsWith("## "),
    );
    body = (next >= 0 ? slice.slice(0, next) : slice).join("\n");
  }
  return body.trim();
}

function extractVisualDescriptions(markdown: string): string {
  const heading = markdown.match(/^##\s*画面描述\s*$/m);
  if (!heading || heading.index === undefined) return "";
  const rest = markdown.slice(heading.index + heading[0].length);
  const nextHeading = rest.search(/^##\s+/m);
  const section = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;
  const lines: string[] = [];
  for (const raw of section.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("|") || !line.endsWith("|")) continue;
    const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
    if (cells.length < 2) continue;
    const time = cells[0];
    if (time === "时间点" || /^:?-{2,}:?$/.test(time)) continue;
    const text = cells.slice(1).join("|").trim();
    if (text) lines.push(`[${time}] 画面：${text}`);
  }
  return lines.join("\n");
}

function extractVideoBody(markdown: string): string {
  return [extractTranscriptBody(markdown), extractVisualDescriptions(markdown)]
    .filter(Boolean)
    .join("\n\n");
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

function LoadingHint({ text = "加载中…" }: { text?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-sm text-slate-400 dark:text-stone-500">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      {text}
    </p>
  );
}

export function ImportTaskDetailDialog({
  kbId,
  task,
  canWrite,
  onOpenChange,
}: {
  kbId: number;
  task: ImportTask | null;
  canWrite: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [detail, setDetail] = useState<ImportTaskResultDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Thumb[]>([]);
  const [downloadingSource, setDownloadingSource] = useState(false);
  /** 灯箱当前展示的缩略图；zoomed 表示按原始尺寸查看，否则适应屏幕 */
  const [lightbox, setLightbox] = useState<Thumb | null>(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  /** 打开知识图谱预览的任务；null 表示预览弹窗关闭 */
  const [graphPreviewTask, setGraphPreviewTask] = useState<ImportTask | null>(null);
  const [chunkManagerOpen, setChunkManagerOpen] = useState(false);
  const taskIdRef = useRef<string | null>(null);

  const open = task !== null;
  const failed = task?.status === "failed";

  useEffect(() => {
    taskIdRef.current = task?.task_id ?? null;
    if (!task) {
      setDetail(null);
      setMarkdown(null);
      setThumbs([]);
      setLightbox(null);
      setError(null);
      setChunkManagerOpen(false);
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
        if (detectFileType(task.filename) !== "video") {
          const count = Math.min(res.images.length, MAX_IMAGE_THUMBS);
          const loaded: Thumb[] = [];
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

  async function refreshDetail() {
    const taskId = task?.task_id;
    if (!taskId) return;
    try {
      const res = await getImportTaskResult(kbId, taskId);
      if (taskIdRef.current === taskId) setDetail(res);
    } catch {
      // 刷新失败时保留现有详情，重新打开弹窗会再次加载
    }
  }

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

  function openLightbox(thumb: Thumb) {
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
  const isVideo = task ? detectFileType(task.filename) === "video" : false;
  const duration = task ? formatDuration(task.started_at, task.finished_at) : null;
  // 文档 / 音频的分块数和向量数一一对应，重复展示没有信息量；
  // 只有视频（转写分块 + 画面描述向量）等场景会不同，才需要单独显示。
  const showVectorCount =
    !!detail &&
    detail.vector_count != null &&
    detail.vector_count !== detail.chunk_count;
  const chunkClickable = task?.status === "success" && task.task_type !== "reindex";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col overflow-hidden p-0">
        <TaskDetailHeader
          filename={task?.filename ?? ""}
          meta={task ? `${taskTypeLabel(task)} · ${formatFileSize(task.file_size)}` : null}
          failed={failed}
          icon={<FileText className="h-4 w-4" />}
        />

        {/* 可滚动正文：失败原因再长也只在这一段里滚，不会顶到下方固定的关闭按钮 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading && !detail && (
            <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在加载结果详情…
            </p>
          )}

          {error && (
            <div
              className="flex items-start gap-2.5 rounded-xl border border-red-200/80 bg-red-50/70 p-3.5 dark:border-red-500/30 dark:bg-red-500/10"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" aria-hidden />
              <p className="text-sm text-red-600 dark:text-red-300">{error}</p>
            </div>
          )}

          {task && detail && (
            <div className="space-y-4">
              {/* 解析成功但没进向量库：说清原因，别让这里看起来是一次完全成功的导入 */}
              {detail.warning && (
                <div
                  className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10"
                  role="alert"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden />
                  <p className="text-sm text-amber-700 dark:text-amber-300">{detail.warning}</p>
                </div>
              )}

              {/* 概览：分块 / 向量（仅与分块数不同时展示）/ 耗时 */}
              <StatStrip
                items={[
                  {
                    icon: <Blocks className="h-3 w-3" />,
                    tone: "bg-brand-100 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300",
                    label: "切片总数",
                    value: detail.chunk_count ?? "—",
                    hint: detail.chunk_count == null ? "未向量化" : null,
                    onClick: chunkClickable ? () => setChunkManagerOpen(true) : undefined,
                    title: chunkClickable ? "查看切片管理" : undefined,
                  },
                  ...(showVectorCount
                    ? [
                        {
                          icon: <Binary className="h-3 w-3" />,
                          tone: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
                          label: isTranscript ? "向量数量" : "生效切片",
                          value: detail.vector_count ?? "—",
                          hint: isTranscript ? "含画面描述向量" : null,
                        },
                      ]
                    : []),
                  {
                    icon: <Clock className="h-3 w-3" />,
                    tone: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300",
                    label: "耗时",
                    value: duration ?? "—",
                  },
                ]}
              />

              {/* 原文件 */}
              <Section
                icon={<FileText className="h-3.5 w-3.5" />}
                title="原文件"
              >
                <div className="flex items-center gap-3 rounded-xl border border-brand-100/70 bg-white/50 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-100 to-brand-50 text-brand-600 dark:from-brand-500/20 dark:to-brand-500/10 dark:text-brand-300">
                    <FileText className="h-4 w-4" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-sm font-medium text-slate-700 dark:text-stone-200"
                      title={task.filename}
                    >
                      {task.filename}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-stone-500">
                      {taskTypeLabel(task)} · {formatFileSize(task.file_size)}
                    </p>
                  </div>
                  {detail.has_source && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0"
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
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-brand-200/70 bg-white px-2.5 py-1.5 text-xs text-brand-600 transition-colors hover:border-brand-300 hover:text-brand-800 dark:border-brand-500/30 dark:bg-white/10 dark:text-brand-300 dark:hover:text-brand-200"
                    >
                      原始页面
                      <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  )}
                </div>
              </Section>

              {/* 解析后的 Markdown / 转写文本 */}
              <Section
                icon={<FileCode2 className="h-3.5 w-3.5" />}
                tone="bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"
                title={isTranscript ? "转写文本" : "解析后的 Markdown"}
              >
                {detail.has_markdown ? (
                  markdown !== null ? (
                    <MarkdownViewer
                      text={
                        isTranscript
                          ? isVideo
                            ? extractVideoBody(markdown)
                            : extractTranscriptBody(markdown)
                          : markdown
                      }
                    />
                  ) : (
                    <LoadingHint text="正文加载中…" />
                  )
                ) : (
                  <EmptyHint text="该任务没有解析产物" />
                )}
              </Section>

              {/* 提取出的图片：视频里这些是抽帧关键帧，不在结果页展示 */}
              {!isVideo && (
                <Section
                  icon={<ImageIcon className="h-3.5 w-3.5" />}
                  tone="bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300"
                  title="提取出的图片"
                  extra={
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-500 dark:bg-white/10 dark:text-stone-400">
                      {detail.images.length}
                    </span>
                  }
                >
                  {detail.images.length === 0 ? (
                    <EmptyHint />
                  ) : thumbs.length > 0 ? (
                    <ImageGrid images={detail.images} thumbs={thumbs} onOpen={openLightbox} />
                  ) : (
                    <LoadingHint text="图片加载中…" />
                  )}
                </Section>
              )}

              {/* 配图文字 */}
              <Section
                icon={<ScanText className="h-3.5 w-3.5" />}
                tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"
                title="配图文字"
                extra={
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-500 dark:bg-white/10 dark:text-stone-400">
                    {detail.ocr_items.length} 张配图
                  </span>
                }
              >
                <OcrList items={detail.ocr_items} />
              </Section>

              {/* 知识图谱：抽取摘要 + 可视化预览入口。未开启构建的任务没有这一节 */}
              {task.result?.kg && (
                <Section
                  icon={<Network className="h-3.5 w-3.5" />}
                  tone="bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"
                  title="知识图谱"
                >
                  {task.result.kg.status === "built" ? (
                    <div className="space-y-2">
                    <div className="flex items-center gap-3 rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3.5 py-2.5 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                      <div className="flex min-w-0 flex-1 items-center gap-4">
                        <span className="flex flex-col">
                          <span className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                            实体
                          </span>
                          <span className="text-base font-semibold leading-tight tabular-nums text-emerald-800 dark:text-emerald-200">
                            {task.result.kg.node_count ?? 0}
                          </span>
                        </span>
                        <span className="h-8 w-px bg-emerald-200/70 dark:bg-emerald-500/25" aria-hidden />
                        <span className="flex flex-col">
                          <span className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                            关系
                          </span>
                          <span className="text-base font-semibold leading-tight tabular-nums text-emerald-800 dark:text-emerald-200">
                            {task.result.kg.edge_count ?? 0}
                          </span>
                        </span>
                        {task.result.kg.model && (
                          <span className="min-w-0 truncate text-[11px] text-slate-500 dark:text-stone-400">
                            抽取模型 {task.result.kg.model}
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => setGraphPreviewTask(task)}
                      >
                        <Network className="mr-1 h-3.5 w-3.5" aria-hidden />
                        查看图谱
                      </Button>
                    </div>
                    {/* 抽取过程中有批次失败：图谱建出来了，但内容缺了几批。
                        后端不再吞掉这类 LLM 报错，原样带回来给用户看 */}
                    {!!task.result.kg.errors?.length && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden />
                        <div className="min-w-0">
                          <p className="text-xs text-amber-800 dark:text-amber-200">
                            图谱抽取有 {task.result.kg.errors.length} 处失败（其余内容已正常入库）
                          </p>
                          <ul className="mt-1 space-y-0.5">
                            {task.result.kg.errors.map((item, index) => (
                              <li key={index} className="break-all text-[11px] text-amber-700/90 dark:text-amber-300/80">
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                    {/* 没对齐上、但有候选的知识点：已进待人工复核队列，不再丢弃 */}
                    {!!task.result.kg.pending_review && (
                      <p className="text-[11px] text-slate-500 dark:text-stone-400">
                        有 {task.result.kg.pending_review} 个知识点没对齐到标准概念，
                        已进「待人工复核」队列（GET /kgraph/alignment/pending）
                      </p>
                    )}
                    </div>
                  ) : task.result.kg.status === "failed" ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" aria-hidden />
                      <div className="min-w-0">
                        <p className="text-sm text-amber-800 dark:text-amber-200">
                          图谱构建失败
                          <span className="ml-2 text-xs font-normal opacity-70">
                            不影响文档导入与检索
                          </span>
                        </p>
                        {task.result.kg.error && (
                          <p className="mt-1 break-all text-xs text-amber-700/90 dark:text-amber-300/80">
                            {task.result.kg.error}
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-400 dark:text-stone-500">
                      {task.result.kg.warning ?? "服务端未开启知识图谱构建"}
                    </p>
                  )}
                  {/* 全局宏观图谱：与微观图谱同一次触发里构建的，单独一行说明。
                      它不是「这个库」的图谱，而是全校/全行业的知识布局 */}
                  {task.result.kg_global && (
                    <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-xl border border-indigo-200/70 bg-indigo-50/50 px-3.5 py-2 dark:border-indigo-500/25 dark:bg-indigo-500/10">
                      <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                        全局宏观图谱
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-stone-300">
                        {globalGraphHint(task.result.kg_global)}
                      </span>
                    </div>
                  )}
                </Section>
              )}

              {/* 失败原因 */}
              {failed && (
                <Section
                  icon={<AlertCircle className="h-3.5 w-3.5" />}
                  tone="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300"
                  title="失败原因"
                >
                  <div className="rounded-xl border border-red-200/80 bg-red-50/70 p-3.5 dark:border-red-500/30 dark:bg-red-500/10">
                    <p className="text-sm leading-relaxed text-red-600 [overflow-wrap:anywhere] dark:text-red-300">
                      {task.error_message ?? "未记录失败原因"}
                    </p>
                  </div>
                </Section>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 justify-end border-t border-brand-100/70 bg-white/40 px-5 py-3 dark:border-white/10 dark:bg-white/5">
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
                  className="max-w-[280px] truncate rounded-full bg-white/10 px-3 py-1 text-sm text-white/90 dark:bg-white/5"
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
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 text-sm text-white transition-colors hover:bg-white/20 dark:bg-white/5"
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
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 dark:bg-white/5"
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
                    className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 dark:bg-white/5"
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
                    className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 dark:bg-white/5"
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
      <TaskGraphPreviewDialog
        kbId={kbId}
        task={graphPreviewTask}
        onOpenChange={(v) => {
          if (!v) setGraphPreviewTask(null);
        }}
      />
      <ChunkManagerDialog
        kbId={kbId}
        task={task}
        canWrite={canWrite}
        open={chunkManagerOpen}
        onChanged={() => void refreshDetail()}
        onOpenChange={(next) => {
          setChunkManagerOpen(next);
          if (!next) void refreshDetail();
        }}
      />
    </Dialog>
  );
}

/**
 * 全局宏观图谱那一行的文案。
 *
 * 与微观图谱不同，它有自己的三种结局：跳过（本次课程数不够）、失败（不影响导入）、
 * 构建成功（首次冷启动 / 之后增量）。把 LLM 调用次数也带出来，用户对成本有数。
 */
function globalGraphHint(g: KgGlobalResultSummary): string {
  if (g.status === "failed") {
    return `构建失败：${g.error ?? "未知原因"}（不影响本次导入）`;
  }
  if (g.status === "skipped") {
    const required = g.min_texts ?? 2;
    const found = g.texts;
    // 旧任务只存了「有效课程切片不足」的原始原因；这里统一按课程数重新组织文案。
    if (typeof found === "number" && found < required) {
      return `本次只识别到 ${found} 门课程，未达到全局宏观图谱所需的 ${required} 门课程，已跳过。`;
    }
    return g.reason ?? "本次未参与全局聚类";
  }
  if (g.mode === "cold_start") {
    const calls = g.llm_calls ? `，LLM 调用 ${g.llm_calls} 次` : "";
    return `首次构建：${g.clusters ?? 0} 个簇、${g.summarized ?? 0} 份摘要${calls}`;
  }
  const alerts = g.alerts ? `，脱节预警 ${g.alerts} 条` : "";
  return `增量归入 ${g.assigned ?? 0} 条，新增 ${g.new_clusters ?? 0} 个簇${alerts}`;
}
