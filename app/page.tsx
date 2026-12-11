"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { getToken } from "@/lib/auth";
import { loadOrgContext } from "@/lib/org-context";
import { isOrgAdmin } from "@/lib/settings-sections";

export default function RootPage() {
  const router = useRouter();

  // 登录态存在 localStorage，服务端渲染时读不到，只能在客户端分流：
  // 组织管理员进学校管理端，普通成员进权限说明页，未登录才去登录页。
  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    let alive = true;
    void loadOrgContext().then((ctx) => {
      if (alive) router.replace(isOrgAdmin(ctx) ? "/admin" : "/no-access");
    });
    return () => {
      alive = false;
    };
  }, [router]);

  return (
    <div className="flex h-screen items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-brand-600 dark:text-brand-300" />
    </div>
  );
}
