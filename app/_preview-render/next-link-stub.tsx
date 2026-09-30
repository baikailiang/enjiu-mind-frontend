/**
 * 预览用：`next/link` 退化成普通 `<a>`。
 *
 * className 原样透传，所以样式与真实渲染一致；只是点击不会走客户端路由。
 */
import type { ReactNode } from "react";

export default function Link({
  href,
  children,
  ...rest
}: {
  href: string | { pathname?: string };
  children?: ReactNode;
} & Record<string, unknown>) {
  const to = typeof href === "string" ? href : (href?.pathname ?? "#");
  return (
    <a href={to} {...(rest as Record<string, unknown>)}>
      {children}
    </a>
  );
}
