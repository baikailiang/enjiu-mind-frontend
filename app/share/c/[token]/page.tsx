import type { Metadata } from "next";

import { MeshBackdrop } from "@/components/shared/mesh-backdrop";
import { SharedConversationView } from "@/components/workflow-app/shared-conversation-view";

export const metadata: Metadata = {
  title: "对话分享",
  robots: { index: false, follow: false },
};

export default function SharedConversationPage({
  params,
}: {
  params: { token: string };
}) {
  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-background text-slate-800 dark:text-stone-200">
      <MeshBackdrop muted />
      <div className="relative z-10">
        <SharedConversationView token={params.token} />
      </div>
    </div>
  );
}
