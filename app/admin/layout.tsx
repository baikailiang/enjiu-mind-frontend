import type { Metadata } from "next";

import { AdminGuard } from "@/components/admin/admin-guard";
import { AuthGuard } from "@/components/auth/auth-guard";
import { AdminShell } from "@/components/layout/admin-shell";

export const metadata: Metadata = {
  title: "学校管理端 · 教育 OS",
};

/**
 * 学校管理端独立布局。
 *
 * 不套 `(dashboard)` 的 AppShell：原型的管理端是独立 overlay，
 * 有自己的深色侧栏、顶栏和退出入口。现有客户端主侧栏与路由保持不动。
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <AdminGuard>
        <AdminShell>{children}</AdminShell>
      </AdminGuard>
    </AuthGuard>
  );
}
