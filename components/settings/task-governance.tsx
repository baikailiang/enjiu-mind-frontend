"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Gauge,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import {
  getAgentTaskQuota,
  getAgentTaskUsage,
  listAgentTaskAudit,
  updateAgentTaskQuota,
  type AgentTaskAuditEntry,
  type AgentTaskAuditPage,
  type AgentTaskQuotaPolicy,
  type AgentTaskQuotaResponse,
  type AgentTaskUsage,
} from "@/lib/api";
import { loadOrgContext } from "@/lib/org-context";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  Sheet,
  SheetField,
  SheetSection,
  StatStrip,
  StatTile,
  tableClass,
  tdClass,
  thClass,
  trClass,
  type ChipTone,
} from "@/components/settings/section-ui";

const PAGE_SIZE = 30;
const ALL = "__all__";

type PolicyForm = {
  max_concurrent_runs: string;
  runs_per_day: string;
  tokens_per_day: string;
  max_creates_per_minute: string;
  enabled: boolean;
};

const EMPTY_FORM: PolicyForm = {
  max_concurrent_runs: "0",
  runs_per_day: "0",
  tokens_per_day: "0",
  max_creates_per_minute: "0",
  enabled: true,
};

function toForm(policy: AgentTaskQuotaPolicy | null | undefined): PolicyForm {
  if (!policy) return EMPTY_FORM;
  return {
    max_concurrent_runs: String(policy.max_concurrent_runs ?? 0),
    runs_per_day: String(policy.runs_per_day ?? 0),
    tokens_per_day: String(policy.tokens_per_day ?? 0),
    max_creates_per_minute: String(policy.max_creates_per_minute ?? 0),
    enabled: policy.enabled !== false,
  };
}

function toPayload(form: PolicyForm) {
  const int = (value: string) => Math.max(0, Math.floor(Number(value) || 0));
  return {
    max_concurrent_runs: int(form.max_concurrent_runs),
    runs_per_day: int(form.runs_per_day),
    tokens_per_day: int(form.tokens_per_day),
    max_creates_per_minute: int(form.max_creates_per_minute),
    enabled: form.enabled,
  };
}

const EVENT_META: Record<string, { label: string; tone: ChipTone }> = {
  "task.create": { label: "任务创建", tone: "sky" },
  "task.start": { label: "任务启动", tone: "brand" },
  "task.finish": { label: "任务结束", tone: "green" },
  "task.stop": { label: "任务停止", tone: "amber" },
  "task.retry": { label: "任务重试", tone: "violet" },
  "task.input": { label: "确认/回答", tone: "violet" },
  "input.requested": { label: "等待输入", tone: "amber" },
  "input.answered": { label: "已响应", tone: "green" },
  "tool.call": { label: "工具调用", tone: "sky" },
  "tool.result": { label: "工具结果", tone: "gray" },
  "artifact.download": { label: "产物下载", tone: "rose" },
  "quota.update": { label: "配额变更", tone: "amber" },
};

const EVENT_OPTIONS = [
  { value: ALL, label: "全部事件" },
  { value: "task.create", label: "任务创建" },
  { value: "task.start", label: "任务启动" },
  { value: "task.finish", label: "任务结束" },
  { value: "task.stop", label: "任务停止" },
  { value: "task.retry", label: "任务重试" },
  { value: "task.input", label: "确认/回答" },
  { value: "tool.call", label: "工具调用" },
  { value: "tool.result", label: "工具结果" },
  { value: "artifact.download", label: "产物下载" },
  { value: "quota.update", label: "配额变更" },
];

const RANGE_OPTIONS = [
  { value: "1", label: "今天" },
  { value: "7", label: "近 7 天" },
  { value: "30", label: "近 30 天" },
  { value: "0", label: "全部时间" },
];

function rangeStart(range: string): string | undefined {
  const days = Number(range);
  if (!days) return undefined;
  return new Date(Date.now() - days * 86400000).toISOString();
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("zh-CN").format(value);
}

