"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Check, Copy, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 知识图解渲染器（LLM 直出 SVG 的新协议）。
 *
 * 与 MermaidView 同一套流式策略，但难点换了地方：
 *
 * 1. **半成品 XML 解析**。流式期间收到的 SVG 必然缺 `</svg>` 甚至缺半个标签。
 *    SVG 是严格的 XML——DOMParser 解析半成品会得到一个只带 <parsererror> 的文档。
 *    这里对齐 MermaidView 的做法：**逐行往回退**（丢掉最后一行再试，最多退 6 行），
 *    只要前面已累积出完整的卡片/连线，就能画出一版「少几个元素」的图；
 *    配合「保留上一次成功的渲染」，图就是一层一层长出来的。
 *
 * 2. **消毒**。模型产出的 SVG 相当于不可信 HTML：script、事件属性、foreignObject、
 *    外链 href 都可能藏进去。渲染走 DOMParser（image/svg+xml 模式）+ 标签/属性
 *    白名单清洗，再序列化回字符串注入 —— 不在白名单里的东西直接删。
 *
 * 3. **排版校正**。模型生成的文字坐标偶有滑差（纵向 y 要对卡片 y 做加法，
 *    一次算错就是「文字贴着卡片顶」）。消毒时顺带做确定性几何校正：
 *    卡片内文字吸附到卡片中心（横向取水平中心，纵向按行数均匀分布），
 *    模型写歪多少都被拉回来；卡片外的自由文字不受影响。
 *
 * 4. **主题**。提示词约定模型只引用 var(--dg-*) 设计令牌（定义在 globals.css 的
 *    .svg-diagram-host 上，浅/深两套），宿主类一挂、主题切换整张图跟着变。
 */

/** 白名单标签。不在其中的元素整棵子树移除（script/foreignObject/iframe…） */
const ALLOWED_TAGS = new Set([
  "svg", "g", "defs", "marker", "style", "title", "desc",
  "rect", "circle", "ellipse", "line", "polyline", "polygon", "path",
  "text", "tspan", "span",
]);

/**
 * 白名单属性。分三类收口：
 * - 几何/绘制属性照常保留（x/y/width/height/d/fill/stroke…）；
 * - class / style 保留（颜色都靠它们引用设计令牌），但 style 里的
 *   url(...)/expression 等危险值会在值级再拦一道；
 * - 事件与加载类属性（on*、href、xlink:href、src）一律丢弃。
 */
const ALLOWED_ATTRS = new Set([
  "id", "class", "style",
  "viewBox", "width", "height", "x", "y", "x1", "y1", "x2", "y2",
  "cx", "cy", "r", "rx", "ry", "d", "points",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity",
  "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset",
  "font-family", "font-size", "font-weight", "font-style",
  "text-anchor", "dominant-baseline", "dx", "dy", "transform",
  "markerWidth", "markerHeight", "refX", "refY", "orient", "markerUnits",
  "opacity", "preserveAspectRatio", "role", "aria-hidden",
]);

/** 箭头引用属性：值必须指向画布内部的 id（url(#…)），外链一律剥掉 */
const MARKER_REF_ATTRS = new Set(["marker-start", "marker-mid", "marker-end"]);
const INTERNAL_REF = /^url\(#[-\w.]+\)$/;

/** style 值里不允许出现的模式（外链与脚本注入的常见载体） */
const DANGEROUS_STYLE = /url\s*\(|expression\s*\(|javascript:/i;

/**
 * 解析并消毒一段 SVG 源码，返回可直接注入的字符串。
 * 解析失败（半成品 XML / 空内容）返回 null —— 调用方负责回退重试。
 * （导出给测试用：消毒 + 排版校正是纯函数，值得直接断言）
 */
export function sanitizeSvg(code: string): string | null {
  const doc = new DOMParser().parseFromString(code, "image/svg+xml");
  if (doc.querySelector("parsererror")) return null;
  const root = doc.documentElement;
  // 解析成功但没有 svg 根（比如空文档）也当失败处理
  if (!root || root.nodeName.toLowerCase() !== "svg") return null;

  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (!ALLOWED_TAGS.has(child.nodeName.toLowerCase())) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        if (MARKER_REF_ATTRS.has(name)) {
          // 箭头引用只认画布内部的 id：url(#dg-arrow)。外链引用剥掉
          if (!INTERNAL_REF.test(attr.value.trim())) child.removeAttribute(attr.name);
        } else if (!ALLOWED_ATTRS.has(name) || name.startsWith("on") || name.startsWith("xlink:")) {
          child.removeAttribute(attr.name);
        } else if (name === "style" && DANGEROUS_STYLE.test(attr.value)) {
          child.removeAttribute(attr.name);
        }
      }
      walk(child);
    }
  };
  walk(root);
  autoCenterTexts(root);
  tintCards(root);

  // 序列化：XMLSerializer 输出合法 XML，xmlns 保留，注入安全
  return new XMLSerializer().serializeToString(root);
}

