"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { getToken } from "@/lib/auth";

export default function RootPage() {
  const router = useRouter();

  // 登录态存在 localStorage，服务端渲染时读不到，只能在客户端分流：
  // 已登录进工作台，未登录才去登录页。此前这里无条件 redirect("/login")，
  // 导致登录后访问根路径又被丢回登录页。
  useEffect(() => {
    router.replace(getToken() ? "/dashboard" : "/login");
  }, [router]);

  return (
    <div className="flex h-screen items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-brand-600 dark:text-brand-300" />
    </div>
  );
}
