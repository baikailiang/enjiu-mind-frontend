"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlignLeft,
  Check,
  Copy,
  Eye,
  FileCode2,
  FileText,
  Loader2,
  Maximize2,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { detectFileType } from "@/components/knowledge/add-data-wizard/utils";
import { cn } from "@/lib/utils";

/**
 * 结果详情弹窗的展示层零件。
 *
 * 单独拆出来有两个理由：一是原文件把「取数」和「排版」揉在一个 700 多行的组件里，
 * 改一处配色要通读全文；二是拆开之后可以拿 mock 数据在预览页里单独渲染，
 * 排版好不好看是看出来的，不是对着代码猜出来的。
 */

/* ── 分区 ───────────────────────────────────────────────────────────────────── */

/**
 * 弹窗内的分区标题：图标色块 + 标题 + 右侧插槽。
 *
 * 原来是「一条横线 + 一行灰字」，七八个分区长得一模一样，滚动时完全找不到落点；
 * 给每节配一个带色的图标块，视线扫过去能靠形状和颜色定位。
 */
export function Section({
  icon,
  tone = "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300",
  title,
  extra,
  children,
  className,
  divider = true,
}: {
  icon: React.ReactNode;
  /** 图标色块的配色，跟着分区语义走 */
  tone?: string;
  title: string;
  /** 标题右侧的附加信息（计数、按钮等） */
  extra?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** 独立页面里每节自带卡片壳，不需要顶部那条分隔线 */
  divider?: boolean;
}) {
  return (
    <section
      className={cn(
        divider && "border-t border-brand-100/60 pt-4 dark:border-white/10",
        className,
      )}
    >
      <div className="mb-2.5 flex items-center gap-2">
        <span
          className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-lg", tone)}
          aria-hidden
        >
          {icon}
        </span>
        <h4 className="text-[13px] font-medium text-slate-700 dark:text-stone-200">{title}</h4>
        {extra && <span className="ml-auto shrink-0">{extra}</span>}
      </div>
      {children}
    </section>
  );
}

export function EmptyHint({ text = "无" }: { text?: string }) {
  return <p className="text-sm text-slate-300 dark:text-stone-600">{text}</p>;
}

/* ── 正文查看器 ─────────────────────────────────────────────────────────────── */

function formatChars(n: number): string {
  if (n < 1000) return `${n} 字`;
  return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k 字`;
}

type MarkdownView = "rendered" | "source";

export interface MarkdownOutlineItem {
  id: string;
  level: number;
  title: string;
}

function softOutlineTitle(candidate: string): string | null {
  const title = candidate.trim();
  if (!title || title.length > 80 || title.includes("|")) return null;
  // 目录行：`（一）职业面向\t1` / `…… 12`
  if (/\t\s*\d+\s*$/.test(title) || /(?:\.{3,}|…{2,})\s*\d+\s*$/.test(title)) {
    return null;
  }
  if (/[。；，,：:！？]$/.test(title)) {
    return null;
  }
  return /^(?:[一二三四五六七八九十百]+、|[（(][一二三四五六七八九十百]+[）)]|\d+(?:\.\d+)*[、.．]?\s)/.test(
    title,
  )
    ? title
    : null;
}

function outlineLevel(title: string): number {
  if (/^[一二三四五六七八九十百]+、/.test(title)) return 2;
  if (/^[（(][一二三四五六七八九十百]+[）)]/.test(title)) return 3;
  const number = title.match(/^(\d+(?:\.\d+){0,2})[、.．]?\s/);
  return number ? Math.min(5, 3 + number[1].split(".").length - 1) : 3;
}

/**
 * 从 Markdown 源码提取大纲，和渲染视图里的 heading id 使用同一套序号。
 * 支持 `#` 标题和 `**（一）…**` 这类软标题；目录行不进入大纲。
 */
export function buildMarkdownOutline(text: string): MarkdownOutlineItem[] {
  const items: MarkdownOutlineItem[] = [];
  let inFence = false;
  let index = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line) continue;

    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (heading) {
      index += 1;
      items.push({
        id: `md-heading-${index}`,
        level: heading[1].length,
        title: heading[2].trim(),
      });
      continue;
    }

    const bold = line.match(/^\*\*(.+?)\*\*/);
    const title = softOutlineTitle(bold ? bold[1] : line);
    if (!title) continue;
    index += 1;
    items.push({
      id: `md-heading-${index}`,
      level: outlineLevel(title),
      title,
    });
  }
  return items;
}

