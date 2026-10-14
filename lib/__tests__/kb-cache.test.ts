/**
 * 知识库缓存必须**按用户隔离**（`lib/kb-cache.ts`）。
 *
 * 起因（线上现象）：kfadmin（组织管理员）建了「可见范围=全组织」的库，bkl（同组织普通成员、
 * 不是库成员）点进知识库内部，**仍然看到「成员管理 / 重建索引 / 导入知识」**。
 * 后端判定是严格的（非成员 → `can_manage_kb` 为假），前端门禁也写了 —— 但详情页渲染用的
 * `kb` 对象来自**上一个账号留下的缓存**：
 *
 *   1. kfadmin 打开过该库 → 缓存里写下 `can_manage: true`；
 *   2. kfadmin 点「退出登录」→ `router.push` 是客户端跳转，模块状态还在；
 *   3. bkl 进同一个库的详情页 → 命中缓存 → 连请求都不发，直接按 kfadmin 的权限渲染。
 *
 * 所以本文件钉住：**换用户后旧条目一律当作未命中**（并且登出会主动清掉）。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  getKnowledgeBase: vi.fn(),
  // clearAuth 会动态 import "@/lib/api" 并调它；给个 spy 以便断言"登出确实清了媒体 token"
  resetMediaTokenCache: vi.fn(),
  getOrgContext: vi.fn(),
}));

vi.mock("@/lib/api", () => apiMock);

import { clearAuth } from "@/lib/auth";
import {
  getCachedKnowledgeBase,
  prefetchKnowledgeBase,
  resetKbCache,
  setCachedKnowledgeBase,
} from "@/lib/kb-cache";
import type { KnowledgeBase } from "@/types/knowledge";

const USER_A = 10001; // kfadmin
const USER_B = 10002; // bkl
const KB_ID = 8;

/** 造一个"甲看到的"知识库对象：带管理权限 */
function kb(overrides: Partial<KnowledgeBase> = {}): KnowledgeBase {
  return {
    id: KB_ID,
    name: "学术知识库",
    description: "d",
    scene: "通用",
    icon: null,
    embedding_model_id: 1,
    doc_count: 1,
    is_deleted: false,
    deleted_at: null,
    created_at: "2026-10-14T00:00:00",
    updated_at: "2026-10-14T00:00:00",
    // 这两个是**按当前用户**算出来的，正是不能串账号的原因
    can_manage: true,
    can_write: true,
    ...overrides,
  } as KnowledgeBase;
}

function loginAs(userId: number): void {
  window.localStorage.setItem("enjiu_user", JSON.stringify({
    id: userId, username: `u${userId}`, is_active: true, is_superuser: false,
  }));
}

function logoutLocally(): void {
  window.localStorage.removeItem("enjiu_token");
  window.localStorage.removeItem("enjiu_user");
}

/** 让 clearAuth 里那些 `void import(...).then(...)` 落地 */
async function flushDynamicImports(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  window.localStorage.clear();
  resetKbCache();
  apiMock.getKnowledgeBase.mockReset();
  apiMock.resetMediaTokenCache.mockClear();
});

describe("kb-cache：按用户隔离", () => {
  it("同一用户写入后能命中", () => {
    loginAs(USER_A);
    setCachedKnowledgeBase(KB_ID, kb());
    expect(getCachedKnowledgeBase(KB_ID)?.id).toBe(KB_ID);
  });

  it("**换用户后同一 kb 不命中**（本次修复的核心）", () => {
    loginAs(USER_A);
    setCachedKnowledgeBase(KB_ID, kb({ can_manage: true, can_write: true }));

    // 换账号（SPA 内切换，模块状态还在）
    loginAs(USER_B);
    expect(getCachedKnowledgeBase(KB_ID)).toBeUndefined();
  });

  it("登出（无登录用户）也不命中：不能把上一个账号的权限快照当成'无主'数据", () => {
    loginAs(USER_A);
    setCachedKnowledgeBase(KB_ID, kb());
    logoutLocally();
    expect(getCachedKnowledgeBase(KB_ID)).toBeUndefined();
  });

  it("resetKbCache 清空缓存", () => {
    loginAs(USER_A);
    setCachedKnowledgeBase(KB_ID, kb());
    resetKbCache();
    expect(getCachedKnowledgeBase(KB_ID)).toBeUndefined();
  });
});

describe("prefetchKnowledgeBase：换用户后要重新拉，不能因旧条目跳过", () => {
  it("旧条目的用户与当前不符时，预取会真的发请求", async () => {
    loginAs(USER_A);
    setCachedKnowledgeBase(KB_ID, kb());

    loginAs(USER_B);
    apiMock.getKnowledgeBase.mockResolvedValue(
      kb({ can_manage: false, can_write: false }),
    );
    prefetchKnowledgeBase(KB_ID);
    await flushDynamicImports();

    // 修复前这里 `if (cache.has(id)) return` 会让请求永远不发 → 后面拿到的是甲的权限
    expect(apiMock.getKnowledgeBase).toHaveBeenCalledWith(KB_ID);
    expect(getCachedKnowledgeBase(KB_ID)?.can_manage).toBe(false);
  });

  it("条目就是当前用户的：不重复请求", () => {
    loginAs(USER_A);
    setCachedKnowledgeBase(KB_ID, kb());
    prefetchKnowledgeBase(KB_ID);
    expect(apiMock.getKnowledgeBase).not.toHaveBeenCalled();
  });

  it("请求发出后换了账号：响应回来时丢弃，不写进缓存", async () => {
    loginAs(USER_A);
    apiMock.getKnowledgeBase.mockResolvedValue(kb());
    prefetchKnowledgeBase(KB_ID);

    loginAs(USER_B); // 请求在途时换人
    await flushDynamicImports();

    expect(getCachedKnowledgeBase(KB_ID)).toBeUndefined();
  });
});

describe("clearAuth：登出时清理身份相关的客户端缓存", () => {
  it("清掉 kb-cache（同一个用户重新登录也读不到旧条目）", async () => {
    loginAs(USER_A);
    setCachedKnowledgeBase(KB_ID, kb());

    clearAuth();
    await flushDynamicImports();

    // 关键：重新登回**同一个用户**也读不到 —— 说明是"被清掉了"，
    // 而不是仅仅被"身份不符"挡下（那样换回原账号还会命中）
    loginAs(USER_A);
    expect(getCachedKnowledgeBase(KB_ID)).toBeUndefined();
  });

  it("清掉媒体 token 缓存（那一处没有第二道防线，必须靠这里清）", async () => {
    loginAs(USER_A);
    clearAuth();
    await flushDynamicImports();
    expect(apiMock.resetMediaTokenCache).toHaveBeenCalled();
  });
});
