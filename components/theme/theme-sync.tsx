"use client";

import { useEffect } from "react";

import { initThemeSync } from "@/lib/theme";

/**
 * 主题运行时同步的宿主：挂上「系统偏好变化」和「跨标签页同步」两个监听。
 *
 * 不渲染任何 DOM。放在根布局里是为了让它在所有页面都存在——
 * 侧栏和设置页的控件只在各自的页面里，登录页两者都没有，
 * 而登录页同样需要跟随系统主题变化。
 */
export function ThemeSync() {
  useEffect(() => initThemeSync(), []);
  return null;
}
