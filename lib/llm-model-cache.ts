/**
 * 深度思考模型列表（模型中心 llm 类型）的共享缓存。
 *
 * 单独放在 lib 而不是 React 组件里，有两个原因：
 * - 多个知识面板可以共用同一次请求，避免各自打接口；
 * - 登出时可以像 kb-cache / mediaTokenCache 一样把模块级缓存清掉，
 *   换账号后不会看到上一个账号可见的模型列表。
 */
import { listModels } from "@/lib/api";
import type { AiModel } from "@/types/model";

/** 缓存有效期：到期后下一次读取会后台刷新（先展示旧列表） */
const CACHE_TTL_MS = 60_000;

let cache: { models: AiModel[]; at: number } | null = null;
let inflight: Promise<AiModel[]> | null = null;
/** 登出时自增，让重置前发出的请求不再回写缓存 */
let generation = 0;

function cacheFresh(): boolean {
  return cache != null && Date.now() - cache.at < CACHE_TTL_MS;
}

/** 读取当前缓存（可能为空 / 可能已过期，过期由调用方决定是否刷新） */
export function peekLlmModelCache(): AiModel[] | null {
  return cache?.models ?? null;
}

/**
 * 拉取启用的深度思考模型。
 *
 * force=false 且缓存未过期时直接返回缓存；否则发起请求。并发调用共享同一个
 * in-flight Promise，多个面板同时打开不会重复请求。
 */
export function loadEnabledLlmModels(force = false): Promise<AiModel[]> {
  if (!force && cacheFresh()) return Promise.resolve(cache!.models);
  if (inflight) return inflight;

  const startedAt = generation;
  let request!: Promise<AiModel[]>;
  request = listModels("llm")
    .then((res) => {
      const models = res.items.filter((model) => model.enabled);
      // 登出后才返回的旧请求不能把上一个账号的列表写回缓存
      if (startedAt === generation) {
        cache = { models, at: Date.now() };
      }
      return models;
    })
    .finally(() => {
      if (inflight === request) inflight = null;
    });
  inflight = request;
  return request;
}

/** 详情页挂载时预热；失败静默，等真正用到时由 hook 展示错误 */
export function preloadLlmModels(): void {
  if (cacheFresh()) return;
  void loadEnabledLlmModels().catch(() => undefined);
}

/** 登出 / 换账号时清空，避免跨账号复用模型可见范围 */
export function resetLlmModelCache(): void {
  generation += 1;
  cache = null;
  inflight = null;
}
