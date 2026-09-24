/**
 * 租户与组织上下文（前端侧缓存）。
 *
 * 启动时拉一次 /org/context 缓存到模块变量 + localStorage：
 * - X-Tenant-Id 请求头的数据源（服务端只把它当「提示值」，权威值以
 *   数据库里用户的租户归属为准，前端传错不会造成越权）；
 * - 可见范围选择器的默认值与组织候选。
 */
import { getOrgContext, type OrgContextInfo, type OrgUnitInfo } from "@/lib/api";

export type OrgContext = OrgContextInfo;
export type OrgUnitItem = OrgUnitInfo;

const STORAGE_KEY = "enjiu_org_context_v1";

let cached: OrgContext | null = null;
let inflight: Promise<OrgContext | null> | null = null;

function readStorage(): OrgContext | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as OrgContext) : null;
  } catch {
    return null;
  }
}

/** 同步取缓存的租户 ID（请求头用）；没有缓存时返回 null（服务端走默认租户兜底） */
export function currentTenantId(): number | null {
  if (cached) return cached.tenant_id;
  const stored = readStorage();
  return stored ? stored.tenant_id : null;
}

/** 拉取并缓存钥匙包；失败返回 null（请求头缺省，服务端兜底，绝不阻塞页面） */
export function loadOrgContext(): Promise<OrgContext | null> {
  if (cached) return Promise.resolve(cached);
  if (inflight) return inflight;
  const pending = getOrgContext()
    .then((ctx: OrgContext): OrgContext | null => {
      cached = ctx;
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ctx));
      } catch {
        // 存储满/隐私模式：内存缓存仍然可用
      }
      return ctx;
    })
    .catch((): null => null);
  inflight = pending;
  return pending;
}

/** 供登录切换后清掉缓存 */
export function resetOrgContext(): void {
  cached = null;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // 忽略
    }
  }
}
