"use client";

import { useEffect, useId, useState } from "react";
import { AlertCircle, Code2, Copy, Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Mermaid 渲染器。
 *
 * mermaid 体积不小（打包后 1MB 级），所以用动态 import 懒加载——只有真的
 * 打开图解/导图那两个页签才会下载它，不影响其它页面的首屏。
 *
 * 渲染失败不能只给个报错：模型偶尔会写出语法不合法的图，这时候把**源码**
 * 展示出来，用户至少能复制走自己去别处改，而不是对着一句「渲染失败」发呆。
 */
export function MermaidView({ code, className }: { code: string; className?: string }) {
  const rawId = useId().replace(/:/g, "");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    setSvg("");
    setError(null);

    // 跟着页面主题走：mermaid 的主题是渲染时定死的，不重渲染就一直是浅色
    const dark =
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark");

    import("mermaid")
      .then(async (mod) => {
        const mermaid = mod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: dark ? "dark" : "base",
          fontFamily: "inherit",
          themeVariables: {
            // 主色对齐项目品牌色（brand-500），否则默认的蓝紫和整站暖陶土调子打架
            primaryColor: dark ? "#3a2a22" : "#fae9e0",
            primaryTextColor: dark ? "#e8e1dc" : "#4a2f24",
            primaryBorderColor: dark ? "#8a5a45" : "#eab29b",
            lineColor: dark ? "#9a8578" : "#c9a795",
            fontSize: "13px",
          },
        });
        const { svg: rendered } = await mermaid.render(`mmd-${rawId}`, code);
        if (alive) setSvg(rendered);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "图解渲染失败");
      });

    return () => {
      alive = false;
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
      {/* dangerouslySetInnerHTML 与 children 只能二选一。
          原来是「容器上挂 dangerouslySetInnerHTML + 里面 {!svg && <p/>}」，
          svg 到位后 children 是 `false`（不是 null），React 的校验
          （props.children == null）不认，直接抛
          「Can only set one of children or props.dangerouslySetInnerHTML」。
          改成分支：要么渲染 SVG，要么渲染占位，不同时给。 */}
      {error ? (
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10">
          <p className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
            这张图没能渲染出来，源码在下面，可以复制出去自行调整
          </p>
        </div>
      ) : (
        <div className="mermaid-host overflow-x-auto rounded-xl border border-brand-100/70 bg-white/60 p-4 dark:border-white/10 dark:bg-white/5">
          {svg ? (
            <div dangerouslySetInnerHTML={{ __html: svg }} />
          ) : (
            <p className="py-6 text-center text-sm text-slate-400 dark:text-stone-500">
              正在渲染图解…
            </p>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-stone-500">
          <Code2 className="h-3 w-3" aria-hidden />
          Mermaid 源码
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
      <pre className="max-h-40 overflow-auto rounded-xl border border-brand-100/70 bg-white/50 p-3 font-mono text-[11px] leading-relaxed text-slate-500 dark:border-white/10 dark:bg-black/20 dark:text-stone-400">
        {code}
      </pre>
    </div>
  );
}
