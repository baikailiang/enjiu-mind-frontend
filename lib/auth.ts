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
  // **同一类问题，另有两处此前漏了清理**（都是"模块级缓存 + 存着身份相关数据"）：
  // - kb-cache：缓存对象里带 `can_manage / can_write`，是后端按当前用户算出来的 ——
  //   不清的话换账号后进知识库详情会**直接用上一个账号的权限渲染**入口
  //   （「成员管理 / 重建索引 / 导入知识」该隐藏却显示出来）。它自己还有"读取时比对
  //   用户 id"的第二道防线，这里清是为了立刻释放并少留脏数据；
  // - api 的 mediaTokenCache：媒体 token **带着用户身份**，缓存 20 分钟且没有第二道防线
  //   —— 不清就是"换账号后继续用别人的令牌读文件"，所以这一处尤其必须清。
  void import("@/lib/kb-cache").then((m) => m.resetKbCache());
  void import("@/lib/api").then((m) => m.resetMediaTokenCache());
  // 模型列表按租户可见范围返回，缓存里是上一个账号能看到的模型；
  // 不清的话同一浏览器换账号后会先展示别人的模型列表
  void import("@/lib/llm-model-cache").then((m) => m.resetLlmModelCache());
  // RAG 会话的「最后打开」键与旧版消息缓存都带用户内容/身份线索，
  // 换账号前必须清掉，否则同一浏览器会恢复上一个账号的会话入口
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith("enjiu_rag_")) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // 忽略存储异常
  }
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
