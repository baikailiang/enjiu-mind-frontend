"use client";

import { useState } from "react";
import { AlertCircle, AlignLeft, Check, CheckCircle2, Copy, Maximize2 } from "lucide-react";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
}: {
  icon: React.ReactNode;
  /** 图标色块的配色，跟着分区语义走 */
  tone?: string;
  title: string;
  /** 标题右侧的附加信息（计数、按钮等） */
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-brand-100/60 pt-4 dark:border-white/10">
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

/* ── 弹窗头部 ───────────────────────────────────────────────────────────────── */

/**
 * 结果详情弹窗的头部：图标 + 文件名（占标题位）+ 类型/大小与状态标签。
 *
 * 标题位放文件名而不是「结果详情」——用户点进来第一个要确认的就是「这是哪个文档」，
 * 而「结果详情」这四个字不含任何信息。标题位也不能空着：Radix 要求有 DialogTitle，
 * 读屏靠它报出这个弹窗是干什么的。
 */
export function TaskDetailHeader({
  filename,
  meta,
  failed,
  icon,
}: {
  filename: string;
  /** 类型 · 大小 这类副信息，为空时整块不渲染 */
  meta?: string | null;
  failed: boolean;
  icon: React.ReactNode;
}) {
  return (
    <DialogHeader className="shrink-0 border-b border-brand-100/70 px-5 pb-4 pr-12 pt-5 dark:border-white/10">
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white ring-1 ring-inset ring-white/25",
            failed
              ? "bg-gradient-to-br from-rose-400 to-rose-600"
              : "bg-gradient-to-br from-brand-500 to-brand-700",
          )}
          aria-hidden
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate leading-tight" title={filename}>
            {filename}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {meta && (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                  {meta}
                </span>
              )}
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                  failed
                    ? "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300"
                    : "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
                )}
              >
                {failed ? (
                  <AlertCircle className="h-3 w-3" aria-hidden />
                ) : (
                  <CheckCircle2 className="h-3 w-3" aria-hidden />
                )}
                {failed ? "导入失败" : "已完成"}
              </span>
            </div>
          </DialogDescription>
        </div>
      </div>
    </DialogHeader>
  );
}

/* ── 概览指标 ───────────────────────────────────────────────────────────────── */

export interface StatItem {
  icon: React.ReactNode;
  tone: string;
  label: string;
  value: React.ReactNode;
  /** 缺数据时的说明；同组存在提示时，无提示项保留占位行对齐；全组无提示则不渲染占位行 */
  hint?: string | null;
  /** 整块可点击时传入；用于分块数量这类「点击进入管理」的指标 */
  onClick?: () => void;
  /** 可点击块悬停时的说明 */
  title?: string;
}

