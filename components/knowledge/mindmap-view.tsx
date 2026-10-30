"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * 思维导图渲染器 —— 基于 **Markmap**（D3 架构），**不使用 Mermaid**。
 *
 * 为什么是 Markmap 而不是 Mermaid：
 * - Markmap 的输入是 **Markdown 列表**，语法是**行级**的 —— 流式输出遇到残缺行
 *   （`  - 身份认证绕`）时，前面已完整的行照样能画出图，容错极高；
 *   而 Mermaid 解析的是整段文本，一行残就整张图失败。
 * - 原生带贝塞尔曲线、折叠与缩放。
 *
 * 视觉（对标现代导图产品）：分支配色药丸节点 —— 根节点实心主色胶囊、一级
 * 分支浅底描边胶囊（每个分支一个色相）、深层节点纯文本；连线与折叠圆点跟随
 * 分支色。markmap 0.18 的节点是 foreignObject 里的 HTML，这些全部用注入 CSS
 * （`style` 回调）实现；分支着色用 `color` 回调按「路径首段」（分支号）取色，
 * 同一支整条同色。一级分支的底色/描边/文字色通过 decorateNodes 写在每个节点
 * g 上的 CSS 变量（--mm-branch-*）下发，CSS 保持一份静态规则。
 *
 * 深色模式：监听 html.dark 变化整图重渲染，两套色板分别调好对比度 ——
 * 药丸底、文字、连线在各自模式下都可读。
 *
 * 渲染策略：**每次都整棵树重建**（`Markmap.create` 幂等，会清空容器），但用
 * 200ms 防抖挡住密集增量。折叠/展开会新挂节点，用 MutationObserver 补挂
 * data-depth / data-branch 属性（CSS 药丸靠它们选中）。
 */

/** 一个分支的完整配色：主色（连线/圆点）、文字、药丸底、描边 */
type BranchPalette = {
  main: string;
  text: string;
  bg: string;
  border: string;
};

const LIGHT_BRANCHES: BranchPalette[] = [
  { main: "#6366f1", text: "#3730a3", bg: "rgba(99,102,241,0.10)", border: "rgba(99,102,241,0.42)" },
  { main: "#059669", text: "#065f46", bg: "rgba(16,185,129,0.10)", border: "rgba(5,150,105,0.42)" },
  { main: "#d97706", text: "#92400e", bg: "rgba(245,158,11,0.14)", border: "rgba(217,119,6,0.45)" },
  { main: "#0284c7", text: "#075985", bg: "rgba(14,165,233,0.10)", border: "rgba(2,132,199,0.42)" },
  { main: "#e11d48", text: "#9f1239", bg: "rgba(244,63,94,0.10)", border: "rgba(225,29,72,0.42)" },
  { main: "#7c3aed", text: "#5b21b6", bg: "rgba(139,92,246,0.12)", border: "rgba(124,58,237,0.42)" },
];

const DARK_BRANCHES: BranchPalette[] = [
  { main: "#818cf8", text: "#c7d2fe", bg: "rgba(99,102,241,0.22)", border: "rgba(129,140,248,0.48)" },
  { main: "#34d399", text: "#a7f3d0", bg: "rgba(16,185,129,0.16)", border: "rgba(52,211,153,0.42)" },
  { main: "#fbbf24", text: "#fde68a", bg: "rgba(245,158,11,0.18)", border: "rgba(251,191,36,0.45)" },
  { main: "#38bdf8", text: "#bae6fd", bg: "rgba(14,165,233,0.18)", border: "rgba(56,189,248,0.42)" },
  { main: "#fb7185", text: "#fecdd3", bg: "rgba(244,63,94,0.18)", border: "rgba(251,113,133,0.42)" },
  { main: "#a78bfa", text: "#ddd6fe", bg: "rgba(139,92,246,0.20)", border: "rgba(167,139,250,0.45)" },
];

