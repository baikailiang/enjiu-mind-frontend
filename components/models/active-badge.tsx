import { Star } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * 「默认」标记：同一用途下标记为默认的模型。
 *
 * 默认的含义是「没有在别处配置时就用它」——比如知识库没有单独配置向量模型时，
 * 导入走的就是这枚徽标指的那条。卡片、弹窗里都要出现同一枚徽标，抽出来共用
 * 一份——说明文字里的那枚和它描述的卡片上那枚长得不一样的话，用户看不出说的
 * 是同一件事。
 */
export const ACTIVE_LABEL = "默认";

export function ActiveBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400",
        className,
      )}
    >
      <Star className="h-3 w-3 fill-emerald-500 text-emerald-500 dark:fill-emerald-400 dark:text-emerald-400" />
      {ACTIVE_LABEL}
    </span>
  );
}
