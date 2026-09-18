/**
 * 主题模式的单一出处：`light` / `dark` / `system`。
 *
 * 为什么不用 Context：主题可能被侧栏和设置页同时渲染，两处必须立刻同步。
 * 这里用一个模块级的外部 store 配 `useSyncExternalStore`，任何一处调用
 * `setThemeMode` 都会通知所有订阅者，不需要把 Provider 串进组件树。
 *
 * 为什么不做成 `next-themes`：那需要包一层 Provider 并改动根布局的渲染结构；
 * 这里的落点只有一个 class（`<html>` 上的 `.dark`），自己维护更省事，也没有新增依赖。
 *
 * 首帧由 `app/layout.tsx` 里的内联脚本负责（读同样的 localStorage key），
 * 所以从浅色切到深色刷新页面不会闪白；本模块只接管运行时的切换与同步。
 */

export type ThemeMode = "light" | "dark" | "system";

/** localStorage 的 key。和根布局内联脚本里的字符串必须保持一致。 */
export const THEME_STORAGE_KEY = "enjiu_theme";

const listeners = new Set<() => void>();

/** 已经解析过的模式，避免 `getSnapshot` 每次读一遍 localStorage */
let cached: ThemeMode | null = null;

/** 是否已经绑过系统偏好 / 跨标签页的监听 */
let bound = false;

/** 服务端不知道用户存了什么，统一输出「跟随系统」。
    `useSyncExternalStore` 会在水合后用客户端快照再渲染一次，
    因此这里返回常量是安全的，也不会产生水合不一致。 */
export const SERVER_THEME_MODE: ThemeMode = "system";

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

/** 订阅模式变化。返回值给 `useSyncExternalStore` 当退订函数。 */
export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前模式。读取失败（隐私模式禁用存储等）时按「跟随系统」处理。 */
export function getThemeMode(): ThemeMode {
  if (cached) return cached;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    /* 存储不可用：不抛错，退回跟随系统 */
  }
  cached = isThemeMode(raw) ? raw : "system";
  return cached;
}

/** 系统当前是否偏好深色 */
export function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolveDark(mode: ThemeMode): boolean {
  return mode === "system" ? systemPrefersDark() : mode === "dark";
}

/**
 * 把模式落到 `<html>` 的 `.dark` 上。
 *
 * `animate` 为真时先挂 `.theme-switching`（见 globals.css）再切、120ms 后摘掉：
 * 整站有几十处 `transition-colors`，不抑制的话切换瞬间会一起补间，
 * 观感是颜色缓慢扫过整屏，同时触发大量重绘。
 * 首帧那次传 false —— 此刻还没绘制，没有过渡可抑制。
 */
export function applyTheme(mode: ThemeMode, animate = true) {
  const el = document.documentElement;
  const dark = resolveDark(mode);
  if (el.classList.contains("dark") === dark) return;
  if (!animate) {
    el.classList.toggle("dark", dark);
    return;
  }
  el.classList.add("theme-switching");
  el.classList.toggle("dark", dark);
  window.setTimeout(() => el.classList.remove("theme-switching"), 120);
}

/** 切换模式：写存储 → 落 class → 通知订阅者。 */
export function setThemeMode(mode: ThemeMode) {
  cached = mode;
  try {
    // 「跟随系统」不写 key，这样默认状态和「从没设置过」是同一回事
    if (mode === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    /* 存不下也要能切，只是下次进来回到默认 */
  }
  applyTheme(mode);
  listeners.forEach((listener) => listener());
}

/**
 * 绑定两个运行时同步：
 *  1. 系统偏好变化 —— 仅在模式为「跟随系统」时生效，否则用户的手动选择会被系统覆盖；
 *  2. 跨标签页 —— 另一个标签页改了主题，这边跟着走。
 * 幂等：重复调用只绑定一次。返回退订函数。
 */
export function initThemeSync() {
  if (bound) return () => {};
  bound = true;

  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemChange = () => {
    if (getThemeMode() === "system") applyTheme("system");
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    cached = null;
    const mode = getThemeMode();
    applyTheme(mode);
    listeners.forEach((listener) => listener());
  };

  // 旧版 Safari 只有 addListener
  if (mq.addEventListener) mq.addEventListener("change", onSystemChange);
  else if (mq.addListener) mq.addListener(onSystemChange);
  window.addEventListener("storage", onStorage);

  return () => {
    if (mq.removeEventListener) mq.removeEventListener("change", onSystemChange);
    else if (mq.removeListener) mq.removeListener(onSystemChange);
    window.removeEventListener("storage", onStorage);
    bound = false;
  };
}
