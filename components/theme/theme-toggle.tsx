"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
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
 *
 * 展开时是三段式切换；折叠成 64px 导轨时放不下三段，退化为「点一下换一个」的单按钮。
 *
 * `compact` 是给侧栏底部工具行用的：只留那枚「点一下换一个」的图标按钮（30px 方块），
 * 三个模式仍可依次循环到，完整的三段式选择在「设置 → 外观」里。
 *
 * ⚠️ 折叠**只对桌面生效** —— 窄屏下侧栏是抽屉、恒为展开态，
 * 所以这里两个形态都用响应式类控制显隐（`lg:`），而不是用 `if (collapsed)` 二选一，
 * 否则在桌面折叠过之后再缩窄窗口，抽屉里会只剩一个图标按钮。
 */
export function SidebarThemeToggle({
  collapsed,
  compact = false,
}: {
  collapsed: boolean;
  /** 只渲染单图标循环按钮，供侧栏底部工具行使用 */
  compact?: boolean;
}) {
  const mode = useThemeMode();
  const current = OPTIONS.find((option) => option.value === mode) ?? OPTIONS[2];
  const next = OPTIONS[(OPTIONS.indexOf(current) + 1) % OPTIONS.length];

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => setThemeMode(next.value)}
        title={`主题：${current.label}（点击切换到${next.label}）`}
        aria-label={`主题：${current.label}，点击切换到${next.label}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/70 hover:text-slate-700 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
      >
        <current.Icon className="h-[18px] w-[18px] shrink-0" />
      </button>
    );
  }

  return (
    <>
      {/* 折叠导轨（仅桌面） */}
      <button
        type="button"
        onClick={() => setThemeMode(next.value)}
        title={`主题：${current.label}（点击切换到${next.label}）`}
        aria-label={`主题：${current.label}，点击切换到${next.label}`}
        className={cn(
          "w-full items-center justify-center rounded-xl px-3 py-2.5 text-slate-500 transition-colors hover:bg-white/70 hover:text-brand-800 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-200",
          collapsed ? "hidden lg:flex" : "hidden",
        )}
      >
        <current.Icon className="h-5 w-5 shrink-0" />
      </button>

      {/* 三段式：窄屏恒显示 */}
      <div
        role="radiogroup"
        aria-label="主题"
        className={cn(
          "mb-1 items-center gap-0.5 rounded-xl border border-white/60 bg-white/50 p-1 dark:border-white/10 dark:bg-white/5",
          collapsed ? "flex lg:hidden" : "flex",
        )}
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
    </>
  );
}

/** 紧凑三态主题控件：账号弹框和需要内联切换主题的场景使用。 */
export function ThemeModeSegmented({ className }: { className?: string }) {
  const mode = useThemeMode();
  // 弹框里把「跟随系统」放第一位：它是默认值，也最不需要用户做决定。
  const ordered = [OPTIONS[2], OPTIONS[0], OPTIONS[1]];

  return (
    <div
      role="radiogroup"
      aria-label="主题"
      className={cn(
        "flex items-center gap-1 rounded-xl border border-white/60 bg-white/50 p-1 dark:border-white/10 dark:bg-white/5",
        className,
      )}
    >
      {ordered.map(({ value, label, Icon }) => {
        const active = value === mode;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            title={label}
            onClick={() => setThemeMode(value)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs transition-colors",
              active
                ? "bg-brand-100 font-medium text-brand-800 shadow-sm dark:bg-brand-500/15 dark:text-brand-200"
                : "text-slate-500 hover:bg-white/70 hover:text-brand-800 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-200",
            )}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** 主题预览缩略图：用小色块模拟界面观感，选中与否一眼可辨 */
function ThemePreview({ value }: { value: ThemeMode }) {
  const light = (
    <div className="flex h-full w-full gap-1 rounded-[4px] bg-[#f4f1e8] p-1">
      <div className="w-1/4 rounded-[2px] bg-white/90" />
      <div className="flex flex-1 flex-col gap-1">
        <div className="h-2 w-3/4 rounded-[2px] bg-white/90" />
        <div className="h-3 w-full rounded-[2px] bg-white/70" />
      </div>
    </div>
  );
  const dark = (
    <div className="flex h-full w-full gap-1 rounded-[4px] bg-[#111a26] p-1">
      <div className="w-1/4 rounded-[2px] bg-white/15" />
      <div className="flex flex-1 flex-col gap-1">
        <div className="h-2 w-3/4 rounded-[2px] bg-white/15" />
        <div className="h-3 w-full rounded-[2px] bg-white/10" />
      </div>
    </div>
  );
  if (value === "light") return light;
  if (value === "dark") return dark;
  // 跟随系统：左右对半分，直接表达「二选一自动切换」
  return (
    <div className="flex h-full w-full gap-px">
      <div className="w-1/2 overflow-hidden rounded-l-[4px]">{light}</div>
      <div className="w-1/2 overflow-hidden rounded-r-[4px]">{dark}</div>
    </div>
  );
}

/** 设置页「外观」分区的主题选择卡片 */
export function ThemePreference({ className }: { className?: string }) {
  const mode = useThemeMode();

  return (
    <div role="radiogroup" aria-label="主题" className={cn("grid gap-3 sm:grid-cols-3", className)}>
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
              "group relative rounded-xl border p-3 text-left transition-all",
              active
                ? "border-brand-400 bg-brand-50/60 shadow-sm dark:border-brand-400/60 dark:bg-brand-500/10"
                : "border-slate-200 bg-white/60 hover:border-brand-300 hover:bg-white/85 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-400/50 dark:hover:bg-white/10",
            )}
          >
            {/* 预览区 */}
            <div className="h-14 w-full overflow-hidden rounded-lg border border-slate-200/60 dark:border-white/10">
              <ThemePreview value={value} />
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <Icon
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  active ? "text-brand-600 dark:text-brand-300" : "text-slate-400 dark:text-stone-500",
                )}
                aria-hidden
              />
              <span
                className={cn(
                  "text-sm font-medium",
                  active ? "text-brand-800 dark:text-brand-200" : "text-slate-700 dark:text-stone-200",
                )}
              >
                {label}
              </span>
              {active ? (
                <span
                  className="ml-auto inline-flex h-4 w-4 items-center justify-center rounded-full bg-brand-600 text-white dark:bg-brand-500"
                  aria-hidden
                >
                  <Check className="h-2.5 w-2.5" />
                </span>
              ) : null}
            </div>
            <span className="mt-0.5 block text-xs text-slate-400 dark:text-stone-500">{hint}</span>
          </button>
        );
      })}
    </div>
  );
}
