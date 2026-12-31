/**
 * 登录页外壳：白底 + 三团柔光 + 白色点阵，对齐蓝湖「00-2 ~ 00-5 网页登录」。
 *
 * 光斑与点阵的数值都在 globals.css 的 .auth-* 里（按设计稿 1920×1080 的
 * 圆心/直径换算成百分比），这里只负责摆放层级。
 */
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-white text-[#222222] dark:bg-[#0d0f14] dark:text-stone-100">
      <div aria-hidden className="auth-backdrop">
        <div className="auth-blob auth-blob-warm" />
        <div className="auth-blob auth-blob-violet" />
        <div className="auth-blob auth-blob-blue" />
        <div className="auth-dots" />
      </div>
      <main className="relative z-10 min-h-screen w-full">{children}</main>
    </div>
  );
}
