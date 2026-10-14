"use client";

import { Fragment, isValidElement, useMemo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { FileText, Film, Headphones } from "lucide-react";
import type { RagSource } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * 回答 Markdown 的 `[n]` 角标渲染。
 *
 * react-markdown 不提供 text 级别的自定义组件，所以在 `p` / `li` 等块级
 * 组件里递归遍历 children：字符串按 `[n]` 正则拆开，命中且序号有效的地方
 * 换成交互式 CitationBadge。
 *
 * 代码里的 `[1]` 必须保持字面量：fenced 代码块是顶层 `<pre>`，本就不流经
 * 自定义的 p/li；但**行内代码 `` `[1]` `` 是 `<p>` 里的 `<code>` 子节点**，
 * 递归时会一路走进去把字面 `[1]` 换成角标（模型给的正则/日志示例就被吃掉了）。
 * 所以遍历时遇到 `code` / `pre` 节点直接原样返回，不再往下递归。
 */

const CITATION_RE = /\[(\d{1,2})\]/g;

/** 角标点击行为由外层注入：文本类打开溯源侧栏，音视频打开播放器 */
export interface CitationActions {
  onOpenSource: (index: number, source: RagSource) => void;
}

function CitationBadge({
  index,
  source,
  actions,
}: {
  index: number;
  source: RagSource;
  actions: CitationActions;
}) {
  const isMedia = source.doc_type === "audio" || source.doc_type === "video";
  const hint = isMedia
    ? `${source.doc_name} ${source.formatted_time ?? ""}`.trim()
    : source.section
      ? `${source.doc_name} · ${source.section}`
      : source.doc_name;
  return (
    <button
      type="button"
      onClick={() => actions.onOpenSource(index, source)}
      title={`[${index}] ${hint}`}
      className={cn(
        "mx-0.5 inline-flex h-[18px] min-w-[18px] cursor-pointer items-center justify-center gap-0.5 rounded px-1 align-[-3px] text-[11px] font-medium transition-colors",
        isMedia
          ? "bg-violet-100 text-violet-700 hover:bg-violet-200 dark:bg-violet-500/20 dark:text-violet-300 dark:hover:bg-violet-500/30"
          : "bg-brand-100 text-brand-700 hover:bg-brand-200 dark:bg-brand-500/20 dark:text-brand-300 dark:hover:bg-brand-500/30"
      )}
    >
      {source.doc_type === "video" ? (
        <Film className="h-2.5 w-2.5" aria-hidden />
      ) : source.doc_type === "audio" ? (
        <Headphones className="h-2.5 w-2.5" aria-hidden />
      ) : (
        <FileText className="h-2.5 w-2.5" aria-hidden />
      )}
      {index}
    </button>
  );
}

/** 递归把 ReactNode 里的字符串按 [n] 拆成「文本 + 角标」序列 */
function renderWithCitations(
  node: ReactNode,
  sources: RagSource[],
  actions: CitationActions
): ReactNode {
  if (typeof node === "string") {
    if (!CITATION_RE.test(node)) return node;
    const parts: ReactNode[] = [];
    let cursor = 0;
    let match: RegExpExecArray | null;
    CITATION_RE.lastIndex = 0;
    let key = 0;
    while ((match = CITATION_RE.exec(node)) !== null) {
      if (match.index > cursor) {
        parts.push(node.slice(cursor, match.index));
      }
      const index = Number(match[1]);
      // 序号越界（模型编的）原样保留文本，不做交互
      const source = index >= 1 && index <= sources.length ? sources[index - 1] : null;
      parts.push(
        source ? (
          <CitationBadge key={`cite-${key++}`} index={index} source={source} actions={actions} />
        ) : (
          match[0]
        )
      );
      cursor = match.index + match[0].length;
    }
    if (cursor < node.length) parts.push(node.slice(cursor));
    return parts;
  }
  if (Array.isArray(node)) {
    return node.map((child, i) => (
      <Fragment key={i}>{renderWithCitations(child, sources, actions)}</Fragment>
    ));
  }
  if (isValidElement(node)) {
    // 行内代码是 <code>、fenced 代码块是 <pre><code>：里面的 [n] 是模型给的
    // 字面文本（正则、日志、命令示例），注入角标会把字面量吃掉变成可点按钮。
    // 这里遇到代码类节点整棵返回，不再向 children 递归。
    if (node.type === "code" || node.type === "pre") return node;
    const children = (node.props as { children?: ReactNode })?.children;
    if (children === undefined) return node;
    // 带子元素的元素克隆一份替换 children（不动 props 的其余部分）
    return {
      ...node,
      props: {
        ...(node.props as Record<string, unknown>),
        children: renderWithCitations(children, sources, actions),
      },
    } as ReactNode;
  }
  return node;
}

export function CitationMarkdown({
  content,
  sources,
  actions,
  className,
}: {
  content: string;
  sources: RagSource[];
  actions: CitationActions;
  className?: string;
}) {
  const inject = useMemo(
    () => ({
      p: ({ children }: { children?: ReactNode }) => (
        <p>{renderWithCitations(children, sources, actions)}</p>
      ),
      li: ({ children }: { children?: ReactNode }) => (
        <li>{renderWithCitations(children, sources, actions)}</li>
      ),
      td: ({ children }: { children?: ReactNode }) => (
        <td>{renderWithCitations(children, sources, actions)}</td>
      ),
      th: ({ children }: { children?: ReactNode }) => (
        <th>{renderWithCitations(children, sources, actions)}</th>
      ),
    }),
    [sources, actions]
  );

  return (
    <div className={cn("rag-markdown", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={inject}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
