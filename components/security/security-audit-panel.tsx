"use client";

import { useCallback, useEffect, useState } from "react";
import { History, Loader2, RefreshCw } from "lucide-react";

import {
  ApiError,
  listAgentTaskAudit,
  type AgentTaskAuditEntry,
} from "@/lib/api";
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

const PAGE_SIZE = 30;

const EVENT_LABELS: Record<string, string> = {
  "task.create": "创建任务",
  "task.start": "任务启动",
  "task.finish": "任务结束",
  "task.input": "审批/回答",
  "task.retry": "重试",
  "task.stop": "停止",
  "tool.call": "工具调用",
  "tool.result": "工具结果",
  "input.requested": "请求确认",
  "input.answered": "已确认",
  "team.create": "创建团队",
  "team.finished": "团队结束",
  "team.member.error": "成员异常",
  "artifact.download": "下载产物",
  "quota.update": "调整配额",
};

const EVENT_FILTERS = [
  { value: "", label: "全部事件" },
  { value: "tool.call", label: "工具调用" },
  { value: "tool.result", label: "工具结果" },
  { value: "task.input", label: "审批/回答" },
  { value: "input.requested", label: "请求确认" },
  { value: "task.finish", label: "任务结束" },
  { value: "team.member.error", label: "成员异常" },
];

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("zh-CN", { hour12: false });
}

function resultTone(status: string): ChipTone {
  const value = (status || "").toLowerCase();
  if (value.includes("denied") || value.includes("failed") || value.includes("error")) {
    return "rose";
  }
  if (value.includes("approved") || value.includes("ok") || value.includes("success")) {
    return "green";
  }
  return "gray";
}

export function SecurityAuditPanel() {
  const [items, setItems] = useState<AgentTaskAuditEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [eventType, setEventType] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAgentTaskAudit({
        event_type: eventType || undefined,
        limit: PAGE_SIZE,
        offset,
      });
      setItems(res.items);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setItems([]);
      setTotal(0);
      setError(err instanceof ApiError ? err.message : "审计加载失败");
    } finally {
      setLoading(false);
    }
  }, [eventType, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </p>
      ) : null}

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 items-center gap-2">
            <History className="h-4 w-4 text-slate-400" aria-hidden />
            <select
              value={eventType}
              onChange={(event) => {
                setEventType(event.target.value);
                setOffset(0);
              }}
              className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[13px] text-slate-700 outline-none dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            >
              {EVENT_FILTERS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="text-[12px] text-slate-400 dark:text-stone-500">
              共 {total} 条
            </span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
            刷新
          </Button>
        </PanelToolbar>

        {items === null ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : items.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<History className="h-5 w-5" aria-hidden />}
              title="暂无审计记录"
              description="任务运行、工具调用和审批动作会记录在这里。"
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>时间</th>
                  <th className={thClass}>事件</th>
                  <th className={thClass}>工具/动作</th>
                  <th className={thClass}>结果</th>
                  <th className={thClass}>任务/运行</th>
                  <th className={thClass}>用户</th>
                  <th className={thClass}>IP</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className={trClass}>
                    <td className={tdClass}>
                      <span className="whitespace-nowrap text-[12px] text-slate-500 dark:text-stone-400">
                        {formatTime(item.created_at)}
                      </span>
                    </td>
                    <td className={tdClass}>
                      <Chip tone="gray">
                        {EVENT_LABELS[item.event_type] || item.event_type}
                      </Chip>
                    </td>
                    <td className={tdClass}>
                      <span className="text-[12.5px] text-slate-700 dark:text-stone-200">
                        {item.tool_name || item.action || "—"}
                      </span>
                    </td>
                    <td className={tdClass}>
                      {item.result_status ? (
                        <Chip tone={resultTone(item.result_status)}>{item.result_status}</Chip>
                      ) : (
                        <span className="text-[12px] text-slate-400">—</span>
                      )}
                    </td>
                    <td className={tdClass}>
                      <span className="text-[12px] text-slate-500 dark:text-stone-400">
                        {item.task_id != null ? `任务 #${item.task_id}` : "—"}
                        {item.run_id ? ` · ${item.run_id}` : ""}
                      </span>
                    </td>
                    <td className={tdClass}>
                      <span className="text-[12px] text-slate-500 dark:text-stone-400">
                        #{item.user_id}
                      </span>
                    </td>
                    <td className={tdClass}>
                      <span className="text-[12px] text-slate-400">{item.client_ip || "—"}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-slate-100/80 px-3.5 py-2.5 text-[12px] text-slate-500 dark:border-white/10 dark:text-stone-400">
          <span>
            第 {page} / {pages} 页
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={offset <= 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              上一页
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={offset + PAGE_SIZE >= total || loading}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              下一页
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}