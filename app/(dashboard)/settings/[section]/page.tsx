"use client";

import { notFound, useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

import { OntologyManagement } from "@/components/settings/ontology-management";
import { BrowserExtensionPanel } from "@/components/settings/browser-extension-panel";
import { OrgManagement } from "@/components/settings/org-management";
import { PermissionAuditList } from "@/components/settings/permission-audit";
import { PlatformManagement } from "@/components/settings/platform-management";
import { RoleManagement } from "@/components/settings/role-management";
import { TaskGovernance } from "@/components/settings/task-governance";
import { UserManagement } from "@/components/settings/user-management";
import { MemoryCenter } from "@/components/settings/memory-center";
import { ThemePreference } from "@/components/theme/theme-toggle";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import {
  SETTINGS_DEFAULT_KEY,
  SETTINGS_SECTION_KEYS,
  findSettingsSection,
  sectionVisibleFor,
} from "@/lib/settings-sections";

/**
 * 设置分区内容。
 *
 * **分区导航在左侧全局侧边栏里** —— 进入 `/settings` 后它会整体换成设置菜单
 * （见 `components/layout/sidebar.tsx`）。所以这里不再写分区标题，
 * 每个分区卡片内部也不再重复一遍标题，标题只在一处出现。
 *
 * 权限口径与后端 require_org_admin 一致（/org/context 的 is_superuser +
 * tenant_role）：「组织管理」四个分区对组织管理员（owner/admin）与平台超管
 * 开放；「平台运营」只对超管开放；非管理员只看得到外观。
 */
export default function Page() {
  const params = useParams<{ section: string }>();
  const section =
    typeof params?.section === "string" ? params.section : SETTINGS_DEFAULT_KEY;

  /** 先用缓存同步起手，避免「加载中」闪一下；effect 再拉一次校正 */
  const [ctx, setCtx] = useState<{
    is_superuser: boolean;
    tenant_role: string | null;
    tenant_id: number;
  } | null>(() => {
    const cached = cachedOrgContext();
    return cached
      ? {
          is_superuser: Boolean(cached.is_superuser),
          tenant_role: cached.tenant_role ?? null,
          tenant_id: cached.tenant_id,
        }
      : null;
  });

  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((loaded) => {
      if (alive)
        setCtx(
          loaded
            ? {
                is_superuser: Boolean(loaded.is_superuser),
                tenant_role: loaded.tenant_role ?? null,
                tenant_id: loaded.tenant_id,
              }
            : { is_superuser: false, tenant_role: null, tenant_id: 0 },
        );
    });
    return () => {
      alive = false;
    };
  }, []);

  // 路由段来自 lib/settings-sections.ts 的 key，不认识的直接 404
  if (!SETTINGS_SECTION_KEYS.includes(section)) notFound();
  const meta = findSettingsSection(section);

  if (ctx === null) {
    return (
      <div className="glass-panel flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-brand-300 border-t-brand-600"
          aria-hidden
        />
        加载中
      </div>
    );
  }

  if (section === "appearance") {
    const isManager =
      ctx.is_superuser || ctx.tenant_role === "owner" || ctx.tenant_role === "admin";
    return (
      <section className="glass-panel p-5 sm:p-6">
        <ThemePreference />
        {!isManager ? (
          <p className="mt-5 border-t border-brand-100/70 pt-4 text-xs text-slate-400 dark:border-white/10 dark:text-stone-500">
            成员与组织管理需要组织管理员权限
          </p>
        ) : null}
      </section>
    );
  }

  if (!meta || !sectionVisibleFor(meta, ctx)) {
    return (
      <div className="glass-panel flex items-start gap-3 p-5 sm:p-6">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-stone-500"
          aria-hidden
        />
        <div>
          <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
            这个分区需要{meta?.visibility === "platform" ? "平台" : "组织"}管理员权限
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-stone-400">
            当前账号没有相应的管理员权限。需要调整请联系平台管理员。
          </p>
        </div>
      </div>
    );
  }

  if (section === "users") return <UserManagement />;
  if (section === "browser") return <BrowserExtensionPanel />;
  if (section === "memory") return <MemoryCenter />;
  if (section === "orgs") return <OrgManagement />;
  if (section === "roles") return <RoleManagement />;
  if (section === "ontology")
    return (
      <OntologyManagement
        tenantId={ctx.tenant_id}
        isSuperuser={ctx.is_superuser}
      />
    );
  if (section === "platform") return <PlatformManagement />;
  if (section === "task-governance") return <TaskGovernance />;
  return <PermissionAuditList />;
}
