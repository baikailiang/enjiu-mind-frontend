"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/settings/section-ui";
import { cachedOrgContext, loadOrgContext, type OrgContext } from "@/lib/org-context";
import { isOrgAdmin } from "@/lib/settings-sections";

/**
 * 学校管理端的权限门。
 *
 * 与设置页、后端 `require_org_admin` 同一口径：
 * 平台超管，或本组织成员表里的 owner / admin。
 *
 * 没有权限时停留在当前页并给出明确提示，不做自动跳转 ——
 * 自动 redirect 会让「权限刚被收回」的账号在管理端和客户端之间来回弹，
 * 也不利于用户理解发生了什么。返回工作台由用户自己点。
 */
export function AdminGuard({ children }: { children: React.ReactNode }) {
  const initial = cachedOrgContext();
  const [ctx, setCtx] = useState<OrgContext | null>(initial);
  const [loading, setLoading] = useState(initial === null);

  useEffect(() => {
    let alive = true;
    if (cachedOrgContext() && !loading) {
      // 已有缓存时仍重新拉一次校正角色；失败就沿用缓存
      void loadOrgContext().then((next) => {
        if (alive && next) setCtx(next);
      });
      return () => {
        alive = false;
      };
    }
    void loadOrgContext().then((next) => {
      if (!alive) return;
      if (next) setCtx(next);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
    // loading 只在首帧有意义；这里按挂载时状态跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-[#F3F6F4] dark:bg-[#0b1210]">
        <Loader2 className="h-6 w-6 animate-spin text-[#17654E] dark:text-emerald-300" aria-hidden />
      </div>
    );
  }

  if (!ctx) {
    return (
      <Gate
        title="无法确认管理权限"
        description="管理端需要读取当前账号的组织角色。请检查网络后刷新页面，或先返回工作台。"
      />
    );
  }

  if (!isOrgAdmin(ctx)) {
    return (
      <Gate
        title="需要学校管理员权限"
        description="当前账号不是平台超级管理员，也不是本组织的所有者或管理员。需要调整请联系学校管理员。"
      />
    );
  }

  return <>{children}</>;
}

function Gate({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#F3F6F4] px-4 dark:bg-[#0b1210]">
      <Panel className="w-full max-w-xl">
        <EmptyState
          className="m-3 border-0"
          icon={<ShieldAlert className="h-6 w-6" aria-hidden />}
          title={title}
          description={description}
          action={
            <Button asChild variant="outline">
              <Link href="/dashboard">返回工作台</Link>
            </Button>
          }
        />
      </Panel>
    </div>
  );
}
