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
  MessagesSquare,
  Settings,
  Workflow,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { clearAuth } from "@/lib/auth";
import { useRouter } from "next/navigation";
import { SidebarThemeToggle } from "@/components/theme/theme-toggle";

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
        icon: <LayoutDashboard className="h-5 w-5" />,
      },
    ],
  },
  {
    title: "AI 工作台",
    items: [
      {
        label: "智能问答",
        href: "/rag-chat",
        icon: <MessagesSquare className="h-5 w-5" />,
      },
      {
        label: "智能体",
        href: "/agents",
        icon: <Bot className="h-5 w-5" />,
      },
      {
        label: "工作流",
        href: "/workflows",
        icon: <Workflow className="h-5 w-5" />,
      },
      {
        label: "技能",
        href: "/skills",
        icon: <Wrench className="h-5 w-5" />,
      },
    ],
  },
  {
    title: "知识中心",
    items: [
      {
        label: "知识库",
        href: "/knowledge",
        icon: <BookOpen className="h-5 w-5" />,
      },
    ],
  },
  {
    // 模型服务于整个平台（智能体、摘要、检索问答都用），不挂在知识中心底下，
    // 否则会让人以为不建知识库就用不上
    title: "模型中心",
    items: [
      {
        label: "模型",
        href: "/models",
        icon: <Cpu className="h-5 w-5" />,
      },
    ],
  },
  {
    title: "管理",
    items: [
      {
        label: "系统设置",
        href: "/settings",
        icon: <Settings className="h-5 w-5" />,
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
        "relative flex h-screen shrink-0 flex-col border-r border-white/50 bg-white/55 backdrop-blur-xl transition-all duration-300 dark:border-white/10 dark:bg-[#1a1512]/70",
        collapsed ? "w-16" : "w-60"
      )}
    >
      {/* Logo 区域 */}
      <div
        className={cn(
          "flex h-16 items-center border-b border-white/60 px-3 dark:border-white/10",
          collapsed ? "justify-center" : "gap-2.5"
        )}
      >
        <Image
          src="/login-brand-logo.png"
          alt="恩久AI"
          width={32}
          height={32}
          className="shrink-0 [mix-blend-mode:multiply] dark:[mix-blend-mode:normal]"
        />
        {!collapsed && (
          <span className="text-lg font-bold text-brand-800 dark:text-brand-200">恩久AI</span>
        )}
      </div>

      {/* 导航 */}
      <nav className="flex-1 overflow-y-auto py-3">
        {navGroups.map((group) => (
          <div key={group.title} className="mb-2">
            {!collapsed && (
              <p className="mb-1.5 px-4 text-xs font-medium uppercase tracking-wider text-brand-800/45 dark:text-brand-300/70">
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
                    "mx-2 mb-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition-colors",
                    active
                      ? "bg-brand-100/90 font-medium text-brand-800 shadow-sm dark:bg-brand-500/15 dark:text-brand-200"
                      : "text-slate-600 hover:bg-white/70 hover:text-brand-800 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-brand-200"
                  )}
                >
                  <span
                    className={cn(
                      "shrink-0",
                      active ? "text-brand-600 dark:text-brand-300" : "text-slate-400 dark:text-stone-500"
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

      {/* 底部：主题切换 + 退出登录 */}
      <div className="border-t border-white/60 p-2 dark:border-white/10">
        <SidebarThemeToggle collapsed={collapsed} />
        <button
          onClick={handleLogout}
          title={collapsed ? "退出登录" : undefined}
          className={cn(
            "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] text-slate-500 transition-colors hover:bg-red-50/80 hover:text-red-600 dark:text-stone-400 dark:hover:bg-red-500/10 dark:hover:text-red-400",
            collapsed && "justify-center"
          )}
        >
          <LogOut className="h-5 w-5 shrink-0" />
          {!collapsed && <span>退出登录</span>}
        </button>
      </div>

      {/* 折叠按钮 */}
      <button
        onClick={() => setCollapsed((v) => !v)}
        className="absolute -right-3 top-[3.75rem] z-20 flex h-6 w-6 items-center justify-center rounded-full border border-brand-200/80 bg-white text-slate-400 shadow-sm transition-colors hover:text-brand-600 dark:border-brand-500/40 dark:bg-stone-800 dark:text-stone-400 dark:hover:text-brand-300"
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
