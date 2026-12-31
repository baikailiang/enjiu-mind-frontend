"use client";

import { useEffect, useState } from "react";
import { ArrowUpDown, Boxes, Eye, HardDrive, Loader2, Server, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  Chip as BaseChip,
  Panel as BasePanel,
  PanelToolbar as BasePanelToolbar,
  type ChipTone,
} from "@/components/settings/section-ui";
import type {
  AiModel,
  ModelAuthorizationStatus,
  ModelSource,
  ModelType,
} from "@/types/model";

/** 用途的中文名。与后端 model_catalog 的 label 保持一致 */
export const MODEL_TYPE_LABEL: Record<ModelType, string> = {
  embedding: "向量模型",
  llm: "深度思考",
  vlm: "视觉理解",
  rerank: "重排序",
};

export const MODEL_TYPE_ICON: Record<ModelType, React.ReactNode> = {
  embedding: <Boxes className="h-5 w-5" aria-hidden />,
  llm: <Sparkles className="h-5 w-5" aria-hidden />,
  vlm: <Eye className="h-5 w-5" aria-hidden />,
  rerank: <ArrowUpDown className="h-5 w-5" aria-hidden />,
};

export const SOURCE_LABEL: Record<ModelSource, string> = {
  enterprise: "企业模型",
  local: "本地模型",
};

export const SOURCE_OPTIONS: { value: ModelSource | "all"; label: string }[] = [
  { value: "all", label: "全部来源" },
  { value: "enterprise", label: "企业模型" },
  { value: "local", label: "本地模型" },
];

export const AUTHORIZATION_LABEL: Record<ModelAuthorizationStatus, string> = {
  own: "本校自有",
  authorized: "企业已授权",
  revoked: "授权已撤回",
  none: "尚未授权",
  expired: "授权已过期",
};

/**
 * 学校管理端模型模块的视觉 token。
 *
 * 色值取自 `教育OS.html` 管理端原型（A02）与 `admin-shell`：
 * 纸绿内容区 #F3F6F4、深绿侧栏 #122E29 / 主色 #2C6B56、
 * 正文 #172A24 / #556861 / #7A8B84、绿色强调 #17654E / #EAF3EE、
 * 分割线 #DFE8E2 / #EAEFEC、警示 #9A6B22 / #FBF3E6、危险 #92382F / #FBEDEC。
 *
 * 只在这里做颜色映射，页面结构、间距、交互仍沿用原组件。
 */
const MODEL_CHIP_TONE: Record<ChipTone, string> = {
  brand:
    "!bg-[#EAF3EE] !text-[#17654E] dark:!bg-[#2C6B56]/25 dark:!text-[#BFD1CA]",
  gray:
    "!bg-[#F2F4F3] !text-[#7A8B84] dark:!bg-white/10 dark:!text-stone-400",
  green:
    "!bg-[#EAF3EE] !text-[#17654E] dark:!bg-[#2C6B56]/25 dark:!text-[#BFD1CA]",
  amber:
    "!bg-[#FBF3E6] !text-[#9A6B22] dark:!bg-amber-500/15 dark:!text-amber-300",
  violet:
    "!bg-[#EAF1F6] !text-[#31556B] dark:!bg-sky-500/15 dark:!text-sky-300",
  rose:
    "!bg-[#FBEDEC] !text-[#92382F] dark:!bg-rose-500/15 dark:!text-rose-300",
  sky:
    "!bg-[#EAF1F6] !text-[#31556B] dark:!bg-sky-500/15 dark:!text-sky-300",
};

/** 模型模块的状态标签：沿用 Chip 的尺寸与结构，只换管理端色系 */
export function Chip({
  tone = "gray",
  className,
  children,
}: {
  tone?: ChipTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <BaseChip tone={tone} className={cn(MODEL_CHIP_TONE[tone], className)}>
      {children}
    </BaseChip>
  );
}

