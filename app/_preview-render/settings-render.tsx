/**
 * 系统设置 + 侧边栏预览入口。
 *
 * 验收目标：进入 /settings 后**全局侧边栏整体换成设置菜单**
 * （返回主菜单 + 外观/用户/组织/角色/审计），内容区不再重复分区标题。
 *
 * 两条约束决定了这里要做的准备：
 * 1. 组件挂载时会真打接口 → 桩掉 window.fetch 返回固定数据；
 * 2. 组件用 next/navigation、next/link、next/image → esbuild 时用 --alias
 *    换成 app/_preview-render/next-*-stub.*，否则在普通浏览器里跑不起来。
 *
 * 参数：`?section=appearance|users|orgs|roles|audit` 决定停在哪个分区；
 *       `?mode=main` 回到主菜单（对照用）。
 */
import { createRoot } from "react-dom/client";

import SectionPage from "@/app/(dashboard)/settings/[section]/page";
import { MeshBackdrop } from "@/components/shared/mesh-backdrop";
import { Sidebar } from "@/components/layout/sidebar";
import { __previewSetRoute } from "./next-navigation-stub";

const ORG_CONTEXT = {
  user_id: 1,
  tenant_id: 1,
  is_superuser: true,
  org_scopes: [1],
  visibility_choices: [
    { value: "PUBLIC_TENANT", label: "全租户可见" },
    { value: "SCOPE", label: "组织内可见" },
    { value: "PRIVATE", label: "仅自己" },
  ],
};

const TENANTS = [
  { id: 1, name: "默认租户", is_default: true },
  { id: 2, name: "恩久科技", is_default: false },
];

const USERS = [
  { id: 1, username: "admin", is_active: true, is_superuser: true, tenant_id: 1, tenant_name: "默认租户", tenant_role: "owner", created_at: "2026-09-14T14:43:13", updated_at: "2026-09-14T14:43:13" },
  { id: 2, username: "zhangwei", is_active: true, is_superuser: false, tenant_id: 1, tenant_name: "默认租户", tenant_role: "member", created_at: "2026-09-20T09:12:00", updated_at: "2026-09-20T09:12:00" },
  { id: 3, username: "liyan", is_active: false, is_superuser: false, tenant_id: 1, tenant_name: "默认租户", tenant_role: "member", created_at: "2026-09-21T10:05:00", updated_at: "2026-09-25T16:40:00" },
];

const UNITS = [
  { id: 1, tenant_id: 1, unit_type: "college", name: "计算机学院", parent_id: null, member_count: 1 },
  { id: 2, tenant_id: 1, unit_type: "department", name: "软件工程系", parent_id: 1, member_count: 2 },
  { id: 3, tenant_id: 1, unit_type: "class", name: "2301 班", parent_id: 2, member_count: 0 },
];

/** 组织成员：按 unit_id 分开给，才能同时看到「直接成员」和「继承自上级」 */
const UNIT_MEMBERS: Record<string, unknown> = {
  "/org/units/1/members": [{ user_id: 1, username: "admin" }],
  "/org/units/2/members": [
    { user_id: 2, username: "zhangwei" },
    { user_id: 3, username: "liyan" },
  ],
  "/org/units/3/members": [],
};

const TENANT_MEMBERS = [
  { id: 1, user_id: 1, username: "admin", role: "owner" },
  { id: 2, user_id: 2, username: "zhangwei", role: "member" },
  { id: 3, user_id: 3, username: "liyan", role: "member" },
];

const ROLES = [
  { id: 1, code: "owner", name: "所有者", description: "创建者，拥有该知识库的全部权限", is_builtin: true, permissions: ["kb.read", "kb.content.write", "kb.manage"], usage_count: 1 },
  { id: 2, code: "editor", name: "可编辑", description: "可上传文档与改配置，但不能删库或管理成员", is_builtin: true, permissions: ["kb.read", "kb.content.write"], usage_count: 8 },
  { id: 3, code: "viewer", name: "只读", description: "只能查看", is_builtin: true, permissions: ["kb.read"], usage_count: 23 },
  { id: 7, code: "auditor", name: "审计员", description: "只能查看变更记录，不能修改任何配置", is_builtin: false, permissions: ["kb.read"], usage_count: 2 },
];

const PERMISSIONS = [
  { code: "kb.read", resource: "kb", action: "read", description: "查看知识库及其内容" },
  { code: "kb.content.write", resource: "kb", action: "write", description: "上传文档、修改抓取配置、触发同步" },
  { code: "kb.manage", resource: "kb", action: "manage", description: "改名、删除知识库、管理成员" },
  { code: "model.read", resource: "model", action: "read", description: "查看模型列表" },
];

