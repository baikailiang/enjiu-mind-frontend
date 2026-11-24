"use client";

/**
 * 旧的 `/apps/<slug>` 地址：应用已经并入工作流，这里只做跳转。
 *
 * 走一次接口把 slug 换成 workflow_id（约 10ms，只在打开旧链接时发生），
 * 然后跳到 `/workflows/<id>/app`。这样 176 个应用的历史链接、收藏都不会失效。
 */
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { ApiError, getWorkflowAppLink } from "@/lib/api";

export default function LegacyAppRedirectPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params?.slug ?? "";
  const [error, setError] = useState("");

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    getWorkflowAppLink(slug)
      .then((res) => {
        if (!cancelled) router.replace(`/workflows/${res.workflow_id}/app`);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "应用不存在或无权访问");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, router]);

  return (
    <div className="flex h-[60vh] flex-col items-center justify-center gap-2 text-sm text-slate-400 dark:text-stone-500">
      {error ? (
        <>
          <p className="text-slate-600 dark:text-stone-300">{error}</p>
          <a href="/workflows" className="text-xs text-brand-600 hover:underline dark:text-brand-300">
            返回工作流列表
          </a>
        </>
      ) : (
        <span className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> 正在打开应用…
        </span>
      )}
    </div>
  );
}
