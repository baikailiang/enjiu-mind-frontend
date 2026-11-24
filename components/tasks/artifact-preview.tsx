"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertCircle, Loader2 } from "lucide-react";

import { DocxPreview } from "@/components/knowledge/docx-preview";
import { PptxPreview } from "@/components/knowledge/pptx-preview";
import { XlsxPreview } from "@/components/knowledge/xlsx-preview";
import { authToken } from "@/lib/api";
import { cn } from "@/lib/utils";

type Sheet = { name: string; rows: string[][] };
type Slide = { title: string; bullets: string[] };

export type ArtifactPreviewKind =
  | "md"
  | "txt"
  | "docx"
  | "pptx"
  | "xlsx"
  | "pdf"
  | "image"
  | "other";

/**
 * 任务产物预览。
 *
 * 真实产物通过 url 从后端下载：PDF 用浏览器原生 iframe，Word / PPT / Excel
 * 走二进制渲染，Markdown/文本直接读文本。没有 url 的 mock 产物仍按结构化示例渲染。
 */
export function ArtifactPreview({
  kind,
  content,
  sheets = [],
  slides = [],
  url,
  contentUrl,
}: {
  kind: ArtifactPreviewKind;
  content: string;
  sheets?: Sheet[];
  slides?: Slide[];
  url?: string;
  contentUrl?: string;
}) {
  if (url) {
    return (
      <RemoteArtifactPreview
        kind={kind}
        url={url}
        contentUrl={contentUrl}
      />
    );
  }
  if (kind === "docx") return <DocxLikePreview content={content} />;
  if (kind === "pptx") return <SlidesPreview slides={slides} />;
  if (kind === "xlsx") return <SheetsPreview sheets={sheets} />;
  if (kind === "txt") return <TextPreview content={content} />;
  if (kind === "pdf" || kind === "image" || kind === "other") {
    return <EmptyPreview text="该产物暂不支持在线预览，请下载查看" />;
  }
  return <MarkdownPreview content={content} />;
}

function RemoteArtifactPreview({
  kind,
  url,
  contentUrl,
}: {
  kind: ArtifactPreviewKind;
  url: string;
  contentUrl?: string;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "text"; text: string }
    | { status: "blob"; blob: Blob }
    | { status: "unsupported" }
  >({ status: "loading" });

  useEffect(() => {
    let alive = true;
    setState({ status: "loading" });
    const headers = authToken()
      ? { Authorization: `Bearer ${authToken()}` }
      : undefined;
    if (kind === "image" || kind === "other") {
      setState({ status: "unsupported" });
      return;
    }
    const textMode = kind === "md" || kind === "txt";
    const target = textMode ? contentUrl || url : url;
    void fetch(target, { headers })
      .then(async (response) => {
        if (!response.ok) throw new Error(`预览加载失败 (${response.status})`);
        return textMode ? response.text() : response.blob();
      })
      .then((value) => {
        if (!alive) return;
        setState(
          typeof value === "string"
            ? { status: "text", text: value }
            : { status: "blob", blob: value },
        );
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setState({
          status: "error",
          message: err instanceof Error ? err.message : "预览加载失败",
        });
      });
    return () => {
      alive = false;
    };
  }, [kind, url, contentUrl]);

  if (state.status === "loading") {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-brand-100/70 bg-white/50 py-12 text-caption text-slate-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        正在加载产物…
      </div>
    );
  }
  if (state.status === "unsupported") {
    return <EmptyPreview text="该产物暂不支持在线预览，请下载查看" />;
  }
  if (state.status === "error") {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-rose-200/70 bg-rose-50/60 py-12 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
        <AlertCircle className="h-5 w-5" aria-hidden />
        {state.message}
      </div>
    );
  }
  if (state.status === "text") {
    return kind === "txt" ? (
      <TextPreview content={state.text} />
    ) : (
      <MarkdownPreview content={state.text} />
    );
  }
  if (kind === "pdf") return <PdfPreview blob={state.blob} />;
  if (kind === "docx") return <DocxPreview blob={state.blob} />;
  if (kind === "pptx") return <PptxPreview blob={state.blob} />;
  if (kind === "xlsx") return <XlsxPreview blob={state.blob} />;
  return <EmptyPreview text="该产物暂不支持在线预览，请下载查看" />;
}