/* ── 排版校正：卡片内文字自动吸附到中心 ─────────────────────────────────────
 *
 * 为什么在渲染端做：文字坐标由模型按提示词的查表值生成，横向 x 是查表还好，
 * 纵向 y 要对卡片 y 做加法（卡片 y+32），一次滑差就是「文字贴着卡片顶、
 * 下面一大截空白」。与其在提示词里继续较劲，不如这里做**确定性几何校正**：
 * 找到垂直方向包含该文字的最小卡片 rect，横向吸附到卡片水平中心，
 * 纵向按该卡片内的文字行数均匀分布（单行居中，主+副两行上下错开）。
 * 模型写歪多少都会被拉回来；不在任何卡片里的自由文字（区块说明等）不受影响。
 */

/** 视为「卡片」的 rect：协议里卡片最小 220×56，过滤掉装饰性小块 */
function isCardRect(w: number, h: number): boolean {
  return w >= 80 && h >= 36;
}

/** 给卡片轮换一组柔和的色相，避免整张图只有单色边框 */
function tintCards(root: Element): void {
  const cards = Array.from(root.querySelectorAll("rect.dg-card"));
  cards.forEach((rect, index) => {
    const tone = (index % 5) + 1;
    const existing = rect.getAttribute("class") ?? "";
    rect.setAttribute("class", `${existing} dg-tone-${tone}`.trim());
  });
}

function autoCenterTexts(root: Element): void {
  const cards = Array.from(root.querySelectorAll("rect"))
    .map((el) => ({
      el,
      x: Number(el.getAttribute("x")),
      y: Number(el.getAttribute("y")),
      w: Number(el.getAttribute("width")),
      h: Number(el.getAttribute("height")),
    }))
    .filter((c) => Number.isFinite(c.x + c.y + c.w + c.h) && isCardRect(c.w, c.h));

  // 宿主卡片 -> 其文字列表。垂直包含（±8 容差）+ 水平有交集（±60 容差，
  // 横向写歪的文字也要能认领回来）；嵌套时取面积最小的那张卡
  const groups = new Map<Element, Element[]>();
  for (const t of Array.from(root.querySelectorAll("text"))) {
    const cls = t.getAttribute("class") || "";
    // 只校正协议内的卡片文字（居中的主/副文字）；其它对齐方式的文字不动
    if (t.getAttribute("text-anchor") !== "middle" && !/dg-[ts]/.test(cls)) continue;
    const tx = Number(t.getAttribute("x"));
    const ty = Number(t.getAttribute("y"));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;

    let host: (typeof cards)[number] | null = null;
    for (const c of cards) {
      const vInside = ty >= c.y - 8 && ty <= c.y + c.h + 8;
      const hOverlap = tx >= c.x - 60 && tx <= c.x + c.w + 60;
      if (!vInside || !hOverlap) continue;
      if (!host || c.w * c.h < host.w * host.h) host = c;
    }
    if (!host) continue;
    const list = groups.get(host.el) ?? [];
    list.push(t);
    groups.set(host.el, list);
  }

  for (const [rectEl, texts] of groups) {
    const card = cards.find((c) => c.el === rectEl);
    if (!card) continue;
    // 按原 y 排序，保持模型写的主文字在前、副文字在后
    const sorted = texts.sort(
      (a, b) => Number(a.getAttribute("y")) - Number(b.getAttribute("y")),
    );
    const midY = card.y + card.h / 2;
    const step = 24; // 主(14px)+副(12px)两行的合理行距
    sorted.forEach((t, i) => {
      const offset = (i - (sorted.length - 1) / 2) * step;
      t.setAttribute("x", String(card.x + card.w / 2));
      t.setAttribute("y", String(midY + offset));
      // y 从此按「视觉中心」解释，与模板约定一致；缺了这两个属性的也补上
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("dominant-baseline", "central");
    });
  }
}

/**
 * 逐行回退地解析半成品 SVG（流式期间的主力路径）。
 *
 * 最后一两行必然是残的（`<rect x="40" y=` 这样），解析必然失败；
 * 丢掉尾部若干行再试，只要前面有完整的元素就能画出一版。
 * （同样导出给测试用）
 */
export function sanitizeTolerant(code: string): string | null {
  const lines = code.split("\n");
  for (let drop = 0; drop <= 6 && drop < lines.length; drop += 1) {
    const candidate = lines.slice(0, lines.length - drop).join("\n").trimEnd();
    if (!candidate) break;
    // 补一个闭合标签：解析器需要合法 XML 才肯给文档
    // （丢了 N 行之后 </svg> 一定不在了，补上再解析）
    const patched = candidate.endsWith("</svg>")
      ? candidate
      : `${candidate}</svg>`;
    const result = sanitizeSvg(patched);
    if (result) return result;
  }
  return null;
}

