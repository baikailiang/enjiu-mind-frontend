"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { getToken } from "@/lib/auth";
import { loadOrgContext } from "@/lib/org-context";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    setChecking(false);
    // 登录态确认后预热租户上下文（X-Tenant-Id 提示头与可见范围选择器的
    // 数据源）；失败静默——服务端有默认租户兜底，不阻塞任何页面
    void loadOrgContext();
  }, [router]);

  if (checking) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-brand-600 dark:text-brand-300" />
      </div>
    );
  }

  return <>{children}</>;
}
