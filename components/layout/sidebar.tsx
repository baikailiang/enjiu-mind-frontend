"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  BookOpen,
  Brain,
  ChevronLeft,
  ChevronRight,
  Cpu,
  LayoutDashboard,
  LogOut,
  Settings,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { clearAuth } from "@/lib/auth";
import { useRouter } from "next/navigation";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    title: "概览",
    items: [
      {
        label: "工作台",
        href: "/dashboard",
        icon: <LayoutDashboard className="h-4 w-4" />,
      },
    ],
  },
  {
    title: "AI 工作台",
    items: [
      {
        label: "智能体",
        href: "/agents",
        icon: <Bot className="h-4 w-4" />,
      },
      {
        label: "技能",
        href: "/skills",
        icon: <Wrench className="h-4 w-4" />,
      },
    ],
  },
  {
    title: "知识中心",
    items: [
      {
        label: "知识库",
        href: "/knowledge",
        icon: <BookOpen className="h-4 w-4" />,
      },
      {
        label: "模型",
        href: "/models",
        icon: <Cpu className="h-4 w-4" />,
      },
    ],
  },
  {
    title: "管理",
    items: [
      {
        label: "系统设置",
        href: "/settings",
        icon: <Settings className="h-4 w-4" />,
      },
    ],
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

  function handleLogout() {
    clearAuth();
    router.push("/login");
  }

  return (
    <aside
      className={cn(
        "relative flex h-screen flex-col border-r border-blue-100 bg-white transition-all duration-300",
        collapsed ? "w-16" : "w-56"
      )}
    >
      {/* Logo 区域 */}
      <div
        className={cn(
          "flex h-14 items-center border-b border-blue-100 px-3",
          collapsed ? "justify-center" : "gap-2.5"
        )}
      >
        <Image
          src="/login-brand-logo.png"
          alt="恩久AI"
          width={28}
          height={28}
          className="shrink-0 [mix-blend-mode:multiply]"
        />
        {!collapsed && (
          <span className="text-base font-bold text-blue-900">恩久AI</span>
        )}
      </div>

      {/* 导航 */}
      <nav className="flex-1 overflow-y-auto py-3">
        {navGroups.map((group) => (
          <div key={group.title} className="mb-1">
            {!collapsed && (
              <p className="mb-1 px-4 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {group.title}
              </p>
            )}
            {group.items.map((item) => {
              const active =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    "mx-2 mb-0.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                    active
                      ? "bg-blue-50 text-blue-700 font-medium"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  )}
                >
                  <span
                    className={cn(
                      "shrink-0",
                      active ? "text-blue-600" : "text-slate-400"
                    )}
                  >
                    {item.icon}
                  </span>
                  {!collapsed && <span>{item.label}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* 底部：退出登录 */}
      <div className="border-t border-blue-100 p-2">
        <button
          onClick={handleLogout}
          title={collapsed ? "退出登录" : undefined}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600",
            collapsed && "justify-center"
          )}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>退出登录</span>}
        </button>
      </div>

      {/* 折叠按钮 */}
      <button
        onClick={() => setCollapsed((v) => !v)}
        className="absolute -right-3 top-[3.25rem] z-10 flex h-6 w-6 items-center justify-center rounded-full border border-blue-100 bg-white text-slate-400 shadow-sm hover:text-blue-600"
        aria-label={collapsed ? "展开菜单" : "收起菜单"}
      >
        {collapsed ? (
          <ChevronRight className="h-3.5 w-3.5" />
        ) : (
          <ChevronLeft className="h-3.5 w-3.5" />
        )}
      </button>
    </aside>
  );
}
