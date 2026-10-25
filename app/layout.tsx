import type { Metadata } from "next";
import { Toaster } from "sonner";

import { ThemeSync } from "@/components/theme/theme-sync";
import { APP_NAME } from "@/lib/brand";

import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  description: "河南恩久科技信息有限公司 · AI 后端管理平台",
  icons: {
    icon: "/favicon.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        {/* 界面字体提前取：Inter 的拉丁那份（48KB）几乎每屏都用到，
            预加载能把它和 CSS 一起起步，第一帧就少一次「先按系统字体画、再换成 Inter」
            的跳动。另一份 latin-ext 只在出现变音符号时才需要，不预加载。
            中文那几款是系统字体，不涉及下载。 */}
        <link
          rel="preload"
          href="/fonts/inter-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body className="font-sans antialiased">
        {/* 首帧主题：在绘制前把 .dark 挂到 <html> 上，避免刷新时先闪一下浅色。
            读的是和 lib/theme.ts 完全相同的 localStorage key，取值语义也一致：
              'dark'  → 深色
              'light' → 浅色
              其他/没存 → 跟随系统
            这里只负责「第一帧长什么样」；运行时的切换、系统偏好变化、跨标签页同步
            都在 lib/theme.ts 里，由下面的 <ThemeSync /> 挂载。
            放在 body 首位是为了早于内容解析执行。 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{
var el=document.documentElement;
var v=null;
try{v=localStorage.getItem('enjiu_theme');}catch(e){}
var dark=v==='dark'||(v!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);
el.classList.toggle('dark',dark);
}catch(e){}})();`,
          }}
        />
        <ThemeSync />
        {children}
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}
