import Link from "next/link";
import { Construction } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/settings/section-ui";
import { ADMIN_DEFAULT_HREF } from "@/lib/admin-nav";

/**
 * 管理端「建设中」占位。
 *
 * 复用设置页的 Panel / EmptyState 设计语言：不另造一套空态，
 * 也不发任何请求 —— 这一期只把菜单和信息架构立起来。
 */
export function AdminPlaceholder({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Panel>
      <EmptyState
        className="m-3 border-0 py-16"
        icon={<Construction className="h-6 w-6" aria-hidden />}
        title={`${title}正在建设中`}
        description={description}
        action={
          <Button asChild variant="outline">
            <Link href={ADMIN_DEFAULT_HREF}>返回模型目录</Link>
          </Button>
        }
      />
    </Panel>
  );
}