/** PDF 原文件预览：与知识库一致，用浏览器原生 PDF 查看器。 */
function PdfPreview({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  if (!url) return null;
  return (
    <iframe
      src={url}
      title="PDF 预览"
      className="h-full min-h-[600px] w-full border-0 bg-white"
    />
  );
}

function TextPreview({ content }: { content: string }) {
  return (
    <pre className="whitespace-pre-wrap break-words rounded-xl border border-brand-100/70 bg-white/70 p-4 text-body-sm leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300">
      {content}
    </pre>
  );
}

function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="rounded-xl border border-brand-100/70 bg-white/70 p-5 shadow-sm dark:border-white/10 dark:bg-white/[0.04]">
      <div className="rag-markdown text-body-sm leading-relaxed text-slate-600 dark:text-stone-300">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
      </div>
    </div>
  );
}

function DocxLikePreview({ content }: { content: string }) {
  return (
    <article className="mx-auto w-full max-w-[720px] rounded-sm border border-slate-200/80 bg-white px-6 py-8 shadow-[0_2px_18px_rgba(15,23,42,0.10)] sm:px-10 sm:py-12 dark:border-white/10 dark:bg-[#1a2431]">
      <div className="rag-markdown text-[14px] leading-7 text-slate-700 dark:text-stone-300">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
      </div>
    </article>
  );
}

function SlidesPreview({ slides }: { slides: Slide[] }) {
  if (slides.length === 0) {
    return <EmptyPreview text="暂无幻灯片内容" />;
  }
  return (
    <div className="space-y-4">
      {slides.map((slide, index) => (
        <section
          key={`${slide.title}-${index}`}
          className="overflow-hidden rounded-xl border border-brand-100/70 bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.04]"
        >
          <div className="flex aspect-[16/9] flex-col bg-gradient-to-br from-brand-50 via-white to-brand-50/40 p-5 dark:from-brand-500/10 dark:via-transparent dark:to-brand-500/5">
            <span className="text-micro font-medium text-brand-500 dark:text-brand-300">
              第 {index + 1} 页
            </span>
            <h3 className="mt-3 text-card-title font-semibold text-brand-900 dark:text-brand-100">
              {slide.title}
            </h3>
            <ul className="mt-4 space-y-2 text-body-sm text-slate-600 dark:text-stone-300">
              {slide.bullets.map((bullet) => (
                <li key={bullet} className="flex gap-2">
                  <span
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400"
                    aria-hidden
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  );
}

function SheetsPreview({ sheets }: { sheets: Sheet[] }) {
  const [active, setActive] = useState(0);
  if (sheets.length === 0) {
    return <EmptyPreview text="暂无表格数据" />;
  }
  const sheet = sheets[Math.min(active, sheets.length - 1)];
  return (
    <div className="overflow-hidden rounded-xl border border-brand-100/70 bg-white dark:border-white/10 dark:bg-white/[0.04]">
      <div className="flex flex-wrap gap-1 border-b border-brand-100/70 p-2 dark:border-white/10">
        {sheets.map((item, index) => (
          <button
            key={item.name}
            type="button"
            onClick={() => setActive(index)}
            className={cn(
              "rounded-md px-2.5 py-1 text-caption transition-colors",
              index === active
                ? "bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-brand-200"
                : "text-slate-500 hover:bg-slate-100 dark:text-stone-400 dark:hover:bg-white/10",
            )}
          >
            {item.name}
          </button>
        ))}
      </div>
      <div className="overflow-auto">
        <table className="w-full border-collapse text-left text-caption">
          <tbody>
            {sheet.rows.map((row, rowIndex) => (
              <tr
                key={rowIndex}
                className={cn(
                  rowIndex === 0
                    ? "bg-brand-50/60 dark:bg-white/5"
                    : "border-t border-brand-100/50 dark:border-white/5",
                )}
              >
                {row.map((cell, cellIndex) =>
                  rowIndex === 0 ? (
                    <th
                      key={cellIndex}
                      className="whitespace-nowrap px-3 py-2 font-semibold text-slate-600 dark:text-stone-300"
                    >
                      {cell}
                    </th>
                  ) : (
                    <td
                      key={cellIndex}
                      className="whitespace-nowrap px-3 py-2 text-slate-500 dark:text-stone-400"
                    >
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EmptyPreview({ text }: { text: string }) {
  return (
    <p className="rounded-xl border border-dashed border-brand-100/80 px-4 py-10 text-center text-caption text-slate-400 dark:border-white/10 dark:text-stone-500">
      {text}
    </p>
  );
}
