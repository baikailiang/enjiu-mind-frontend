"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu } from "lucide-react";

import { Sidebar } from "@/components/layout/sidebar";
import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * 应用外壳：左侧导航 + 内容区。
 *
 * **窄屏（< lg）下侧边栏变成抽屉**：默认移出视口，点顶栏汉堡滑入，
 * 点遮罩 / 按 Esc / 跳转页面后自动收起。桌面端侧边栏常驻、顶栏隐藏 ——
 * 所以顶栏本身是 `lg:hidden`。
 *
 * 抽屉开关放在这里而不是 Sidebar 内部：遮罩、顶栏、侧边栏三处都要读同一个状态，
 * 放在子组件里就得靠回调往上同步，反而更绕。
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** 知识库详情是三栏工作台：外层不留页面边距 */
  const isKnowledgeDetail = /^\/knowledge\/[^/]+\/?$/.test(pathname);
  /** 聊天是贴边双栏工作台：左侧会话列表要贴齐页面最左侧 */
  const isTaskCenter = pathname === "/tasks";

  // 路由一变就收起抽屉。挂在这里而不是各链接的 onClick 上：
  // 浏览器前进/后退、程序化跳转也能覆盖到
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // 抽屉展开时锁住 body 滚动，否则背景会跟着手指滑
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  // Esc 关闭，和遮罩点击一致
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  return (
    <div className="flex h-full w-full">
      {/* 遮罩：只在窄屏抽屉展开时出现。用 button 而不是 div —— 键盘也能关 */}
      {drawerOpen ? (
        <button
          type="button"
          aria-label="关闭菜单"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-[#152238]/35 backdrop-blur-sm lg:hidden dark:bg-black/60"
        />
      ) : null}

      <Sidebar mobileOpen={drawerOpen} onClose={() => setDrawerOpen(false)} />

      {/* min-w-0 不能省：没有它，子元素里任何超宽内容都会把整个 flex 行撑破，
          表现为整页横向滚动（弹窗、代码块、长表格最容易触发） */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* 窄屏顶栏 */}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/60 bg-white/55 px-2 backdrop-blur-xl lg:hidden dark:border-white/10 dark:bg-[#151e2a]/70">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="打开菜单"
            aria-expanded={drawerOpen}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-white/70 hover:text-brand-700 active:bg-white/90 dark:text-stone-300 dark:hover:bg-white/10 dark:hover:text-brand-300"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 items-center gap-2">
            <Image
              src="/login-brand-logo.png"
              alt={APP_NAME}
              width={26}
              height={26}
              className="shrink-0 [mix-blend-mode:multiply] dark:[mix-blend-mode:normal]"
            />
            <span className="truncate text-base font-bold text-brand-800 dark:text-brand-200">
              {APP_NAME}
            </span>
          </div>
        </header>

        <main
          className={cn(
            "flex-1",
            isKnowledgeDetail
              ? "overflow-y-auto"
              : isTaskCenter
                ? "overflow-hidden"
                : "overflow-y-auto p-4 sm:p-6"
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
