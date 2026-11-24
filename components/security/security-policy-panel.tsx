"use client";

import { useCallback, useEffect, useState } from "react";
import { History, Loader2, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  getSecurityPolicy,
  listSecurityPolicyAudit,
  previewSecurityPolicy,
  putSecurityPolicy,
  type SecurityPolicyAuditItem,
  type SecurityPolicyPreview,
  type SecurityPolicySettings,
  type SecurityPolicySnapshot,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Chip, EmptyState, Panel, PanelToolbar } from "@/components/settings/section-ui";
import { PolicyForm } from "@/components/security/policy-form";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("zh-CN", { hour12: false });
}

export function SecurityPolicyPanel() {
  const [snapshot, setSnapshot] = useState<SecurityPolicySnapshot | null>(null);
  const [form, setForm] = useState<SecurityPolicySettings | null>(null);
  const [audits, setAudits] = useState<SecurityPolicyAuditItem[]>([]);
  const [preview, setPreview] = useState<SecurityPolicyPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await getSecurityPolicy();
      setSnapshot(data);
      setForm(data.tenant);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "安全策略加载失败");
    }
    try {
      const audit = await listSecurityPolicyAudit({ limit: 10 });
      setAudits(audit.items);
    } catch {
      setAudits([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (!form) return;
    setBusy(true);
    try {
      await putSecurityPolicy(form);
      toast.success("租户策略已保存，新运行将按新策略执行");
      setPreview(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function runPreview() {
    if (!form) return;
    setPreviewing(true);
    try {
      setPreview(await previewSecurityPolicy({ scope: "tenant", settings: form }));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "预演失败");
    } finally {
      setPreviewing(false);
    }
  }

  if (!snapshot || !form) {
    return (
      <div className="glass-panel flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
        {error ? (
          error
        ) : (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-slate-500 dark:bg-white/5 dark:text-stone-400">
        平台基线由部署方锁定；租户只能在此基础上收紧，保存后对新运行生效，正在运行的任务继续使用旧策略。
        {snapshot.enforce ? "" : " 当前为观察模式，策略不会下发到引擎。"}
      </div>

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            租户策略
            <Chip tone="gray">v{snapshot.tenant_version}</Chip>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void runPreview()} disabled={previewing || busy}>
            {previewing ? "预演中…" : "预览变更"}
          </Button>
          <Button type="button" size="sm" onClick={() => void save()} disabled={busy || (preview ? !preview.valid : false)}>
            <Save className="mr-1 h-3.5 w-3.5" aria-hidden />
            保存策略
          </Button>
        </PanelToolbar>
        <div className="p-3.5">
          <PolicyForm
            value={form}
            onChange={(next) => {
              setForm(next);
              setPreview(null);
            }}
            baseline={snapshot.baseline}
            disabled={busy}
          />
          {preview ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600 dark:bg-white/5 dark:text-stone-300">
              <Chip tone={preview.valid ? "green" : "rose"}>
                {preview.valid ? "可保存" : "包含放宽项"}
              </Chip>
              <span>
                变更：{preview.changes.length ? preview.changes.join("、") : "无字段变化"}
              </span>
              <span className="text-slate-400">预演不会保存，只做校验。</span>
            </div>
          ) : null}
        </div>
      </Panel>

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
            <History className="h-4 w-4" aria-hidden />
            策略变更审计
          </div>
        </PanelToolbar>
        {audits.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<History className="h-5 w-5" aria-hidden />}
              title="暂无策略变更"
              description="保存策略后会在这里留下变更记录。"
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100/80 dark:divide-white/10">
            {audits.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-[13px] text-slate-700 dark:text-stone-200">
                    {item.scope === "tenant" ? "租户策略" : `智能体 ${item.target_id}`}
                    <span className="ml-2 text-[11.5px] text-slate-400">
                      v{item.version}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] text-slate-400 dark:text-stone-500">
                    {item.changes.length ? item.changes.join("、") : "无字段变化"}
                  </div>
                </div>
                <span className="shrink-0 text-[11.5px] text-slate-400 dark:text-stone-500">
                  {formatTime(item.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}