// backdrop-blur 必须关掉：glass-panel 基类带 backdrop-filter，卡片会被提成合成层，
// 层内文字退回灰度抗锯齿，看起来发虚
export const MODEL_PANEL_CLASS =
  "border-[#DFE8E2] bg-white [backdrop-filter:none] shadow-none dark:border-white/10 dark:bg-[#111a16]";

/** 卡片壳：保留 Panel 的圆角 / 裁切，只把玻璃底换成白面板 */
export function Panel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <BasePanel className={cn(MODEL_PANEL_CLASS, className)}>{children}</BasePanel>
  );
}

export function PanelToolbar({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <BasePanelToolbar
      className={cn("!border-[#EAEFEC] dark:!border-white/10", className)}
    >
      {children}
    </BasePanelToolbar>
  );
}

export const MODEL_TH_CLASS =
  "whitespace-nowrap border-b border-[#EAEFEC] bg-[#F8FAF9] px-3.5 py-2.5 text-[12.5px] font-semibold tracking-wide text-[#556861] dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400";

export const MODEL_TD_CLASS =
  "border-b border-[#EAEFEC] px-3.5 py-2.5 text-[14px] text-[#172A24] dark:border-white/10 dark:text-stone-200";

export const MODEL_TR_CLASS =
  "transition-colors hover:bg-[#FAFCFB] dark:hover:bg-white/[0.04]";

/** 表格样式沿用 section-ui 的尺寸与边框结构，只替换为管理端色值 */
export const tableClass =
  "w-full border-collapse text-left [&>tbody>tr:last-child>td]:border-b-0";
export const thClass = MODEL_TH_CLASS;
export const tdClass = MODEL_TD_CLASS;
export const trClass = MODEL_TR_CLASS;

export const MODEL_PRIMARY_BUTTON_CLASS =
  "!bg-[#2C6B56] !text-white shadow-none hover:!bg-[#245A42] focus-visible:!ring-[#2C6B56]/40 dark:!bg-[#2C6B56] dark:hover:!bg-[#245A42]";

export const MODEL_OUTLINE_BUTTON_CLASS =
  "!border-[#DFE8E2] !bg-white !text-[#172A24] shadow-none hover:!border-[#C9D8CF] hover:!bg-[#F5F8F6] hover:!text-[#172A24] focus-visible:!ring-[#2C6B56]/30 dark:!border-white/10 dark:!bg-white/[0.04] dark:!text-stone-200 dark:hover:!border-white/20 dark:hover:!bg-white/10 dark:hover:!text-stone-100";

export const MODEL_DANGER_BUTTON_CLASS =
  "!border-transparent !bg-[#DC2626] !text-white shadow-none hover:!bg-[#B91C1C] hover:!text-white focus-visible:!ring-[#DC2626]/40 dark:!bg-[#DC2626] dark:!text-white dark:hover:!bg-[#B91C1C] dark:hover:!text-white";

export const MODEL_INPUT_CLASS =
  "!border-[#DFE8E2] !bg-white !text-[#172A24] placeholder:!text-[#9AA8A2] focus-visible:!border-[#2C6B56] focus-visible:!bg-white focus-visible:!ring-[#2C6B56]/25 dark:!border-white/10 dark:!bg-white/[0.04] dark:!text-stone-100 dark:placeholder:!text-stone-500 dark:focus-visible:!border-[#2C6B56] dark:focus-visible:!bg-white/[0.06]";

export const MODEL_SELECT_CONTENT_CLASS =
  "!border-[#DFE8E2] !bg-white !text-[#172A24] shadow-lg dark:!border-white/10 dark:!bg-[#111a16] dark:!text-stone-200";

export const MODEL_SELECT_ITEM_CLASS =
  "focus:!bg-[#EAF3EE] focus:!text-[#17654E] data-[state=checked]:!text-[#17654E] dark:focus:!bg-[#2C6B56]/25 dark:focus:!text-[#BFD1CA] dark:data-[state=checked]:!text-[#BFD1CA]";

export const MODEL_SWITCH_CLASS =
  "data-[state=checked]:!bg-[#2C6B56] data-[state=unchecked]:!bg-[#DFE8E2] [&>span]:!bg-white focus-visible:!ring-[#2C6B56]/40 dark:data-[state=unchecked]:!bg-white/20 dark:[&>span]:!bg-stone-100";

