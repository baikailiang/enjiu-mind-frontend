/**
 * 响应式审计入口。
 *
 * 目的：把每个页面塞进指定宽度的视口里渲染，然后**用脚本量**有没有横向溢出 ——
 * 靠肉眼看截图判断溢出不可靠（Chrome 在 Windows 上有 ~492px 最小窗口宽度，
 * 且「看着挤」和「真的溢出」是两回事）。
 *
 * 参数：
 *   ?page=dashboard|knowledge|models|workflows|rag-chat|agents|skills|settings
 *   ?section=appearance|users|orgs|roles|audit   （仅 page=settings 时用）
 *   ?drawer=1                                     （展开窄屏抽屉）
 *
 * 量完之后把结论写进 #verdict，外部用 chrome --dump-dom 读出来。
 */
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import DashboardPage from "@/app/(dashboard)/dashboard/page";
import KnowledgePage from "@/app/(dashboard)/knowledge/page";
import ModelsPage from "@/app/(dashboard)/models/page";
import WorkflowsPage from "@/app/(dashboard)/workflows/page";
import RagChatPage from "@/app/(dashboard)/rag-chat/page";
import AgentsPage from "@/app/(dashboard)/agents/page";
import SkillsPage from "@/app/(dashboard)/skills/page";
import SectionPage from "@/app/(dashboard)/settings/[section]/page";
import { AppShell } from "@/components/layout/app-shell";
import { MeshBackdrop } from "@/components/shared/mesh-backdrop";
import { __previewSetRoute } from "./next-navigation-stub";

// ── 桩：接口返回最小可用结构 ────────────────────────────────────────────────
// 只为了把页面骨架渲染出来量布局。**必须给对形状** —— 一律返回 [] 的话，
// 期待 `{items, total}` 的页面会直接崩，量出来的 PASS 是空的（踩过一次）。
function jsonResponse(data: unknown): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

const ORG_CONTEXT = {
  user_id: 1,
  tenant_id: 1,
  is_superuser: true,
  org_scopes: [1],
  visibility_choices: [{ value: "PUBLIC_TENANT", label: "全租户可见" }],
};

/** 顺序有意义：更具体的路径必须先匹配（/knowledge/stats 在 /knowledge 之前） */
const ROUTES: [string, unknown][] = [
  ["/org/context", ORG_CONTEXT],
  ["/org/tenants", [{ id: 1, name: "默认租户", is_default: true }]],
  // 审计与用户都要有数据，否则量到的是空态、测不出表格/卡片的真实布局
  ["/org/permission-audit", {
    total: 3,
    items: [
      { id: 3, actor_id: 1, actor_name: "admin", action: "create_user", target: "user:2", detail: { username: "zhangwei", tenant_id: 1 }, created_at: "2026-09-30T10:20:14" },
      { id: 2, actor_id: 1, actor_name: "admin", action: "update_user", target: "user:3", detail: { username: "liyan", fields: ["is_active"] }, created_at: "2026-09-30T09:58:02" },
      { id: 1, actor_id: 1, actor_name: "admin", action: "grant", target: "kb:7:user:3", detail: { role: "editor" }, created_at: "2026-09-29T15:02:41" },
    ],
  }],
  ["/org/permissions", [
    { code: "kb.read", resource: "kb", action: "read", description: "查看知识库及其内容" },
    { code: "kb.content.write", resource: "kb", action: "write", description: "上传文档、修改抓取配置、触发同步" },
  ]],
  ["/org/roles", [
    { id: 1, code: "owner", name: "所有者", description: "创建者", is_builtin: true, permissions: ["kb.read"], usage_count: 1 },
    { id: 2, code: "editor", name: "可编辑", description: "可上传文档", is_builtin: true, permissions: ["kb.read"], usage_count: 8 },
    { id: 7, code: "auditor", name: "审计员", description: "只读审计", is_builtin: false, permissions: ["kb.read"], usage_count: 2 },
  ]],
  ["/org/units/1/members", [{ user_id: 1, username: "admin" }]],
  ["/org/units/2/members", [{ user_id: 2, username: "zhangwei" }]],
  ["/org/units", [
    { id: 1, tenant_id: 1, unit_type: "college", name: "计算机学院", parent_id: null, member_count: 1 },
    { id: 2, tenant_id: 1, unit_type: "department", name: "软件工程系", parent_id: 1, member_count: 2 },
  ]],
  ["/workflows/tenant/members", [
    { id: 1, user_id: 1, username: "admin", role: "owner" },
    { id: 2, user_id: 2, username: "zhangwei", role: "member" },
  ]],
  ["/users/1/access", {
    orgs: [{ id: 1, name: "计算机学院", unit_type: "college" }],
    kb_grants: [{ kb_id: 7, name: "教学资料库", role: "editor" }],
    owned_kbs: [{ kb_id: 9, name: "我的草稿库" }],
    recent_audit: [{ id: 1, action: "create_user", detail: {}, created_at: "2026-09-21T10:05:00" }],
  }],
  ["/users", [
    { id: 1, username: "admin", is_active: true, is_superuser: true, tenant_id: 1, tenant_name: "默认租户", tenant_role: "owner", created_at: "2026-09-14T14:43:13", updated_at: "2026-09-14T14:43:13" },
    { id: 2, username: "zhangwei", is_active: true, is_superuser: false, tenant_id: 1, tenant_name: "默认租户", tenant_role: "member", created_at: "2026-09-20T09:12:00", updated_at: "2026-09-20T09:12:00" },
    { id: 3, username: "liyan", is_active: false, is_superuser: false, tenant_id: 1, tenant_name: "默认租户", tenant_role: null, created_at: "2026-09-21T10:05:00", updated_at: "2026-09-25T16:40:00" },
  ]],
  ["/knowledge/stats", { kb_total: 0, doc_total: 0, doc_today: 0, last_updated_at: null, doc_trend: [] }],
  ["/knowledge", { items: [], total: 0 }],
  ["/models/vendors", { model_types: [] }],
  ["/models", { items: [], total: 0 }],
  ["/workflows", { items: [], total: 0, page: 1, size: 20 }],
];

