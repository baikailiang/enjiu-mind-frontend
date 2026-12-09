"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  Cpu,
  LayoutDashboard,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Store,
  Workflow,
  Wrench,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { clearAuth, type AuthUser } from "@/lib/auth";
import { useRouter } from "next/navigation";
import { AccountMenu } from "@/components/layout/account-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import { SETTINGS_SECTIONS, isOrgAdmin, sectionVisibleFor, settingsHref } from "@/lib/settings-sections";
import { getCurrentUser, securityApprovalEventsUrl } from "@/lib/api";
import { authToken } from "@/lib/api";
import { streamSSE } from "@/components/workflow/sse";
import { toast } from "sonner";
import { APP_NAME } from "@/lib/brand";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
}

interface NavGroup {
  /** 分组标题；留空时该组不渲染标题（工作台就是这样，单项分组加标题只是噪音） */
  title?: string;
  items: NavItem[];
}

/**
 * 导航分组：3 段而不是 5 段。
 *
 * 原来「概览 / 知识中心 / 模型中心 / 管理」四个组各只有一项，分组标题比内容还占地方，
 * 视觉节奏被切得很碎。改成：工作台独立（无标题）→ AI 应用 → 资源。
 * 「系统设置」不属于业务导航，管理员从底部账号菜单进入。
 */
const NAV_ICON = "h-[18px] w-[18px]";

