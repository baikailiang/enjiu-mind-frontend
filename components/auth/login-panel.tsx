"use client";

import { useState } from "react";
import Image from "next/image";
import { Loader2 } from "lucide-react";

import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * 登录页视觉件：对齐蓝湖 00-2 / 00-3 / 00-4 / 00-5。
 *
 * 尺寸取自设计稿（1920×1080 画布、卡片 500×581）：卡片圆角 30、投影
 * 0 4 20 rgba(0,0,0,.06)，内部一列 400 宽，品牌 147×50，Tab 400×40
 * （选中项 130×34 白色胶囊），输入框/按钮 400×50 圆角 10。
 */

/** 设计稿字体是微软雅黑，登录页不跟随全站 Inter + Noto 的字体栈 */
const LOGIN_FONT = {
  fontFamily: '"Microsoft YaHei", "微软雅黑", system-ui, sans-serif',
} as const;

/** 输入框本体：#F5F5F5 浅灰底、无边框、左右内边距 20 */
export const LOGIN_FIELD =
  "h-[50px] w-full rounded-[10px] bg-[#F5F5F5] px-5 text-[14px] leading-5 text-[#333333] outline-none " +
  "transition-shadow placeholder:text-[#ADAFAE] focus:ring-2 focus:ring-[#4338CA]/20 " +
  "disabled:cursor-not-allowed disabled:opacity-60 " +
  "dark:bg-white/[0.06] dark:text-stone-200 dark:placeholder:text-stone-500 dark:focus:ring-[#8b7fff]/25";

/** 主按钮/次按钮的外形，登录页与桌面端确认页共用 */
export const LOGIN_PRIMARY_BUTTON =
  "flex h-[50px] w-full items-center justify-center gap-2 rounded-[10px] text-[14px] leading-[18px] " +
  "text-white transition-colors";
export const LOGIN_PRIMARY_BUTTON_IDLE =
  "bg-[#222222] hover:bg-[#3a3a3a] active:bg-[#111111] " +
  "dark:bg-[#eef2fa] dark:text-[#10131a] dark:hover:bg-white dark:active:bg-[#dde4f2]";
/** 设计稿空态是 #CCCCCC 灰底，不是常见的半透明黑 */
export const LOGIN_PRIMARY_BUTTON_OFF = "cursor-default bg-[#CCCCCC]";

const iconMask = (src: string, color: string): React.CSSProperties => {
  const url = `url(${src})`;
  return {
    backgroundColor: color,
    maskImage: url,
    WebkitMaskImage: url,
    maskSize: "100% 100%",
    WebkitMaskSize: "100% 100%",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
    maskPosition: "center",
    WebkitMaskPosition: "center",
  };
};

/** 卡片：500×581、圆角 30、投影 0 4 20 rgba(0,0,0,.06) */
export function LoginCard({
  children,
  className,
  minHeight = 581,
}: {
  children: React.ReactNode;
  className?: string;
  /** 登录/扫码/成功三态固定 581；加载与无效请求没有设计稿，收缩到内容高度 */
  minHeight?: number;
}) {
  return (
    <section
      style={{ ...LOGIN_FONT, minHeight }}
      className={cn(
        "flex w-full max-w-[500px] flex-col items-center rounded-[30px] bg-white",
        "px-6 pt-[67px] pb-[66px] shadow-[0_4px_20px_rgba(0,0,0,0.06)]",
        "dark:bg-[#15171c] dark:shadow-[0_4px_20px_rgba(0,0,0,0.5)] sm:px-[50px]",
        className
      )}
    >
      {children}
    </section>
  );
}

/** 品牌区：渐变圆环 50×50 + 字标，间距 15 */
export function LoginBrand() {
  return (
    <div className="flex items-center justify-center gap-[15px]">
      <Image
        src="/login-logo.png"
        alt=""
        width={50}
        height={50}
        priority
        className="h-[50px] w-[50px] object-contain"
      />
      <span className="text-[36px] font-bold leading-[44px] tracking-[0.01em] text-[#222222] dark:text-stone-100">
        {APP_NAME}
      </span>
    </div>
  );
}

export type LoginTabKey = "wechat" | "dingtalk" | "account";