/** 根节点：实心胶囊 + 白字（两种模式同一档主色，阴影随模式调） */
const ROOT_BG = "#2853a2";
const ROOT_SHADOW = {
  light: "0 4px 14px rgba(40,83,162,0.35)",
  dark: "0 4px 16px rgba(0,0,0,0.45)",
} as const;

/** 导图画布底色：折叠圆点的空心填充要和它一致，否则圆点像块污渍 */
const CANVAS_BG = { light: "#ffffff", dark: "#121a25" } as const;

/** 按分支号生成注入 markmap 的 CSS（作用域挂在 svg 的 state.id 类上） */
function buildMarkmapCss(scopeId: string, dark: boolean): string {
  const rootShadow = dark ? ROOT_SHADOW.dark : ROOT_SHADOW.light;
  const canvas = dark ? CANVAS_BG.dark : CANVAS_BG.light;
  const leafText = dark ? "#cbd5e1" : "#475569";
  const s = `.${scopeId}`;

  return `
${s} {
  --markmap-circle-open-bg: ${canvas};
  --markmap-font: 400 13px/1.55 var(--font-sans, ui-sans-serif, system-ui, sans-serif);
}
${s} .markmap-link {
  stroke-width: 2px;
  stroke-linecap: round;
  /* 参考图的连线是实的；0.85 在浅色底上发灰 */
  opacity: 0.95;
}
${s} .markmap-node {
  cursor: pointer;
}
${s} .markmap-node:active {
  cursor: grabbing;
}
${s} .markmap-foreign {
  cursor: pointer;
}
${s} .markmap-node > line {
  stroke-width: 2px;
}
${s} .markmap-node > circle {
  stroke-width: 1.5px;
}
/* 深层叶子节点：默认纯文本，hover 时浮出一点分支色的底 */
${s} .markmap-foreign > div > div {
  border-radius: 999px;
  padding: 2px 6px;
  color: ${leafText};
  font-size: 13px;
  transition: background 0.15s ease, color 0.15s ease;
}
${s} .markmap-node[data-depth]:hover > .markmap-foreign > div > div {
  background: var(--mm-branch-bg, rgba(127, 127, 127, 0.10));
}
/* 根节点：实心胶囊 */
${s} .markmap-node[data-depth="0"] > .markmap-foreign > div > div {
  background: ${ROOT_BG};
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  padding: 8px 20px;
  box-shadow: ${rootShadow};
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
${s} .markmap-node[data-depth="0"]:hover > .markmap-foreign > div > div {
  transform: translateY(-1px);
  box-shadow: ${dark ? "0 6px 20px rgba(0,0,0,0.55)" : "0 6px 20px rgba(40,83,162,0.42)"};
}
/* 一级分支：浅底描边胶囊，颜色由节点上的 --mm-branch-* 变量下发 */
${s} .markmap-node[data-depth="1"] > .markmap-foreign > div > div {
  background: var(--mm-branch-bg, transparent);
  border: 1px solid var(--mm-branch-border, transparent);
  color: var(--mm-branch-text, inherit);
  font-size: 13.5px;
  font-weight: 500;
  padding: 5px 14px;
  transition: background 0.15s ease, border-color 0.15s ease;
}
${s} .markmap-node[data-depth="1"]:hover > .markmap-foreign > div > div {
  border-color: var(--mm-branch-main, var(--markmap-a-color));
}
`;
}

/**
 * 从 markmap 的 `state.path` 里取出「属于哪个一级分支」的标识。
 *
 * ⚠️ **markmap 的 path 不是数字下标**，而是「节点 id（内容哈希）用点连起来」的
 * 字符串（见 markmap-view 的 `state.path = [父.path, 自己的 id].join(".")`）。
 * 形如 `"<根id>.<分支id>.<子id>"`。
 *
 * 所以：
 * - **第一段是根节点**，所有节点都一样；
 * - **第二段才是它属于哪个一级分支**。
 *
 * 之前写成 `Number(path.split(".")[0])` —— 拿第一段（根的哈希）当数字解析，
 * 结果恒为 NaN，`|| 0` 之后所有分支都落到 0 号色，整张图只有一个颜色。
 *
 * 取前两段（根 + 分支）作为键：同一支下的所有节点（含更深层）得到同一个键，
 * 不同分支得到不同的键。
 */
