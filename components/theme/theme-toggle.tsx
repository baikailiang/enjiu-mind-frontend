"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";
import {
  SERVER_THEME_MODE,
  getThemeMode,
  setThemeMode,
  subscribeTheme,
  type ThemeMode,
} from "@/lib/theme";

/** 三个选项只在这里定义一次，侧栏和设置页共用，避免两处文案/图标走偏。 */
const OPTIONS: {
  value: ThemeMode;
  label: string;
  hint: string;
  Icon: typeof Sun;
}[] = [
  { value: "light", label: "浅色", hint: "始终使用浅色界面", Icon: Sun },
  { value: "dark", label: "深色", hint: "始终使用深色界面", Icon: Moon },
  { value: "system", label: "跟随系统", hint: "随操作系统主题自动切换", Icon: Monitor },
];

/** 订阅当前模式。首帧用服务端快照，水合后再换成真实值。 */
function useThemeMode(): ThemeMode {
  return useSyncExternalStore(subscribeTheme, getThemeMode, () => SERVER_THEME_MODE);
}

/**
 * 侧栏底部的主题控件。
 * 展开时是三段式切换；折叠成 64px 导轨时放不下三段，退化为「点一下换一个」的单按钮。
 */
export function SidebarThemeToggle({ collapsed }: { collapsed: boolean }) {
  const mode = useThemeMode();
  const current = OPTIONS.find((option) => option.value === mode) ?? OPTIONS[2];

  if (collapsed) {
    const next = OPTIONS[(OPTIONS.indexOf(current) + 1) % OPTIONS.length];
    return (
      <button
        type="button"
        onClick={() => setThemeMode(next.value)}
        title={`主题：${current.label}（点击切换到${next.label}）`}
        aria-label={`主题：${current.label}，点击切换到${next.label}`}
        className="flex w-full items-center justify-center rounded-xl px-3 py-2.5 text-slate-500 transition-colors hover:bg-white/70 hover:text-brand-800 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-200"
      >
        <current.Icon className="h-5 w-5 shrink-0" />
      </button>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="主题"
      className="mb-1 flex items-center gap-0.5 rounded-xl border border-white/60 bg-white/50 p-1 dark:border-white/10 dark:bg-white/5"
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = value === mode;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setThemeMode(value)}
            title={label}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs transition-colors",
              active
                ? "bg-brand-100 font-medium text-brand-800 shadow-sm dark:bg-brand-500/15 dark:text-brand-200"
                : "text-slate-500 hover:bg-white/70 hover:text-brand-800 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-200"
            )}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** 设置页「外观」分组的完整选项，带说明文案。 */
export function ThemePreference() {
  const mode = useThemeMode();

  return (
    <div
      role="radiogroup"
      aria-label="主题"
      className="mt-3 grid gap-2 sm:grid-cols-3"
    >
      {OPTIONS.map(({ value, label, hint, Icon }) => {
        const active = value === mode;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setThemeMode(value)}
            className={cn(
              "flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors",
              active
                ? "border-brand-400 bg-brand-50 dark:border-brand-400/60 dark:bg-brand-500/15"
                : "border-slate-200 bg-white/60 hover:border-brand-300 hover:bg-white/85 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-400/50 dark:hover:bg-white/10"
            )}
          >
            <span
              className={cn(
                "mt-0.5 shrink-0",
                active ? "text-brand-600 dark:text-brand-300" : "text-slate-400 dark:text-stone-500"
              )}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span
                className={cn(
                  "block text-sm font-medium",
                  active ? "text-brand-800 dark:text-brand-200" : "text-slate-700 dark:text-stone-200"
                )}
              >
                {label}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500 dark:text-stone-400">
                {hint}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