export const MODEL_SKELETON_CLASS =
  "border-[#DFE8E2] bg-white/70 dark:border-white/10 dark:bg-white/[0.06]";

/** 管理端通用加载态：延迟出现，避免快速接口返回时闪现占位内容 */
export function AdminLoading({
  label = "正在加载…",
  className,
}: {
  label?: string;
  className?: string;
}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 150);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("flex min-h-[200px] items-center justify-center", className)}
    >
      {visible ? (
        <span className="inline-flex items-center gap-2 text-[13px] text-[#556861] dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {label}
        </span>
      ) : null}
    </div>
  );
}

export const MODEL_BACK_LINK_CLASS =
  "inline-flex w-fit items-center gap-1 text-[13px] text-[#556861] hover:text-[#17654E] dark:text-stone-400 dark:hover:text-[#BFD1CA]";

export const MODEL_LINK_CLASS =
  "text-[#17654E] hover:underline dark:text-[#BFD1CA]";

export const MODEL_ERROR_NOTE_CLASS =
  "border-[#92382F]/20 bg-[#FBEDEC] text-[#92382F] dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300";

export const MODEL_WARN_NOTE_CLASS =
  "border-[#9A6B22]/20 bg-[#FBF3E6] text-[#9A6B22] dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300";

export const MODEL_INFO_NOTE_CLASS =
  "border-[#DFE8E2] bg-[#EAF3EE] text-[#245A42] dark:border-[#2C6B56]/30 dark:bg-[#2C6B56]/15 dark:text-[#BFD1CA]";

export const MODEL_MUTED_NOTE_CLASS =
  "border-[#EAEFEC] bg-[#F8FAF9] text-[#556861] dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300";

export function sourceChip(model: AiModel) {
  const isEnterprise = model.source === "enterprise";
  return (
    <Chip tone={isEnterprise ? "sky" : "gray"}>
      {isEnterprise ? (
        <Server className="h-3 w-3" aria-hidden />
      ) : (
        <HardDrive className="h-3 w-3" aria-hidden />
      )}
      {SOURCE_LABEL[model.source]}
    </Chip>
  );
}

export function authStatusChip(model: AiModel) {
  const status = model.authorization_status;
  const tone: ChipTone =
    status === "authorized"
      ? "green"
      : status === "own"
        ? "gray"
        : status === "expired" || status === "revoked"
          ? "rose"
          : "amber";
  return <Chip tone={tone}>{AUTHORIZATION_LABEL[status]}</Chip>;
}

/**
 * 列表中一眼判断「现在能不能用」。
 *
 * - 记录停用 → 已停用；
 * - 平台模型未获授权 / 授权失效 → 待授权 / 授权失效（不是「已启用」，
 *   那会让人误以为现在能用）；
 * - 其余 → 可使用。
 */
export function effectiveStatus(model: AiModel): {
  label: string;
  tone: ChipTone;
} {
  if (!model.enabled) return { label: "已停用", tone: "gray" };
  if (model.effective_enabled) return { label: "可使用", tone: "green" };
  if (model.source === "enterprise") {
    return model.authorization_status === "expired" || model.authorization_status === "revoked"
      ? { label: "授权失效", tone: "rose" }
      : { label: "待授权", tone: "amber" };
  }
  return { label: "不可用", tone: "amber" };
}

export function effectiveStatusChip(model: AiModel) {
  const status = effectiveStatus(model);
  return <Chip tone={status.tone}>{status.label}</Chip>;
}

/** 详情页四格中的一格 */
export function InfoCell({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-[#EAEFEC] bg-[#F8FAF9] px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.04]">
      <div className="text-[12px] text-[#7A8B84] dark:text-stone-400">{label}</div>
      <div className="mt-1 min-w-0 text-[14px] font-medium text-[#172A24] dark:text-stone-100">
        {children}
      </div>
    </div>
  );
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}
