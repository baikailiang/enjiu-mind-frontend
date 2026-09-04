"use client";

import { Images, Type } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Modality } from "@/types/model";

/**
 * 向量模型的「文本 / 多模态」标记。
 *
 * 弹窗里的候选卡片和模型中心的列表卡片共用这一份文案与配色——同一件事在两处
 * 长得不一样，用户会以为是两回事。
 */
const MODALITY_META: Record<
  Modality,
  { label: string; icon: React.ReactNode; className: string }
> = {
  text: {
    label: "文本",
    icon: <Type className="h-3 w-3" />,
    className: "bg-slate-100 text-slate-600",
  },
  multimodal: {
    label: "多模态",
    icon: <Images className="h-3 w-3" />,
    className: "bg-indigo-50 text-indigo-700",
  },
};

/** 一句话解释这两个标记的差别，跟在候选列表下面 */
export const MODALITY_HINT =
  "标「多模态」的能直接把图片转成向量；标「文本」的只吃文本，图片会先由视觉模型描述成文字再入库。";

export function ModalityBadge({
  modality,
  className,
}: {
  modality: Modality;
  className?: string;
}) {
  const meta = MODALITY_META[modality];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
        meta.className,
        className,
      )}
    >
      {meta.icon}
      {meta.label}
    </span>
  );
}
