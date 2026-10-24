"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Check, Copy, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Mermaid 渲染器。
 *
 * 三条设计要点，都是踩坑换来的：
 *
 * 1. **防抖 + 保留上一次成功的渲染**。流式生成时增量来得很密，而 Mermaid 的
 *    `render()` 用的是全局状态、**不可重入** —— 两次渲染重叠就会失败，
 *    表现是「输出完了图却出不来，重新点一下页签又好了」（重新挂载只渲染一次）。
 *    所以这里不跟着每个增量渲染，而是防抖 150ms 一次；语法不完整（流式中途
 *    必然如此）时**保留上一次成功的图**，于是图是「一层一层长出来」的。
 *
 * 2. **只在「从来没成功过」时报错**。流式期间解析失败是常态，不该弹错误；
 *    只有整段内容都渲染不出来（模型写了非法语法）才提示。
 *
 * 3. **源码默认不展示**，占地方且用户基本不看；只在渲染失败时给一个复制出口。
 *
 * 另外，调用方在流式结束时会从 `streamText` 切到最终内容 —— 两处渲染的是同一个
 * 组件、同一个位置，React 会复用实例，`lastGoodRef` 因此不会丢，图不会闪一下白。
 */

/**
 * 尽量把当前这段源码画出来，流式期间也能逐行成形。
 *
 * 流式时收到的最后一两行**必然是残的**（`  A --> B["身份认证绕` 这样），
 * Mermaid 解析整段会直接失败 —— 而失败就意味着这一帧画不出来，用户看到的是
 * 「一直在转圈，最后才出图」。
 *
 * 所以失败时**逐行往回退**：丢掉最后一行再试、再丢一行再试（最多退 4 行）。
 * 只要前面已经累积出完整的若干行，就能画出一张「少几个节点」的图 ——
 * 配合调用方「保留上一次成功的渲染」，图就是一层一层长出来的。
 */
async function renderTolerant(
  mermaid: { render: (id: string, text: string) => Promise<{ svg: string }> },
  id: string,
  code: string,
): Promise<string> {
  const lines = code.split("\n");
  for (let drop = 0; drop <= 4 && drop < lines.length; drop += 1) {
    const candidate = lines.slice(0, lines.length - drop).join("\n").trimEnd();
    if (!candidate) break;
    try {
      const { svg } = await mermaid.render(id, candidate);
      return svg;
    } catch {
      // 继续往回退
    }
  }
  throw new Error("图解渲染失败");
}

export function MermaidView({ code, className }: { code: string; className?: string }) {
  const rawId = useId().replace(/:/g, "");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** 上一次成功的渲染结果：语法暂时不完整时留着它，图才不会闪 */
  const lastGoodRef = useRef("");

  useEffect(() => {
    let alive = true;
    setError(null);

    // 防抖 250ms：增量很密，且 mermaid.render 不可重入，绝不能逐 token 渲染
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const mod = await import("mermaid");
          const mermaid = mod.default;

          // 跟着页面主题走：mermaid 的主题是渲染时定死的，不重渲染就一直是浅色
          const dark =
            typeof document !== "undefined" &&
            document.documentElement.classList.contains("dark");

          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            // mermaid 默认在解析失败时往页面里插一块红色错误图（甚至塞进 body），
            // 流式期间语法不完整是常态，必须关掉，改由我们自己 try/catch 静默处理
            suppressErrorRendering: true,
            theme: dark ? "dark" : "base",
            fontFamily: "inherit",
            themeVariables: {
              // 主色对齐项目品牌色（学院蓝），否则 mermaid 默认的蓝紫和整站墨蓝调子打架
              primaryColor: dark ? "#25344a" : "#eaf0f8",
              primaryTextColor: dark ? "#e3e8f0" : "#1f2d3d",
              primaryBorderColor: dark ? "#4f6d94" : "#bcd3f0",
              lineColor: dark ? "#7f93ad" : "#a9bcd6",
              fontSize: "13px",
            },
          });

          const rendered = await renderTolerant(mermaid, `mmd-${rawId}`, code);
          if (!alive) return;
          lastGoodRef.current = rendered;
          setSvg(rendered);
          setError(null);
        } catch (err) {
          if (!alive) return;
          // 流式期间语法不完整是常态：只要之前成功渲染过，就保持现状不报错
          if (lastGoodRef.current) return;
          setError(err instanceof Error ? err.message : "图解渲染失败");
        }
      })();
    }, 250);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [code, rawId]);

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
      <div className="mermaid-host overflow-x-auto rounded-xl border border-brand-100/70 bg-white/60 p-4 dark:border-white/10 dark:bg-white/5">
        {svg ? (
          <div dangerouslySetInnerHTML={{ __html: svg }} />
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
