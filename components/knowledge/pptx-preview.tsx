"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

/** pptx-preview 实例里用到的部分（渲染、切换指定页、总页数） */
interface PptxViewer {
  preview: (data: ArrayBuffer) => Promise<unknown>;
  renderSingleSlide: (index: number) => void;
  readonly slideCount: number;
  destroy: () => void;
}

const SLIDE_WIDTH = 960;
const SLIDE_HEIGHT = 540;
const THUMB_WIDTH = 144;

/** PPT 原文档预览：左侧缩略图 + 右侧单页大图。 */
export function PptxPreview({ blob }: { blob: Blob }) {
  const mainHostRef = useRef<HTMLDivElement | null>(null);
  const thumbHostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mainViewerRef = useRef<PptxViewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [slideCount, setSlideCount] = useState(0);
  const [current, setCurrent] = useState(0);
  const [scale, setScale] = useState(1);

  // 主视图按固定 960×540 渲染，再用 transform 等比缩到中栏宽度，
  // 这样窗口/目录栏拖动时不需要重新解析 PPT。
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      const width = stage.clientWidth;
      if (width > 0) setScale(width / SLIDE_WIDTH);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    let mainViewer: PptxViewer | null = null;
    let thumbViewer: PptxViewer | null = null;
    const mainHost = mainHostRef.current;
    const thumbHost = thumbHostRef.current;
    if (!mainHost || !thumbHost) return;

    mainHost.innerHTML = "";
    thumbHost.innerHTML = "";
    mainViewerRef.current = null;
    setLoading(true);
    setError(false);
    setSlideCount(0);
    setCurrent(0);

    (async () => {
      const { init } = await import("pptx-preview");
      if (!alive) return;
      const buffer = await blob.arrayBuffer();

      // 先渲染缩略图，再渲染主视图：库内部的 destroy 事件是全局的，
      // 后一次 preview 会清理前一次的图表实例，主视图放最后能保证大图完整。
      thumbViewer = init(thumbHost, {
        width: THUMB_WIDTH,
        mode: "list",
      });
      await thumbViewer.preview(buffer.slice(0));
      if (!alive) return;

      thumbHost
        .querySelector<HTMLElement>(".pptx-preview-wrapper")
        ?.style.setProperty("background", "transparent");
      const thumbWrapper = thumbHost.querySelector<HTMLElement>(
        ".pptx-preview-wrapper"
      );
      if (thumbWrapper) {
        thumbWrapper.style.width = "100%";
        thumbWrapper.style.margin = "0";
      }

      const nodes = thumbHost.querySelectorAll<HTMLElement>(
        ".pptx-preview-slide-wrapper"
      );
      nodes.forEach((node, index) => {
        // 序号放在缩略图左侧，像常规 PPT 软件那样排成一列
        const row = document.createElement("div");
        row.style.cssText =
          "display:flex;align-items:flex-start;gap:8px;margin-bottom:10px;" +
          "border-radius:8px;transition:background 0.15s ease;";
        const number = document.createElement("span");
        number.textContent = String(index + 1);
        number.style.cssText =
          "flex:0 0 16px;text-align:right;font-size:11px;line-height:16px;" +
          "color:#94a3b8;padding-top:2px;transition:color 0.15s ease;";
        node.style.margin = "0";
        node.style.cursor = "pointer";
        node.style.transition = "opacity 0.15s ease";
        row.append(number, node);
        node.addEventListener("click", () => {
          mainViewerRef.current?.renderSingleSlide(index);
          setCurrent(index);
        });
        thumbWrapper?.append(row);
      });

      // 主视图：单页模式，但库自带的翻页按钮/页码不用，改用下面的自定义控件
      mainViewer = init(mainHost, {
        width: SLIDE_WIDTH,
        height: SLIDE_HEIGHT,
        mode: "slide",
      });
      mainViewerRef.current = mainViewer;
      await mainViewer.preview(buffer.slice(0));
      if (!alive) return;

      mainHost
        .querySelectorAll(
          ".pptx-preview-wrapper-next, .pptx-preview-wrapper-pagination"
        )
        .forEach((node) => node.remove());
      mainHost
        .querySelector<HTMLElement>(".pptx-preview-wrapper")
        ?.style.setProperty("background", "transparent");

      setSlideCount(mainViewer.slideCount ?? nodes.length);
      setLoading(false);
    })().catch(() => {
      if (alive) {
        setError(true);
        setLoading(false);
      }
    });

    return () => {
      alive = false;
      mainViewerRef.current = null;
      try {
        mainViewer?.destroy();
        thumbViewer?.destroy();
      } catch {
        // 卸载清理失败不影响页面
      }
    };
  }, [blob]);

  // 当前缩略图高亮，并保证它滚进可视区
  useEffect(() => {
    const host = thumbHostRef.current;
    if (!host) return;
    host
      .querySelectorAll<HTMLElement>(".pptx-preview-slide-wrapper")
      .forEach((node, index) => {
        const active = index === current;
        node.style.outline = active
          ? "3px solid #2563eb"
          : "2px solid transparent";
        node.style.outlineOffset = "-2px";
        node.style.boxShadow = active
          ? "0 0 0 3px rgba(37, 99, 235, 0.22)"
          : "none";
        node.style.opacity = active ? "1" : "0.72";

        // 整行也给一层浅蓝底 + 序号高亮，避免只靠细边框区分
        const row = node.parentElement;
        if (row) {
          row.style.background = active
            ? "rgba(37, 99, 235, 0.12)"
            : "transparent";
          const number = row.firstElementChild as HTMLElement | null;
          if (number) {
            number.style.color = active ? "#2563eb" : "#94a3b8";
            number.style.fontWeight = active ? "700" : "400";
          }
        }
      });
    host
      .querySelector<HTMLElement>(`.pptx-preview-slide-wrapper-${current}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [current, slideCount]);

  function goTo(index: number) {
    if (index < 0 || index >= slideCount) return;
    mainViewerRef.current?.renderSingleSlide(index);
    setCurrent(index);
  }

  return (
    <div className="relative flex h-full min-h-0 bg-slate-200/80 dark:bg-slate-700/80">
      {/* 左：缩略图导航 */}
      <aside className="hidden h-full w-[220px] shrink-0 overflow-y-auto border-r border-slate-200/80 bg-white/70 p-3 sm:block dark:border-white/10 dark:bg-white/5">
        <div ref={thumbHostRef} />
      </aside>

      {/* 右：单页大图 + 翻页控件 */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 sm:p-6">
          {error ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-slate-500 dark:text-stone-400">
              <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
              无法预览该演示文稿，请下载原文件查看
            </div>
          ) : (
            <div
              ref={stageRef}
              className="relative w-full max-w-[1040px]"
              style={{ aspectRatio: "16 / 9" }}
            >
              <div
                ref={mainHostRef}
                className="absolute left-0 top-0 shadow-[0_16px_48px_rgba(15,23,42,0.28)] ring-1 ring-slate-500/20 dark:ring-white/15"
                style={{
                  width: SLIDE_WIDTH,
                  height: SLIDE_HEIGHT,
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                }}
              />
            </div>
          )}
        </div>

        {!error && slideCount > 0 && (
          <div className="flex shrink-0 items-center justify-center gap-3 border-t border-slate-200/80 bg-white/60 px-4 py-2 dark:border-white/10 dark:bg-white/5">
            <button
              type="button"
              onClick={() => goTo(current - 1)}
              disabled={current === 0}
              aria-label="上一页"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-35 dark:text-stone-400 dark:hover:bg-white/10"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <span className="tabular-nums text-xs text-slate-500 dark:text-stone-400">
              {current + 1} / {slideCount}
            </span>
            <button
              type="button"
              onClick={() => goTo(current + 1)}
              disabled={current >= slideCount - 1}
              aria-label="下一页"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-35 dark:text-stone-400 dark:hover:bg-white/10"
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
      </div>

      {loading && (
        <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-white/60 text-sm text-slate-500 backdrop-blur-sm dark:bg-black/30 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在渲染幻灯片…
        </div>
      )}
    </div>
  );
}
