import { Sidebar } from "@/components/layout/sidebar";
import { AuthGuard } from "@/components/auth/auth-guard";
import { MeshBackdrop } from "@/components/shared/mesh-backdrop";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      {/* 和登录页同一张暖色渐变背景，muted 档：内容密度高，色团调淡一些。
          侧栏和内容卡片都是半透明的，靠这层背景透上来串成一个整体。 */}
      <div className="relative flex h-screen overflow-hidden bg-[#f7f3ef] text-slate-800 dark:bg-[#16110e] dark:text-stone-200">
        <MeshBackdrop muted />
        <div className="relative z-10 flex h-full w-full">
          <Sidebar />
          <div className="flex flex-1 flex-col overflow-hidden">
            <main className="flex-1 overflow-y-auto p-6">{children}</main>
          </div>
        </div>
      </div>
    </AuthGuard>
  );
}
