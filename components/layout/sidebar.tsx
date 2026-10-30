"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  Bot,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cpu,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MessagesSquare,
  Settings,
  User,
  Workflow,
  Wrench,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { clearAuth, type AuthUser } from "@/lib/auth";
import { useRouter } from "next/navigation";
import { SidebarThemeToggle } from "@/components/theme/theme-toggle";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import { SETTINGS_SECTIONS, sectionVisibleFor, settingsHref } from "@/lib/settings-sections";
import { getCurrentUser } from "@/lib/api";
import { APP_NAME } from "@/lib/brand";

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
        label: "知识库问答",
        href: "/rag-chat",
        icon: <MessagesSquare className="h-5 w-5" />,
      },
      {
        label: "数字员工",
        href: "/agents",
        icon: <Bot className="h-5 w-5" />,
      },
      {
        label: "工作流",
        href: "/workflows",
        icon: <Workflow className="h-5 w-5" />,
      },
      {
        label: "智能体",
        href: "/apps",
        icon: <LayoutGrid className="h-5 w-5" />,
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

/**
 * 左侧导航。
 *
 * **两种形态**：桌面（≥ lg）是常驻的静态栏，窄屏是滑入滑出的抽屉 ——
 * 抽屉的开关状态由外层的 `AppShell` 持有（遮罩、顶栏、这里三处都要读它）。
 *
 * **进入 `/settings` 之后侧边栏会整体换成设置菜单**（外观 / 用户 / 组织 / 角色 / 审计），
 * 而不是在主菜单之外再塞一列页内导航 —— 后者会让「设置」看起来像另一个产品，
 * 也把内容区挤窄。菜单项定义在 `lib/settings-sections.ts`，与路由同源。
 *
 * 设置模式下的「设置」按钮（带返回箭头）回到**进入设置前的那一页**（用 ref 记住，
 * 直接刷新落在 /settings 时回落工作台）—— 比固定跳工作台更符合「返回」的预期。
 */
export function Sidebar({
  mobileOpen = false,
  onClose,
}: {
  /** 窄屏抽屉是否展开。桌面端忽略这个值（恒常驻） */
  mobileOpen?: boolean;
  /** 点了导航项之后通知外层收起抽屉 */
  onClose?: () => void;
} = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

  /** 当前登录账号：登录接口只回 token 不回用户信息，这里单独问一次 /auth/me。
   *  放在 effect 里异步取（服务端渲染拿不到登录态，避免首帧不一致） */
  const [user, setUser] = useState<AuthUser | null>(null);
  useEffect(() => {
    let alive = true;
    void getCurrentUser()
      .then((u) => {
        if (alive) setUser(u);
      })
      .catch(() => {
        // 拿不到就不显示账号卡片（未登录/网络异常），不影响页面其它部分
      });
    return () => {
      alive = false;
    };
  }, []);

  /** 非管理员只看得到「外观」，所以设置菜单要先问一次权限。
   *  用缓存同步起手，否则「成员/组织架构/角色/审计」会先不渲染、再突然冒出来。
   *  管理员口径与后端 require_org_admin 一致：平台超管 或 本组织 owner/admin */
  const [orgCtx, setOrgCtx] = useState<{
    is_superuser: boolean;
    tenant_role: string | null;
    model_permissions: string[];
  } | null>(() => {
    const ctx = cachedOrgContext();
    return ctx
      ? {
          is_superuser: Boolean(ctx.is_superuser),
          tenant_role: ctx.tenant_role ?? null,
          model_permissions: ctx.model_permissions ?? [],
        }
      : null;
  });
  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((ctx) => {
      if (alive)
        setOrgCtx(
          ctx
            ? {
                is_superuser: Boolean(ctx.is_superuser),
                tenant_role: ctx.tenant_role ?? null,
                model_permissions: ctx.model_permissions ?? [],
              }
            : { is_superuser: false, tenant_role: null, model_permissions: [] },
        );
    });
    return () => {
      alive = false;
    };
  }, []);

  const inSettings = pathname.startsWith("/settings");

  /** 进入设置前所在的主菜单页。Sidebar 挂在 dashboard layout 上，
   *  在路由之间切换时组件实例不销毁，所以 ref 能跨页存活 */
  const lastMainPath = useRef("/dashboard");
  useEffect(() => {
    if (!pathname.startsWith("/settings")) lastMainPath.current = pathname;
  }, [pathname]);

  const visibleSections = SETTINGS_SECTIONS.filter((s) => sectionVisibleFor(s, orgCtx));

  /** 模型中心菜单：平台超管或持有 model.read 才渲染。
   *  口径与后端 `_require_model_perm` 一致（判定轴是本组织角色） */
  const canReadModels =
    Boolean(orgCtx?.is_superuser) ||
    (orgCtx?.model_permissions ?? []).includes("model.read");

  /** 按权限过滤主菜单项；过滤后为空的组（如只剩模型中心的组）整组不渲染 */
  const visibleNavGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.href !== "/models" || canReadModels),
    }))
    .filter((group) => group.items.length > 0);

  function handleLogout() {
    clearAuth();
    router.push("/login");
  }

  return (
    <aside
      className={cn(
        "flex h-[100dvh] shrink-0 flex-col border-r border-white/50 bg-white/55 backdrop-blur-xl transition-all duration-300 dark:border-white/10 dark:bg-[#151e2a]/70",
        // 窄屏：抽屉（fixed 移出视口，由 mobileOpen 控制滑入）；桌面：常驻静态栏。
        // 关着的抽屉加 pointer-events-none，免得隔着屏幕点到看不见的菜单
        "fixed inset-y-0 left-0 z-50 lg:static lg:z-auto",
        mobileOpen
          ? "translate-x-0 shadow-warm-lg lg:shadow-none"
          : "pointer-events-none -translate-x-full lg:pointer-events-auto lg:translate-x-0",
        // 抽屉在窄屏一律展开态（w-60）；折叠只在桌面生效
        collapsed ? "w-60 lg:w-16" : "w-60"
      )}
    >
      {/* Logo 区域 */}
      <div
        className={cn(
          "flex h-16 items-center gap-2.5 border-b border-white/60 px-3 dark:border-white/10",
          // 窄屏抽屉恒为展开态，所以居中只在桌面折叠时生效
          collapsed && "lg:justify-center"
        )}
      >
        <Image
          src="/login-brand-logo.png"
          alt={APP_NAME}
          width={32}
          height={32}
          className="shrink-0 [mix-blend-mode:multiply] dark:[mix-blend-mode:normal]"
        />
        <span
          className={cn(
            "text-lg font-bold text-brand-800 dark:text-brand-200",
            collapsed && "lg:hidden"
          )}
        >
          {APP_NAME}
        </span>
      </div>

      {/* 导航 */}
      <nav className="flex-1 overflow-y-auto py-3">
        {inSettings ? (
          <div className="mb-2">
            {/* 返回 + 分区标题。箭头做成独立的方块按钮，与导航项区分开 ——
                它是「退出去」而不是「切到某页」；「设置」二字既是返回按钮的文案，
                也是这一组的标题，所以下面不再另起一行分组标题 */}
            <button
              type="button"
              onClick={() => router.push(lastMainPath.current)}
              title={collapsed ? "返回" : undefined}
              aria-label="返回上一页"
              className={cn(
                "group mx-2 mb-2 flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-white/70 dark:hover:bg-white/10",
                collapsed && "lg:justify-center"
              )}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-brand-200/70 bg-white/80 text-brand-600 shadow-sm transition-colors group-hover:border-brand-300 group-hover:bg-brand-50 group-hover:text-brand-700 dark:border-brand-500/30 dark:bg-white/[0.06] dark:text-brand-300 dark:group-hover:border-brand-500/50 dark:group-hover:bg-brand-500/20">
                <ArrowLeft className="h-4 w-4" />
              </span>
              <span
                className={cn(
                  "text-base font-semibold text-brand-800 dark:text-brand-200",
                  collapsed && "lg:hidden"
                )}
              >
                设置
              </span>
            </button>

            <div className="mx-3 mb-2.5 border-t border-white/70 dark:border-white/10" />

            {visibleSections.map((section) => {
              const Icon = section.icon;
              const href = settingsHref(section.key);
              const active = pathname === href;
              return (
                <Link
                  key={section.key}
                  href={href}
                  onClick={() => onClose?.()}
                  title={collapsed ? section.label : undefined}
                  aria-current={active ? "page" : undefined}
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
                    <Icon className="h-5 w-5" />
                  </span>
                  {/* 文案用「折叠时 lg:hidden」而不是「不折叠才渲染」：
                      窄屏抽屉恒为展开态，折叠只对桌面生效 */}
                  <span className={cn(collapsed && "lg:hidden")}>{section.label}</span>
                </Link>
              );
            })}
          </div>
        ) : (
          visibleNavGroups.map((group) => (
            <div key={group.title} className="mb-2">
              <p
                className={cn(
                  "mb-1.5 px-4 text-xs font-medium uppercase tracking-wider text-brand-800/45 dark:text-brand-300/70",
                  collapsed && "lg:hidden"
                )}
              >
                {group.title}
              </p>
              {group.items.map((item) => {
                const active =
                  item.href === "/dashboard"
                    ? pathname === "/dashboard"
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => onClose?.()}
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
                    <span className={cn(collapsed && "lg:hidden")}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))
        )}
      </nav>

      {/* 底部：主题切换 + 账号卡片（退出登录按钮悬停浮现） */}
      <div className="border-t border-white/60 p-2 dark:border-white/10">
        <SidebarThemeToggle collapsed={collapsed} />
        {/* 账号卡片占用原来「退出登录」的位置；鼠标悬停在卡片上时退出登录按钮淡入。
            窄屏是抽屉、没有 hover，所以按钮在窄屏常显；
            桌面折叠（w-16）时按钮绝对居中盖在头像上，形成交叉淡入的切换感 */}
        <div
          title={collapsed ? user?.username : undefined}
          className={cn(
            "group relative flex items-center gap-2.5 rounded-xl border border-white/60 bg-white/50 px-2 py-2 transition-colors hover:border-brand-200/80 hover:bg-white/75 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-500/30 dark:hover:bg-white/[0.08]",
            collapsed && "lg:justify-center lg:px-1.5"
          )}
        >
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-sm font-semibold text-white shadow-sm ring-1 ring-inset ring-white/20 transition-opacity",
              collapsed && "lg:group-hover:opacity-0"
            )}
          >
            {user ? user.username.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
          </span>
          <span className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
            <span className="block truncate text-sm font-medium text-slate-700 dark:text-stone-200">
              {user?.username ?? "加载中…"}
            </span>
            <span className="block truncate text-xs text-slate-400 dark:text-stone-500">
              {user && (user.is_superuser ? "超级管理员" : "普通用户")}
            </span>
          </span>
          <button
            onClick={handleLogout}
            title="退出登录"
            aria-label="退出登录"
            className={cn(
              "flex shrink-0 items-center justify-center rounded-lg p-1.5 text-slate-400 transition-opacity hover:bg-red-50/80 hover:text-red-600 focus-visible:opacity-100 dark:text-stone-400 dark:hover:bg-red-500/10 dark:hover:text-red-400",
              collapsed && "lg:absolute lg:left-1/2 lg:top-1/2 lg:h-8 lg:w-8 lg:-translate-x-1/2 lg:-translate-y-1/2",
              "lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
            )}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 折叠按钮：只属于桌面常驻形态。窄屏是抽屉，没有「折叠」这回事 */}
      <button
        onClick={() => setCollapsed((v) => !v)}
        className="absolute -right-3 top-[3.75rem] z-20 hidden h-6 w-6 items-center justify-center rounded-full border border-brand-200/80 bg-white text-slate-400 shadow-sm transition-colors hover:text-brand-600 lg:flex dark:border-brand-500/40 dark:bg-[#1a2431] dark:text-stone-400 dark:hover:text-brand-300"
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
