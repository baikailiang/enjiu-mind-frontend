"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  createRole,
  deleteRole,
  listPermissions,
  listRoles,
  updateRole,
  type OrgRole,
  type PermissionDef,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  Sheet,
  SheetSection,
} from "@/components/settings/section-ui";

/** 资源类型的中文标签 */
const RESOURCE_LABEL: Record<string, string> = {
  kb: "知识库",
  document: "文档",
  model: "模型",
  workflow: "工作流",
  graph: "图谱",
};

/**
 * 角色管理。
 *
 * **卡片网格 + 权限矩阵**：
 * - 卡片能一眼看到「几个权限、几个人在用」——角色总数很少（3 个内置 + 几个自定义），
 *   用列表会把这两列挤没；
 * - 点开卡片在下方展开权限矩阵，按资源分组，比一长串平铺好读。
 *
 * 内置角色（`is_builtin`）**只读**：它们是权限判定的兜底
 * （`_BUILTIN_ROLE_PERMISSIONS`），删了或改坏了会让 owner 也失去权限。
 * 后端 `PATCH /org/roles/{id}` 也会拒（400），前端这里只是提前把按钮禁掉，
 * 避免「点进去才发现不能改」。
 */
export function RoleManagement() {
  const [roles, setRoles] = useState<OrgRole[]>([]);
  const [permissions, setPermissions] = useState<PermissionDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [selectedId, setSelectedId] = useState<number | null>(null);

  /** 新建 / 编辑共用一个抽屉。editing 为 null 表示新建 */
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<OrgRole | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const [deleteTarget, setDeleteTarget] = useState<OrgRole | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [roleRows, permRows] = await Promise.all([listRoles(), listPermissions()]);
      setRoles(roleRows);
      setPermissions(permRows);
      setSelectedId((prev) => {
        if (prev != null && roleRows.some((r) => r.id === prev)) return prev;
        return roleRows[0]?.id ?? null;
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载角色失败（需要管理员权限）");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** 按资源分组，界面上一个资源一个区块 */
  const grouped = useMemo(() => {
    const map = new Map<string, PermissionDef[]>();
    permissions.forEach((p) => {
      const list = map.get(p.resource) ?? [];
      list.push(p);
      map.set(p.resource, list);
    });
    return Array.from(map.entries());
  }, [permissions]);

  const selected = useMemo(
    () => roles.find((r) => r.id === selectedId) ?? null,
    [roles, selectedId],
  );

  function openCreate() {
    setEditing(null);
    setCode("");
    setName("");
    setDescription("");
    setPicked(new Set());
    setEditorOpen(true);
  }

  function openEdit(role: OrgRole) {
    setEditing(role);
    setCode(role.code);
    setName(role.name);
    setDescription(role.description);
    setPicked(new Set(role.permissions));
    setEditorOpen(true);
  }

  function togglePermission(permCode: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(permCode)) next.delete(permCode);
      else next.add(permCode);
      return next;
    });
  }

  async function handleSave() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      if (editing) {
        // 权限是整份覆盖：提交的就是矩阵里的完整集合
        await updateRole(editing.id, {
          name: name.trim(),
          description: description.trim(),
          permissions: Array.from(picked),
        });
        toast.success(`已更新角色「${name.trim()}」`);
      } else {
        await createRole({
          code: code.trim(),
          name: name.trim(),
          description: description.trim(),
          permissions: Array.from(picked),
        });
        toast.success(`已创建角色「${name.trim()}」`);
      }
      setEditorOpen(false);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteRole(deleteTarget.id);
      toast.success(`已删除角色「${deleteTarget.name}」`);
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
        <PanelToolbar>
          <span className="text-[13px] text-slate-500 dark:text-stone-400">
            {roles.length} 个角色
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => void reload()}
            disabled={loading || busy}
            aria-label="刷新"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} aria-hidden />
          </Button>
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            新建角色
          </Button>
        </PanelToolbar>

        {loading && roles.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-14 text-[13px] text-slate-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </p>
        ) : roles.length === 0 ? (
          <EmptyState
            className="m-3 border-0"
            icon={<ShieldCheck className="h-6 w-6" aria-hidden />}
            title="还没有角色"
            description="角色决定「能做什么」。内置的所有者/可编辑/只读通常够用，需要更细的划分时再建自定义角色。"
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
            {roles.map((role) => {
              const active = role.id === selectedId;
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setSelectedId(role.id)}
                  className={cn(
                    "rounded-xl border p-3.5 text-left transition-all",
                    active
                      ? "border-brand-400 bg-brand-50/70 shadow-sm dark:border-brand-400/60 dark:bg-brand-500/10"
                      : "border-slate-200/80 bg-white/70 hover:border-brand-300 hover:bg-white/90 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-brand-400/50 dark:hover:bg-white/[0.07]",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                      {role.name}
                    </span>
                    <Chip tone={role.is_builtin ? "gray" : "violet"}>
                      {role.is_builtin ? "内置" : "自定义"}
                    </Chip>
                  </div>
                  <div className="mt-1 truncate font-mono text-[12.5px] text-slate-500 dark:text-stone-400">
                    {role.code}
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-slate-500 dark:text-stone-400">
                    <span>{role.permissions.length} 项权限</span>
                    <span className="text-slate-300 dark:text-stone-600">·</span>
                    <span>{role.usage_count} 人在用</span>
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={openCreate}
              className="flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300/80 text-brand-600 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-white/15 dark:text-brand-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/10"
            >
              <Plus className="h-5 w-5" aria-hidden />
              <span className="text-[13.5px]">新建角色</span>
            </button>
          </div>
        )}
      </Panel>

      {/* ── 权限矩阵 ───────────────────────────────────────────────── */}
      {selected ? (
        <Panel>
          <PanelToolbar>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                  {selected.name}
                </span>
                <span className="font-mono text-[12.5px] text-slate-500 dark:text-stone-400">
                  {selected.code}
                </span>
                <Chip tone={selected.is_builtin ? "gray" : "violet"}>
                  {selected.is_builtin ? "内置" : "自定义"}
                </Chip>
              </div>
              {selected.description ? (
                <div className="mt-1 text-[12.5px] text-slate-500 dark:text-stone-400">
                  {selected.description}
                </div>
              ) : null}
            </div>

            <div className="ml-auto flex items-center gap-2">
              {selected.is_builtin ? (
                <span
                  className="text-[12.5px] text-slate-500 dark:text-stone-400"
                  title="内置角色是权限判定的兜底，改坏了 owner 会一起失去权限"
                >
                  内置角色不可修改
                </span>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openEdit(selected)}
                    disabled={busy}
                  >
                    编辑权限
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDeleteTarget(selected)}
                    disabled={busy}
                  >
                    <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
                    删除
                  </Button>
                </>
              )}
            </div>
          </PanelToolbar>

          <div className="flex flex-col gap-3.5 p-4">
            {grouped.map(([resource, list]) => (
              <div key={resource}>
                <h3 className="mb-2 text-[12.5px] font-semibold tracking-wide text-slate-500 dark:text-stone-400">
                  {RESOURCE_LABEL[resource] ?? resource}
                </h3>
                <ul className="flex flex-col gap-2 border-l-2 border-brand-200/70 pl-3.5 dark:border-brand-500/25">
                  {list.map((p) => {
                    const on = selected.permissions.includes(p.code);
                    return (
                      <li key={p.code} className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className={cn(
                            "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border text-[10px]",
                            on
                              ? "border-brand-500 bg-brand-600 text-white dark:border-brand-400 dark:bg-brand-500"
                              : "border-slate-300 bg-white/70 dark:border-white/20 dark:bg-white/5",
                          )}
                        >
                          {on ? "✓" : ""}
                        </span>
                        <span className="min-w-0 flex-1 text-[13.5px] text-slate-600 dark:text-stone-300">
                          {p.description}
                        </span>
                        <span className="shrink-0 font-mono text-[11.5px] text-slate-300 dark:text-stone-600">
                          {p.code}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {grouped.length === 0 ? (
              <p className="text-[13px] text-slate-500 dark:text-stone-400">权限目录为空。</p>
            ) : null}
          </div>

          {!selected.is_builtin ? (
            <p className="border-t border-slate-100/80 px-4 py-2.5 text-[12.5px] leading-relaxed text-slate-400 dark:border-white/10 dark:text-stone-500">
              自定义角色的权限改完<strong className="font-medium">立即对已授权的人生效</strong>
              —— 没有二次确认，改之前先想清楚。
            </p>
          ) : null}
        </Panel>
      ) : null}

      {/* ── 新建 / 编辑抽屉 ────────────────────────────────────────── */}
      <Sheet
        open={editorOpen}
        onOpenChange={(open) => !busy && setEditorOpen(open)}
        title={editing ? `编辑「${editing.name}」` : "新建角色"}
        subtitle={
          editing
            ? "权限是整份覆盖：提交的就是下面勾选的完整集合"
            : "角色标识用于后端判定，建成后不可修改"
        }
      >
        <div className="flex flex-col gap-3.5">
          <SheetSection>
            <div className="flex flex-col gap-3">
              <div>
                <Label htmlFor="role-code">角色标识</Label>
                <Input
                  id="role-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="英文，如 auditor"
                  disabled={editing !== null}
                  className="mt-2 h-10 font-mono text-[13px] disabled:opacity-60"
                />
                {editing ? (
                  <p className="mt-1 text-[12.5px] text-slate-500 dark:text-stone-400">
                    标识不可改 —— 改了会让「谁在用这个角色」难以解释。
                  </p>
                ) : null}
              </div>
              <div>
                <Label htmlFor="role-name">显示名称</Label>
                <Input
                  id="role-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="如 审计员"
                  className="mt-2 h-10"
                />
              </div>
              <div>
                <Label htmlFor="role-desc">说明</Label>
                <Input
                  id="role-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="可选，会显示在成员管理的角色提示里"
                  className="mt-2 h-10"
                />
              </div>
            </div>
          </SheetSection>

          <SheetSection title={`权限（已选 ${picked.size} 项）`}>
            <div className="flex flex-col gap-3">
              {grouped.map(([resource, list]) => (
                <div key={resource}>
                  <h4 className="mb-1.5 text-[12.5px] font-medium text-slate-500 dark:text-stone-400">
                    {RESOURCE_LABEL[resource] ?? resource}
                  </h4>
                  <div className="flex flex-col gap-1.5 border-l-2 border-brand-200/70 pl-3.5 dark:border-brand-500/25">
                    {list.map((p) => (
                      <label
                        key={p.code}
                        className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 hover:bg-white/60 dark:hover:bg-white/5"
                      >
                        <input
                          type="checkbox"
                          checked={picked.has(p.code)}
                          onChange={() => togglePermission(p.code)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
                        />
                        <span className="text-[13.5px] text-slate-600 dark:text-stone-300">
                          {p.description}
                          <span className="ml-1.5 font-mono text-[11.5px] text-slate-300 dark:text-stone-600">
                            {p.code}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </SheetSection>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditorOpen(false)}
              disabled={busy}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={() => void handleSave()}
              disabled={!name.trim() || (!editing && !code.trim()) || busy}
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              {editing ? "保存" : "创建"}
            </Button>
          </div>
        </div>
      </Sheet>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`删除角色「${deleteTarget?.name ?? ""}」？`}
        description={
          deleteTarget && deleteTarget.usage_count > 0
            ? `还有 ${deleteTarget.usage_count} 条授权在用这个角色，删除会被后端拒绝 —— 先去成员管理里解除。`
            : "删除后不可恢复。"
        }
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
