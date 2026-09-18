import { Palette, Settings } from "lucide-react";

import { ThemePreference } from "@/components/theme/theme-toggle";

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      {/* 页头的壳和已完成的页面保持一致，未开放的模块不该长得像另一个产品 */}
      <div className="glass-panel p-4 sm:p-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
          <Settings className="h-6 w-6 text-brand-600 dark:text-brand-300" />
          系统设置
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-stone-400">平台参数、成员与权限配置</p>
      </div>

      {/* 外观是目前唯一真正可配的一项，所以放在「开发中」占位块前面 */}
      <div className="glass-panel p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-base font-semibold text-brand-800 dark:text-brand-200">
          <Palette className="h-4 w-4 text-brand-600 dark:text-brand-300" />
          外观
        </h2>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-stone-400">
          选择界面主题。选「跟随系统」时会随操作系统的深浅色设置自动切换。
        </p>
        <ThemePreference />
      </div>

      <div className="glass-panel-dashed flex flex-col items-center justify-center px-6 py-20 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 dark:bg-brand-500/15">
          <Settings className="h-7 w-7 text-brand-600 dark:text-brand-300" />
        </div>
        <p className="text-sm font-medium text-slate-700 dark:text-stone-200">页面开发中</p>
        <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">该模块正在建设，敬请期待</p>
      </div>
    </div>
  );
}
