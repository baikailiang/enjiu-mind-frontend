const TOKEN_KEY = "enjiu_token";
const USER_KEY = "enjiu_user";

export interface AuthUser {
  id: number;
  username: string;
  is_active: boolean;
  is_superuser: boolean;
}

export function saveToken(token: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function clearAuth(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  // 登出同时清掉组织上下文缓存（org-context.ts 的 resetOrgContext）。
  // 缓存里存着 is_superuser / tenant_role，不清的话同一浏览器换账号登录，
  // 新账号会按上一个账号的身份渲染设置菜单（如看到「平台运营」）。
  // 用动态 import：auth ← api ← org-context 是环，静态引入有初始化顺序风险。
  window.localStorage.removeItem("enjiu_org_context_v1");
  void import("@/lib/org-context").then((m) => m.resetOrgContext());
}

export function saveUser(user: AuthUser): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function getUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}
