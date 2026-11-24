"use client";

import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  getEngineAgentSecurityPolicy,
  putEngineAgentSecurityPolicy,
  type SecurityEngineAgent,
  type SecurityPolicySettings,
  type SecurityPolicySnapshot,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Chip } from "@/components/settings/section-ui";
import { PolicyForm } from "@/components/security/policy-form";

export function EngineAgentPolicyDialog({
  agent,
  open,
  onOpenChange,
  onSaved,
}: {
  agent: SecurityEngineAgent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [snapshot, setSnapshot] = useState<SecurityPolicySnapshot | null>(null);
  const [form, setForm] = useState<SecurityPolicySettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !agent) return;
    let alive = true;
    setSnapshot(null);
    setForm(null);
    setError(null);
    void getEngineAgentSecurityPolicy(agent.agent_id)
      .then((data) => {
        if (!alive) return;
        setSnapshot(data);
        setForm(data.engine_agent ?? data.tenant);
      })
      .catch((err) => {
        if (alive) setError(err instanceof ApiError ? err.message : "加载失败");
      });
    return () => {
      alive = false;
    };
  }, [open, agent]);

  async function save() {
    if (!agent || !form) return;
    setBusy(true);
    try {
      await putEngineAgentSecurityPolicy(agent.agent_id, form);
      toast.success("内置智能体策略已保存，下次运行生效");
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[86vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            内置智能体安全策略
            <Chip tone="gray">{agent?.agent_id}</Chip>
          </DialogTitle>
          <DialogDescription>
            {agent?.label} 跟随租户策略；这里可以进一步收紧，保存后对新运行生效。
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-[12.5px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </p>
        ) : null}

        {!snapshot || !form ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px] text-slate-500 dark:text-stone-400">
              <span>继承租户策略</span>
              <Chip tone="gray">v{snapshot.tenant_version}</Chip>
              <span>·</span>
              <span>智能体覆盖</span>
              <Chip tone="gray">v{snapshot.engine_agent_version ?? 0}</Chip>
            </div>
            <PolicyForm
              value={form}
              onChange={setForm}
              baseline={snapshot.tenant}
              disabled={busy}
            />
            <div className="mt-4 flex justify-end">
              <Button type="button" size="sm" onClick={() => void save()} disabled={busy}>
                <Save className="mr-1 h-3.5 w-3.5" aria-hidden />
                保存策略
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}