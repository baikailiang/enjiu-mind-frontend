import type { Metadata } from "next";
import { DesktopLogin } from "./desktop-login";

export const metadata: Metadata = { title: "登录 Steplume 桌面端", referrer: "no-referrer" };

export default function DesktopLoginPage() {
  return <DesktopLogin />;
}
