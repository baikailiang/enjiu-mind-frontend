"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Brain,
  ChevronRight,
  ChevronUp,
  LogOut,
  Puzzle,
  School,
  Settings,
  User,
} from "lucide-react";

import { ThemeModeSegmented } from "@/components/theme/theme-toggle";
import { cn } from "@/lib/utils";
import type { AuthUser } from "@/lib/auth";

function MenuLink({
  href,
  icon: Icon,
  label,
  description,
  tone = "brand",
  onSelect,
}: {
  href: string;
  icon: typeof Brain;
  label: string;
  description: string;
  tone?: "brand" | "amber";
  onSelect: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onSelect}
      className="flex items-center gap-2.5 rounded-xl px-2 py-2.5 transition-colors hover:bg-brand-50/70 dark:hover:bg-white/5"
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
          tone === "amber"
            ? "border-amber-200/70 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"
            : "border-brand-100/70 bg-brand-50 text-brand-700 dark:border-brand-500/20 dark:bg-brand-500/10 dark:text-brand-300",
        )}
      >
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-700 dark:text-stone-200">
          {label}
        </span>
        <span className="mt-0.5 block truncate text-[11px] text-slate-400 dark:text-stone-500">
          {description}
        </span>
      </span>
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-stone-600" aria-hidden />
    </Link>
  );
}

/**
 * 左下角账号入口及其弹框。
 *
 * 个人功能（主题、记忆、浏览器插件）收在这里；组织/平台管理仍通过
 * 「系统设置」进入独立页面。弹框本身不加载记忆列表或扩展状态，避免每次打开都发请求。
 */
export function AccountMenu({
  user,
  roleLabel,
  canManageSettings,
  canManageAdmin,
  collapsed,
  drawerOpen = false,
  onLogout,
  onClose,
}: {
  user: AuthUser | null;
  roleLabel: string;
  canManageSettings: boolean;
  /** 平台超管或本组织 owner/admin：显示学校管理端入口 */
  canManageAdmin: boolean;
  collapsed: boolean;
  drawerOpen?: boolean;
  onLogout: () => void;
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // 窄屏抽屉关闭时，固定定位的弹框不会跟着侧栏移出视口，需要主动收起。
  useEffect(() => {
    if (drawerOpen) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia("(max-width: 1023px)").matches) setOpen(false);
  }, [drawerOpen]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const closeAfterNavigate = () => {
    setOpen(false);
    onClose?.();
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        title={collapsed ? user?.username : undefined}
        aria-label="账号与偏好"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="account-popover"
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-xl border border-white/60 bg-white/50 px-2 py-2 text-left transition-colors hover:border-brand-200/80 hover:bg-white/75 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-500/30 dark:hover:bg-white/[0.08]",
          collapsed && "lg:justify-center lg:px-1.5",
        )}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-sm font-semibold text-white shadow-sm ring-1 ring-inset ring-white/20">
          {user ? user.username.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
        </span>
        <span className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
          <span className="block truncate text-sm font-medium text-slate-700 dark:text-stone-200">
            {user?.username ?? "加载中…"}
          </span>
          <span className="block truncate text-xs text-slate-400 dark:text-stone-500">
            {user ? roleLabel : "正在加载账号"}
          </span>
        </span>
        <ChevronUp
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform dark:text-stone-500",
            collapsed && "lg:hidden",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>

      {open ? (
        <div
          id="account-popover"
          role="dialog"
          aria-label="账号与偏好"
          className={cn(
            "fixed inset-x-3 bottom-3 z-[70] max-h-[min(70vh,34rem)] overflow-y-auto rounded-2xl border border-white/80 bg-white/95 p-2.5 shadow-warm-lg backdrop-blur-xl dark:border-white/10 dark:bg-[#17202b]",
            "lg:absolute lg:inset-x-auto lg:bottom-full lg:left-0 lg:mb-2 lg:w-80",
            collapsed && "lg:bottom-0 lg:left-full lg:mb-0 lg:ml-3",
          )}
        >
          {!collapsed ? (
            <span
              className="absolute -bottom-1.5 left-6 hidden h-3 w-3 rotate-45 border-b border-r border-white/80 bg-white/95 lg:block dark:border-white/10 dark:bg-[#17202b]"
              aria-hidden
            />
          ) : null}

          <div className="flex items-center gap-2.5 border-b border-brand-100/70 px-2 pb-2.5 pt-1 dark:border-white/10">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-sm font-semibold text-white shadow-sm ring-1 ring-inset ring-white/20">
              {user ? user.username.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-slate-800 dark:text-stone-100">
                {user?.username ?? "加载中…"}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-slate-400 dark:text-stone-500">
                {user ? roleLabel : "正在加载账号"}
              </span>
            </span>
          </div>

          <div className="px-2 pt-2">
            <p className="mb-1.5 text-[10px] font-semibold tracking-[0.12em] text-slate-400 dark:text-stone-500">
              偏好
            </p>
            <ThemeModeSegmented />
          </div>

          <div className="px-2 pt-2">
            <p className="mb-1 text-[10px] font-semibold tracking-[0.12em] text-slate-400 dark:text-stone-500">
              我的
            </p>
            <div className="space-y-0.5">
              <MenuLink
                href="/me/memory"
                icon={Brain}
                label="记忆中心"
                description="查看和管理跨应用长期记忆"
                onSelect={closeAfterNavigate}
              />
              <MenuLink
                href="/me/browser"
                icon={Puzzle}
                label="浏览器插件"
                description="安装、连接和查看采集状态"
                onSelect={closeAfterNavigate}
              />
            </div>
          </div>

          {canManageSettings || canManageAdmin ? (
            <>
              <div className="mx-2 my-1 h-px bg-brand-100/70 dark:bg-white/10" />
              <div className="px-2">
                <p className="mb-1 text-[10px] font-semibold tracking-[0.12em] text-slate-400 dark:text-stone-500">
                  管理
                </p>
                <div className="space-y-0.5">
                  {canManageAdmin ? (
                    <MenuLink
                      href="/admin/orgs"
                      icon={School}
                      label="学校管理端"
                      description="组织机构、成员、模型与审计"
                      onSelect={closeAfterNavigate}
                    />
                  ) : null}
                  {canManageSettings ? (
                    <MenuLink
                      href="/settings"
                      icon={Settings}
                      label="系统设置"
                      description="成员、角色、审计与平台配置"
                      tone="amber"
                      onSelect={closeAfterNavigate}
                    />
                  ) : null}
                </div>
              </div>
            </>
          ) : null}

          <div className="mx-2 my-1 h-px bg-brand-100/70 dark:bg-white/10" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2.5 text-left text-rose-600 transition-colors hover:bg-rose-50/80 dark:text-rose-300 dark:hover:bg-rose-500/10"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-100 bg-rose-50 text-rose-500 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              <LogOut className="h-4 w-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">退出登录</span>
              <span className="mt-0.5 block text-[11px] text-rose-500/70 dark:text-rose-300/60">
                当前账号将退出本次会话
              </span>
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
