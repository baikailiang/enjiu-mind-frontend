/**
 * 知识库成员管理弹窗预览入口。
 *
 * 用途：验证「移除成员」的确认弹窗已从原生 `window.confirm` 换成项目统一的
 * ConfirmDialog（`components/settings/confirm-dialog.tsx`）。
 *
 * 组件挂载时会真去打接口，所以桩掉 `window.fetch` 返回固定数据，在真实浏览器
 * 里水合 —— SSR 不跑 useEffect，看不到有数据的状态。
 *
 * 带 `confirm` 标记（`#confirm=1`）时等成员列表落地后自动点一次垃圾桶，把
 * **确认弹窗展开**后截图 —— 这样才能看到「成员管理弹窗 + 确认弹窗」叠加的真实效果。
 *
 * 打包（esbuild）时注意，这两条都是踩过的坑：
 * 1. `--define:process.env.NEXT_PUBLIC_API_PREFIX` 的值若直接写 `"/api/v1"`，
 *    **Git Bash 会把它当成 Unix 路径转换成 Windows 路径**（变成
 *    `.../PortableGit/api/v1`），接口 URL 就被污染了。实测 MSYS_NO_PATHCONV
 *    与 MSYS2_ARG_CONV_EXCL 都拦不住，改用 `"\u002fapi\u002fv1"` 转义绕开。
 * 2. 预览页走 `file://`：那里 `location.origin` 是字符串 `"null"`、`location.search`
 *    也拿不到 query —— 所以自动点击的开关用 hash、URL 匹配用字符串前缀，
 *    两者都不碰 `new URL` 解析。
 */
import { createRoot } from "react-dom/client";

import {
  addableCandidates,
  KbMemberDialog,
} from "@/components/knowledge/kb-member-dialog";

/** 与截图里的场景一致：一个成员、只读角色 */
const MEMBERS = [{ user_id: 3, username: "zhangwei", role: "editor" }];

const TENANT_MEMBERS = [
  { id: 1, user_id: 2, username: "admin", role: "member" },
  { id: 2, user_id: 3, username: "zhangwei", role: "member" },
  { id: 3, user_id: 9, username: "wangwu", role: "member" },
];

const ROLES = [
  {
    id: 1, code: "owner", name: "所有者",
    description: "拥有该知识库的全部权限", is_builtin: true, permissions: [],
  },
  {
    id: 2, code: "editor", name: "可编辑",
    description: "可上传文档、修改抓取配置、触发同步", is_builtin: true, permissions: [],
  },
  {
    id: 3, code: "viewer", name: "只读",
    description: "只能查看，不能改动内容", is_builtin: true, permissions: [],
  },
];

const realFetch = window.fetch.bind(window);

const stubFetch: typeof window.fetch = async (input, init) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  // 用字符串匹配，不走 `new URL` 解析 —— 预览页是 file:// 打开的：任何依赖
  // location.origin 的解析都会拿到字符串 "null"；而且 API_BASE_URL 一旦为空，
  // `new URL("/api/v1/...")` 会直接抛 Invalid URL。字符串匹配对这些都免疫。
  const path = String(url).split("?")[0];

  let data: unknown;
  if (path.endsWith("/knowledge/7/members")) {
    data = MEMBERS;
  } else if (path.endsWith("/org/tenant-members")) {
    data = TENANT_MEMBERS;
  } else if (path.endsWith("/org/roles")) {
    data = ROLES;
  } else {
    return realFetch(input as RequestInfo, init);
  }

  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

window.fetch = stubFetch;

createRoot(document.getElementById("root")!).render(
  <KbMemberDialog
    kbId={7}
    kbName="客服知识库"
    ownerId={2}
    open
    onOpenChange={() => undefined}
    canManage
  />,
);

// 带 confirm 标记时轮询等垃圾桶出现（列表是异步拉的），再点开确认弹窗。
// 用 hash 而不是 query：预览页走 file://，Windows 会把 `?confirm=1` 当成文件名
// 的一部分，location.search 拿不到值。
if ((location.search + location.hash).includes("confirm")) {
  const timer = window.setInterval(() => {
    const btn = document.querySelector<HTMLButtonElement>(
      'button[aria-label^="移除 "]',
    );
    if (btn) {
      window.clearInterval(timer);
      btn.click();
    }
  }, 200);
}

// `#candidates`：在页面左上角贴一块面板，把「租户成员 -> 可选候选」的推导摊开。
// 下拉本身是 Radix Select，程序化展开要驱动一整套 pointerdown 序列、在 headless 下
// 不可靠；而这里要证明的只是**候选过滤**这一件事 —— 调同一个纯函数展示结果更直白。
if ((location.search + location.hash).includes("candidates")) {
  const OWNER = 2;
  const picked = addableCandidates(TENANT_MEMBERS, MEMBERS, OWNER);
  const fmt = (rows: { user_id: number; username: string }[]) =>
    rows.map((c) => `${c.username}(${c.user_id})`).join(" / ") || "（无）";
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:fixed;left:12px;top:12px;z-index:2147483647;background:#fff;color:#0f172a;" +
    "border:1px solid #cbd5e1;border-radius:10px;padding:10px 14px;max-width:560px;" +
    "font:12px/1.7 ui-monospace,SFMono-Regular,Menlo,monospace;" +
    "box-shadow:0 6px 20px rgba(15,23,42,.18)";
  panel.innerHTML = [
    `<b>知识库创建者 ownerId = ${OWNER}</b>`,
    `租户成员：${fmt(TENANT_MEMBERS)}`,
    `已是成员：${fmt(MEMBERS)}`,
    `<b>→ 可选候选：${fmt(picked)}</b>`,
  ].join("<br>");
  document.body.appendChild(panel);
}
