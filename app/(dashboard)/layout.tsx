import { AppShell } from "@/components/layout/app-shell";
import { AuthGuard } from "@/components/auth/auth-guard";
import { MeshBackdrop } from "@/components/shared/mesh-backdrop";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      {/* 和登录页同一张柔和网格渐变背景，muted 档：内容密度高，色团调淡一些。
          侧栏和内容卡片都是半透明的，靠这层背景透上来串成一个整体。
          高度用 100dvh 而不是 100vh —— 移动端浏览器地址栏会算进 100vh，
          用 vh 会让底部一截被挡住 */}
      <div className="relative flex h-[100dvh] overflow-hidden bg-background text-slate-800 dark:text-stone-200">
        <MeshBackdrop muted />
        <div className="relative z-10 h-full w-full">
          <AppShell>{children}</AppShell>
        </div>
      </div>
    </AuthGuard>
  );
}
