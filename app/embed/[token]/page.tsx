import type { Metadata } from "next";

import { EmbedHeightReporter } from "@/components/workflow-app/embed-height-reporter";
import { PublicAppRunner } from "@/components/workflow-app/public-app-runner";

export const metadata: Metadata = {
  title: "工作流应用",
  robots: { index: false, follow: false },
};

export default function EmbeddedAppPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams?: { float?: string };
}) {
  const floating = searchParams?.float === "1";
  return (
    <div
      className={`w-full overflow-x-hidden bg-background text-slate-800 dark:text-stone-200 ${
        floating ? "min-h-full p-2" : "min-h-[100dvh] p-2.5 sm:p-4"
      }`}
    >
      <EmbedHeightReporter />
      <PublicAppRunner token={params.token} embedded floating={floating} />
    </div>
  );
}
