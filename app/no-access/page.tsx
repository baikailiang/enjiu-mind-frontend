"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";

import { AuthGuard } from "@/components/auth/auth-guard";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/settings/section-ui";
import { clearAuth } from "@/lib/auth";

/**
 * 普通成员的落地页：学校管理端只对组织所有者/管理员开放，
 * 成员账号在 Web 端没有可进入的页面 —— 这里给出明确出路，而不是丢回登录页。
 */
export default function NoAccessPage() {
  return (
    <AuthGuard>
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#F3F6F4] px-4 dark:bg-[#0b1210]">
        <Panel className="w-full max-w-xl">
          <EmptyState
            className="m-3 border-0"
            icon={<ShieldAlert className="h-6 w-6" aria-hidden />}
            title="当前账号无法进入学校管理端"
            description="学校管理端仅对组织的所有者 / 管理员开放。请使用桌面端登录使用，或联系组织管理员为你的账号开通管理权限。"
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button asChild variant="outline">
                  <Link href="/login" onClick={() => clearAuth()}>
                    退出登录
                  </Link>
                </Button>
              </div>
            }
          />
        </Panel>
      </div>
    </AuthGuard>
  );
}
