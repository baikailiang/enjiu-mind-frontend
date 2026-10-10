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
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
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

/** 角色码 → 对应的 badge 颜色类，与 role-management 页保持一致 */
const ROLE_BADGE_COLOR: Record<string, string> = {
  owner: "bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300",
  editor: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  viewer: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-stone-300",
};

/** 角色码 → 描述文案颜色（弱化一档） */
const ROLE_DESC_COLOR: Record<string, string> = {
  owner: "text-brand-600 dark:text-brand-300",
  editor: "text-emerald-600 dark:text-emerald-300",
  viewer: "text-slate-500 dark:text-stone-400",
};

/**
 * 「添加成员」下拉的可选候选人。
 *
 * 两类人要排除：
 * - **已经是成员的** —— 重复添加没意义（改角色走列表里的那个下拉）；
 * - **知识库创建者** —— 他对库有全部权限（`has_kb_permission` 里 owner_id 一票通过），
 *   再给他配一个「只读」角色既自相矛盾、又能被自己移除。后端也会拒绝（400）。
 *
 * 抽成导出的纯函数是为了能直接单测这层过滤，不必去驱动 Radix Select 展开。
 */
export function addableCandidates(
  candidates: TenantMember[],
  members: KbMember[],
  ownerId?: number | null,
): TenantMember[] {
  const memberIds = new Set(members.map((m) => m.user_id));
  return candidates.filter(
    (c) => !memberIds.has(c.user_id) && (ownerId == null || c.user_id !== ownerId),
  );
}

export function KbMemberDialog({
  kbId,
  kbName,
  ownerId,
  open,
  onOpenChange,
  canManage,
}: {
  kbId: number;
  kbName: string;
  /**
   * 知识库创建者（`knowledge_bases.owner_id`）。
   *
   * 创建者对库有**全部权限**，是权限体系里的既成事实，不该再作为「成员」被
   * 显式授权 —— 否则会出现「给创建者配一个只读角色」这种自相矛盾的状态，
   * 而且他能随时把自己移除。所以选人下拉里必须把他排除掉。
   * 存量库这个字段可能是空的（建库时还没写 owner），那就不排除任何人。
   */
  ownerId?: number | null;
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
  /** 待确认移除的成员：非空即打开确认弹窗（替代原生 window.confirm） */
  const [removeTarget, setRemoveTarget] = useState<KbMember | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rows, tenant, roleRows] = await Promise.all([
        listKbMembers(kbId),
        listTenantMembers().catch(() => [] as TenantMember[]),
        // 只看知识库域的角色：模型角色不出现在知识库成员管理里
        listRoles("kb").catch(() => [] as OrgRole[]),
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
        { id: 0, code: KB_ROLE_EDITOR, name: BUILTIN_ROLE_LABEL[KB_ROLE_EDITOR], scope: "kb",
          description: "可上传文档、修改抓取配置、触发同步", is_builtin: true, permissions: [], usage_count: 0 },
        { id: 0, code: KB_ROLE_VIEWER, name: BUILTIN_ROLE_LABEL[KB_ROLE_VIEWER], scope: "kb",
          description: "只能查看，不能改动内容", is_builtin: true, permissions: [], usage_count: 0 },
      ];

  /** 角色码 → 显示名。认不出就原样显示码，不隐藏 */
  function roleLabel(code: string): string {
    return roleOptions.find((r) => r.code === code)?.name
      ?? BUILTIN_ROLE_LABEL[code]
      ?? code;
  }

  /** 已经是成员的人不再出现在「添加」下拉里 */
  const addable = addableCandidates(candidates, members, ownerId);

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

  /** 点垃圾桶：只开确认弹窗，不动接口 */
  function askRemove(member: KbMember) {
    setRemoveTarget(member);
  }

  /** 确认弹窗里点「移出」：这时才真正调接口 */
  async function confirmRemove() {
    if (!removeTarget) return;
    setBusy(true);
    setError(null);
    try {
      await removeKbMember(kbId, removeTarget.user_id);
      setRemoveTarget(null);
      await reload();
    } catch (err) {
      // 失败也收起确认框：错误提示显示在成员弹窗顶部，留着会被它盖住
      setRemoveTarget(null);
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
              <p className={cn(
                "text-[11px] leading-relaxed",
                ROLE_DESC_COLOR[pickRole]
                  ?? "text-violet-600 dark:text-violet-300",
              )}>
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
                            ROLE_BADGE_COLOR[m.role]
                              ?? "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
                          )}
                        >
                          {roleLabel(m.role)}
                        </span>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => askRemove(m)}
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

      {/* 移除成员的确认：项目统一的 ConfirmDialog，不再弹原生 window.confirm。
          放在 DialogContent 之外、Dialog 之内 —— Radix 的 Dialog Root 只是个
          context provider，允许放任意子节点；两个弹窗各自 Portal 到 body，
          互不嵌套，焦点与「点外部关闭」不会互相串。 */}
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(next) => !next && setRemoveTarget(null)}
        title={`把「${removeTarget?.username ?? ""}」移出知识库？`}
        description="移除后该成员将失去对本知识库的访问权限，需要时可以重新添加。"
        confirmText="移出"
        destructive
        busy={busy}
        onConfirm={() => void confirmRemove()}
      />
    </Dialog>
  );
}