export function branchKeyOf(path: string): string {
  return (path ?? "").split(".").filter(Boolean).slice(0, 2).join(".");
}

/**
 * 按「分支首次出现的顺序」编号。
 *
 * 不用哈希取色：markmap 布局按树序访问节点，所以首次出现的顺序就是分支顺序，
 * 配色就变成「按顺序取色板」—— 和参考图一样（第一支蓝、第二支绿…），
 * 而不是每次随机。
 */
export function branchIndexOf(
  path: string,
  order: Map<string, number>,
  count: number,
): number {
  const key = branchKeyOf(path);
  if (!key) return 0;
  let idx = order.get(key);
  if (idx === undefined) {
    idx = order.size;
    order.set(key, idx);
  }
  return idx % count;
}

/**
 * 给节点 g 补 data-branch 属性与分支 CSS 变量。
 *
 * `data-depth` / `data-path` 是 **markmap 自己就写在 g 上的**（见它的
 * `.attr("data-depth", ...).attr("data-path", ...)`），这里直接读属性即可 ——
 * 之前走 `__data__` 反而绕远路。折叠/展开会新挂节点，靠 MutationObserver 再跑一遍。
 */
function decorateNodes(
  host: SVGSVGElement,
  dark: boolean,
  order: Map<string, number>,
) {
  const branches = dark ? DARK_BRANCHES : LIGHT_BRANCHES;
  host.querySelectorAll<SVGGElement>("g.markmap-node").forEach((g) => {
    const path = g.getAttribute("data-path") ?? "";
    const depth = Number(g.getAttribute("data-depth") ?? "0") || 0;
    const branch = branchIndexOf(path, order, branches.length);
    g.setAttribute("data-branch", String(branch));

    const c = branches[branch];
    if (depth === 1) {
      g.style.setProperty("--mm-branch-bg", c.bg);
      g.style.setProperty("--mm-branch-border", c.border);
      g.style.setProperty("--mm-branch-text", c.text);
      // 主色也下发一份：hover 时描边加深要用
      g.style.setProperty("--mm-branch-main", c.main);
    } else {
      // 深层节点 hover 时浮出的底色，用所属分支的主色兑一点透明
      g.style.setProperty("--mm-branch-bg", c.bg);
    }
  });
}

