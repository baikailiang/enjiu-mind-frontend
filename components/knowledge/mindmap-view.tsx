"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Maximize2, Minimize2 } from "lucide-react";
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

export function MindmapView({ markdown, className }: { markdown: string; className?: string }) {
  const rawId = useId().replace(/[^a-zA-Z0-9-]/g, "");
  const hostRef = useRef<SVGSVGElement | null>(null);
  /** 当前挂着的 markmap 实例：重建前要先销毁，否则会叠加多层 SVG 内容 */
  const mapRef = useRef<{ destroy: () => void; fit: () => void } | null>(null);
  /** 折叠/展开新挂节点的补挂监听：重建整图前要先断开 */
  const decoObserverRef = useRef<MutationObserver | null>(null);
  const [ready, setReady] = useState(false);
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

  useEffect(() => {
    let alive = true;
    let raf = 0;

    // 防抖：增量很密，没必要每个 token 都重建整棵树
    const timer = setTimeout(() => {
      void (async () => {
        const host = hostRef.current;
        if (!host) return;

        const text = markdown.trim();
        if (!text) {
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
              // 自动撑开视口：流式期间树在长，跟着调一次
              autoFit: true,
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
          decorateNodes(hostRef.current, dark, branchOrder);

          // 折叠/展开会新挂节点：补挂 data 属性，CSS 药丸才选得中
          const layer = map.g?.node?.();
          if (layer) {
            const redecorate = () => {
              cancelAnimationFrame(raf);
              raf = requestAnimationFrame(() => {
                if (hostRef.current) {
                  decorateNodes(hostRef.current, dark, branchOrder);
                }
              });
            };
            const observer = new MutationObserver(redecorate);
            observer.observe(layer, { childList: true, subtree: true });
            decoObserverRef.current = observer;
          }
          map.fit();
          setReady(true);
        } catch {
          // 大纲本身是 Markdown，几乎不会解析失败；真失败了也静默保持现状
        }
      })();
    }, 200);

    return () => {
      alive = false;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [markdown, dark]);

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
            "block w-full transition-[height] duration-200",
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
      {!ready && (
        <p
          className={cn(
            "absolute inset-0 flex items-center justify-center gap-2 text-sm",
            dark ? "text-stone-500" : "text-slate-400",
          )}
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在渲染思维导图…
        </p>
      )}
    </div>
  );
}