/**
 * Markdown / 转写文本查看器。
 *
 * 两种视图：**渲染**（默认，按 Markdown 语法排版，适合通读）与**原文**
 * （保留 Markdown 源码，适合核对解析结果 / 复制给别处）。工具栏同时给行数、
 * 字数与复制，复制永远复制原文。
 *
 * `imageSrcMap` 把 Markdown 里 `picture_N.png` 这类本地文件名映射到已取回的
 * Blob URL —— docling 产出的图片链接指向解析目录，浏览器直接加载不到；没有
 * 映射时降级成文件名小标签，避免整页破图。
 */
export function MarkdownViewer({
  text,
  defaultView = "rendered",
  imageSrcMap,
  preserveLineBreaks = false,
  onOutlineChange,
}: {
  text: string;
  defaultView?: MarkdownView;
  imageSrcMap?: Record<string, string>;
  /**
   * 转写文本每行是一条时间轴记录，Markdown 会把单个换行并成一段。
   * 打开后按「硬换行」渲染，每行仍独立成行。
   */
  preserveLineBreaks?: boolean;
  /** 渲染视图里识别出的大纲；没有标题时回调空数组，由外层决定是否展示 */
  onOutlineChange?: (items: MarkdownOutlineItem[]) => void;
}) {
  const [view, setView] = useState<MarkdownView>(defaultView);
  const [copied, setCopied] = useState(false);
  const renderedRef = useRef<HTMLDivElement | null>(null);
  const lineCount = text.split("\n").length;
  const renderedText = preserveLineBreaks ? text.replace(/\n/g, "  \n") : text;

  useEffect(() => {
    if (view !== "rendered") {
      onOutlineChange?.([]);
      return;
    }
    const root = renderedRef.current;
    if (!root) {
      onOutlineChange?.([]);
      return;
    }
    const nodes = root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,p");
    const items: MarkdownOutlineItem[] = [];
    let index = 0;
    for (const node of Array.from(nodes)) {
      let level = 0;
      let title = "";
      if (/^H[1-6]$/.test(node.tagName)) {
        level = Number(node.tagName.slice(1));
        title = node.textContent?.trim() ?? "";
      } else {
        // 文档里的 `**（一）…**` / `**1.…**` 是软标题，渲染成段落里的加粗文字；
        // 大纲把它们也收进来，但没有标题时不会生成任何条目
        const strong = node.querySelector(":scope > strong");
        const candidateText =
          strong && node.children.length === 1
            ? strong.textContent
            : node.children.length === 0
              ? node.textContent
              : null;
        const candidate = candidateText ? softOutlineTitle(candidateText) : null;
        if (!candidate) continue;
        level = outlineLevel(candidate);
        title = candidate;
      }
      if (!title) continue;
      index += 1;
      node.id = `md-heading-${index}`;
      items.push({ id: node.id, level, title });
    }
    onOutlineChange?.(items);
  }, [onOutlineChange, renderedText, view]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板权限被拒：静默
    }
  }

  function resolveImage(src?: string | null): string | null {
    if (!src) return null;
    const name = src.split(/[/\\]/).pop() ?? src;
    return imageSrcMap?.[src] ?? imageSrcMap?.[name] ?? null;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-brand-100/70 bg-white/60 dark:border-white/10 dark:bg-black/20">
      <div className="flex flex-wrap items-center gap-2 border-b border-brand-100/70 bg-white/50 px-3 py-1.5 dark:border-white/10 dark:bg-white/5">
        <span className="flex items-center gap-1.5 text-[11px] tabular-nums text-slate-500 dark:text-stone-400">
          <AlignLeft className="h-3 w-3" aria-hidden />
          {lineCount} 行 · {formatChars(text.length)}
        </span>
        <div
          className="ml-auto inline-flex items-center gap-0.5 rounded-lg bg-slate-100/80 p-0.5 dark:bg-white/10"
          role="tablist"
          aria-label="正文展示方式"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === "rendered"}
            onClick={() => setView("rendered")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors",
              view === "rendered"
                ? "bg-white text-brand-700 shadow-sm dark:bg-white/15 dark:text-brand-200"
                : "text-slate-500 hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200",
            )}
          >
            <Eye className="h-3 w-3" aria-hidden />
            渲染
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "source"}
            onClick={() => setView("source")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors",
              view === "source"
                ? "bg-white text-brand-700 shadow-sm dark:bg-white/15 dark:text-brand-200"
                : "text-slate-500 hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200",
            )}
          >
            <FileCode2 className="h-3 w-3" aria-hidden />
            原文
          </button>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-300"
        >
          {copied ? (
            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
          ) : (
            <Copy className="h-3 w-3" aria-hidden />
          )}
          {copied ? "已复制" : "复制"}
        </button>
      </div>

      {view === "rendered" ? (
        <div
          ref={renderedRef}
          className="rag-markdown px-5 py-4 text-[14.5px] leading-[1.85] text-slate-700 dark:text-stone-200"
        >
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              img: ({ src, alt }) => {
                const resolved = resolveImage(src);
                if (!resolved) {
                  return (
                    <span className="my-1 inline-flex items-center gap-1 rounded-lg border border-brand-100/70 bg-white/60 px-2 py-1 text-xs text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
                      {alt || src || "图片"}
                    </span>
                  );
                }
                return (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={resolved}
                    alt={alt ?? ""}
                    className="my-2 max-h-[560px] w-auto max-w-full rounded-lg border border-brand-100/70 object-contain dark:border-white/10"
                  />
                );
              },
              a: ({ href, children }) => (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              ),
              table: ({ children }) => (
                <div className="my-3 overflow-x-auto">
                  <table>{children}</table>
                </div>
              ),
            }}
          >
            {renderedText}
          </ReactMarkdown>
        </div>
      ) : (
        <pre className="max-h-[75vh] overflow-auto whitespace-pre-wrap break-words px-3.5 py-3 font-mono text-xs leading-[1.75] text-slate-700 dark:text-stone-300">
          {text}
        </pre>
      )}
    </div>
  );
}

