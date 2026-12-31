import type { Metadata } from "next";
import { DesktopLogin } from "./desktop-login";

const schoolName = (process.env.NEXT_PUBLIC_SCHOOL_NAME || "").trim();

export const metadata: Metadata = { title: schoolName ? `登录 ${schoolName} 桌面端` : "登录 Steplume 桌面端", referrer: "no-referrer" };

export default function DesktopLoginPage() {
  return <DesktopLogin />;
}
