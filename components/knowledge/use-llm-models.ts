"use client";

/**
 * 深度思考模型列表的 React 绑定。
 *
 * 缓存与请求去重都在 lib/llm-model-cache 里；这里只负责把加载状态暴露给面板。
 * 模型列表不再跟「任务切换」effect 绑定，文档阶段变化不会打断/丢弃请求。
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  loadEnabledLlmModels,
  peekLlmModelCache,
} from "@/lib/llm-model-cache";
import type { AiModel } from "@/types/model";

export function useLlmModels() {
  // 有缓存就先渲染，避免先闪一下「暂无模型」再变成有模型
  const [models, setModels] = useState<AiModel[]>(
    () => peekLlmModelCache() ?? [],
  );
  const [loading, setLoading] = useState(() => peekLlmModelCache() == null);
  const [error, setError] = useState<string | null>(null);
  const aliveRef = useRef(true);

  const load = useCallback(async (force: boolean) => {
    // 已有缓存就先展示，后台刷新不打断操作，也不闪「加载中」
    const cached = peekLlmModelCache();
    if (cached != null && !force) {
      setModels(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const items = await loadEnabledLlmModels(force);
      if (aliveRef.current) setModels(items);
    } catch (err) {
      if (aliveRef.current) {
        setError(err instanceof Error ? err.message : "模型列表加载失败");
      }
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void load(false);
    return () => {
      aliveRef.current = false;
    };
  }, [load]);

  const reload = useCallback(() => {
    void load(true);
  }, [load]);

  return { models, loading, error, reload };
}
