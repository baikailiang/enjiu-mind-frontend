import type { Metadata } from "next";

import { PublicAppRunner } from "@/components/workflow-app/public-app-runner";

export const metadata: Metadata = {
  title: "工作流应用",
  robots: { index: false, follow: false },
};

export default function EmbeddedAppPage({
  params,
}: {
  params: { token: string };
}) {
  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-background p-2.5 text-slate-800 dark:text-stone-200 sm:p-4">
      <PublicAppRunner token={params.token} embedded />
    </div>
  );
}
