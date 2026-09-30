/**
 * 用户管理界面预览入口。
 *
 * 组件挂载时会真的去打接口，所以这里**桩掉 window.fetch** 返回固定数据，
 * 然后在真实浏览器里水合 —— SSR 不会跑 useEffect，看不到有数据的状态。
 *
 * 数据刻意覆盖了所有显示分支：
 * - 超管 / 已停用
 * - 正常租户成员
 * - 有 tenant_id 但不在租户成员表（界面要提示「选人下拉里看不到他」）
 * - 完全未归属租户
 */
import { createRoot } from "react-dom/client";

import { UserManagement } from "@/components/settings/user-management";

const TENANTS = [
  { id: 1, name: "默认租户", is_default: true },
  { id: 2, name: "恩久科技", is_default: false },
  { id: 3, name: "河南职业技术学院", is_default: false },
];

const USERS = [
  {
    id: 1,
    username: "admin",
    is_active: true,
    is_superuser: true,
    tenant_id: 1,
    tenant_name: "默认租户",
    tenant_role: "owner",
    created_at: "2026-09-14T14:43:13",
    updated_at: "2026-09-14T14:43:13",
  },
  {
    id: 2,
    username: "zhangwei",
    is_active: true,
    is_superuser: false,
    tenant_id: 1,
    tenant_name: "默认租户",
    tenant_role: "member",
    created_at: "2026-09-20T09:12:00",
    updated_at: "2026-09-20T09:12:00",
  },
  {
    id: 3,
    username: "liyan",
    is_active: false,
    is_superuser: false,
    tenant_id: 1,
    tenant_name: "默认租户",
    tenant_role: "member",
    created_at: "2026-09-21T10:05:00",
    updated_at: "2026-09-25T16:40:00",
  },
  {
    id: 4,
    username: "wangqiang",
    is_active: true,
    is_superuser: false,
    tenant_id: 2,
    tenant_name: "恩久科技",
    tenant_role: null,
    created_at: "2026-09-22T11:30:00",
    updated_at: "2026-09-22T11:30:00",
  },
  {
    id: 5,
    username: "chenjing",
    is_active: true,
    is_superuser: false,
    tenant_id: null,
    tenant_name: null,
    tenant_role: null,
    created_at: "2026-09-23T08:00:00",
    updated_at: "2026-09-23T08:00:00",
  },
];

function jsonResponse(data: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.includes("/org/tenants")) return jsonResponse(TENANTS);
  if (url.includes("/users")) return jsonResponse(USERS);
  return realFetch(input, init);
}) as typeof window.fetch;

const host = document.getElementById("root");
if (!host) throw new Error("缺少 #root 挂载点");
createRoot(host).render(<UserManagement />);

// 表单默认是收起的。带 ?form 参数时自动点开，方便截图验收表单区排版。
if (window.location.search.includes("form")) {
  setTimeout(() => {
    const btn = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("新建用户"),
    );
    btn?.click();
  }, 300);
}
