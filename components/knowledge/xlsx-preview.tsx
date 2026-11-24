"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface SheetPreview {
  name: string;
  html: string;
}

/** Excel 原文档预览：SheetJS 把每个工作表转成 HTML 表格。 */
export function XlsxPreview({ blob }: { blob: Blob }) {
  const [sheets, setSheets] = useState<SheetPreview[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    (async () => {
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await blob.arrayBuffer(), { type: "array" });
      const items = workbook.SheetNames.map((name) => ({
        name,
        html: XLSX.utils.sheet_to_html(workbook.Sheets[name], {
          editable: false,
        }),
      }));
      if (!alive) return;
      setSheets(items);
      setActive(0);
      setLoading(false);
    })().catch(() => {
      if (alive) {
        setError(true);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, [blob]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500 dark:text-stone-400">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        正在渲染表格…
      </div>
    );
  }
  if (error || sheets.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-slate-500 dark:text-stone-400">
        <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
        无法预览该表格，请下载原文件查看
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-black/20">
      <div className="flex shrink-0 flex-wrap gap-1 border-b border-brand-100/70 px-3 py-2 dark:border-white/10">
        {sheets.map((sheet, index) => (
          <button
            key={sheet.name}
            type="button"
            onClick={() => setActive(index)}
            className={cn(
              "rounded-md px-2 py-1 text-[11px] transition-colors",
              index === active
                ? "bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-brand-200"
                : "text-slate-500 hover:bg-slate-100 dark:text-stone-400 dark:hover:bg-white/10",
            )}
          >
            {sheet.name}
          </button>
        ))}
      </div>
      <div
        className="min-h-0 flex-1 overflow-auto p-4 [&_table]:border-collapse [&_table]:text-xs [&_td]:border [&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-slate-200 [&_th]:bg-slate-50 [&_th]:px-2 [&_th]:py-1 dark:[&_td]:border-white/10 dark:[&_th]:border-white/10 dark:[&_th]:bg-white/5"
        // SheetJS 生成的是受控的表格 HTML，不含脚本
        dangerouslySetInnerHTML={{ __html: sheets[active]?.html ?? "" }}
      />
    </div>
  );
}
