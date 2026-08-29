import { getKnowledgeBase } from "@/lib/api";
import type { KnowledgeBase } from "@/types/knowledge";

const cache = new Map<number, KnowledgeBase>();

export function getCachedKnowledgeBase(id: number): KnowledgeBase | undefined {
  return cache.get(id);
}

export function setCachedKnowledgeBase(id: number, kb: KnowledgeBase): void {
  cache.set(id, kb);
}

/** 编辑/删除后必须清掉，否则详情页会命中改动前的旧数据 */
export function invalidateKnowledgeBase(id: number): void {
  cache.delete(id);
}

export function prefetchKnowledgeBase(id: number): void {
  if (cache.has(id)) return;
  getKnowledgeBase(id)
    .then((kb) => cache.set(id, kb))
    .catch(() => {
      // 静默失败，详情页会再次请求
    });
}
