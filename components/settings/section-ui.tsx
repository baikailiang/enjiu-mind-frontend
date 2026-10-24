"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { MoreHorizontal, X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * 设置四分区的共享展示组件。
 *
 * 放在一个文件里而不是拆成七个：它们共同构成**一套设计语言**
 * （指标条 / 头像 / 标签 / 空态 / 批量条 / 抽屉），一起看才不容易走偏。
 * 拆散之后很容易出现「用户页的标签是圆的、角色页是方的」这种漂移。
 *
 * 四个分区（用户 / 组织 / 角色 / 审计）都从这里取零件，
 * 保证同一类信息在全站长得一样。
 */

// ── 指标条 ──────────────────────────────────────────────────────────────────

/** 指标条容器：窄屏两列，宽屏四列 */
export function StatStrip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 lg:grid-cols-4", className)}>{children}</div>
  );
}

/**
 * 单个指标卡。
 *
 * `tone="warn"` 用于**需要被注意的异常值**（如「未加入组织」的人数）——
 * 这类数字放在列表里根本看不出来，提到指标条上才有人管。
 */
export function StatTile({
  label,
  value,
  tone = "normal",
}: {
  label: string;
  value: React.ReactNode;
  tone?: "normal" | "warn";
}) {
  return (
    <div className="rounded-xl border border-white/70 bg-white/75 px-4 py-3.5 shadow-warm dark:border-white/10 dark:bg-white/[0.04]">
      <div
        className={cn(
          "text-[28px] font-semibold tabular-nums leading-none tracking-tight",
          tone === "warn"
            ? "text-amber-700 dark:text-amber-300"
            : "text-slate-800 dark:text-stone-100",
        )}
      >
        {value}
      </div>
      <div className="mt-1.5 text-[12.5px] text-slate-500 dark:text-stone-400">{label}</div>
    </div>
  );
}

// ── 首字母头像 ──────────────────────────────────────────────────────────────

/** 按 id 取色，保证同一个用户在任何页面都是同一个颜色 */
const AVATAR_TONES = [
  "bg-brand-600",
  "bg-violet-500",
  "bg-teal-600",
  "bg-amber-600",
  "bg-fuchsia-600",
];

export function UserAvatar({
  name,
  id,
  size = "md",
  className,
}: {
  name: string;
  /** 用于取色；没有 id 时按用户名哈希 */
  id?: number;
  size?: "sm" | "md";
  className?: string;
}) {
  const seed = id ?? name.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const tone = AVATAR_TONES[Math.abs(seed) % AVATAR_TONES.length];
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[10px] font-semibold text-white",
        size === "sm" ? "h-7 w-7 text-[12px]" : "h-9 w-9 text-[13px]",
        tone,
        className,
      )}
    >
      {initial}
    </span>
  );
}

// ── 标签 ────────────────────────────────────────────────────────────────────

export type ChipTone = "brand" | "gray" | "green" | "amber" | "violet" | "rose" | "sky";

const CHIP_TONE: Record<ChipTone, string> = {
  brand: "bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-brand-200",
  gray: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  violet: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  sky: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
};

export function Chip({
  tone = "gray",
  children,
  className,
}: {
  tone?: ChipTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium",
        CHIP_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** 状态圆点。和文字一起用，避免只靠颜色传达状态（色盲友好） */
export function StatusDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block h-2 w-2 rounded-full", on ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600")}
    />
  );
}

// ── 空态 ────────────────────────────────────────────────────────────────────

/**
 * 空态：不只是一句「暂无数据」，而是**告诉用户下一步该做什么**。
 * `action` 给一个主操作按钮，绝大多数空态都应该有。
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300/70 px-6 py-12 text-center dark:border-white/10",
        className,
      )}
    >
      {icon ? (
        <div className="mb-1.5 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
          {icon}
        </div>
      ) : null}
      <p className="text-[15px] font-medium text-slate-700 dark:text-stone-200">{title}</p>
      {description ? (
        <p className="max-w-md text-balance text-[13px] leading-relaxed text-slate-500 dark:text-stone-400">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-2.5">{action}</div> : null}
    </div>
  );
}

// ── 批量操作条 ──────────────────────────────────────────────────────────────

/**
 * 批量操作条：**只在勾选了行之后出现**，不占常驻空间。
 * 挂在列表底部而不是悬浮 —— 悬浮会盖住最后几行，管理员正要点它们。
 */
export function BatchBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: React.ReactNode;
}) {
  if (count <= 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-brand-200/70 bg-brand-50/80 px-3.5 py-3 dark:border-brand-500/25 dark:bg-brand-500/10">
      <span className="text-[13px] font-medium text-brand-800 dark:text-brand-200">
        已选 {count} 项
      </span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      <button
        type="button"
        onClick={onClear}
        className="ml-auto rounded-lg px-2 py-1 text-[13px] text-brand-700 transition-colors hover:bg-white/70 dark:text-brand-300 dark:hover:bg-white/10"
      >
        取消选择
      </button>
    </div>
  );
}

// ── 卡片壳 ──────────────────────────────────────────────────────────────────

/** 分区内容的统一卡片壳（表头 / 表格 / 批量条都塞在里面） */
export function Panel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("glass-panel overflow-hidden p-0", className)}>{children}</div>
  );
}

