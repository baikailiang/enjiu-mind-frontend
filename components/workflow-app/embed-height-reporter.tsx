"use client";

import { useEffect } from "react";

/** 嵌入模式下把内容高度告诉父页面，供浮窗脚本自适应。 */
export function EmbedHeightReporter() {
  useEffect(() => {
    if (typeof window === "undefined" || window.parent === window) return;
    const post = () => {
      const height = Math.ceil(
        Math.max(
          document.body?.scrollHeight || 0,
          document.documentElement?.scrollHeight || 0,
        ),
      );
      window.parent.postMessage({ type: "enjiu-embed-height", height }, "*");
    };
    post();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(post)
        : null;
    if (observer && document.body) observer.observe(document.body);
    window.addEventListener("resize", post);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", post);
    };
  }, []);
  return null;
}