/* ── 原文档预览 ─────────────────────────────────────────────────────────────── */

export type SourcePreviewMode =
  | "pdf"
  | "image"
  | "audio"
  | "video"
  | "markdown"
  | "code"
  | "unsupported";

/**
 * 原文档在浏览器里能怎么看。
 *
 * Office 文档浏览器读不了，只能下载后用本地应用打开，或改看解析后的 Markdown；
 * 文本类再分「Markdown 正文」与「源码」两种渲染方式。
 */
export function sourcePreviewMode(filename: string): SourcePreviewMode {
  const type = detectFileType(filename);
  if (type === "pdf") return "pdf";
  if (type === "image") return "image";
  if (type === "audio") return "audio";
  if (type === "video") return "video";
  if (type === "text") {
    const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
    return [".md", ".markdown", ".txt", ".adoc", ".asciidoc"].includes(ext)
      ? "markdown"
      : "code";
  }
  return "unsupported";
}

/**
 * 原文档预览：按格式交给浏览器原生能力，拿不到内容的格式给可操作的兜底说明。
 *
 * `needsLoad` 用于大文件：打开页面时不整份下载，等用户主动点「加载预览」；
 * `url` 是 pdf / 图片 / 音视频的 Blob URL，`text` 是文本类源码。
 */
