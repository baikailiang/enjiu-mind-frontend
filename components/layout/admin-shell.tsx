"use client";

import { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";

import { AdminSidebar } from "@/components/layout/admin-sidebar";
import {
  AdminBreadcrumbProvider,
  useAdminBreadcrumb,
} from "@/components/layout/admin-breadcrumb";
import { getCurrentUser } from "@/lib/api";
import type { AuthUser } from "@/lib/auth";
import { ADMIN_NAV, findAdminNavItem } from "@/lib/admin-nav";
import { cachedOrgContext, loadOrgContext, type OrgContext } from "@/lib/org-context";

/**
 * 学校管理端外壳：深色侧栏 + 65px 顶栏 + 内容区。
 *
 * 对照原型 `.main` / `.adm-top` / `.adm-page`：
 * - 顶栏白底、65px、底部 1px 分割线，左侧面包屑、右侧账号；
 * - 内容区纸绿底 `#F3F6F4`，左右 30px、上下 26px（窄屏收小）；
 * - 组织机构 / 成员管理 / 审计这类页面自身没有页头，由外壳补 28px 标题；
 *   模型 / 专家 / 技能 / 资料库沿用页面自己的页头，不再重复。
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <AdminBreadcrumbProvider>
      <AdminShellInner>{children}</AdminShellInner>
    </AdminBreadcrumbProvider>
  );
}

function AdminShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [orgCtx, setOrgCtx] = useState<OrgContext | null>(() => cachedOrgContext());

  // 路由切换后收起移动端抽屉
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    let alive = true;
    void getCurrentUser()
      .then((current) => {
        if (alive) setUser(current);
      })
      .catch(() => {
        // 顶栏账号只是装饰，取不到不影响管理端使用
      });
    void loadOrgContext().then((ctx) => {
      if (alive && ctx) setOrgCtx(ctx);
    });
    return () => {
      alive = false;
    };
  }, []);

  const active = findAdminNavItem(pathname) ?? ADMIN_NAV[0];
  const reported = useAdminBreadcrumb();
  const orgName = orgCtx?.tenant_name || "教育 OS";
  // 页内视图还没上报（或无权查看）时，先落在当前导航项名称
  const breadcrumb =
    reported && reported.length > 0 ? reported : [active?.label ?? "管理"];
  const roleLabel =
    orgCtx?.tenant_role === "owner" ? "学校所有者" : "学校管理员";
  const initial = user?.username?.trim().charAt(0).toUpperCase() || "管";

  return (
    <div
      className="font-admin flex h-[100dvh] overflow-hidden bg-[#F3F6F4] text-[#172A24] dark:bg-[#0b1210] dark:text-stone-100"
      style={{ WebkitFontSmoothing: "auto" }}
    >
      {/* 窄屏抽屉遮罩：和现有 AppShell 一样，桌面端不出现 */}
      {drawerOpen ? (
        <button
          type="button"
          aria-label="关闭管理端菜单"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-[#152238]/35 backdrop-blur-sm lg:hidden dark:bg-black/60"
        />
      ) : null}

      <AdminSidebar mobileOpen={drawerOpen} onClose={() => setDrawerOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* 顶栏：原型 65px 白底；窄屏补一个打开侧栏的按钮 */}
        <header className="flex h-[65px] shrink-0 items-center justify-between gap-3 border-b border-[#EAEFEC] bg-white px-4 dark:border-white/10 dark:bg-[#111a16] lg:px-[30px]">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="打开管理端菜单"
              aria-expanded={drawerOpen}
              className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#556861] transition-colors hover:bg-[#F5F8F6] hover:text-[#172A24] lg:hidden dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-stone-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="truncate text-[13px] text-[#556861] dark:text-stone-400">
              <span>{orgName}</span>
              {breadcrumb.map((item, index) => (
                <span key={`${item}-${index}`}>
                  <span className="mx-1.5 text-[#9AA8A2] dark:text-stone-600">›</span>
                  {index === breadcrumb.length - 1 ? (
                    <b className="font-semibold text-[#172A24] dark:text-stone-100">{item}</b>
                  ) : (
                    <span>{item}</span>
                  )}
                </span>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#DDEBE5] text-[13px] font-semibold text-[#17654E] dark:bg-emerald-500/15 dark:text-emerald-300">
              {initial}
            </span>
            <span className="hidden flex-col gap-0.5 sm:flex">
              <b className="text-[13px] font-semibold leading-4 tracking-[0.01em] text-[#172A24] dark:text-stone-100">
                {user?.username ?? "管理账号"}
              </b>
              <small className="text-[11px] font-medium leading-[14px] text-[#556861] dark:text-stone-400">{roleLabel}</small>
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto bg-[#F3F6F4] dark:bg-[#0b1210]">
          <div className="flex min-h-full flex-col gap-5 px-4 py-5 lg:px-[30px] lg:py-[26px]">
            {active && !active.selfTitled ? (
              <div className="min-h-[42px] shrink-0">
                <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
                  {active.label}
                </h1>
                <p className="mt-1 text-[12px] leading-5 text-[#556861] dark:text-stone-400">
                  {active.description}
                </p>
              </div>
            ) : null}
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
