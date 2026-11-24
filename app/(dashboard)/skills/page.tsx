"use client";

import { useEffect, useState } from "react";
import { Wrench } from "lucide-react";

import { McpServersPanel } from "@/components/skills/mcp-servers-panel";
import { PluginMarketPanel } from "@/components/skills/plugin-market-panel";
import { SkillPacksPanel } from "@/components/skills/skill-packs-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";

/**
 * 技能页：一个栏目装三块东西 —— **技能包**（Agent Skills 能力包）+ **MCP**（外部工具接入）
 * + **插件**（DSH 运行时 bundle，仅管理员可安装）。
 *
 * 三个标签页**对所有人可见**（普通用户也需要知道"有哪些能力可用"）；
 * 但各自的**管理动作**（技能包：导入/新建/编辑/删除/启停/脚本开关；
 * MCP：增删改/测试/同步；插件：安装/卸载）只对组织管理员开放 —— 后端对应的写接口同样只放行管理员。
 */
export default function Page() {
  /** 先用缓存同步起手，避免「加载中」闪一下；effect 再拉一次校正 */
  const [ctx, setCtx] = useState<{ is_superuser: boolean; tenant_role: string | null } | null>(() => {
    const cached = cachedOrgContext();
    return cached
      ? { is_superuser: Boolean(cached.is_superuser), tenant_role: cached.tenant_role ?? null }
      : null;
  });
  const [tab, setTab] = useState("packs");

  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((loaded) => {
      if (!alive) return;
      setCtx(
        loaded
          ? { is_superuser: Boolean(loaded.is_superuser), tenant_role: loaded.tenant_role ?? null }
          : { is_superuser: false, tenant_role: null },
      );
    });
    return () => {
      alive = false;
    };
  }, []);

  const isSuperuser = Boolean(ctx?.is_superuser);
  // 能否**管理**（读对所有人开放，这里只决定管理动作的可用性）
  const canManage = isSuperuser || ctx?.tenant_role === "owner" || ctx?.tenant_role === "admin";

  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel p-4 sm:p-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
          <Wrench className="h-6 w-6 text-brand-600 dark:text-brand-300" />
          技能
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-stone-400">
          管理智能体可调用的技能包、工具与运行时插件
        </p>
      </div>

      {ctx === null ? (
        <div className="glass-panel flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-brand-300 border-t-brand-600"
            aria-hidden
          />
          加载中
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="packs">技能包</TabsTrigger>
            <TabsTrigger value="mcp">MCP</TabsTrigger>
            <TabsTrigger value="plugins">插件</TabsTrigger>
          </TabsList>

          <TabsContent value="packs">
            <SkillPacksPanel canManage={canManage} />
          </TabsContent>

          <TabsContent value="mcp">
            <McpServersPanel canManage={canManage} isSuperuser={isSuperuser} />
          </TabsContent>

          <TabsContent value="plugins">
            <PluginMarketPanel canManage={canManage} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
