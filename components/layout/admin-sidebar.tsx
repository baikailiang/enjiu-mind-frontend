"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { School } from "lucide-react";

import { ADMIN_NAV, findAdminNavItem } from "@/lib/admin-nav";
import { cn } from "@/lib/utils";

/**
 * 学校管理端侧栏。
 *
 * 视觉对照原型 `教育OS.html` 的 `.adm-sidebar`：
 * - 224px 固定宽、深绿底 `#122E29`；
 * - 26px 品牌方块 + 两行品牌字（教育 OS / 学校管理端）；
 * - 8 项平铺、40px 行高、项间距 13px、7px 圆角、active 为 `#2C6B56` 实底；
 * - 底部一条细分割线 +「‹ 退出管理端」。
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
      {/* 品牌区：对应原型 .adm-brand / .adm-brand-mark / .adm-brand-text */}
      <div className="flex items-center gap-[10px] px-1 pb-1">
        <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] bg-[#2C6B56]">
          <School className="h-[15px] w-[15px]" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-[15px] font-bold leading-[18px] tracking-[0.2px]">教育 OS</b>
          <small className="text-[10px] leading-3 text-[#9AB4AA]">学校管理端</small>
        </span>
      </div>

      {/* 8 项平铺，没有分组标题、没有折叠二级 —— 与原型 MENU 一致 */}
      <nav className="flex flex-col gap-[13px]" aria-label="学校管理端导航">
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
                "flex min-h-[40px] items-center gap-[9px] rounded-[7px] px-[11px] py-[8px] text-[14px] leading-[1.35] transition-colors",
                active
                  ? "bg-[#2C6B56] font-semibold text-white"
                  : "text-[#D5E2DD] hover:bg-[#1B3A34] hover:text-white",
              )}
            >
              <Icon className="h-[15px] w-[15px] shrink-0 opacity-80" aria-hidden />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* 底部：对应原型 .adm-side-foot */}
      <div className="mt-auto border-t border-white/[0.12] pt-[14px]">
        <button
          type="button"
          onClick={() => {
            onClose?.();
            router.push("/dashboard");
          }}
          className="rounded px-1 py-[3px] text-left text-[12px] text-[#BFD1CA] transition-colors hover:text-white"
        >
          ‹ 退出管理端
        </button>
      </div>
    </aside>
  );
}