const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  for (const [key, data] of ROUTES) {
    if (url.includes(key)) return jsonResponse(data);
  }
  return jsonResponse([]);
}) as typeof window.fetch;

try {
  window.localStorage.setItem("enjiu_org_context_v1", JSON.stringify(ORG_CONTEXT));
  window.localStorage.setItem("enjiu_token", "preview-token");
} catch {
  // 隐私模式：忽略
}

// ── 兜底：某个页面渲染崩了，只标记它，别把整棵树带下去 ──────────────────────
class Boundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(error: Error) {
    return { err: error.message };
  }
  render() {
    if (this.state.err) {
      return (
        <div id="page-crash" className="glass-panel p-4 text-xs text-red-600 dark:text-red-300">
          该页面渲染失败（桩数据不足）：{this.state.err}
        </div>
      );
    }
    return this.props.children;
  }
}

const query = new URLSearchParams(window.location.search);
const page = query.get("page") ?? "dashboard";
const section = query.get("section") ?? "appearance";

const PATH_OF: Record<string, string> = {
  dashboard: "/dashboard",
  knowledge: "/knowledge",
  models: "/models",
  workflows: "/workflows",
  "rag-chat": "/rag-chat",
  agents: "/agents",
  skills: "/skills",
  settings: `/settings/${section}`,
};
__previewSetRoute(PATH_OF[page] ?? "/dashboard", page === "settings" ? { section } : {});

function Content() {
  if (page === "settings") return <SectionPage />;
  if (page === "knowledge") return <KnowledgePage />;
  if (page === "models") return <ModelsPage />;
  if (page === "workflows") return <WorkflowsPage />;
  if (page === "rag-chat") return <RagChatPage />;
  if (page === "agents") return <AgentsPage />;
  if (page === "skills") return <SkillsPage />;
  return <DashboardPage />;
}

const host = document.getElementById("root");
if (!host) throw new Error("缺少 #root 挂载点");

createRoot(host).render(
  <div className="relative flex h-[100dvh] overflow-hidden bg-[#f7f3ef] text-slate-800 dark:bg-[#16110e] dark:text-stone-200">
    <MeshBackdrop muted />
    <div className="relative z-10 h-full w-full">
      <Boundary>
        <AppShell>
          <Boundary>
            <Content />
          </Boundary>
        </AppShell>
      </Boundary>
    </div>
  </div>,
);

// 展开抽屉：点顶栏汉堡
if (query.get("drawer") === "1") {
  setTimeout(() => {
    document.querySelector<HTMLButtonElement>('[aria-label="打开菜单"]')?.click();
  }, 500);
}

/**
 * 量横向溢出。
 *
 * **判据是「内容区自己能不能横向滚动」**，而不是「有没有元素超出视口」。
 * 原因：外壳根节点带 `overflow-hidden`，任何超出都会被裁掉，所以
 * `documentElement.scrollWidth` 永远等于视口宽 —— 拿它做判据等于永远通过。
 * 而真正该管的是：`<main>` 里有没有东西宽到把它撑出横向滚动条。
 * 有意横向滚动的容器（标签页、工作流顶栏）自己会滚，不会把 main 撑宽，
 * 所以这条判据不会误报它们。
 */
function audit(): { verdict: string; detail: string } {
  const vw = document.documentElement.clientWidth;

  // 页面根本没渲染出来时，量出来的 PASS 是空的 —— 必须显式标出来，
  // 否则「12 个页面全过」这种结论是自欺欺人
  if (document.getElementById("page-crash")) {
    const msg = document.getElementById("page-crash")?.textContent ?? "";
    return { verdict: `CRASH vw=${vw}`, detail: msg.slice(0, 90) };
  }

  const main = document.querySelector("main");
  const overflow = main ? main.scrollWidth - main.clientWidth : 0;

  // 诊断用：找出把 main 撑宽的那些元素（排除装饰层与可滚动容器内部）
  const offenders: string[] = [];
  if (overflow > 1) {
    main?.querySelectorAll<HTMLElement>("*").forEach((el) => {
      if (el.closest('[aria-hidden="true"]')) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (rect.right - vw <= 1) return;
      // 只看用户真的要看/要点的东西，纯装饰 div 不算
      const hasOwnText = Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0,
      );
      const isControl =
        ["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "IMG"].includes(el.tagName) ||
        el.getAttribute("role") !== null;
      if (!hasOwnText && !isControl) return;
      offenders.push(`+${Math.round(rect.right - vw)}px ${el.tagName.toLowerCase()} ${String(el.className).slice(0, 48)}`);
    });
  }

  const verdict =
    overflow <= 1 ? `PASS vw=${vw}` : `FAIL vw=${vw} main=+${overflow}px n=${offenders.length}`;
  return { verdict, detail: offenders.slice(0, 4).join(" | ") };
}

function writeVerdict() {
  const { verdict, detail } = audit();
  const box = document.createElement("pre");
  box.id = "verdict";
  box.style.cssText =
    "position:fixed;left:0;bottom:0;z-index:9999;margin:0;padding:2px 6px;font:11px monospace;background:#000;color:#0f0;max-width:100%;overflow:hidden;white-space:nowrap";
  box.textContent = `${verdict} ${detail}`;
  document.body.appendChild(box);
}

// 等 effect 里的取数跑完再量
setTimeout(writeVerdict, 1800);
