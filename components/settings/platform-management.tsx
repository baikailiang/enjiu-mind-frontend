"use client";

import { useCallback, useEffect, useState } from "react";
import { Globe2, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { createTenant, deleteTenant, listTenants, type TenantInfo } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { KgraphHealthCard } from "@/components/settings/kgraph-health-card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Chip,
  EmptyState,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/settings/section-ui";

/**
 * 平台运营：全平台的组织（原「租户」）总览 + 静态知识图谱概念向量自检。仅超级管理员可见。
 *
 * 组织总览是「平台层」与「组织层」分离后留给平台管理员的常驻入口：
 * 一所学校 / 一家企业一个组织；建好组织后，到「成员」分区把负责人
 * 归到新组织并授予 owner 角色，之后那个组织就由它自己的管理员自治。
 *
 * 概念向量自检（`KgraphHealthCard`）放在这里，是因为它盯的是**静态本体层的本地对齐**：
 * 概念向量全平台共享一份、固定用本地 bge-m3 现算比对，与各知识库自己登记的向量模型
 * 无关；而「换本地向量模型」正是平台级运维动作，它引发的对齐静默失效没有任何别的
 * 界面能看出来。
 */
export function PlatformManagement() {
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<TenantInfo | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setTenants(await listTenants());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载组织列表失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function handleCreate() {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    try {
      await createTenant(name, newDescription.trim());
      toast.success(`已创建组织「${name}」`);
      setCreateOpen(false);
      setNewName("");
      setNewDescription("");
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTenant() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteTenant(deleteTarget.id);
      toast.success(`已删除组织「${deleteTarget.name}」`);
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100/80 px-4 py-3 dark:border-white/10">
          <Globe2 className="h-4 w-4 text-slate-400 dark:text-stone-500" aria-hidden />
          <span className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
            全平台组织
          </span>
          <span className="text-[13px] tabular-nums text-slate-400 dark:text-stone-500">
            {tenants.length}
          </span>
          <span className="ml-auto text-[13px] text-slate-400 dark:text-stone-500">
            一所学校 / 一家企业一个组织，数据完全隔离
          </span>
          <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            新建组织
          </Button>
        </div>

        {loading ? (
          <p className="flex items-center justify-center gap-2 py-14 text-[13px] text-slate-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </p>
        ) : tenants.length === 0 ? (
          <EmptyState
            className="m-3 border-0"
            icon={<Globe2 className="h-6 w-6" aria-hidden />}
            title="还没有组织"
            description="建好组织后，把用户归属到组织里，即可开始多组织运营。"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>组织</th>
                  <th className={thClass}>备注</th>
                  <th className={thClass}>
                    <span className="sr-only">操作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tenants.map((t) => (
                  <tr key={t.id} className={trClass}>
                    <td className={tdClass}>
                      <span className="flex items-center gap-2">
                        <span className="font-medium text-slate-700 dark:text-stone-200">
                          {t.name}
                        </span>
                        {t.is_default ? <Chip tone="brand">默认</Chip> : null}
                      </span>
                    </td>
                    <td className={tdClass}>
                      {t.description
                        ? t.description
                        : t.is_default
                          ? "存量数据与未分配用户自动归属这里"
                          : "—"}
                    </td>
                    <td className={tdClass}>
                      <button
                        type="button"
                        disabled={busy || t.is_default}
                        onClick={() => setDeleteTarget(t)}
                        title={t.is_default ? "默认组织不能删除" : "删除组织"}
                        className={
                          t.is_default
                            ? "inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-slate-300 dark:text-stone-600"
                            : "inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400 disabled:opacity-40"
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <p className="rounded-lg border border-brand-200/60 bg-brand-50/50 px-3 py-2 text-[12.5px] leading-snug text-brand-700 dark:border-brand-500/25 dark:bg-brand-500/10 dark:text-brand-300">
        💡 新组织建好后，到「成员」分区把负责人归属到新组织，
        并把他的组织角色设为管理员 —— 之后这个组织就由他自理，平台不再介入日常管理。
      </p>

      {/* 概念向量自检：把「换本地向量模型导致静态知识图谱本地对齐静默失效」摊开给平台管理员看 */}
      <KgraphHealthCard />

      <Dialog open={createOpen} onOpenChange={(next) => !busy && setCreateOpen(next)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>新建组织</DialogTitle>
            <DialogDescription>创建后不可删除，请确认名称无误。</DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-col gap-3">
            <div>
              <Label htmlFor="pt-name">组织名称</Label>
              <Input
                id="pt-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="如：XX 职业技术学院"
                className="mt-2 h-10"
              />
            </div>
            <div>
              <Label htmlFor="pt-desc">备注</Label>
              <Input
                id="pt-desc"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="组织的用途或归属说明（可选）"
                className="mt-2 h-10"
              />
            </div>
          </div>
          <DialogFooter className="mt-5">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={busy}>
              取消
            </Button>
            <Button type="button" onClick={() => void handleCreate()} disabled={!newName.trim() || busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 删除组织确认 ─────────────────────────────────────────────── */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (busy) return;
          if (!next) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除组织「{deleteTarget?.name}」</DialogTitle>
            <DialogDescription>
              这是一个<strong className="font-medium">顶级实体</strong>，删除后该组织下的所有
              数据隔离边界都将消失。
              <br />
              <span className="text-red-500">
                后端会先检查：只要还有成员、知识库、部门、工作流或导入任务任何一项存在，
                删除就会被拒绝 —— 先到对应分区清理干净再来。
              </span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={busy}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteTenant()}
              disabled={busy}
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
