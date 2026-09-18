"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input, type InputProps } from "@/components/ui/input";

/**
 * 密钥类字段（API Key）的公共部分。模型中心和工作流面板各有一套输入框样式，
 * 但「怎么遮、怎么不惹浏览器」这件事只能有一份出处，所以遮蔽的 class 与
 * 显隐按钮放这里，两边共用。
 *
 * 为什么刻意不用 type="password"
 * ────────────────────────────
 * Chromium 的密码管理器会把页面上任何 password 类型的输入框都当成登录凭据候选。
 * 本站登录页保存过账号密码，所以填完 API Key、所在的弹窗/抽屉卸载
 * （password 输入框带着值从 DOM 里消失）之后，Chrome 判定「这个账号刚改了密码」，
 * 弹出「要更新 admin 的密码吗」。
 *
 * autoComplete="new-password" 挡不住这一幕：它只影响「要不要建议一个强密码」，
 * 只要元素还是 password 类型，就依然在密码管理器的管辖范围内。
 * 真正管用的办法是让它不再是密码字段。
 *
 * 做法
 * ────
 * type="text" + `-webkit-text-security: disc` 做视觉遮蔽：
 *   - 浏览器不再把它算作密码字段 → 不参与自动填充，也不再弹保存/更新密码
 *   - 遮挡效果还在（Chrome / Edge / Safari 全支持，Firefox 114+ 支持）
 *   - 不支持的浏览器上会退化为明文显示，对这种管理后台可以接受
 * 顺带配一个显隐按钮，用户能自己确认填进去的是什么。
 *
 * 空值时不遮：占位提示也会被 text-security 一起打码，遮住就变成一串圆点，
 * 等于没写。
 */

/** 遮蔽用的 class。非标准属性，靠 Tailwind 任意值写法下发；只在有值时加 */
export const SECRET_MASKED_CLASS = "[-webkit-text-security:disc]";

/** 显隐按钮。位置与尺寸由调用方给——两处的输入框高度不一样 */
export function SecretRevealButton({
  revealed,
  onToggle,
  className,
  iconClassName = "h-4 w-4",
}: {
  revealed: boolean;
  onToggle: () => void;
  className?: string;
  iconClassName?: string;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={onToggle}
      aria-label={revealed ? "隐藏密钥" : "显示密钥"}
      className={cn(
        "absolute top-1/2 -translate-y-1/2 rounded-md text-slate-400 transition-colors hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-stone-500 dark:hover:text-brand-300",
        className,
      )}
    >
      {revealed ? <EyeOff className={iconClassName} /> : <Eye className={iconClassName} />}
    </button>
  );
}

/**
 * 密钥输入框，按模型中心那套 ui/Input 的样式。
 *
 * 要换别的输入框样式时不用改这里：照这三条自己拼一个即可——
 * `type="text"` + `autoComplete="off"` + 有值时挂 `SECRET_MASKED_CLASS`，
 * 右边摆一枚 `SecretRevealButton`（工作流面板就是这么做的）。
 */
const SecretInput = React.forwardRef<HTMLInputElement, InputProps>(
  function SecretInput({ className, value, ...props }, ref) {
    const [revealed, setRevealed] = React.useState(false);
    const masked = !revealed && String(value ?? "").length > 0;

    return (
      <div className="relative">
        <Input
          {...props}
          ref={ref}
          // 这几项必须排在 {...props} 之后，确保调用方传进来也覆盖不掉
          type="text"
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={value}
          className={cn("pr-10", masked && SECRET_MASKED_CLASS, className)}
        />
        <SecretRevealButton
          revealed={revealed}
          onToggle={() => setRevealed((prev) => !prev)}
          className="right-2 p-1"
        />
      </div>
    );
  }
);
SecretInput.displayName = "SecretInput";

export { SecretInput };