/** 概览指标条：横向三格、竖线分隔，和知识库页顶部的概览区同一套语言 */
export function StatStrip({ items }: { items: StatItem[] }) {
  const hasHint = items.some((item) => item.hint != null);
  // 只有两项时（文档/音频：分块 + 耗时）不再套三列网格，改成两张等宽横卡，
  // 避免第三列空着、数字挤在左边。
  if (items.length === 2) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map((item) => {
          const content = (
            <>
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", item.tone)}
                  aria-hidden
                >
                  {item.icon}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs text-slate-500 dark:text-stone-400">
                    {item.label}
                  </p>
                  {hasHint && (
                    <p
                      className={cn(
                        "mt-0.5 truncate text-[11px]",
                        item.hint ? "text-slate-400 dark:text-stone-500" : "text-transparent",
                      )}
                    >
                      {item.hint ?? "·"}
                    </p>
                  )}
                </div>
              </div>
              <span
                className={cn(
                  "shrink-0 text-2xl font-semibold leading-none tracking-tight tabular-nums text-brand-800 dark:text-brand-200",
                  item.onClick &&
                    "underline decoration-dotted underline-offset-4 group-hover:text-brand-600 dark:group-hover:text-brand-300",
                )}
              >
                {item.value}
              </span>
            </>
          );
          const className = cn(
            "flex items-center justify-between gap-4 rounded-xl border border-brand-100/70 bg-white/50 px-4 py-3.5 dark:border-brand-500/20 dark:bg-white/5",
            item.onClick &&
              "group w-full cursor-pointer text-left transition-colors hover:border-brand-300 hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 dark:hover:border-brand-400/50 dark:hover:bg-white/10",
          );
          return item.onClick ? (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              title={item.title}
              className={className}
            >
              {content}
            </button>
          ) : (
            <div key={item.label} className={className}>
              {content}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 divide-y divide-brand-100/70 sm:grid-cols-3 sm:divide-x sm:divide-y-0 overflow-hidden rounded-xl border border-brand-100/70 bg-white/50 dark:divide-brand-500/20 dark:border-brand-500/20 dark:bg-white/5">
      {items.map((item) => {
        const content = (
          <>
            <span className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-stone-400">
              <span
                className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-md", item.tone)}
                aria-hidden
              >
                {item.icon}
              </span>
              <span className="truncate">{item.label}</span>
            </span>
            <span
              className={cn(
                "text-xl font-semibold leading-none tracking-tight tabular-nums text-brand-800 dark:text-brand-200",
                item.onClick &&
                  "underline decoration-dotted underline-offset-4 group-hover:text-brand-600 dark:group-hover:text-brand-300",
              )}
            >
              {item.value}
            </span>
            {hasHint && (
              <span
                className={cn(
                  "text-[11px]",
                  item.hint ? "text-slate-400 dark:text-stone-500" : "text-transparent",
                )}
              >
                {item.hint ?? "·"}
              </span>
            )}
          </>
        );
        const className = cn(
          "flex flex-col gap-1 px-3.5 py-3",
          item.onClick &&
            "group w-full cursor-pointer text-left transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400 dark:hover:bg-white/10",
        );
        return item.onClick ? (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            title={item.title}
            className={className}
          >
            {content}
          </button>
        ) : (
          <div key={item.label} className={className}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

/* ── 正文查看器 ─────────────────────────────────────────────────────────────── */

function formatChars(n: number): string {
  if (n < 1000) return `${n} 字`;
  return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k 字`;
}

/**
 * Markdown / 转写文本查看器。
 *
 * 加了一条工具栏（行数、字数、复制）——原样一段 `<pre>` 看不出内容有多长，
 * 也没法只把正文复制走（顶部那个「复制全部」会把摘要一起带上）。
 */
export function MarkdownViewer({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const lineCount = text.split("\n").length;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板权限被拒：静默
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-brand-100/70 bg-white/60 dark:border-white/10 dark:bg-black/20">
      <div className="flex items-center gap-2 border-b border-brand-100/70 bg-white/50 px-3 py-1.5 dark:border-white/10 dark:bg-white/5">
        <span className="flex items-center gap-1.5 text-[11px] tabular-nums text-slate-500 dark:text-stone-400">
          <AlignLeft className="h-3 w-3" aria-hidden />
          {lineCount} 行 · {formatChars(text.length)}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-300"
        >
          {copied ? (
            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
          ) : (
            <Copy className="h-3 w-3" aria-hidden />
          )}
          {copied ? "已复制" : "复制"}
        </button>
      </div>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words px-3.5 py-3 font-mono text-xs leading-[1.75] text-slate-700 dark:text-stone-300">
        {text}
      </pre>
    </div>
  );
}

/* ── 图片墙 ─────────────────────────────────────────────────────────────────── */

export interface Thumb {
  index: number;
  url: string;
}

/** 提取出的图片：悬停浮出放大提示，多出来的收成一张「+N」占位块 */
export function ImageGrid({
  images,
  thumbs,
  onOpen,
}: {
  images: string[];
  thumbs: Thumb[];
  onOpen: (thumb: Thumb) => void;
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
      {rest > 0 && (
        <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-brand-200/80 text-brand-500 dark:border-brand-500/30 dark:text-brand-300">
          <span className="text-sm font-semibold tabular-nums">+{rest}</span>
          <span className="mt-0.5 text-[10px] opacity-70">更多</span>
        </div>
      )}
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