export function MindmapView({
  markdown,
  className,
  visible = true,
}: {
  markdown: string;
  className?: string;
  /** 页签是否可见：隐藏容器没有宽高，不能在这里初始化 Markmap */
  visible?: boolean;
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9-]/g, "");
  const hostRef = useRef<SVGSVGElement | null>(null);
  /** 当前挂着的 markmap 实例：重建前要先销毁，否则会叠加多层 SVG 内容 */
  const mapRef = useRef<{ destroy: () => void; fit: () => void } | null>(null);
  /** 折叠/展开新挂节点的补挂监听：重建整图前要先断开 */
  const decoObserverRef = useRef<MutationObserver | null>(null);
  /** 已经揭示过的节点 path：Markmap 重建后只给新增节点做入场动画 */
  const revealedPathsRef = useRef<Set<string>>(new Set());
  const [ready, setReady] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  /** 容器是否有实际宽高：display:none / 弹窗动画期间为 false */
  const [hasSize, setHasSize] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [dark, setDark] = useState(false);
  /**
   * 放大显示。
   *
   * 画布高度是固定的，树一大 markmap 的 autoFit 就把整张图缩到很小、字也跟着小。
   * 放大后画布长高，再 fit 一次就能把比例拉回来。**不改任何数据逻辑**，
   * 只改画布尺寸 + 重新适配视口。
   */
  const [expanded, setExpanded] = useState(false);

  // 主题监听：dark 类一变就重渲染（色板、画布底、空心圆点底都要跟着换）。
  // 不监听的话，切换主题后导图还是旧配色 —— 深色底配旧浅色板的字就看不清了
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  // 容器尺寸监听：三种产物面板始终挂载，非活跃页签是 display:none（宽高为 0）。
  // 等切到思维导图页签、或弹窗动画结束拿到真实尺寸后，再触发下面的初始化。
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const sync = () => {
      const rect = host.getBoundingClientRect();
      setHasSize(rect.width > 0 && rect.height > 0);
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    let raf = 0;

    // 页签不可见或容器还没尺寸时先不初始化：display:none 下 markmap 拿不到宽高，
    // 初始化失败后会一直停在加载态。
    if (!visible) return;
    const currentHost = hostRef.current;
    if (!currentHost) return;
    const rect = currentHost.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // 不依赖 ResizeObserver 一定触发：页签从隐藏切回来时，这里直接按当前尺寸放行。
    if (!hasSize) setHasSize(true);

    // 防抖：增量很密，没必要每个 token 都重建整棵树
    const timer = setTimeout(() => {
      void (async () => {
        const host = hostRef.current;
        if (!host) return;

        const text = markdown.trim();
        if (!text) {
          revealedPathsRef.current.clear();
          setReady(false);
          return;
        }

        try {
          const [{ Transformer }, { Markmap }] = await Promise.all([
            import("markmap-lib"),
            import("markmap-view"),
          ]);
          if (!alive || !hostRef.current) return;

          const { root } = new Transformer().transform(text);
          const branches = dark ? DARK_BRANCHES : LIGHT_BRANCHES;
          // 分支 → 序号。markmap 按树序访问节点，首次出现的顺序就是分支顺序，
          // 所以配色是「按顺序取色板」，稳定且和参考图一致。
          const branchOrder = new Map<string, number>();

          // 重建前销毁旧实例与补挂监听，避免多层 SVG 内容叠加
          decoObserverRef.current?.disconnect();
          decoObserverRef.current = null;
          mapRef.current?.destroy();

          const map = Markmap.create(
            hostRef.current,
            {
              // 首屏由 Markmap.create 在 setData 完成后自动 fit 一次；
              // 之后折叠/展开会重建节点，autoFit 再触发 fit 会把用户当前的
              // 缩放和位置重置回初始视图，所以后续一律不自动 fit。
              autoFit: false,
              duration: 0,
              // 留白：默认 5px 太挤，节点是带底色的胶囊，会粘在一起
              spacingVertical: 16,
              spacingHorizontal: 96,
              paddingX: 16,
              // 胶囊有 5px 上下内边距 + 13.5px 字，最小高度要跟上，否则行高会被压扁
              nodeMinHeight: 24,
              // **限制节点宽度**：不设的话默认 0（不限制），一句长标签能把节点撑到
              // 上千像素，整棵树被 autoFit 缩到看不清。参考图里每行文字都是收着的。
              maxWidth: 280,
              // 分支配色：同一支整条同色，连线/折叠圆点跟着走。
              // 键取 path 的前两段（根 + 一级分支），见 branchKeyOf 的说明。
              color: (node: { state?: { path?: string } }) => {
                const branch = branchIndexOf(
                  node.state?.path ?? "",
                  branchOrder,
                  branches.length,
                );
                return branches[branch].main;
              },
              // 药丸/根节点样式：注入 CSS（节点是 foreignObject 里的 HTML，全都能用 CSS 做）
              style: (id: string) => buildMarkmapCss(id, dark),
            },
            root,
          );
          mapRef.current = map;

          // 滚轮缩放：d3 默认每格约 13%～20%，鼠标滚轮会显得一下跳很多。
          // 把每格幅度压到默认的 40%，保留 deltaMode / 触控板增量处理；
          // 同时只对 wheel 的 transform 做 120ms 过渡，让缩放看起来是连续推近，
          // 拖拽平移仍然即时，不带延迟。
          const zoomBehavior = map.zoom;
          zoomBehavior.wheelDelta((event) => {
            const unit = event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002;
            return -event.deltaY * unit * 0.4;
          });
          const defaultHandleZoom = map.handleZoom;
          zoomBehavior.on("zoom", (event) => {
            if (event.sourceEvent?.type === "wheel") {
              map.g
                .transition()
                .duration(120)
                .attr("transform", event.transform);
              return;
            }
            map.g.interrupt();
            defaultHandleZoom(event);
          });

          decorateNodes(hostRef.current, dark, branchOrder);

          // Markmap 给节点和折叠圆点挂了 mousedown stopPropagation，导致从节点上
          // 按下时事件到不了画布的 d3-zoom，用户只能从空白处拖动。
          // 这里摘掉这层阻断：节点仍可点击折叠，拖动则会交给画布平移。
          const enableNodeDrag = () => {
            map.g.selectAll(".markmap-foreign, circle").on("mousedown", null);
          };
          enableNodeDrag();

          // 节点文字区域本身没有点击处理，用户必须精准点中折叠圆点才能展开/收起。
          // 这里把整个节点都变成可点击区域：点在文字/卡片上也走 Markmap 的折叠逻辑；
          // 点在折叠圆点、链接或双击时跳过，避免重复触发。
          const enableNodeClick = () => {
            map.g.selectAll("g.markmap-node").on("click", (event, node) => {
              const target = event.target as Element | null;
              if (!target || event.detail > 1) return;
              if (target.closest("circle, a, .markmap-hit")) return;
              map.handleClick(
                event,
                node as Parameters<typeof map.handleClick>[1],
              );
            });
          };
          enableNodeClick();

          // 渐进式揭示：生成很快时，按节点顺序补一段入场动画。
          // 已出现过的 path 不再重复动画；Markmap 每 200ms 重建时只动新增节点。
          const revealNodes = () => {
            const host = hostRef.current;
            const root = map.g?.node?.();
            if (!host || !root) return;

            const nodes = Array.from(
              root.querySelectorAll<SVGGElement>("g.markmap-node"),
            );
            const fresh = nodes.filter((node) => {
              const path = node.getAttribute("data-path") || "";
              const depth = node.getAttribute("data-depth") || "0";
              const key = path || `${depth}:${node.textContent || ""}`;
              if (revealedPathsRef.current.has(key)) return false;
              revealedPathsRef.current.add(key);
              return true;
            });
            if (!fresh.length) return;

            const reducedMotion =
              typeof window !== "undefined" &&
              window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            if (reducedMotion) {
              fresh.forEach((node) => {
                node.getAnimations().forEach((animation) => animation.cancel());
                node.style.opacity = "1";
                node.style.filter = "none";
              });
              return;
            }

            // 节点少时慢一点、节点多时压缩间隔；整张图控制在约 1.4 秒内。
            const stagger = Math.min(110, 1400 / Math.max(1, nodes.length));
            fresh.forEach((node, index) => {
              if (typeof node.animate !== "function") return;
              node.getAnimations().forEach((animation) => animation.cancel());
              node.animate(
                [
                  { opacity: 0, filter: "blur(3px)" },
                  { opacity: 1, filter: "blur(0px)" },
                ],
                {
                  duration: 240,
                  delay: index * stagger,
                  easing: "cubic-bezier(0.22, 0.7, 0.3, 1)",
                  fill: "both",
                },
              );
            });
          };
          revealNodes();

          // 折叠/展开会新挂节点：补挂 data 属性，CSS 药丸才选得中
          const layer = map.g?.node?.();
          if (layer) {
            const redecorate = () => {
              cancelAnimationFrame(raf);
              raf = requestAnimationFrame(() => {
                if (hostRef.current) {
                  enableNodeDrag();
                  enableNodeClick();
                  revealNodes();
                  decorateNodes(hostRef.current, dark, branchOrder);
                }
              });
            };
            const observer = new MutationObserver(redecorate);
            observer.observe(layer, { childList: true, subtree: true });
            decoObserverRef.current = observer;
          }
          setReady(true);
          setRenderError(null);
        } catch (err) {
          // 不再静默：动态导入或 Markmap 初始化失败时，给用户一个能重试的出口，
          // 而不是永远停在「正在渲染思维导图…」。
          console.error("[思维导图] 渲染失败", err);
          if (alive) {
            setReady(false);
            setRenderError("思维导图渲染失败，请点击重试");
          }
        }
      })();
    }, 200);

    return () => {
      alive = false;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [markdown, dark, visible, hasSize, retryKey]);

  // 画布高度变了要重新适配：不 fit 的话图还是按旧框的比例缩着。
  // 延时和上面 height 过渡的 duration-200 对齐 —— 立即 fit 拿到的是**过渡中**的
  // 尺寸，比例会算错（表现是放大后图没变大多少）。
  useEffect(() => {
    const timer = setTimeout(() => mapRef.current?.fit(), 220);
    return () => clearTimeout(timer);
  }, [expanded]);

  // 卸载时销毁实例，别把 D3 的定时器/监听留在那里
  useEffect(
    () => () => {
      decoObserverRef.current?.disconnect();
      decoObserverRef.current = null;
      mapRef.current?.destroy();
      mapRef.current = null;
    },
    [],
  );

  return (
    <div className={cn("relative", className)}>
      <div
        className={cn(
          "group/map relative overflow-hidden rounded-xl border shadow-sm",
          dark
            ? "border-white/10 bg-[#121a25]"
            : "border-slate-200/80 bg-white",
        )}
      >
        {/* 画布高度：**固定值，不跟视口缩**。
            之前写的是 min(58vh,34rem) —— 笔记本上 58vh 只有 445px，和旧的 26rem
            (416px) 几乎没差别，等于没改。
            现在默认 40rem（640px）、放大 78vh，都比原来大一档以上。
            树大时 autoFit 会把它缩到装进这个框，框越大字越大 —— 这是「费劲」的解法。 */}
        <svg
          ref={hostRef}
          id={`markmap-${rawId}`}
          className={cn(
            "block w-full cursor-grab transition-[height] duration-200 active:cursor-grabbing",
            expanded ? "h-[78vh]" : "h-[40rem]",
          )}
        />
        {/* 常显：原来靠 group-hover 浮出，但 markmap 的 SVG 铺满整块、
            悬停事件容易拿不到，用户根本看不到这个按钮 */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? "还原思维导图大小" : "放大思维导图"}
          className={cn(
            "absolute right-3 top-3 z-10 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5",
            "text-[11px] font-medium shadow-sm backdrop-blur-sm transition-colors",
            dark
              ? "border-white/15 bg-black/55 text-stone-200 hover:bg-black/75"
              : "border-slate-200 bg-white/95 text-slate-600 hover:bg-white hover:text-slate-800",
          )}
        >
          {expanded ? <Minimize2 className="h-3.5 w-3.5" aria-hidden /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden />}
          {expanded ? "还原" : "放大"}
        </button>
      </div>
      {renderError ? (
        <div
          className={cn(
            "absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm",
            dark ? "text-stone-400" : "text-slate-500",
          )}
        >
          <p>{renderError}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setRenderError(null);
              setReady(false);
              setRetryKey((key) => key + 1);
            }}
          >
            重试
          </Button>
        </div>
      ) : !ready && visible ? (
        <p
          className={cn(
            "absolute inset-0 flex items-center justify-center gap-2 text-sm",
            dark ? "text-stone-500" : "text-slate-400",
          )}
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在渲染思维导图…
        </p>
      ) : null}
    </div>
  );
}
