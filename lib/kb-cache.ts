import { getKnowledgeBase } from "@/lib/api";
import { getUser } from "@/lib/auth";
import type { KnowledgeBase } from "@/types/knowledge";

/**
 * 知识库对象的前端缓存（列表 → 详情的首屏加速）。
 *
 * ⚠️ **必须按用户隔离**。缓存里的 `can_manage / can_write` 是后端**按当前用户**算出来的
 * （同一个库，甲看得到管理入口、乙看不到），而缓存活在 JS 内存里、SPA 换账号时不会消失。
 * 原先只按 kb id 存，于是同一浏览器换账号后：
 *
 *   1. 甲登录时打开过某库 → 缓存写下 `can_manage: true`；
 *   2. 甲点「退出登录」→ `router.push` 是**客户端跳转**，模块状态还在（见 lib/auth.ts）；
 *   3. 乙登录后进同一个库的详情页 → 命中缓存 → **连请求都不发**，直接按甲的权限渲染
 *      → 「成员管理 / 重建索引 / 导入知识」这些按角色本该隐藏的模块又冒出来了
 *      （点下去才被后端 403 拦下，属于"显示了不属于自己的入口"）。
 *
 * 所以这里存 `{ userId, kb }`，**读取时比对身份**：不是当前用户就当未命中，由调用方重新请求。
 * 这样即便哪条登出路径漏了清理，也**不会串账号**。`clearAuth` 里仍会调 `resetKbCache()`
 * 兜一层，两道防线。
 */
interface CacheEntry {
  /** 写入这条缓存时登录的是谁；null = 当时没有登录用户 */
  userId: number | null;
  kb: KnowledgeBase;
}

const cache = new Map<number, CacheEntry>();

/** 当前登录用户 id（未登录为 null）。读 localStorage，不依赖 React 状态 */
function currentUserId(): number | null {
  return getUser()?.id ?? null;
}

export function getCachedKnowledgeBase(id: number): KnowledgeBase | undefined {
  const hit = cache.get(id);
  // 身份不符 = 未命中：换账号后绝不复用上一个账号看到的权限字段
  if (!hit || hit.userId !== currentUserId()) return undefined;
  return hit.kb;
}

export function setCachedKnowledgeBase(id: number, kb: KnowledgeBase): void {
  cache.set(id, { userId: currentUserId(), kb });
}

/** 编辑/删除后必须清掉，否则详情页会命中改动前的旧数据 */
export function invalidateKnowledgeBase(id: number): void {
  cache.delete(id);
}

/** 登出时清空（`clearAuth` 会调）。见文件头说明：这是第二道防线 */
export function resetKbCache(): void {
  cache.clear();
}

export function prefetchKnowledgeBase(id: number): void {
  // 用 getCachedKnowledgeBase 而不是 cache.has：换账号后旧条目应当**重新拉取** ——
  // 否则预取会以为"已经有了"而跳过，详情页又只能拿到本该失效的那份数据
  if (getCachedKnowledgeBase(id)) return;
  // 记下**发请求时**的身份：响应回来时若已经换了人，这份数据属于上一个账号，直接丢弃
  // （否则会以新账号的名义把旧账号的权限快照写进缓存）
  const userId = currentUserId();
  getKnowledgeBase(id)
    .then((kb) => {
      if (currentUserId() !== userId) return;
      cache.set(id, { userId, kb });
    })
    .catch(() => {
      // 静默失败，详情页会再次请求
    });
}