function QuotaForm({
  form,
  onChange,
  onSubmit,
  saving,
  submitLabel,
  disabled = false,
}: {
  form: PolicyForm;
  onChange: (next: PolicyForm) => void;
  onSubmit: () => void;
  saving: boolean;
  submitLabel: string;
  disabled?: boolean;
}) {
  const fields: { key: keyof PolicyForm; label: string; hint: string }[] = [
    {
      key: "max_concurrent_runs",
      label: "并发运行上限",
      hint: "同一用户同时在跑的任务数，0 表示不限",
    },
    {
      key: "runs_per_day",
      label: "每日运行次数",
      hint: "每天最多启动多少次任务，0 表示不限",
    },
    {
      key: "tokens_per_day",
      label: "每日 Token 上限",
      hint: "每天累计消耗的 token，0 表示不限",
    },
    {
      key: "max_creates_per_minute",
      label: "每分钟创建上限",
      hint: "防止短时间连续提交，0 表示不限",
    },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((field) => (
          <label key={field.key} className="block">
            <span className="text-[13px] font-medium text-slate-700 dark:text-stone-200">
              {field.label}
            </span>
            <Input
              type="number"
              min={0}
              step={1}
              value={form[field.key] as string}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...form, [field.key]: event.target.value })
              }
              className="mt-1.5"
            />
            <span className="mt-1 block text-[11.5px] leading-relaxed text-slate-400 dark:text-stone-500">
              {field.hint}
            </span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100/80 pt-4 dark:border-white/10">
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
          <input
            type="checkbox"
            checked={form.enabled}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...form, enabled: event.target.checked })
            }
            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          启用该策略
        </label>
        <Button
          type="button"
          onClick={onSubmit}
          disabled={saving || disabled}
          className="gap-1.5"
        >
          <Save className="h-4 w-4" />
          {saving ? "保存中…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}

function UsageLine({ usage }: { usage: AgentTaskUsage | null }) {
  if (!usage) {
    return (
      <span className="text-[12.5px] text-slate-400 dark:text-stone-500">
        今天还没有用量记录
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-slate-500 dark:text-stone-400">
      <span>
        今日运行 <b className="text-slate-700 dark:text-stone-200">{usage.runs_started}</b> 次
      </span>
      <span>
        今日 Token{" "}
        <b className="text-slate-700 dark:text-stone-200">
          {formatNumber(usage.tokens_used)}
        </b>
      </span>
      <span>
        本分钟创建{" "}
        <b className="text-slate-700 dark:text-stone-200">{usage.minute_count}</b> 次
      </span>
    </span>
  );
}

export function TaskGovernance() {
  const [tenantQuota, setTenantQuota] = useState<AgentTaskQuotaResponse | null>(
    null,
  );
  const [tenantForm, setTenantForm] = useState<PolicyForm>(EMPTY_FORM);
  const [loadingTenant, setLoadingTenant] = useState(true);
  const [savingTenant, setSavingTenant] = useState(false);

  const [myUserId, setMyUserId] = useState<number | null>(null);
  const [myUsage, setMyUsage] = useState<AgentTaskUsage | null>(null);

  const [userLookup, setUserLookup] = useState("");
  const [userQuota, setUserQuota] = useState<AgentTaskQuotaResponse | null>(
    null,
  );
  const [userForm, setUserForm] = useState<PolicyForm>(EMPTY_FORM);
  const [loadingUser, setLoadingUser] = useState(false);
  const [savingUser, setSavingUser] = useState(false);

  const [audit, setAudit] = useState<AgentTaskAuditPage | null>(null);
  const [auditLoading, setAuditLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [eventType, setEventType] = useState(ALL);
  const [range, setRange] = useState("7");
  const [userFilter, setUserFilter] = useState("");
  const [taskFilter, setTaskFilter] = useState("");
  const [detail, setDetail] = useState<AgentTaskAuditEntry | null>(null);

  const refreshTenant = useCallback(async () => {
    setLoadingTenant(true);
    try {
      const data = await getAgentTaskQuota();
      setTenantQuota(data);
      setTenantForm(toForm(data.policy));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "读取租户配额失败");
    } finally {
      setLoadingTenant(false);
    }
  }, []);

  const refreshAudit = useCallback(
    async (nextOffset: number) => {
      setAuditLoading(true);
      try {
        const data = await listAgentTaskAudit({
          event_type: eventType === ALL ? undefined : eventType,
          user_id: userFilter.trim() ? Number(userFilter) : undefined,
          task_id: taskFilter.trim() ? Number(taskFilter) : undefined,
          start: rangeStart(range),
          limit: PAGE_SIZE,
          offset: nextOffset,
        });
        setAudit(data);
        setOffset(nextOffset);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "读取审计日志失败");
      } finally {
        setAuditLoading(false);
      }
    },
    [eventType, range, taskFilter, userFilter],
  );

  useEffect(() => {
    void refreshTenant();
  }, [refreshTenant]);

  useEffect(() => {
    void loadOrgContext().then((ctx) => {
      if (ctx?.user_id) setMyUserId(ctx.user_id);
    });
  }, []);

  useEffect(() => {
    if (!myUserId) return;
    let alive = true;
    void getAgentTaskUsage(myUserId)
      .then((data) => {
        if (alive) setMyUsage(data.usage);
      })
      .catch(() => {
        // 用量是辅助信息，失败不打断页面
      });
    return () => {
      alive = false;
    };
  }, [myUserId]);

  useEffect(() => {
    void refreshAudit(0);
    // 首屏只拉一次；筛选条件由“查询”按钮显式触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveTenant() {
    setSavingTenant(true);
    try {
      await updateAgentTaskQuota(toPayload(tenantForm));
      toast.success("租户默认配额已保存");
      await refreshTenant();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSavingTenant(false);
    }
  }

  async function loadUserOverride() {
    const userId = Number(userLookup);
    if (!Number.isInteger(userId) || userId <= 0) {
      toast.error("请输入正确的用户 ID");
      return;
    }
    setLoadingUser(true);
    try {
      const data = await getAgentTaskQuota(userId);
      setUserQuota(data);
      setUserForm(toForm(data.policy));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "读取用户配额失败");
    } finally {
      setLoadingUser(false);
    }
  }

  async function saveUserOverride() {
    const userId = Number(userLookup);
    if (!Number.isInteger(userId) || userId <= 0) return;
    setSavingUser(true);
    try {
      await updateAgentTaskQuota({ user_id: userId, ...toPayload(userForm) });
      toast.success(`用户 #${userId} 的配额覆盖已保存`);
      const data = await getAgentTaskQuota(userId);
      setUserQuota(data);
      setUserForm(toForm(data.policy));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSavingUser(false);
    }
  }

  const eventOptions = useMemo(() => EVENT_OPTIONS, []);
  const auditRows = audit?.items ?? [];
  const total = audit?.total ?? 0;
  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  return (
    <div className="space-y-4">
      <section className="glass-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-slate-800 dark:text-stone-100">
              任务治理
            </h2>
            <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-slate-500 dark:text-stone-400">
              控制任务的并发与消耗，并审计任务动作、工具调用和审批记录。0 表示不限制。
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refreshTenant()}
            disabled={loadingTenant}
            className="gap-1.5"
          >
            <RefreshCw className={cn("h-4 w-4", loadingTenant && "animate-spin")} />
            刷新
          </Button>
        </div>
        <div className="mt-4">
          <StatStrip>
            <StatTile
              label="今日运行"
              value={myUsage ? myUsage.runs_started : "—"}
            />
            <StatTile
              label="今日 Token"
              value={myUsage ? formatNumber(myUsage.tokens_used) : "—"}
            />
            <StatTile
              label="并发上限"
              value={tenantQuota?.policy.max_concurrent_runs || "不限"}
            />
            <StatTile
              label="每分钟创建"
              value={tenantQuota?.policy.max_creates_per_minute || "不限"}
            />
          </StatStrip>
        </div>
        {myUserId ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-slate-400 dark:text-stone-500">
              我的账号 #{myUserId}
            </span>
            <UsageLine usage={myUsage} />
          </div>
        ) : null}
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="glass-panel p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-[14px] font-semibold text-slate-800 dark:text-stone-100">
                <Gauge className="h-4 w-4 text-brand-600 dark:text-brand-300" />
                租户默认配额
              </h3>
              <p className="mt-1 text-[12px] text-slate-400 dark:text-stone-500">
                没有单独设置的用户都使用这套策略。
                {tenantQuota ? (
                  <span className="ml-1">
                    当前来源：
                    {tenantQuota.policy.source === "tenant" ? "租户策略" : "环境变量默认"}
                  </span>
                ) : null}
              </p>
            </div>
            {tenantQuota?.policy.source === "tenant" ? (
              <Chip tone="brand">已配置</Chip>
            ) : (
              <Chip tone="gray">默认值</Chip>
            )}
          </div>
          <div className="mt-4">
            <QuotaForm
              form={tenantForm}
              onChange={setTenantForm}
              onSubmit={() => void saveTenant()}
              saving={savingTenant}
              submitLabel="保存租户配额"
              disabled={loadingTenant}
            />
          </div>
        </section>

        <section className="glass-panel p-5">
          <div>
            <h3 className="flex items-center gap-2 text-[14px] font-semibold text-slate-800 dark:text-stone-100">
              <UserRound className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              用户配额覆盖
            </h3>
            <p className="mt-1 text-[12px] text-slate-400 dark:text-stone-500">
              给指定用户单独设置上限；保存后优先于租户默认策略。
            </p>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="min-w-[180px] flex-1">
              <span className="text-[12.5px] text-slate-500 dark:text-stone-400">
                用户 ID
              </span>
              <Input
                value={userLookup}
                onChange={(event) => setUserLookup(event.target.value)}
                placeholder="例如 7"
                inputMode="numeric"
                className="mt-1"
              />
            </label>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadUserOverride()}
              disabled={loadingUser}
              className="gap-1.5"
            >
              <Search className="h-4 w-4" />
              {loadingUser ? "查询中…" : "查询"}
            </Button>
          </div>
          {userQuota ? (
            <div className="mt-4 border-t border-slate-100/80 pt-4 dark:border-white/10">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Chip tone={userQuota.policy.source === "user" ? "violet" : "gray"}>
                  {userQuota.policy.source === "user" ? "已有用户覆盖" : "继承租户默认"}
                </Chip>
                <UsageLine usage={userQuota.usage} />
              </div>
              <QuotaForm
                form={userForm}
                onChange={setUserForm}
                onSubmit={() => void saveUserOverride()}
                saving={savingUser}
                submitLabel="保存用户覆盖"
              />
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-slate-300/70 px-4 py-6 text-center text-[12.5px] text-slate-400 dark:border-white/10 dark:text-stone-500">
              输入用户 ID 后查询，可查看并覆盖该用户的配额。
            </div>
          )}
        </section>
      </div>

      <Panel>
        <PanelToolbar>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={eventType} onValueChange={setEventType}>
              <SelectTrigger className="h-9 w-[150px]">
                <SelectValue placeholder="事件类型" />
              </SelectTrigger>
              <SelectContent>
                {eventOptions.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={range} onValueChange={setRange}>
              <SelectTrigger className="h-9 w-[120px]">
                <SelectValue placeholder="时间范围" />
              </SelectTrigger>
              <SelectContent>
                {RANGE_OPTIONS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={userFilter}
              onChange={(event) => setUserFilter(event.target.value)}
              placeholder="用户 ID"
              inputMode="numeric"
              className="h-9 w-[110px]"
            />
            <Input
              value={taskFilter}
              onChange={(event) => setTaskFilter(event.target.value)}
              placeholder="任务 ID"
              inputMode="numeric"
              className="h-9 w-[110px]"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => void refreshAudit(0)}
              disabled={auditLoading}
              className="gap-1.5"
            >
              <Search className="h-4 w-4" />
              查询
            </Button>
          </div>
          <span className="ml-auto text-[12px] text-slate-400 dark:text-stone-500">
            共 {total} 条
          </span>
        </PanelToolbar>

        {auditLoading && auditRows.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-6 py-14 text-[13px] text-slate-400 dark:text-stone-500">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-300 border-t-brand-600" />
            加载审计日志…
          </div>
        ) : auditRows.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-5 w-5" />}
            title="暂无审计记录"
            description="任务创建、工具调用、审批和产物下载会记录在这里。"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>时间</th>
                  <th className={thClass}>事件</th>
                  <th className={thClass}>工具</th>
                  <th className={thClass}>动作</th>
                  <th className={thClass}>任务</th>
                  <th className={thClass}>用户</th>
                  <th className={thClass}>结果</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.map((row) => {
                  const meta = EVENT_META[row.event_type];
                  return (
                    <tr
                      key={row.id}
                      className={cn(trClass, "cursor-pointer")}
                      onClick={() => setDetail(row)}
                    >
                      <td className={cn(tdClass, "whitespace-nowrap text-[12.5px]")}>
                        {formatTime(row.created_at)}
                      </td>
                      <td className={tdClass}>
                        <Chip tone={meta?.tone ?? "gray"}>
                          {meta?.label ?? row.event_type}
                        </Chip>
                      </td>
                      <td className={cn(tdClass, "text-[13px]")}>
                        {row.tool_name || "—"}
                      </td>
                      <td className={cn(tdClass, "text-[13px]")}>
                        {row.action || "—"}
                      </td>
                      <td className={cn(tdClass, "tabular-nums")}>
                        {row.task_id ?? "—"}
                      </td>
                      <td className={cn(tdClass, "tabular-nums")}>
                        {row.user_id || "—"}
                      </td>
                      <td className={cn(tdClass, "text-[12.5px]")}>
                        {row.result_status || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-slate-100/80 px-3.5 py-3 dark:border-white/10">
          <span className="text-[12px] text-slate-400 dark:text-stone-500">
            {total === 0
              ? "第 0 / 0 页"
              : `第 ${Math.floor(offset / PAGE_SIZE) + 1} / ${Math.ceil(
                  total / PAGE_SIZE,
                )} 页`}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canPrev || auditLoading}
              onClick={() => void refreshAudit(Math.max(0, offset - PAGE_SIZE))}
              className="gap-1"
            >
              <ChevronLeft className="h-4 w-4" />
              上一页
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canNext || auditLoading}
              onClick={() => void refreshAudit(offset + PAGE_SIZE)}
              className="gap-1"
            >
              下一页
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </Panel>

      <Sheet
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        title={
          detail
            ? EVENT_META[detail.event_type]?.label ?? detail.event_type
            : "审计详情"
        }
        subtitle={detail ? formatTime(detail.created_at) : undefined}
        headerExtra={
          detail?.tool_name ? <Chip tone="sky">{detail.tool_name}</Chip> : null
        }
      >
        {detail ? (
          <div className="space-y-4">
            <SheetSection title="基本信息">
              <div className="space-y-2">
                <SheetField label="任务">{detail.task_id ?? "—"}</SheetField>
                <SheetField label="用户">{detail.user_id || "—"}</SheetField>
                <SheetField label="运行">{detail.run_id || "—"}</SheetField>
                <SheetField label="动作">{detail.action || "—"}</SheetField>
                <SheetField label="结果">{detail.result_status || "—"}</SheetField>
                <SheetField label="来源 IP">{detail.client_ip || "—"}</SheetField>
              </div>
            </SheetSection>
            <SheetSection title="参数">
              <pre className="max-h-64 overflow-auto rounded-lg bg-slate-50/80 p-3 text-[12px] leading-relaxed text-slate-600 dark:bg-white/[0.04] dark:text-stone-300">
                {JSON.stringify(detail.args ?? {}, null, 2)}
              </pre>
            </SheetSection>
            <SheetSection title="详情">
              <pre className="max-h-64 overflow-auto rounded-lg bg-slate-50/80 p-3 text-[12px] leading-relaxed text-slate-600 dark:bg-white/[0.04] dark:text-stone-300">
                {JSON.stringify(detail.detail ?? {}, null, 2)}
              </pre>
            </SheetSection>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