export function SvgDiagramView({ code, className }: { code: string; className?: string }) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** 上一次成功的渲染结果：半成品解析失败时留着它，图才不会闪 */
  const lastGoodRef = useRef("");
  /** 注入后的 SVG 容器：用于逐元素做渐进揭示 */
  const hostRef = useRef<HTMLDivElement | null>(null);
  /** 已经揭示过的元素个数；流式更新后只给新增元素做入场动画 */
  const revealedCountRef = useRef(0);
  /** 首帧之前不渲染——和 MermaidView 一样防抖，增量很密 */
  const timerId = useId().replace(/:/g, "");

  useEffect(() => {
    let alive = true;
    setError(null);

    // 防抖 250ms：与 MermaidView 一致，避免逐 token 解析+消毒
    const timer = setTimeout(() => {
      if (!alive) return;
      const result = code.trim() ? sanitizeTolerant(code) : null;
      if (!alive) return;
      if (result) {
        lastGoodRef.current = result;
        setSvg(result);
        setError(null);
      } else if (!lastGoodRef.current) {
        // 从来没成功过才报错；流式期间的失败是常态
        setError("图解渲染失败");
      }
    }, 250);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [code, timerId]);

  // 渐进式揭示：内容可能一瞬间到齐，视觉上仍按元素顺序逐批出现。
  // 只给「本次新增」的元素做动画；已经显示过的元素（流式更新/重渲染）
  // 直接保持可见，避免整张图反复闪。
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!svg) {
      revealedCountRef.current = 0;
      return;
    }

    const elements = Array.from(
      host.querySelectorAll<SVGElement>(
        "rect, text, path, line, circle, ellipse, polygon, polyline",
      ),
    ).filter((el) => !el.closest("defs, marker, style, title, desc"));

    const revealInstant = (el: SVGElement) => {
      el.getAnimations().forEach((animation) => animation.cancel());
      el.style.opacity = "1";
      el.style.filter = "none";
      el.style.strokeDashoffset = "0";
    };

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      elements.forEach(revealInstant);
      revealedCountRef.current = elements.length;
      return;
    }

    const start = Math.min(revealedCountRef.current, elements.length);
    elements.slice(0, start).forEach(revealInstant);
    const fresh = elements.slice(start);
    if (!fresh.length) return;

    // 元素少时慢一点、元素多时压缩间隔；整张图控制在约 1.4 秒内。
    const stagger = Math.min(110, 1400 / Math.max(1, elements.length));
    fresh.forEach((el, index) => {
      if (typeof el.animate !== "function") return;
      const delay = index * stagger;
      const tag = el.tagName.toLowerCase();
      const geometry = el as SVGGeometryElement;
      const isLine =
        (tag === "path" || tag === "line" || tag === "polyline" || tag === "polygon") &&
        typeof geometry.getTotalLength === "function";

      if (isLine) {
        const length = Math.max(1, geometry.getTotalLength());
        el.style.strokeDasharray = `${length}`;
        el.style.strokeDashoffset = `${length}`;
        el.animate(
          [
            { strokeDashoffset: length, opacity: 0.2 },
            { strokeDashoffset: 0, opacity: 1 },
          ],
          {
            duration: 320,
            delay,
            easing: "ease-out",
            fill: "both",
          },
        );
        return;
      }

      el.animate(
        [
          { opacity: 0, filter: "blur(2px)" },
          { opacity: 1, filter: "blur(0px)" },
        ],
        {
          duration: 260,
          delay,
          easing: "cubic-bezier(0.22, 0.7, 0.3, 1)",
          fill: "both",
        },
      );
    });

    revealedCountRef.current = elements.length;
  }, [svg]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板权限被拒：静默
    }
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="svg-diagram-host overflow-x-auto rounded-xl border border-indigo-100/80 bg-gradient-to-br from-indigo-50/60 via-white/70 to-sky-50/50 p-4 dark:border-indigo-500/20 dark:from-indigo-500/10 dark:via-white/5 dark:to-sky-500/10">
        {svg ? (
          // 消毒后的合法 XML（白名单标签+属性），注入是安全的
          <div ref={hostRef} dangerouslySetInnerHTML={{ __html: svg }} />
        ) : error ? (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-amber-700 dark:text-amber-300">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
            这张图没能渲染出来，可以重新生成一次
          </p>
        ) : (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            正在渲染图解…
          </p>
        )}
      </div>

      {/* 源码默认不展示，只在渲染失败时给一个复制出口 */}
      {error && (
        <div className="flex justify-end">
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
            {copied ? "已复制源码" : "复制源码"}
          </button>
        </div>
      )}
    </div>
  );
}
