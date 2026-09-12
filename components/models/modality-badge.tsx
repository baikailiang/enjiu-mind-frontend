"use client";

import { Images, Type } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AiModel, Modality, ModelTypeCatalog } from "@/types/model";

/** 有标记的那两种模态。`Modality` 还含空串（未知），那种情况不渲染徽标 */
export type KnownModality = Exclude<Modality, "">;

/** 分类名，列表页的分组标题和徽标共用，免得两处叫法不一样 */
export const MODALITY_GROUP_LABELS: Record<KnownModality, string> = {
  text: "文本向量模型",
  multimodal: "多模态向量模型",
};

/** 模态未知的那一组。不写「文本」也不写「多模态」——猜一个比不标更糟 */
export const MODALITY_UNKNOWN_LABEL = "未标注分类";

/**
 * 向量模型的「文本 / 多模态」标记。
 *
 * 弹窗里的候选卡片和模型中心的列表卡片共用这一份文案与配色——同一件事在两处
 * 长得不一样，用户会以为是两回事。
 *
 * 两类各占一个色系，且都是实色：文本原来用的是 slate 灰，而灰在这套界面里是
 * 「没有分类」的意思（未标注那一组就是灰的），于是一眼扫过去只有多模态像个分类、
 * 文本像是漏标了。现在文本走 sky、多模态走 violet，冷暖分开，配上各自的图标
 * （文字 / 图片）和 ring 描边，不用读字也能分辨。
 *
 * `accent` 是同色系的渐变，给列表卡片顶部那条线和左上角图标块用——徽标只有一枚
 * 小标签，卡片多的时候还是要先找到它才知道是哪一类；整张卡带上色，扫一眼就分出来了。
 */
const MODALITY_META: Record<
  KnownModality,
  { label: string; icon: React.ReactNode; className: string; accent: string }
> = {
  text: {
    label: "文本",
    icon: <Type className="h-3 w-3" />,
    className: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/70",
    accent: "from-sky-500 to-blue-500",
  },
  multimodal: {
    label: "多模态",
    icon: <Images className="h-3 w-3" />,
    className:
      "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/70",
    accent: "from-violet-500 to-fuchsia-500",
  },
};

/** 列表卡片顶线与图标块的配色。模态未知时返回空，调用方退回用途本身的配色 */
export function modalityAccent(modality: Modality): string | undefined {
  return modality ? MODALITY_META[modality].accent : undefined;
}

/** 未知模态（手填的模型名目录里查不到）不渲染，猜一个比不标更糟 */
export function ModalityBadge({
  modality,
  className,
}: {
  modality: Modality;
  className?: string;
}) {
  if (!modality) return null;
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

/**
 * 分组标题左侧那枚小图标。
 *
 * 走实色渐变而不是徽标那身浅底：它是这一段的「段首标记」，和卡片顶部那条线
 * 同一个色，用户能把「标题下面这一批卡片」连成一组。弹窗下拉里的分组标题
 * 也用它，两处的分类看着才是同一套。
 */
export function ModalityGroupIcon({ modality }: { modality: KnownModality }) {
  const meta = MODALITY_META[modality];
  return (
    <span
      className={cn(
        "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-gradient-to-br text-white",
        meta.accent,
      )}
      aria-hidden
    >
      {meta.icon}
    </span>
  );
}

/**
 * 一条已登记模型算哪个分类。
 *
 * 优先用库里存的 `modality`；存量记录（这个字段之前建的那些）存的是空串，
 * 回厂商目录里按模型名反查一次。两处都查不到就是未知——手填的模型名目录里
 * 本来就没有。
 *
 * 列表页的分组和弹窗里「默认」的分组口径都走这里：后端按模态分默认组
 * （`_clear_other_defaults`），前端两处要是各算一套，提示就会和实际结果打架。
 */
export function resolveModality(
  model: Pick<AiModel, "modality" | "deploy_type" | "vendor" | "model_name">,
  catalog: ModelTypeCatalog | undefined,
): Modality {
  if (model.modality) return model.modality;
  const choices =
    model.deploy_type === "cloud"
      ? catalog?.vendors.find((v) => v.value === model.vendor)?.models
      : catalog?.local_models;
  return choices?.find((c) => c.value === model.model_name)?.modality ?? "";
}

/** 按模态分好的一组，`key` 为空串的那组是「认不出属于哪一类」 */
export interface ModalityGroup<T> {
  key: Modality;
  label: string;
  items: T[];
}

/**
 * 按模态分组，固定回「文本 / 多模态 / 未标注」三组（含空组，要不要显示由调用方定）。
 *
 * 列表页分的是已登记的模型、弹窗下拉里分的是目录里的候选，两处的顺序和叫法必须
 * 一致——同一件事在两个地方排得不一样，用户会以为是两套分类。
 */
export function groupByModality<T>(
  items: T[],
  modalityOf: (item: T) => Modality,
): ModalityGroup<T>[] {
  const groups: ModalityGroup<T>[] = [
    { key: "text", label: MODALITY_GROUP_LABELS.text, items: [] },
    { key: "multimodal", label: MODALITY_GROUP_LABELS.multimodal, items: [] },
    { key: "", label: MODALITY_UNKNOWN_LABEL, items: [] },
  ];
  for (const item of items) {
    const modality = modalityOf(item);
    (groups.find((g) => g.key === modality) ?? groups[2]).items.push(item);
  }
  return groups;
}