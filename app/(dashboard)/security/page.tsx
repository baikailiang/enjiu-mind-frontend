"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

import { ApprovalInbox } from "@/components/security/approval-inbox";
import { AgentRiskPanel } from "@/components/security/agent-risk-panel";
import { SecurityAuditPanel } from "@/components/security/security-audit-panel";
import { SecurityOverviewPanel } from "@/components/security/security-overview";
import { SecurityPolicyPanel } from "@/components/security/security-policy-panel";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";

/**
 * 安全中心 P0：只读总览 + 智能体风险 + 待审批 + 审计。
 *
 * 管理员看到全部页签；普通成员只有“待审批”（自己的任务）。
 * P0 不提供策略编辑，避免出现“页面上关了、引擎没关”的假开关。
 */
export default function Page() {
  const [ctx, setCtx] = useState<{ is_superuser: boolean; tenant_role: string | null } | null>(
    () => {
      const cached = cachedOrgContext();
      return cached
        ? { is_superuser: Boolean(cached.is_superuser), tenant_role: cached.tenant_role ?? null }
        : null;
    },
  );
  const [tab, setTab] = useState("approvals");

  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((loaded) => {
      if (!alive) return;
      const next = loaded
        ? { is_superuser: Boolean(loaded.is_superuser), tenant_role: loaded.tenant_role ?? null }
        : { is_superuser: false, tenant_role: null };
      setCtx(next);
      const admin =
        next.is_superuser || next.tenant_role === "owner" || next.tenant_role === "admin";
      setTab((current) => (current === "approvals" ? (admin ? "overview" : "approvals") : current));
    });
    return () => {
      alive = false;
    };
  }, []);

  const isAdmin =
    Boolean(ctx?.is_superuser) || ctx?.tenant_role === "owner" || ctx?.tenant_role === "admin";

  return (
    <div className="flex flex-col gap-6">
      <div className="glass-panel p-4 sm:p-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-brand-800 dark:text-brand-200">
          <ShieldCheck className="h-6 w-6 text-brand-600 dark:text-brand-300" />
          安全中心
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-stone-400">
          查看引擎隔离、智能体风险、待审批动作与审计记录
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {isAdmin ? <TabsTrigger value="overview">总览</TabsTrigger> : null}
          {isAdmin ? <TabsTrigger value="agents">智能体</TabsTrigger> : null}
          {isAdmin ? <TabsTrigger value="policy">策略</TabsTrigger> : null}
          <TabsTrigger value="approvals">待审批</TabsTrigger>
          {isAdmin ? <TabsTrigger value="audit">审计</TabsTrigger> : null}
        </TabsList>

        {isAdmin && tab === "overview" ? (
          <div className="mt-4">
            <SecurityOverviewPanel onOpenTab={setTab} />
          </div>
        ) : null}
        {isAdmin && tab === "agents" ? (
          <div className="mt-4">
            <AgentRiskPanel />
          </div>
        ) : null}
        {isAdmin && tab === "policy" ? (
          <div className="mt-4">
            <SecurityPolicyPanel />
          </div>
        ) : null}
        {tab === "approvals" ? (
          <div className="mt-4">
            <ApprovalInbox />
          </div>
        ) : null}
        {isAdmin && tab === "audit" ? (
          <div className="mt-4">
            <SecurityAuditPanel />
          </div>
        ) : null}
      </Tabs>
    </div>
  );
}