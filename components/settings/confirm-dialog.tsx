"use client";

import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * 轻量确认弹窗：替代原生 window.confirm 的现代化版本。
 *
 * 用受控模式（open/onOpenChange）而不是触发器，调用方在异步动作前
 * setState 打开、拿到结果再继续 —— 和原生 confirm 的心智模型一致，
 * 但样式、文案、危险态都可控。
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText = "确认",
  cancelText = "取消",
  destructive = false,
  busy = false,
  variant = "default",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
  /** 危险操作（删除/停用）确认按钮走红色 */
  destructive?: boolean;
  /** 确认中的加载态：期间禁用两个按钮，防重复提交 */
  busy?: boolean;
  /** admin：学校管理端弹窗（520px 卡片 / 18px 标题 / 胶囊按钮，对齐原型） */
  variant?: "default" | "admin";
  onConfirm: () => void;
}) {
  const isAdmin = variant === "admin";

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        showClose={!isAdmin}
        className={
          isAdmin
            ? // 用 inset + margin:auto 居中，替掉 translate(-50%,-50%)：
              // 半像素平移会让 Windows 上的 13px 文中发虚
              "font-admin !left-0 !top-0 !right-0 !bottom-0 !translate-x-0 !translate-y-0 m-auto h-fit max-w-[520px] rounded-[14px] border-[#DFE8E2] bg-white p-[24px_26px_22px] shadow-[0_6px_22px_rgba(21,47,39,0.10)] backdrop-blur-none dark:border-white/10 dark:bg-[#131c28]"
            : "max-w-sm"
        }
      >
        <DialogHeader className={isAdmin ? "mb-2 gap-0" : undefined}>
          <DialogTitle
            className={
              isAdmin ? "text-[18px] font-bold text-[#172A24] dark:text-stone-100" : undefined
            }
          >
            {title}
          </DialogTitle>
          {description ? (
            <DialogDescription
              className={
                isAdmin
                  ? "text-[13px] leading-[1.75] text-[#556861] dark:text-stone-300"
                  : undefined
              }
            >
              {description}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <div
          className={
            isAdmin
              ? "mt-[18px] flex flex-wrap justify-end gap-[9px]"
              : "mt-5 flex justify-end gap-2"
          }
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => onOpenChange(false)}
            className={
              isAdmin
                ? "h-[34px] rounded-[17px] border-[#DFE8E2] bg-white px-[15px] text-[13px] font-normal text-[#172A24] backdrop-blur-none hover:bg-[#F5F8F6] dark:border-white/15 dark:bg-transparent dark:text-stone-200 dark:hover:bg-white/[0.06]"
                : undefined
            }
          >
            {cancelText}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={onConfirm}
            className={
              isAdmin
                ? cn(
                    "h-[34px] rounded-[17px] px-[15px] text-[13px] font-normal",
                    destructive
                      ? "bg-[#92382F] text-white hover:bg-[#7E2E26]"
                      : "bg-[#17654E] text-white hover:bg-[#0F573F]",
                  )
                : undefined
            }
          >
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {confirmText}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
