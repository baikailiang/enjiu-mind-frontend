"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";

/**
 * Word 原文档预览：docx-preview 在浏览器里按页渲染，保留段落、表格和样式。
 * 动态 import，避免把渲染库打进首屏与 SSR 包。
 */
export function DocxPreview({ blob }: { blob: Blob }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    let observer: ResizeObserver | null = null;
    const container = containerRef.current;
    if (!container) return;
    container.innerHTML = "";
    setLoading(true);
    setError(false);

    const fitToWidth = () => {
      const available = container.clientWidth;
      if (!container.querySelector(".docx-wrapper") || available <= 0) return;
      container
        .querySelectorAll<HTMLElement>(".docx-wrapper > section.docx")
        .forEach((page) => {
          page.style.removeProperty("zoom");
          const pageWidth = page.offsetWidth;
          if (pageWidth > available) {
            page.style.setProperty("zoom", String(available / pageWidth));
          }
        });
    };

    (async () => {
      const { renderAsync } = await import("docx-preview");
      if (!alive || !container) return;
      await renderAsync(blob, container, undefined, {
        className: "docx",
        inWrapper: true,
        breakPages: true,
        ignoreWidth: false,
        ignoreHeight: false,
        // 打开 Word 的 Tab 位计算：目录里的点线引导、右对齐页码依赖它
        experimental: true,
      });
      // Tailwind 的全局 img { max-width: 100% } 会把 docx-preview 用
      // 0 宽浮动容器包住的浮动图片压成 0 宽（典型就是页眉/正文的大 logo）。
      // 文档里的图片尺寸已经由 docx-preview 按 Word 版面算好，这里必须放行。
      container
        .querySelectorAll<HTMLImageElement>(".docx-wrapper img")
        .forEach((image) => {
          image.style.maxWidth = "none";

          const holder = image.parentElement;
          if (!holder || !holder.style.left || !holder.style.top) return;
          const holderStyle = getComputedStyle(holder);
          // Word 的 wrapNone 锚点图片：docx-preview 用 0×0 的 inline-block 承载，
          // 于是水平位置跟着段落对齐方式走（居中段落里图片就整体右移、被页面裁掉）。
          // 改成绝对定位，恢复「相对栏目的锚点偏移」和当前段落的纵向位置。
          if (
            holderStyle.width !== "0px" ||
            holderStyle.height !== "0px" ||
            holderStyle.display !== "inline-block"
          ) {
            return;
          }
          const box = image.closest<HTMLElement>("article, header, footer");
          if (!box) return;
          const boxRect = box.getBoundingClientRect();
          const holderRect = holder.getBoundingClientRect();
          const offsetLeft = parseFloat(holderStyle.left);
          box.style.position = "relative";
          holder.style.position = "absolute";
          holder.style.left = `${Number.isFinite(offsetLeft) ? offsetLeft : 0}px`;
          holder.style.top = `${holderRect.top - boxRect.top}px`;
          holder.style.margin = "0";
        });
      // docx-preview 默认给页面容器套灰底 + 很重的黑色投影，看起来像文档四周
      // 有一圈黑框；这里改成透明底和轻投影，只留纸张本身。
      const wrapper = container.querySelector<HTMLElement>(".docx-wrapper");
      if (wrapper) {
        wrapper.style.background = "transparent";
        wrapper.style.padding = "0";
      }
      container
        .querySelectorAll<HTMLElement>(".docx-wrapper > section.docx")
        .forEach((page) => {
          page.style.boxShadow = "0 2px 14px rgba(15, 23, 42, 0.12)";
          page.style.marginBottom = "24px";
        });

      // Word 的浮动表格（tblpPr）被 docx-preview 简化成 float:left 后，
      // 后续正文会挤在表格右侧的窄条里逐字换行。改成块级表格并居中，
      // 让正文回到表格下方，和 Word 里的阅读顺序一致。
      container
        .querySelectorAll<HTMLTableElement>(".docx-wrapper table")
        .forEach((table) => {
          if (getComputedStyle(table).float === "none") return;
          table.style.float = "none";
          table.style.marginLeft = "auto";
          table.style.marginRight = "auto";
        });

      // 短标签（如「制（修）订人：」）被默认单元格内边距挤成两行时，
      // 收紧这张表里短单元格的左右内边距；长内容不改，避免影响正常换行。
      container
        .querySelectorAll<HTMLTableElement>(".docx-wrapper table")
        .forEach((table) => {
          const shortCells = Array.from(
            table.querySelectorAll<HTMLTableCellElement>("td, th")
          ).filter((cell) => {
            const text = cell.querySelector("p")?.textContent?.trim();
            return Boolean(text && text.length <= 24);
          });
          const squeezed = shortCells.some((cell) => {
            const paragraph = cell.querySelector<HTMLElement>("p");
            return paragraph ? countTextLines(paragraph) > 1 : false;
          });
          if (!squeezed) return;
          shortCells.forEach((cell) => {
            cell.style.paddingLeft = "2px";
            cell.style.paddingRight = "2px";
          });
        });
      fitToWidth();
      observer = new ResizeObserver(fitToWidth);
      observer.observe(container);
      if (alive) setLoading(false);
    })().catch(() => {
      if (alive) {
        setError(true);
        setLoading(false);
      }
    });

    return () => {
      alive = false;
      observer?.disconnect();
    };
  }, [blob]);

  return (
    <div className="relative h-full overflow-auto bg-slate-100/70 p-4 dark:bg-black/20">
      {loading && (
        <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-white/60 text-sm text-slate-500 backdrop-blur-sm dark:bg-black/30 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在渲染原文档…
        </div>
      )}
      {error ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-slate-500 dark:text-stone-400">
          <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
          无法预览该文档，请下载原文件查看
        </div>
      ) : (
        <div ref={containerRef} className="mx-auto max-w-[900px]" />
      )}
    </div>
  );
}

/** 数一个段落实际排了几行；用于判断收紧内边距后是否真的不再换行 */
function countTextLines(element: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return new Set(
    Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))
  ).size;
}
