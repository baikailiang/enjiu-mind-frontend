"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, School } from "lucide-react";

import { ADMIN_NAV, findAdminNavItem } from "@/lib/admin-nav";
import { clearAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

/**
 * 学校管理端侧栏。
 *
 * 视觉对照原型 `教育OS.html` 的 `.adm-sidebar`：
 * - 224px 固定宽、深绿底 `#122E29`；
 * - 26px 品牌方块 + 两行品牌字（教育 OS / 学校管理端）；
 * - 8 项平铺、40px 行高、项间距 13px、7px 圆角、active 为 `#2C6B56` 实底；
 * - 底部一条细分割线 +「‹ 退出」。
 *
 * 窄屏下复用同一块侧栏做抽屉：由 `AdminShell` 控制 `mobileOpen`。
 */
export function AdminSidebar({
  mobileOpen = false,
  onClose,
}: {
  mobileOpen?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const activeItem = findAdminNavItem(pathname);

  return (
    <aside
      className={cn(
        // 抽屉用 left 位移而不是 transform：transform 会把侧栏提成独立合成层，
        // Chrome 在合成层里关掉 ClearType 次像素抗锯齿，侧栏文字会发虚
        "fixed inset-y-0 z-50 flex h-[100dvh] w-[224px] shrink-0 flex-col gap-5 overflow-y-auto bg-[#122E29] px-4 pb-5 pt-6 text-white transition-[left] duration-300 lg:static lg:z-auto lg:shadow-none",
        mobileOpen
          ? "left-0 shadow-warm-lg"
          : "-left-[224px] pointer-events-none lg:pointer-events-auto",
      )}
    >
      {/* 品牌区 */}
      <div className="flex items-center gap-3 px-1 pb-1">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-[#2C6B56] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
          <School className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 font-sans">
          <b className="block truncate text-[17px] font-semibold leading-[22px] tracking-[0.02em] text-white">教育 OS</b>
        </span>
      </div>

      {/* 8 项平铺，没有分组标题、没有折叠二级 —— 与原型 MENU 一致 */}
      <nav className="flex flex-col gap-[13px] font-sans" aria-label="学校管理端导航">
        {ADMIN_NAV.map((item) => {
          const Icon = item.icon;
          const active =
            activeItem?.key === item.key ||
            pathname === item.href ||
            pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => onClose?.()}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-[40px] items-center gap-[9px] rounded-[7px] px-[11px] py-[8px] text-[14px] font-normal leading-[20px] tracking-[0.015em] transition-colors",
                active
                  ? "bg-[#2C6B56] font-medium text-white"
                  : "text-[#D5E2DD] hover:bg-[#1B3A34] hover:text-white",
              )}
            >
              <Icon className="h-[15px] w-[15px] shrink-0 opacity-80" aria-hidden />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* 底部：退出登录 */}
      <div className="mt-auto border-t border-white/[0.12] pt-3">
        <button
          type="button"
          onClick={() => {
            onClose?.();
            clearAuth();
            router.replace("/login");
          }}
          className="group flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium text-[#D5E2DD] transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25"
        >
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-white/[0.06] text-[#9AB4AA] transition-colors group-hover:bg-white/[0.12] group-hover:text-white">
            <LogOut className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span>退出</span>
        </button>
      </div>
    </aside>
  );
}