/** 卡片内的工具栏。搜索/筛选靠左，主操作靠右；窄屏自动换行 */
export function PanelToolbar({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 border-b border-slate-100/80 px-3.5 py-3 dark:border-white/10",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** 表格样式：仅下边框、行 hover、无斑马纹 */
export const tableClass = "w-full border-collapse text-left";
export const thClass =
  "whitespace-nowrap border-b border-slate-100/80 px-3.5 py-2.5 text-[12.5px] font-semibold tracking-wide text-slate-500 dark:border-white/10 dark:text-stone-400";
export const tdClass =
  "border-b border-slate-100/60 px-3.5 py-2.5 text-[14px] text-slate-600 last:border-0 dark:border-white/5 dark:text-stone-300";
export const trClass =
  "transition-colors hover:bg-white/70 dark:hover:bg-white/[0.04]";

// ── 右侧详情抽屉 ────────────────────────────────────────────────────────────

/**
 * 右侧滑入的详情抽屉。
 *
 * 为什么不用居中弹窗：详情内容长（基本信息 + 组织 + 授权 + 操作记录），
 * 居中弹窗要么被撑得很高、要么内部再滚一层，读起来断断续续；
 * 抽屉贴边、整高、纵向滚动，更接近「翻看一份资料」的体感。
 *
 * 窄屏整宽（390px 屏上留不出侧边），桌面 392px。
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  subtitle,
  headerExtra,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** 标题右侧的补充信息（如状态标签） */
  headerExtra?: React.ReactNode;
  /** 按详情内容复杂度覆盖抽屉宽度；默认 424px */
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#152238]/35 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 dark:bg-black/60" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-white/70 bg-[#fffdfa]/97 backdrop-blur-xl sm:w-[424px] dark:border-white/10 dark:bg-[#131c28]/97",
            "data-[state=open]:animate-in data-[state=closed]:animate-out",
            "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right",
            "duration-200",
            className,
          )}
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-slate-100/80 px-4 py-4 dark:border-white/10">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="truncate text-[17px] font-semibold text-slate-800 dark:text-stone-100">
                {title}
              </DialogPrimitive.Title>
              {subtitle ? (
                <DialogPrimitive.Description className="mt-1 truncate text-[12.5px] text-slate-500 dark:text-stone-400">
                  {subtitle}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {headerExtra}
            <DialogPrimitive.Close
              aria-label="关闭"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
            >
              <X className="h-[18px] w-[18px]" />
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-[18px]">
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** 抽屉里的一组信息。`title` 为空时不渲染标题行 */
export function SheetSection({
  title,
  children,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "border-b border-slate-100/80 pb-3.5 last:border-0 last:pb-0 dark:border-white/10",
        className,
      )}
    >
      {title ? (
        <h3 className="mb-2.5 text-[12px] font-semibold tracking-wide text-slate-500 dark:text-stone-400">
          {title}
        </h3>
      ) : null}
      {children}
    </section>
  );
}

/** 抽屉里的「标签 : 值」两列 */
export function SheetField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[92px_1fr] gap-x-3 gap-y-2 text-[13.5px]">
      <span className="text-slate-500 dark:text-stone-400">{label}</span>
      <span className="min-w-0 text-slate-700 dark:text-stone-200">{children}</span>
    </div>
  );
}

// ── 行内「⋯」菜单 ───────────────────────────────────────────────────────────

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
  /** danger 用于不可逆操作（删除、停用），颜色提示风险 */
  tone?: "normal" | "danger";
  disabled?: boolean;
}

/**
 * 表格行尾的「⋯」菜单。
 *
 * **用 Portal 渲染而不是就地绝对定位**：卡片壳带 `overflow-hidden`
 * （为了圆角裁切），就地定位的菜单会被裁掉一半。挂到 body 上并按触发按钮
 * 的位置 fixed 定位，就不受任何祖先的裁切影响。
 *
 * 项目里没装 `@radix-ui/react-dropdown-menu`，所以手写一个 —— 需求很窄
 * （只有一个触发器 + 一列菜单项），不值得为它引一个依赖。
 */
export function RowMenu({ items, label = "更多操作" }: { items: RowMenuItem[]; label?: string }) {
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState<{ top: number; right: number } | null>(null);
  const btnRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!open) return;

    const place = () => {
      const rect = btnRef.current?.getBoundingClientRect();
      if (!rect) return;
      // 靠近视口底部时向上弹，避免菜单被屏幕边缘截断
      const estimated = items.length * 36 + 12;
      const openUp = rect.bottom + estimated > window.innerHeight;
      setPos({
        top: openUp ? rect.top - estimated - 4 : rect.bottom + 4,
        right: Math.max(8, window.innerWidth - rect.right),
      });
    };
    place();

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (btnRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.("[data-row-menu]")) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    // 滚动时菜单位置会失效，直接关掉最省心（比跟着滚更可预期）
    const onScroll = () => setOpen(false);

    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, items.length]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
      >
        <MoreHorizontal className="h-[18px] w-[18px]" />
      </button>

      {open && pos
        ? createPortal(
            <div
              data-row-menu
              role="menu"
              style={{ position: "fixed", top: pos.top, right: pos.right }}
              className="z-[60] w-44 rounded-xl border border-white/70 bg-[#fffdfa]/98 p-1 shadow-warm-lg backdrop-blur-xl dark:border-white/10 dark:bg-[#131c28]/98"
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  className={cn(
                    "flex w-full items-center rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                    item.tone === "danger"
                      ? "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                      : "text-slate-600 hover:bg-brand-50 hover:text-brand-700 dark:text-stone-300 dark:hover:bg-brand-500/15 dark:hover:text-brand-300",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