export function SourcePreview({
  filename,
  mode,
  url,
  text,
  loading = false,
  error = null,
  needsLoad = false,
  onLoad,
}: {
  filename: string;
  mode: SourcePreviewMode;
  url: string | null;
  text: string | null;
  loading?: boolean;
  error?: string | null;
  needsLoad?: boolean;
  onLoad?: () => void;
}) {
  if (mode === "unsupported") {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-brand-200/80 bg-white/40 px-6 py-12 text-center dark:border-white/15 dark:bg-white/5">
        <FileText className="h-8 w-8 text-slate-300 dark:text-stone-600" aria-hidden />
        <p className="text-sm font-medium text-slate-600 dark:text-stone-300">
          该格式无法在浏览器中直接预览
        </p>
        <p className="max-w-md text-xs leading-relaxed text-slate-400 dark:text-stone-500">
          可下载原文件后用本地应用打开。
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <p className="rounded-xl border border-rose-200/80 bg-rose-50/70 px-4 py-3 text-sm text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
        {error}
      </p>
    );
  }

  if (needsLoad && !url && text === null) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-brand-200/80 bg-white/40 px-6 py-12 text-center dark:border-white/15 dark:bg-white/5">
        <p className="max-w-md text-sm leading-relaxed text-slate-500 dark:text-stone-400">
          原文档较大，为避免打开页面就整份下载，预览需要手动加载
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={onLoad}
        >
          {loading && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
          {loading ? "加载中…" : "加载预览"}
        </Button>
      </div>
    );
  }

  if (url) {
    if (mode === "pdf") {
      return (
        <iframe
          src={url}
          title={filename}
          className="h-[72vh] min-h-[420px] w-full rounded-xl border border-brand-100/70 bg-white dark:border-white/10"
        />
      );
    }
    if (mode === "image") {
      return (
        <div className="flex max-h-[72vh] items-center justify-center overflow-auto rounded-xl border border-brand-100/70 bg-white/50 p-3 dark:border-white/10 dark:bg-black/20">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={filename}
            className="max-h-[70vh] max-w-full rounded-lg object-contain"
          />
        </div>
      );
    }
    if (mode === "audio") {
      return (
        <div className="rounded-xl border border-brand-100/70 bg-white/50 p-5 dark:border-white/10 dark:bg-black/20">
          <audio controls src={url} className="w-full" />
        </div>
      );
    }
    if (mode === "video") {
      return (
        <video
          controls
          src={url}
          className="max-h-[72vh] w-full rounded-xl border border-brand-100/70 bg-black dark:border-white/10"
        />
      );
    }
  }

  if (text !== null) {
    if (mode === "markdown") {
      const isPlainText = /\.(txt|adoc|asciidoc)$/i.test(filename);
      return <MarkdownViewer text={text} preserveLineBreaks={isPlainText} />;
    }
    return (
      <pre className="max-h-[72vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-brand-100/70 bg-white/60 px-3.5 py-3 font-mono text-xs leading-[1.75] text-slate-700 dark:border-white/10 dark:bg-black/20 dark:text-stone-300">
        {text}
      </pre>
    );
  }

  return (
    <p className="flex items-center gap-1.5 py-6 text-sm text-slate-400 dark:text-stone-500">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      原文档加载中…
    </p>
  );
}

/* ── 图片墙 ─────────────────────────────────────────────────────────────────── */

export interface Thumb {
  index: number;
  url: string;
}

