"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Boxes,
  ClipboardCheck,
  Loader2,
  Network,
  RefreshCw,
  ShieldCheck,
  ShieldQuestion,
} from "lucide-react";

import { ApiError, getSecurityOverview, type SecurityOverview } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Chip, EmptyState, Panel, type ChipTone } from "@/components/settings/section-ui";

const EVENT_LABELS: Record<string, string> = {
  "task.create": "创建任务",
  "task.start": "任务启动",
  "task.finish": "任务结束",
  "task.input": "审批/回答",
  "tool.call": "工具调用",
  "tool.result": "工具结果",
  "input.requested": "请求确认",
  "input.answered": "已确认",
  "team.create": "创建团队",
  "team.finished": "团队结束",
  "team.member.error": "成员异常",
  "artifact.download": "下载产物",
};

const RISK_TONE: Record<string, ChipTone> = { high: "rose", medium: "amber", low: "green" };

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("zh-CN", { hour12: false });
}

function StatCard({
  icon,
  label,
  value,
  hint,
  tone = "normal",
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint: string;
  tone?: "normal" | "good" | "warn";
}) {
  const valueClass =
    tone === "good"
      ? "text-emerald-600 dark:text-emerald-300"
      : tone === "warn"
        ? "text-amber-600 dark:text-amber-300"
        : "text-slate-800 dark:text-stone-100";
  return (
    <div className="rounded-xl border border-white/70 bg-white/75 px-4 py-4 shadow-warm dark:border-white/10 dark:bg-white/[0.04]">
      <div className="flex items-center gap-2 text-[12.5px] text-slate-500 dark:text-stone-400">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
          {icon}
        </span>
        {label}
      </div>
      <div className={`mt-2 text-[24px] font-semibold leading-none tracking-tight ${valueClass}`}>
        {value}
      </div>
      <div className="mt-1.5 text-[12px] text-slate-400 dark:text-stone-500">{hint}</div>
    </div>
  );
}

export function SecurityOverviewPanel({
  onOpenTab,
}: {
  onOpenTab: (tab: string) => void;
}) {
  const [data, setData] = useState<SecurityOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getSecurityOverview());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "安全总览加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="glass-panel flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        加载中
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-panel p-5 text-sm text-red-600 dark:text-red-300">
        {error}
        <Button type="button" size="sm" variant="outline" className="ml-3" onClick={() => void load()}>
          重试
        </Button>
      </div>
    );
  }

  if (!data) return null;

  const networkText = data.sandbox.network_blocked
    ? "已阻断"
    : data.sandbox.networks.length
      ? data.sandbox.networks.join(" / ")
      : "平台控制";

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
          label="沙箱隔离"
          value={data.sandbox.active ? "已启用" : "未启用"}
          hint={data.sandbox.active ? "引擎侧执行沙箱已开启" : "当前没有可用执行沙箱"}
          tone={data.sandbox.active ? "good" : "warn"}
        />
        <StatCard
          icon={<Network className="h-4 w-4" aria-hidden />}
          label="网络出口"
          value={networkText}
          hint="平台级配置，租户不可放宽"
          tone={data.sandbox.network_blocked ? "good" : "normal"}
        />
        <StatCard
          icon={<ClipboardCheck className="h-4 w-4" aria-hidden />}
          label="待审批"
          value={data.approvals.pending}
          hint="运行中的任务等待确认"
          tone={data.approvals.pending > 0 ? "warn" : "good"}
        />
        <StatCard
          icon={<Boxes className="h-4 w-4" aria-hidden />}
          label="受保护智能体"
          value={`${data.agents.protected}/${data.agents.total}`}
          hint={`覆盖率 ${data.agents.coverage}% · 平均风险 ${data.agents.average_score}`}
        />
      </div>

      <Panel>
        <div className="flex items-center justify-between border-b border-slate-100/80 px-3.5 py-3 dark:border-white/10">
          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">引擎安全状态</h3>
            <p className="mt-0.5 text-[12px] text-slate-500 dark:text-stone-400">
              沙箱、网络与运行状态来自引擎探活
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
            刷新
          </Button>
        </div>
        <div className="divide-y divide-slate-100/80 dark:divide-white/10">
          {data.engines.map((engine) => (
            <div key={engine.label} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
              <div className="min-w-[140px] flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-medium text-slate-800 dark:text-stone-100">
                    {engine.label}
                  </span>
                  <Chip tone={engine.ready ? "green" : "gray"}>
                    {engine.ready ? "在线" : "不可用"}
                  </Chip>
                  {engine.maintenance ? <Chip tone="amber">维护中</Chip> : null}
                </div>
                <div className="mt-1 truncate text-[11.5px] text-slate-400 dark:text-stone-500">
                  {engine.base_url || engine.error || "未配置"}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-500 dark:text-stone-400">
                <span>沙箱：{engine.sandbox_backend || "—"} / {engine.sandbox_mode || "—"}</span>
                <span>网络：{engine.network || "未接管"}</span>
                <span>运行中：{engine.runs_running}</span>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <div className="border-b border-slate-100/80 px-3.5 py-3 dark:border-white/10">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">最近审计事件</h3>
          </div>
          {data.recent_events.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={<ShieldQuestion className="h-5 w-5" aria-hidden />}
                title="暂无审计事件"
                description="任务运行、工具调用和审批记录会出现在这里。"
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100/80 dark:divide-white/10">
              {data.recent_events.map((event) => (
                <div key={event.id} className="flex items-start gap-3 px-3.5 py-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] text-slate-700 dark:text-stone-200">
                      {EVENT_LABELS[event.event_type] || event.event_type}
                      {event.tool_name ? ` · ${event.tool_name}` : ""}
                      {event.action ? ` · ${event.action}` : ""}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-slate-400 dark:text-stone-500">
                      任务 #{event.task_id ?? "—"} · 用户 #{event.user_id} · {formatTime(event.created_at)}
                    </div>
                  </div>
                  {event.result_status ? (
                    <Chip tone={event.result_status === "denied" || event.result_status === "failed" ? "rose" : "gray"}>
                      {event.result_status}
                    </Chip>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          <div className="border-b border-slate-100/80 px-3.5 py-3 dark:border-white/10">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">智能体风险</h3>
          </div>
          <div className="flex flex-col gap-2 p-3.5">
            {(["high", "medium", "low"] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => onOpenTab("agents")}
                className="flex items-center justify-between rounded-lg border border-brand-100/70 px-3 py-2 text-left transition-colors hover:bg-brand-50/60 dark:border-white/10 dark:hover:bg-white/5"
              >
                <span className="text-[12.5px] text-slate-600 dark:text-stone-300">
                  {level === "high" ? "高风险" : level === "medium" ? "中风险" : "低风险"}
                </span>
                <Chip tone={RISK_TONE[level]}>{data.agents[level]}</Chip>
              </button>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenTab("approvals")}>
              查看待审批（{data.approvals.pending}）
            </Button>
          </div>
        </Panel>
      </div>

      {data.notes.length ? (
        <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-slate-500 dark:bg-white/5 dark:text-stone-400">
          {data.notes.join(" ")}
        </div>
      ) : null}
    </div>
  );
}