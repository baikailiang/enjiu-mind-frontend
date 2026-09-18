/**
 * 登录 / 注册页的外壳：整屏柔和的彩色网格渐变背景，卡片浮在其上。
 * 背景本身抽到 MeshBackdrop，和主界面共用同一份。
 */
import { MeshBackdrop } from "@/components/shared/mesh-backdrop";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#f7f3ef] text-slate-800 dark:bg-[#16110e] dark:text-stone-200">
      <MeshBackdrop />
      <main className="relative z-10 min-h-screen w-full">{children}</main>
    </div>
  );
}