/** 提取出的图片：悬停浮出放大提示，多出来的收成一张「+N」块（可继续加载） */
export function ImageGrid({
  images,
  thumbs,
  onOpen,
  onLoadMore,
  loadingMore = false,
}: {
  images: string[];
  thumbs: Thumb[];
  onOpen: (thumb: Thumb) => void;
  /** 传了就把「+N」块做成可点击的继续加载入口 */
  onLoadMore?: () => void;
  loadingMore?: boolean;
}) {
  const rest = images.length - thumbs.length;
  return (
    <div className="flex flex-wrap gap-2">
      {thumbs.map((thumb) => (
        <button
          key={thumb.index}
          type="button"
          onClick={() => onOpen(thumb)}
          aria-label={`查看图片 ${images[thumb.index] ?? thumb.index + 1}`}
          className="group relative h-24 w-24 shrink-0 cursor-zoom-in overflow-hidden rounded-xl border border-brand-100/70 bg-white transition-colors hover:border-brand-300 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-500/40"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumb.url}
            alt={images[thumb.index] ?? ""}
            title={images[thumb.index]}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.06]"
          />
          <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-all duration-200 group-hover:bg-black/35 group-hover:opacity-100">
            <Maximize2 className="h-4 w-4 text-white" aria-hidden />
          </span>
        </button>
      ))}
      {rest > 0 &&
        (onLoadMore ? (
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-brand-200/80 text-brand-500 transition-colors hover:border-brand-400 hover:bg-brand-50/60 disabled:cursor-wait disabled:opacity-60 dark:border-brand-500/30 dark:text-brand-300 dark:hover:border-brand-400/60 dark:hover:bg-brand-500/10"
          >
            <span className="text-sm font-semibold tabular-nums">+{rest}</span>
            <span className="mt-0.5 text-[10px] opacity-70">
              {loadingMore ? "加载中…" : "加载更多"}
            </span>
          </button>
        ) : (
          <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-brand-200/80 text-brand-500 dark:border-brand-500/30 dark:text-brand-300">
            <span className="text-sm font-semibold tabular-nums">+{rest}</span>
            <span className="mt-0.5 text-[10px] opacity-70">更多</span>
          </div>
        ))}
    </div>
  );
}

/* ── 配图文字 ───────────────────────────────────────────────────────────────── */

/**
 * 把一段 OCR 原文切成可读的短行列表。
 *
 * OCR 引擎输出的是无段落结构的一整段（中文标点顺排），直接展示就是一坨。
 * 切分策略：先按原始换行分（引擎的断行信号最可靠），再对超长行按中英文
 * 句读二次切分；剩余超长无标点的按 40 字符兜底截段。过滤纯空白片段。
 */
export function splitOcrText(text: string): string[] {
  if (!text) return [];
  const lines: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.length <= 42) {
      lines.push(line);
      continue;
    }
    const sentences = line
      .split(/(?<=[。！？；!?;)）】"”])/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (sentences.length <= 1) {
      for (let i = 0; i < line.length; i += 40) {
        lines.push(line.slice(i, i + 40));
      }
    } else {
      let buffer = "";
      for (const sentence of sentences) {
        if ((buffer + sentence).length > 42 && buffer) {
          lines.push(buffer);
          buffer = sentence;
        } else {
          buffer += sentence;
        }
      }
      if (buffer) lines.push(buffer);
    }
  }
  return lines;
}

export interface OcrItem {
  image: string | null;
  label: string;
  text: string;
}

/** 配图文字清单：编号 + 标签 + 切好行的正文 */
export function OcrList({ items }: { items: OcrItem[] }) {
  if (items.length === 0) return <EmptyHint text="无配图文字" />;
  return (
    <ol className="space-y-2.5">
      {items.map((item, index) => (
        <li
          key={`${item.image}-${index}`}
          className="rounded-xl border border-brand-100/70 bg-white/60 p-3.5 dark:border-white/10 dark:bg-white/5"
        >
          <div className="mb-2 flex items-center gap-2">
            <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-[10px] font-semibold tabular-nums text-white">
              {index + 1}
            </span>
            <span className="rounded-md bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
              {item.label}
            </span>
            {item.image && (
              <span
                className="ml-auto min-w-0 truncate font-mono text-[10px] text-slate-400 dark:text-stone-500"
                title={item.image}
              >
                {item.image}
              </span>
            )}
          </div>
          {/* 切分成短行：OCR 原文顺排无结构，按换行与句读切开后每行独立呼吸 */}
          <ul className="space-y-1">
            {splitOcrText(item.text).map((line, lineIndex) => (
              <li
                key={lineIndex}
                className="flex items-start gap-2 text-[13px] leading-[1.75] text-slate-700 dark:text-stone-200"
              >
                <span
                  className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-brand-400/70 dark:bg-brand-500/60"
                  aria-hidden
                />
                <span className="min-w-0 break-words">{line}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