const TABS: { key: LoginTabKey; label: string; icon: string; color: string }[] = [
  { key: "wechat", label: "微信", icon: "/login-wechat.svg", color: "#09BB07" },
  { key: "dingtalk", label: "钉钉", icon: "/login-dingtalk.svg", color: "#005FFF" },
  { key: "account", label: "账号", icon: "/login-account.svg", color: "#333333" },
];

/** 三段胶囊 Tab：400×40 底槽 + 130×34 选中白胶囊，图标 18、文字 14 */
export function LoginTabs({
  value,
  onChange,
}: {
  value: LoginTabKey;
  onChange: (key: LoginTabKey) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="登录方式"
      className="mt-10 flex h-10 w-full gap-[2px] rounded-full bg-[#F0F0F0] p-[3px] dark:bg-white/[0.08]"
    >
      {TABS.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={cn(
              "flex h-[34px] flex-1 items-center justify-center gap-[5px] rounded-full text-[14px] leading-4 transition-colors",
              active
                ? "bg-white text-[#333333] shadow-[0_2px_6px_rgba(0,0,0,0.08)] dark:bg-white/[0.16] dark:text-stone-100"
                : "text-[#999999] hover:text-[#666666] dark:text-stone-500 dark:hover:text-stone-300"
            )}
          >
            <span
              aria-hidden
              className="block h-[18px] w-[18px] shrink-0"
              style={iconMask(tab.icon, active ? tab.color : "#999999")}
            />
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** Tab 下方面板：与 Tab 间距 50，设计稿内容高 200 */
export function LoginPanel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("mt-[50px] w-full", className)}>{children}</div>;
}

/** 密码框：右侧 20×20 明/暗文切换图标，点击区 20×50 贴在右内边距上 */
export function LoginPasswordInput({
  id,
  name = "password",
  value,
  onChange,
  disabled,
  invalid,
  placeholder = "请输入登录密码",
  autoComplete = "current-password",
}: {
  id: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className={cn(LOGIN_FIELD, "pr-[50px]", invalid && "ring-2 ring-red-300 dark:ring-red-800")}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "隐藏密码" : "显示密码"}
        aria-pressed={visible}
        className="absolute inset-y-0 right-5 grid w-5 place-items-center text-[#999999] transition-colors hover:text-[#555555] focus:outline-none disabled:opacity-50 dark:text-stone-500 dark:hover:text-stone-300"
      >
        <span
          aria-hidden
          className="block h-5 w-5"
          style={iconMask(visible ? "/login-eye-on.svg" : "/login-eye-off.svg", "currentColor")}
        />
      </button>
    </div>
  );
}

/** 微信/钉钉扫码占位：设计稿里就是一张 200×200 二维码，没有说明文字 */
export function LoginQr({ name }: { name: string }) {
  return (
    <Image
      src="/login-qr.png"
      alt={`${name}扫码登录`}
      width={200}
      height={200}
      className="mx-auto block h-[200px] w-[200px]"
    />
  );
}

/** 单点登录入口：14px #4338CA，与内容区间距 50；仅样式，不做业务 */
export function LoginSso({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-[50px] text-[14px] leading-[18px] text-[#4338CA] transition-opacity hover:opacity-75 dark:text-[#8b7fff]"
    >
      使用单点登录（SSO）
    </button>
  );
}

/** 错误提示：设计稿没有错误态，用最小侵入的居中红字，不改变卡片宽度 */
export function LoginError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-3 text-center text-[13px] leading-5 text-[#B44236] dark:text-red-300">
      {children}
    </p>
  );
}

/** 主操作按钮 */
export function LoginButton({
  children,
  busy,
  disabled,
  type = "submit",
  onClick,
  className,
  idle = LOGIN_PRIMARY_BUTTON_IDLE,
}: {
  children: React.ReactNode;
  busy?: boolean;
  disabled?: boolean;
  type?: "submit" | "button";
  onClick?: () => void;
  className?: string;
  idle?: string;
}) {
  const off = busy || disabled;
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={off}
      className={cn(
        LOGIN_PRIMARY_BUTTON,
        off ? LOGIN_PRIMARY_BUTTON_OFF : idle,
        "dark:disabled:bg-white/[0.16]",
        className
      )}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
