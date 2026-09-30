import { redirect } from "next/navigation";

import { SETTINGS_DEFAULT_KEY } from "@/lib/settings-sections";

/**
 * `/settings` 本身不放内容 —— 侧边栏的「系统设置」指到这里，
 * 统一落到第一个分区。保留这个路径是为了老链接和书签不失效。
 *
 * 分区导航在全局侧边栏（`components/layout/sidebar.tsx`），不在页面里。
 */
export default function Page() {
  redirect(`/settings/${SETTINGS_DEFAULT_KEY}`);
}
