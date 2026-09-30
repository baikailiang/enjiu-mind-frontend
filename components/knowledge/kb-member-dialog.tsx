"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Trash2, UserPlus, Users } from "lucide-react";

import {
  addKbMember,
  listKbMembers,
  listRoles,
  listTenantMembers,
  removeKbMember,
  KB_ROLE_EDITOR,
  KB_ROLE_VIEWER,
  type KbMember,
  type OrgRole,
  type TenantMember,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * 知识库成员管理。
 *
 * 后端的三条成员接口（`/knowledge/{kb}/members`）早就实现了，但前端一直没有
 * 入口 —— 能力存在、界面没有，等于没上线。这个弹窗就是补上那层界面。
 *
 * 两档角色（与后端 `KB_ROLE_VALUES` 一致）：
 * - **可编辑**：上传文档、改抓取配置、触发同步
 * - **只读**：只能看
 *
 * **管理权与成员角色是两件事**：改这个列表需要「库管理权限」（owner 或超管），
 * 而列表里配的是别人对这个库的权限。所以 `canManage` 为假时整个弹窗只读。
 */

/**
 * 内置角色的兜底文案。
 *
 * 正常从 `/org/roles` 拉（**含组织自定义角色**），拉不到时用这份兜底 ——
 * 下拉不至于空着。加了自定义角色之后，这里不再写死两档。
 */
const BUILTIN_ROLE_LABEL: Record<string, string> = {
  [KB_ROLE_EDITOR]: "可编辑",
  [KB_ROLE_VIEWER]: "只读",
};

export function KbMemberDialog({
  kbId,
  kbName,
  open,
  onOpenChange,
  canManage,
}: {
  kbId: number;
  kbName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 当前用户有没有这个库的管理权（决定能不能改成员） */
  canManage: boolean;
}) {
  const [members, setMembers] = useState<KbMember[]>([]);
  /** 可选角色：内置 + 本组织自定义，来自 /org/roles */
  const [roles, setRoles] = useState<OrgRole[]>([]);
  const [candidates, setCandidates] = useState<TenantMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 「添加成员」那一行的两个选择 */
  const [pickUserId, setPickUserId] = useState<string>("");
  const [pickRole, setPickRole] = useState<string>(KB_ROLE_EDITOR);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rows, tenant, roleRows] = await Promise.all([
        listKbMembers(kbId),
        listTenantMembers().catch(() => [] as TenantMember[]),
        listRoles().catch(() => [] as OrgRole[]),
      ]);
      setMembers(rows);
      setCandidates(tenant);
      setRoles(roleRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载成员失败");
    } finally {
      setLoading(false);
    }
  }, [kbId]);

  useEffect(() => {
    if (!open) return;
    setPickUserId("");
    setPickRole(KB_ROLE_EDITOR);
    void reload();
  }, [open, reload]);

  /**
   * 可选角色。拉到就用真实的（含自定义角色），拉不到回落到内置两档 ——
   * **不让下拉空着**，否则用户连 editor 都选不了。
   */
  const roleOptions: OrgRole[] = roles.length > 0
    ? roles
    : [
        { id: 0, code: KB_ROLE_EDITOR, name: BUILTIN_ROLE_LABEL[KB_ROLE_EDITOR],
          description: "可上传文档、修改抓取配置、触发同步", is_builtin: true, permissions: [], usage_count: 0 },
        { id: 0, code: KB_ROLE_VIEWER, name: BUILTIN_ROLE_LABEL[KB_ROLE_VIEWER],
          description: "只能查看，不能改动内容", is_builtin: true, permissions: [], usage_count: 0 },
      ];

  /** 角色码 → 显示名。认不出就原样显示码，不隐藏 */
  function roleLabel(code: string): string {
    return roleOptions.find((r) => r.code === code)?.name
      ?? BUILTIN_ROLE_LABEL[code]
      ?? code;
  }

  /** 已经是成员的人不再出现在「添加」下拉里 */
  const memberIds = new Set(members.map((m) => m.user_id));
  const addable = candidates.filter((c) => !memberIds.has(c.user_id));

  async function handleAdd() {
    if (!pickUserId) return;
    setBusy(true);
    setError(null);
    try {
      await addKbMember(kbId, { user_id: Number(pickUserId), role: pickRole });
      setPickUserId("");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "添加失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRoleChange(userId: number, role: string) {
    setBusy(true);
    setError(null);
    try {
      await addKbMember(kbId, { user_id: userId, role });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改角色失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(userId: number, username: string) {
    // 移除是不可逆的，问一句再动手
    if (!window.confirm(`确定把「${username}」移出这个知识库？`)) return;
    setBusy(true);
    setError(null);
    try {
      await removeKbMember(kbId, userId);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "移除失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-600 dark:text-brand-300" aria-hidden />
            成员管理
          </DialogTitle>
          <DialogDescription>
            {kbName}
            {!canManage && "（你没有这个知识库的管理权限，只能查看）"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <p className="rounded-xl border border-red-200/70 bg-red-50/70 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          )}

          {/* 添加成员：只有管理权的人看得到 */}
          {canManage && (
            <div className="space-y-2 rounded-xl border border-brand-200/70 bg-brand-50/60 p-3 dark:border-brand-500/30 dark:bg-brand-500/12">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-brand-600 dark:text-brand-300" aria-hidden />
                <Label className="text-sm font-medium text-slate-700 dark:text-stone-200">
                  添加成员
                </Label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={pickUserId} onValueChange={setPickUserId}>
                  <SelectTrigger className="min-w-[200px] flex-1">
                    <SelectValue placeholder="选择本组织的成员" />
                  </SelectTrigger>
                  <SelectContent>
                    {addable.length === 0 ? (
                      <SelectItem value="__none__" disabled>
                        本组织没有可添加的成员
                      </SelectItem>
                    ) : (
                      addable.map((c) => (
                        <SelectItem key={c.user_id} value={String(c.user_id)}>
                          {c.username}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                <Select value={pickRole} onValueChange={setPickRole}>
                  <SelectTrigger className="w-[120px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((r) => (
                      <SelectItem key={r.code} value={r.code}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  onClick={() => void handleAdd()}
                  disabled={!pickUserId || busy}
                >
                  添加
                </Button>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-stone-400">
                {roleOptions.find((r) => r.code === pickRole)?.description ?? ""}
              </p>
            </div>
          )}

          {/* 成员列表 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium text-slate-700 dark:text-stone-200">
                成员（{members.length}）
              </Label>
              {loading && (
                <span className="flex items-center gap-1 text-xs text-slate-400 dark:text-stone-500">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                  加载中
                </span>
              )}
            </div>

            {!loading && members.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-sm text-slate-400 dark:border-white/10 dark:text-stone-500">
                还没有单独授权的成员
                <span className="mt-1 block text-xs">
                  库的创建者与超级管理员天然拥有全部权限，不需要在这里添加
                </span>
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80 dark:divide-white/5 dark:border-white/10">
                {members.map((m) => (
                  <li
                    key={m.user_id}
                    className="flex items-center justify-between gap-3 bg-white/60 px-3 py-2.5 dark:bg-white/[0.03]"
                  >
                    <span className="min-w-0 truncate text-sm text-slate-700 dark:text-stone-200">
                      {m.username}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      {canManage ? (
                        <Select
                          value={m.role}
                          onValueChange={(v) => void handleRoleChange(m.user_id, v)}
                        >
                          <SelectTrigger className="h-8 w-[110px] text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {roleOptions.map((r) => (
                              <SelectItem key={r.code} value={r.code}>
                                {r.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-medium",
                            m.role === KB_ROLE_EDITOR
                              ? "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                              : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-stone-300",
                          )}
                        >
                          {roleLabel(m.role)}
                        </span>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemove(m.user_id, m.username)}
                          aria-label={`移除 ${m.username}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:text-stone-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