const AUDIT = {
  total: 5,
  items: [
    { id: 5, actor_id: 1, actor_name: "admin", action: "create_user", target: "user:2", detail: { username: "zhangwei", tenant_id: 1 }, created_at: "2026-09-30T10:20:14" },
    { id: 4, actor_id: 1, actor_name: "admin", action: "update_user", target: "user:3", detail: { username: "liyan", fields: ["is_active"] }, created_at: "2026-09-30T09:58:02" },
    { id: 3, actor_id: 1, actor_name: "admin", action: "grant", target: "kb:7:user:3", detail: { role: "editor" }, created_at: "2026-09-29T15:02:41" },
    { id: 2, actor_id: 1, actor_name: "admin", action: "create_role", target: "role:7", detail: { code: "auditor", permissions: ["kb.read"] }, created_at: "2026-09-29T14:31:07" },
    { id: 1, actor_id: 1, actor_name: "admin", action: "update_role", target: "role:7", detail: { code: "auditor", permissions: ["kb.read", "model.read"] }, created_at: "2026-09-28T11:05:00" },
  ],
};

/** 用户详情抽屉的数据 */
const USER_ACCESS = {
  orgs: [
    { id: 1, name: "计算机学院", unit_type: "college" },
    { id: 2, name: "软件工程系", unit_type: "department" },
  ],
  kb_grants: [{ kb_id: 7, name: "教学资料库", role: "editor" }],
  owned_kbs: [{ kb_id: 9, name: "我的草稿库" }],
  recent_audit: [
    { id: 4, action: "update_user", detail: { fields: ["is_active"] }, created_at: "2026-09-30T09:58:02" },
    { id: 5, action: "create_user", detail: {}, created_at: "2026-09-21T10:05:00" },
  ],
};

function jsonResponse(data: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

/** 顺序有意义：更具体的路径先匹配 */
const ROUTES: [string, unknown][] = [
  ["/org/context", ORG_CONTEXT],
  ["/org/tenants", TENANTS],
  ["/org/permission-audit", AUDIT],
  ["/org/permissions", PERMISSIONS],
  ["/org/roles", ROLES],
  // 组织成员要排在 /org/units 之前，否则会被它先吃掉
  ...(Object.entries(UNIT_MEMBERS) as [string, unknown][]),
  ["/org/units", UNITS],
  ["/workflows/tenant/members", TENANT_MEMBERS],
  ["/users/1/access", USER_ACCESS],
  ["/users", USERS],
];

const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  for (const [key, data] of ROUTES) {
    if (url.includes(key)) return jsonResponse(data);
  }
  return realFetch(input, init);
}) as typeof window.fetch;

// 预置钥匙包缓存：模拟「老用户」首屏，否则侧边栏会先只显示「外观」再补齐
try {
  window.localStorage.setItem("enjiu_org_context_v1", JSON.stringify(ORG_CONTEXT));
} catch {
  // 隐私模式：忽略，最多是首帧少几项
}

const query = new URLSearchParams(window.location.search);
const mode = query.get("mode");
const section = query.get("section") ?? "appearance";

// 主菜单模式：把当前路径设成非 /settings 的页，侧边栏就会走主菜单分支
if (mode === "main") {
  __previewSetRoute("/knowledge", {});
} else {
  __previewSetRoute(`/settings/${section}`, { section });
}

// ?role=user 模拟非超管：只应看到「外观」，其余菜单项不渲染
if (query.get("role") === "user") {
  const asUser = { ...ORG_CONTEXT, is_superuser: false, org_scopes: [] };
  try {
    window.localStorage.setItem("enjiu_org_context_v1", JSON.stringify(asUser));
  } catch {
    // 忽略
  }
  ROUTES[0][1] = asUser;
}

const host = document.getElementById("root");
if (!host) throw new Error("缺少 #root 挂载点");

createRoot(host).render(
  <div className="relative flex h-screen overflow-hidden bg-[#f7f3ef] text-slate-800 dark:bg-[#16110e] dark:text-stone-200">
    <MeshBackdrop muted />
    <div className="relative z-10 flex h-full w-full">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-hidden">
        <main className="flex-1 overflow-y-auto p-6">
          {mode === "main" ? (
            <div className="glass-panel-dashed flex h-64 items-center justify-center text-sm text-slate-400 dark:text-stone-500">
              （主菜单模式下这里是被选中的页面内容）
            </div>
          ) : (
            <SectionPage />
          )}
        </main>
      </div>
    </div>
  </div>,
);

// ?collapsed=1 点一下折叠按钮，验收收起态的图标对齐
if (query.get("collapsed") === "1") {
  setTimeout(() => {
    const btn = document.querySelector<HTMLButtonElement>('[aria-label="收起菜单"]');
    btn?.click();
  }, 400);
}

// ?userdetail=1 点开第一个用户的详情抽屉
if (query.get("userdetail") === "1") {
  setTimeout(() => {
    const first = document.querySelector<HTMLButtonElement>("table tbody tr button");
    first?.click();
  }, 900);
}