const navGroups: NavGroup[] = [
  {
    items: [
      {
        label: "工作台",
        href: "/dashboard",
        icon: <LayoutDashboard className={NAV_ICON} />,
      },
    ],
  },
  {
    // 聊天是「描述目标 → 自动规划执行」的 AI 应用，和固定编排的工作流同类，
    // 放在工作台之下会让人误以为它只是工作台的一个子视图
    title: "AI 应用",
    items: [
      {
        label: "聊天",
        href: "/tasks",
        icon: <MessageSquare className={NAV_ICON} />,
      },
      {
        label: "智能体",
        href: "/agents",
        icon: <Bot className={NAV_ICON} />,
      },
      {
        label: "工作流",
        href: "/workflows",
        icon: <Workflow className={NAV_ICON} />,
      },
      {
        label: "技能",
        href: "/skills",
        icon: <Wrench className={NAV_ICON} />,
      },
      {
        // 技能市场是面向桌面端分发的 ZIP 技能包（独立 /skill-market），
        // 与上面的业务技能页互不影响，所以单列一个入口
        label: "技能市场",
        href: "/skill-market",
        icon: <Store className={NAV_ICON} />,
      },
      {
        label: "专家市场",
        href: "/experts",
        icon: <Sparkles className={NAV_ICON} />,
      },
    ],
  },
  {
    // 知识库与模型都是「可被别处引用的资源」，合成一组，
    // 不再各自占一个只有一项的分组
    title: "资源",
    items: [
      {
        label: "知识库",
        href: "/knowledge",
        icon: <BookOpen className={NAV_ICON} />,
      },
      // 模型服务于整个平台（智能体、摘要、检索问答都用），不挂在知识库底下，
      // 否则会让人以为不建知识库就用不上
      {
        label: "模型",
        href: "/models",
        icon: <Cpu className={NAV_ICON} />,
      },
    ],
  },
  {
    // 安全是跨 AI 应用与资源的横向能力：总览、审批、审计放在同一个入口，
    // 避免在聊天/任务/设置里各做一套。
    title: "安全",
    items: [
      {
        label: "安全中心",
        href: "/security",
        icon: <ShieldCheck className={NAV_ICON} />,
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
 * **进入 `/settings` 之后侧边栏会整体换成设置菜单**（成员 / 组织 / 角色 / 审计），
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
  const [pendingApprovals, setPendingApprovals] = useState(0);

  // 知识库详情页要尽量把横向空间让给三栏工作台：进入时自动折叠主菜单，
  // 离开时只还原「因进入详情而自动折叠」的那一次，不覆盖用户自己手动折叠的选择。
  const autoCollapsedRef = useRef(false);
  useEffect(() => {
    const isKnowledgeDetail = /^\/knowledge\/[^/]+$/.test(pathname);
    if (isKnowledgeDetail) {
      setCollapsed((current) => {
        if (!current) autoCollapsedRef.current = true;
        return true;
      });
    } else if (autoCollapsedRef.current) {
      autoCollapsedRef.current = false;
      setCollapsed(false);
    }
  }, [pathname]);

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

  // 安全中心的待审批角标：订阅 SSE，新审批到达时即时更新并提示
  useEffect(() => {
    let alive = true;
    let controller: AbortController | null = null;
    let timer: number | undefined;
    const seen = new Set<number>();

    const start = () => {
      if (!alive) return;
      controller = new AbortController();
      void streamSSE(
        securityApprovalEventsUrl(),
        { method: "GET", token: authToken(), signal: controller.signal },
        {
          onEvent: (event, data) => {
            if (event !== "approvals") return;
            const count = Number((data as { count?: unknown }).count) || 0;
            setPendingApprovals(count);
            const rawItems = (data as { items?: unknown }).items;
            const items = Array.isArray(rawItems)
              ? (rawItems as Array<{ id: number; title?: string }>)
              : [];
            const fresh = items.filter((item) => !seen.has(item.id));
            if (seen.size > 0 && fresh.length > 0) {
              toast.info(`有 ${fresh.length} 条新的待审批事项`, {
                description: fresh[0]?.title || "请到安全中心处理",
              });
            }
            items.forEach((item) => seen.add(item.id));
          },
          onDone: () => {
            if (alive) timer = window.setTimeout(start, 3000);
          },
          onError: () => {
            if (alive) timer = window.setTimeout(start, 5000);
          },
        },
      );
    };

    start();
    return () => {
      alive = false;
      controller?.abort();
      if (timer) window.clearTimeout(timer);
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

  const visibleSections = SETTINGS_SECTIONS.filter(
    (s) => !s.hiddenInNav && sectionVisibleFor(s, orgCtx),
  );
  /** 学校管理端入口：与设置分区同一口径（平台超管或 owner/admin） */
  const canManageAdmin = isOrgAdmin(orgCtx);
  const roleLabel = user?.is_superuser
    ? "超级管理员"
    : orgCtx?.tenant_role === "owner"
      ? "组织所有者"
      : orgCtx?.tenant_role === "admin"
        ? "组织管理员"
        : "普通成员";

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
      <nav className="flex-1 overflow-y-auto px-2 py-2.5">
        <TooltipProvider delayDuration={180}>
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
                "group mb-2 flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 transition-colors hover:bg-white/70 dark:hover:bg-white/10",
                collapsed && "lg:justify-center lg:px-0"
              )}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-brand-200/70 bg-white/80 text-brand-600 shadow-sm transition-colors group-hover:border-brand-300 group-hover:bg-brand-50 group-hover:text-brand-700 dark:border-brand-500/30 dark:bg-white/[0.06] dark:text-brand-300 dark:group-hover:border-brand-500/50 dark:group-hover:bg-brand-500/20">
                <ArrowLeft className="h-4 w-4" />
              </span>
              <span
                className={cn(
                  "text-[14px] font-semibold text-brand-800 dark:text-brand-200",
                  collapsed && "lg:hidden"
                )}
              >
                设置
              </span>
            </button>

            <div className="mx-1 mb-2 h-px bg-brand-100/70 dark:bg-white/[0.08]" />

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
                  aria-label={section.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative mb-0.5 flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors",
                    active
                      ? "bg-brand-50 font-medium text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"
                      : "text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-stone-100",
                    collapsed && "lg:justify-center lg:px-0"
                  )}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-600 dark:bg-brand-400"
                      aria-hidden
                    />
                  )}
                  <span
                    className={cn(
                      "flex shrink-0 items-center justify-center",
                      active ? "text-brand-600 dark:text-brand-300" : "text-slate-400 dark:text-stone-500"
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  {/* 文案用「折叠时 lg:hidden」而不是「不折叠才渲染」：
                      窄屏抽屉恒为展开态，折叠只对桌面生效 */}
                  <span className={cn("truncate", collapsed && "lg:hidden")}>{section.label}</span>
                </Link>
              );
            })}
          </div>
        ) : (
          visibleNavGroups.map((group, groupIndex) => (
            <div key={group.title ?? "workspace"}>
              {/* 分组之间用 1px 分隔线断句；第一组（工作台）不画线，避免顶部多一道横杠 */}
              {groupIndex > 0 && (
                <div className="mx-1 my-2.5 h-px bg-brand-100/70 dark:bg-white/[0.08]" />
              )}
              {group.title ? (
                <p
                  className={cn(
                    "mb-1.5 px-2.5 text-[12px] font-medium tracking-[0.02em] text-slate-400 dark:text-stone-500",
                    collapsed && "lg:hidden"
                  )}
                >
                  {group.title}
                </p>
              ) : null}
              {group.items.map((item) => {
                const active =
                  item.href === "/dashboard"
                    ? pathname === "/dashboard"
                    : pathname.startsWith(item.href);
                const link = (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => onClose?.()}
                    // 折叠后文字被 lg:hidden 隐藏，aria-label 才是这条链接的无障碍名称
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors",
                      active
                        ? "bg-brand-50 font-medium text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"
                        : "text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-stone-100",
                      collapsed && "lg:justify-center lg:px-0"
                    )}
                  >
                    {/* 选中标记：左侧 3px 竖条 + 浅底，比整块高亮克制，也不和内容区的选中态抢注意力 */}
                    {active && (
                      <span
                        className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-600 dark:bg-brand-400"
                        aria-hidden
                      />
                    )}
                    <span
                      className={cn(
                        "flex shrink-0 items-center justify-center",
                        active ? "text-brand-600 dark:text-brand-300" : "text-slate-400 dark:text-stone-500"
                      )}
                    >
                      {item.icon}
                    </span>
                    <span className={cn("truncate", collapsed && "lg:hidden")}>{item.label}</span>
                    {item.href === "/security" && pendingApprovals > 0 ? (
                      <span
                        className={cn(
                          "ml-auto rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white",
                          collapsed && "lg:hidden"
                        )}
                      >
                        {pendingApprovals > 99 ? "99+" : pendingApprovals}
                      </span>
                    ) : null}
                  </Link>
                );
                // 折叠成导轨后只剩图标，用 portal 气泡补名称（nav 是 overflow-y-auto，
                // 直接在里面绝对定位会被裁掉）
                if (!collapsed) return link;
                return (
                  <Tooltip key={item.href}>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right" sideOffset={10}>
                      {item.label}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          ))
        )}
        </TooltipProvider>
      </nav>

      {/* 底部：账号入口。个人偏好在弹框内，组织/平台管理通过「系统设置」进入。 */}
      <div className="border-t border-white/60 p-2 dark:border-white/10">
        <AccountMenu
          user={user}
          roleLabel={roleLabel}
          canManageSettings={visibleSections.length > 0}
          canManageAdmin={canManageAdmin}
          collapsed={collapsed}
          drawerOpen={mobileOpen}
          onLogout={handleLogout}
          onClose={onClose}
        />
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
