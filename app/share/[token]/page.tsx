import type { Metadata } from "next";

import { MeshBackdrop } from "@/components/shared/mesh-backdrop";
import { Logo } from "@/components/shared/logo";
import { PublicAppRunner } from "@/components/workflow-app/public-app-runner";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: `工作流应用 · ${APP_NAME}`,
  robots: { index: false, follow: false },
};

export default function SharedAppPage({
  params,
}: {
  params: { token: string };
}) {
  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-background text-slate-800 dark:text-stone-200">
      <MeshBackdrop muted />
      <div className="relative z-10 mx-auto flex min-h-[100dvh] w-full max-w-3xl flex-col px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-4 flex items-center gap-2.5 sm:mb-6">
          <Logo size="sm" />
          <div>
            <p className="text-sm font-semibold text-slate-800 dark:text-stone-100">
              {APP_NAME}
            </p>
            <p className="text-xs text-slate-400 dark:text-stone-500">
              工作流应用
            </p>
          </div>
        </div>
        <main className="min-w-0 flex-1">
          <PublicAppRunner token={params.token} />
        </main>
        <footer className="mt-6 px-2 text-center text-[11px] text-slate-400 dark:text-stone-600 sm:mt-8 sm:text-xs">
          此页面由应用管理员分享，请勿转发给无关人员。
        </footer>
      </div>
    </div>
  );
}
