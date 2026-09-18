"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * 厂商官方 logo。存放约定与模型弹窗里那份一致：`public/vendors/<厂商标识>.svg`
 * （也认 .png），文件名就是厂商目录里的 `vendor.value`——后端加一家厂商只要往
 * 这个目录丢一个文件，前端不用维护「厂商 → 图片」的映射表。
 *
 * svg 排在前面：现有厂商都备的是矢量图，先试 .png 会白挨一个 404 再回退。
 */
const VENDOR_LOGO_EXTS = [".svg", ".png"];

/** 缺图时的兜底底色。后端随时可能加新厂商，少一张图不该让这一格变成碎图标 */
const VENDOR_TINTS = [
  "bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-400",
  "bg-violet-100 dark:bg-violet-500/15 text-violet-700 dark:text-violet-400",
  "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  "bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300",
  "bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300",
  "bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400",
];

function vendorTint(value: string): string {
  let sum = 0;
  for (const ch of value) sum += ch.codePointAt(0) ?? 0;
  return VENDOR_TINTS[sum % VENDOR_TINTS.length];
}

/** 兜底标记里的字：中文取头一个字，英文名取前两位（OpenAI → OP） */
function vendorMark(label: string): string {
  const text = label.trim();
  if (!text) return "?";
  return /^[a-zA-Z]/.test(text) ? text.slice(0, 2).toUpperCase() : text.slice(0, 1);
}

/** sm 给分组标题那种小格子用，md 给卡片左上角那块用 */
const SIZE_STYLE = {
  sm: { box: "h-5 w-5", img: "h-5 w-5", text: "text-[11px]" },
  md: { box: "h-6 w-6", img: "h-6 w-6", text: "text-sm" },
} as const;

/**
 * 厂商 logo（模型中心的列表页用）。两种后缀都取不到就退回首字缩写色块——
 * 厂商目录是后端下发的，前端不能假定每一家都已经备好图。
 */
export function VendorLogo({
  value,
  label,
  size = "sm",
  className,
}: {
  /** 厂商标识，就是 logo 文件名（目录里的 `vendor.value`） */
  value: string;
  /** 厂商显示名，缺图时取它的首字缩写 */
  label: string;
  size?: keyof typeof SIZE_STYLE;
  className?: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const style = SIZE_STYLE[size];

  if (attempt >= VENDOR_LOGO_EXTS.length) {
    return (
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center rounded font-semibold",
          style.box,
          style.text,
          vendorTint(value),
          className,
        )}
      >
        {vendorMark(label)}
      </span>
    );
  }

  return (
    // 动态路径 + 需要 onError 兜底，这里用原生 img（和模型弹窗那处同一个理由）
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={attempt}
      src={`/vendors/${value}${VENDOR_LOGO_EXTS[attempt]}`}
      alt=""
      aria-hidden
      className={cn("shrink-0 rounded object-contain", style.img, className)}
      onError={() => setAttempt((n) => n + 1)}
    />
  );
}
