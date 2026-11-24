"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Loader2, RefreshCw, ShieldCheck } from "lucide-react";

import {
  ApiError,
  listSecurityAgents,
  listSecurityEngineAgents,
  type SecurityAgentRisk,
  type SecurityEngineAgent,
} from "@/lib/api";
import { AgentPolicyDialog } from "@/components/security/agent-policy-dialog";
import { EngineAgentPolicyDialog } from "@/components/security/engine-agent-policy-dialog";
import { Button } from "@/components/ui/button";
import {
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  tableClass,
  tdClass,
  thClass,
  trClass,
  type ChipTone,
} from "@/components/settings/section-ui";

const RISK_TONE: Record<string, ChipTone> = { high: "rose", medium: "amber", low: "green" };
const RISK_LABEL: Record<string, string> = { high: "高风险", medium: "中风险", low: "低风险" };

export function AgentRiskPanel() {
  const [agents, setAgents] = useState<SecurityAgentRisk[] | null>(null);
  const [engineAgents, setEngineAgents] = useState<SecurityEngineAgent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [policyAgent, setPolicyAgent] = useState<SecurityAgentRisk | null>(null);
  const [enginePolicyAgent, setEnginePolicyAgent] =
    useState<SecurityEngineAgent | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await listSecurityAgents();
      setAgents(res.agents);
      setError(null);
    } catch (err) {
      setAgents([]);
      setError(err instanceof ApiError ? err.message : "智能体风险加载失败");
    }
    try {
      const res = await listSecurityEngineAgents();
      setEngineAgents(res.agents);
    } catch {
      setEngineAgents([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-slate-500 dark:bg-white/5 dark:text-stone-400">
        P1 已接入运行级策略与强制审批门。Team 成员的工具与写入范围可在「智能体」页修改；
        单智能体跟随租户策略，也可在下方单独收紧。
      </div>

      {error ? (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </p>
      ) : null}

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            内置智能体
            <span className="text-[11.5px] text-slate-400 dark:text-stone-500">
              跟随租户策略，可单独收紧
            </span>
          </div>
        </PanelToolbar>
        <div className="grid gap-2 p-3.5 sm:grid-cols-2">
          {engineAgents.length === 0 ? (
            <span className="text-[12px] text-slate-400">未配置内置智能体</span>
          ) : (
            engineAgents.map((agent) => (
              <div
                key={agent.agent_id}
                className="flex items-center justify-between gap-2 rounded-lg border border-brand-100/70 px-3 py-2 dark:border-white/10"
              >
                <div>
                  <div className="text-[13px] font-medium text-slate-800 dark:text-stone-100">
                    {agent.label}
                  </div>
                  <div className="text-[11.5px] text-slate-400 dark:text-stone-500">
                    {agent.agent_id}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEnginePolicyAgent(agent)}
                >
                  配置策略
                </Button>
              </div>
            ))
          )}
        </div>
      </Panel>

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            风险按「已启用工具 + 写入范围」推导，不等同于引擎强制策略
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden />
            刷新
          </Button>
        </PanelToolbar>

        {agents === null ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : agents.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Bot className="h-5 w-5" aria-hidden />}
              title="还没有已发布的智能体"
              description="先在「智能体」页发布可执行定义，风险清单会自动出现。"
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>智能体</th>
                  <th className={thClass}>工具</th>
                  <th className={thClass}>写入范围</th>
                  <th className={thClass}>只读</th>
                  <th className={thClass}>风险</th>
                  <th className={thClass}>原因</th>
                  <th className={thClass}></th>
                </tr>
              </thead>
              <tbody>
                {agents.map((agent) => (
                  <tr key={agent.slug} className={trClass}>
                    <td className={tdClass}>
                      <div className="font-medium text-slate-800 dark:text-stone-100">{agent.name}</div>
                      <div className="mt-0.5 text-[11.5px] text-slate-400 dark:text-stone-500">
                        {agent.slug} · {agent.role || "未设置角色"}
                        {agent.team_enabled ? " · 可组队" : ""}
                      </div>
                    </td>
                    <td className={tdClass}>
                      <div className="flex max-w-[240px] flex-wrap gap-1">
                        {agent.tools.length === 0 ? (
                          <span className="text-[12px] text-slate-400">—</span>
                        ) : (
                          agent.tools.slice(0, 5).map((tool) => (
                            <Chip key={tool} tone="gray">{tool}</Chip>
                          ))
                        )}
                        {agent.tools.length > 5 ? (
                          <Chip tone="gray">+{agent.tools.length - 5}</Chip>
                        ) : null}
                      </div>
                    </td>
                    <td className={tdClass}>
                      {agent.write_scopes.length ? (
                        <span className="text-[12px] text-slate-600 dark:text-stone-300">
                          {agent.write_scopes.join("、")}
                        </span>
                      ) : (
                        <span className="text-[12px] text-slate-400">不写入</span>
                      )}
                    </td>
                    <td className={tdClass}>
                      <Chip tone={agent.read_only ? "green" : "gray"}>
                        {agent.read_only ? "只读" : "可写"}
                      </Chip>
                    </td>
                    <td className={tdClass}>
                      <div className="flex items-center gap-1.5">
                        <Chip tone={RISK_TONE[agent.risk] ?? "gray"}>
                          {RISK_LABEL[agent.risk] ?? agent.risk}
                        </Chip>
                        <span className="text-[11px] text-slate-400 dark:text-stone-500">
                          {agent.score} 分
                        </span>
                      </div>
                    </td>
                    <td className={tdClass}>
                      <span className="text-[12px] text-slate-500 dark:text-stone-400">
                        {agent.reasons.join("；")}
                      </span>
                    </td>
                    <td className={tdClass}>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPolicyAgent(agent)}
                          className="text-[12px] font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
                        >
                          配置
                        </button>
                        <Link
                          href="/agents"
                          className="text-[12px] text-slate-500 hover:text-slate-700 dark:text-stone-400"
                        >
                          去调整
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <AgentPolicyDialog
        agent={policyAgent}
        open={Boolean(policyAgent)}
        onOpenChange={(open) => !open && setPolicyAgent(null)}
        onSaved={() => void load()}
      />
      <EngineAgentPolicyDialog
        agent={enginePolicyAgent}
        open={Boolean(enginePolicyAgent)}
        onOpenChange={(open) => !open && setEnginePolicyAgent(null)}
        onSaved={() => void load()}
      />
    </div>
  );
}