"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Cpu,
  Crown,
  Eye,
  FileText,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Minus,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Workflow,
} from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  Sheet,
  SheetSection,
  type ChipTone,
} from "@/components/settings/section-ui";

/**
 * 「新建角色」入口开关。
 *
 * 当前**关闭**：知识库角色（owner / editor）与模型管理角色（org_admin /
 * org_member）只提供内置角色，不开放自定义角色的新建入口。
 * 关掉它同时收起两处入口 —— 面板工具条上的按钮，与卡片网格末尾的虚线「新建角色」卡片。
 *
 * 将来要恢复自定义角色，把这里置回 `true` 即可，创建抽屉与 `POST /org/roles`
 * 的调用链都还留着，不必重写。
 */
const CREATE_ROLE_ENABLED: boolean = false;

/** 两个作用域的页签：文案与「在哪分配」的提示 */
const SCOPE_TABS: { value: "kb" | "org"; label: string; hint: string }[] = [
  { value: "kb", label: "知识库角色", hint: "知识库角色只承载知识库权限，在「知识库成员管理」中分配。" },
  { value: "org", label: "模型管理角色", hint: "只承载模型中心权限，在「组织成员管理」中分配。" },
];

/** 资源类型的中文标签 */
const RESOURCE_LABEL: Record<string, string> = {
  kb: "知识库",
  document: "文档",
  model: "模型",
  workflow: "工作流",
  graph: "图谱",
};

/**
 * 内置角色按权限层级给 Chip 上色，自定义角色统一紫色区分。
 *
 * 知识库的 viewer 已下线，这里不再给它配色 —— 使用处都有 `?? "gray"` 兜底，
 * 遇到未预置的角色码不会渲染成空白。
 */
const BUILTIN_ROLE_TONE: Record<string, ChipTone> = {
  owner: "brand",     // 顶级权限
  editor: "green",    // 次权限
  org_admin: "brand", // 模型管理员：模型全量权限
  org_member: "gray", // 模型成员：仅可查看
};

/** role.code → 对应的 tailwind 文字色（用于卡片上的代码标识和描述），未命中走兜底 */
const ROLE_CODE_COLOR: Record<string, string> = {
  owner: "text-brand-600 dark:text-brand-300",
  editor: "text-emerald-600 dark:text-emerald-300",
  org_admin: "text-brand-600 dark:text-brand-300",
  org_member: "text-slate-500 dark:text-stone-400",
};

/** 根据资源类型返回契合的图标 */
function getResourceIcon(resource: string) {
  switch (resource) {
    case "kb":
      return BookOpen;
    case "document":
      return FileText;
    case "model":
      return Cpu;
    case "workflow":
      return Workflow;
    case "graph":
      return Network;
    default:
      return Shield;
  }
}

/** 角色专属视觉配置（图标、专属渐变与徽标配色） */
function getRoleVisual(code: string, isBuiltin: boolean) {
  if (isBuiltin) {
    switch (code) {
      case "owner":
        return {
          icon: Crown,
          badgeBg: "bg-brand-50 text-brand-600 border-brand-200/80 dark:bg-brand-500/15 dark:text-brand-300 dark:border-brand-500/30",
          ringColor: "ring-brand-400/40 dark:ring-brand-400/30",
          activeBorder: "border-brand-500 dark:border-brand-400",
          activeBg: "bg-gradient-to-br from-brand-50/90 via-white/85 to-brand-50/30 dark:from-brand-500/15 dark:via-white/[0.04] dark:to-transparent",
        };
      case "editor":
        return {
          icon: ShieldCheck,
          badgeBg: "bg-emerald-50 text-emerald-600 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
          ringColor: "ring-emerald-400/40 dark:ring-emerald-400/30",
          activeBorder: "border-emerald-500 dark:border-emerald-400",
          activeBg: "bg-gradient-to-br from-emerald-50/80 via-white/85 to-emerald-50/20 dark:from-emerald-500/15 dark:via-white/[0.04] dark:to-transparent",
        };
      // 模型管理角色：管理员（模型全量权限）用盾牌，成员（仅可查看）用眼睛
      case "org_admin":
        return {
          icon: ShieldCheck,
          badgeBg: "bg-brand-50 text-brand-600 border-brand-200/80 dark:bg-brand-500/15 dark:text-brand-300 dark:border-brand-500/30",
          ringColor: "ring-brand-400/40 dark:ring-brand-400/30",
          activeBorder: "border-brand-500 dark:border-brand-400",
          activeBg: "bg-gradient-to-br from-brand-50/90 via-white/85 to-brand-50/30 dark:from-brand-500/15 dark:via-white/[0.04] dark:to-transparent",
        };
      case "org_member":
        return {
          icon: Eye,
          badgeBg: "bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-white/10 dark:text-stone-300 dark:border-white/15",
          ringColor: "ring-slate-400/40 dark:ring-stone-400/30",
          activeBorder: "border-slate-400 dark:border-stone-400",
          activeBg: "bg-gradient-to-br from-slate-50/90 via-white/85 to-slate-100/30 dark:from-white/10 dark:via-white/[0.04] dark:to-transparent",
        };
      default:
        return {
          icon: Shield,
          badgeBg: "bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-white/10 dark:text-stone-300 dark:border-white/15",
          ringColor: "ring-brand-400/40 dark:ring-brand-400/30",
          activeBorder: "border-brand-400 dark:border-brand-400/60",
          activeBg: "bg-brand-50/70 dark:bg-brand-500/10",
        };
    }
  }
  return {
    icon: Sparkles,
    badgeBg: "bg-violet-50 text-violet-600 border-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
    ringColor: "ring-violet-400/40 dark:ring-violet-400/30",
    activeBorder: "border-violet-500 dark:border-violet-400",
    activeBg: "bg-gradient-to-br from-violet-50/80 via-white/85 to-violet-50/20 dark:from-violet-500/15 dark:via-white/[0.04] dark:to-transparent",
  };
}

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
  /** 当前页签的作用域：决定拉哪些角色/权限，以及新建角色的归属域 */
  const [scope, setScope] = useState<"kb" | "org">("kb");
  const [roles, setRoles] = useState<OrgRole[]>([]);
  const [permissions, setPermissions] = useState<PermissionDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [selectedId, setSelectedId] = useState<number | null>(null);

  /** 新建 / 编辑共用一个抽屉。editing 为 null 表示新建 */
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<OrgRole | null>(null);
  /** 抽屉里正在编辑/新建的角色属于哪个域（编辑沿用角色自身 scope） */
  const [editorScope, setEditorScope] = useState<"kb" | "org">("kb");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const [deleteTarget, setDeleteTarget] = useState<OrgRole | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [roleRows, permRows] = await Promise.all([
        listRoles(scope),
        listPermissions(scope),
      ]);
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
  }, [scope]);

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
    setEditorScope(scope);
    setCode("");
    setName("");
    setDescription("");
    setPicked(new Set());
    setEditorOpen(true);
  }

  function openEdit(role: OrgRole) {
    setEditing(role);
    setEditorScope(role.scope);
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
          scope: editorScope,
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
      {/* ── 作用域页签：知识库角色 / 模型管理角色 ─────────────────── */}
      <div className="flex flex-col gap-2">
        <Tabs value={scope} onValueChange={(v) => setScope(v as "kb" | "org")}>
          <TabsList>
            {SCOPE_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {scope === "org" ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-brand-100/70 bg-brand-50/40 px-3.5 py-3 dark:border-brand-500/20 dark:bg-brand-500/[0.06]">
            <span className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/80 text-brand-600 shadow-[0_1px_2px_rgba(20,30,50,0.05)] dark:bg-white/10 dark:text-brand-300">
              <Info className="h-3.5 w-3.5" aria-hidden />
            </span>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[13px] font-medium text-brand-800 dark:text-brand-200">
                模型管理角色只控制模型中心
              </p>
              <p className="text-[12.5px] leading-relaxed text-slate-600 dark:text-stone-300">
                可查看、新增、编辑、删除模型；不影响知识库权限，也不限定任务和问答中可选的模型范围。
              </p>
            </div>
          </div>
        ) : (
          <p className="text-[12.5px] leading-relaxed text-slate-500 dark:text-stone-400">
            {SCOPE_TABS.find((t) => t.value === scope)?.hint}
          </p>
        )}
      </div>

      {/* ── 角色卡片总览面板 ───────────────────────────────────────── */}
      <Panel>
        <PanelToolbar className="justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
              <ShieldCheck className="h-4 w-4" aria-hidden />
            </div>
            <span className="text-[14px] font-semibold text-slate-800 dark:text-stone-100">
              角色权限库
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-500 dark:bg-white/10 dark:text-stone-400">
              {roles.length} 个角色
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void reload()}
              disabled={loading || busy}
              aria-label="刷新"
              className="gap-1.5"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden />
              <span>刷新</span>
            </Button>
            {CREATE_ROLE_ENABLED && (
              <Button type="button" size="sm" onClick={openCreate} className="gap-1.5 shadow-xs">
                <Plus className="h-3.5 w-3.5" aria-hidden />
                <span>新建角色</span>
              </Button>
            )}
          </div>
        </PanelToolbar>

        {loading && roles.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            </div>
            <p className="text-[13px] text-slate-500 dark:text-stone-400">加载角色定义中...</p>
          </div>
        ) : roles.length === 0 ? (
          <EmptyState
            className="m-3 border-0"
            icon={<ShieldCheck className="h-6 w-6" aria-hidden />}
            title="还没有角色"
            description="角色决定「能做什么」。当前只提供内置角色，自定义角色暂无入口。"
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2 xl:grid-cols-4">
            {roles.map((role) => {
              const active = role.id === selectedId;
              const visual = getRoleVisual(role.code, role.is_builtin);
              const Icon = visual.icon;

              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setSelectedId(role.id)}
                  className={cn(
                    "group relative flex min-h-[148px] flex-col justify-between rounded-xl border p-4 text-left transition-all duration-200",
                    active
                      ? cn(visual.activeBorder, visual.activeBg, "shadow-warm ring-2", visual.ringColor)
                      : "border-slate-200/80 bg-white/70 hover:border-brand-300/80 hover:bg-white/95 hover:shadow-xs dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-brand-400/50 dark:hover:bg-white/[0.07]",
                  )}
                >
                  {/* 选中态高光角标 */}
                  {active && (
                    <span
                      className="absolute right-3.5 top-3.5 flex h-2 w-2 items-center justify-center"
                      aria-hidden
                    >
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-600 dark:bg-brand-400" />
                    </span>
                  )}

                  {/* 顶部：图标 + 名称 + 标识 */}
                  <div>
                    <div className="flex items-start gap-3">
                      <div
                        className={cn(
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-transform duration-200 group-hover:scale-105",
                          visual.badgeBg,
                        )}
                      >
                        <Icon className="h-4.5 w-4.5" aria-hidden />
                      </div>
                      <div className="min-w-0 flex-1 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                            {role.name}
                          </span>
                          <Chip tone={role.is_builtin ? (BUILTIN_ROLE_TONE[role.code] ?? "gray") : "violet"}>
                            {role.is_builtin ? "内置" : "自定义"}
                          </Chip>
                        </div>
                        <div className="mt-1">
                          <span
                            className={cn(
                              "inline-block rounded px-1.5 py-0.5 font-mono text-[11.5px] leading-none",
                              ROLE_CODE_COLOR[role.code] ??
                                (role.is_builtin
                                  ? "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-stone-400"
                                  : "bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300"),
                            )}
                          >
                            {role.code}
                          </span>
                        </div>
                      </div>
                    </div>

                    {role.description ? (
                      <p className="mt-2.5 line-clamp-2 text-[12px] leading-relaxed text-slate-500 dark:text-stone-400">
                        {role.description}
                      </p>
                    ) : null}
                  </div>

                  {/* 底部指标信息 */}
                  <div className="mt-4 flex items-center justify-between border-t border-slate-100/90 pt-3 text-[12px] text-slate-500 dark:border-white/5 dark:text-stone-400">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <KeyRound className="h-3.5 w-3.5 text-slate-400 dark:text-stone-500" aria-hidden />
                      <span className="tabular-nums font-semibold text-slate-700 dark:text-stone-200">
                        {role.permissions.length}
                      </span>{" "}
                      项权限
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Users className="h-3.5 w-3.5 text-slate-400 dark:text-stone-500" aria-hidden />
                      <span className="tabular-nums font-semibold text-slate-700 dark:text-stone-200">
                        {role.usage_count}
                      </span>{" "}
                      人在用
                    </span>
                  </div>
                </button>
              );
            })}

            {CREATE_ROLE_ENABLED && (
              <button
                type="button"
                onClick={openCreate}
                className="group flex min-h-[148px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300/90 bg-white/40 p-4 text-center transition-all duration-200 hover:border-brand-400 hover:bg-brand-50/30 hover:shadow-xs dark:border-white/15 dark:bg-white/[0.02] dark:hover:border-brand-400/60 dark:hover:bg-brand-500/10"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 transition-transform duration-200 group-hover:scale-110 dark:bg-brand-500/15 dark:text-brand-300">
                  <Plus className="h-5 w-5" aria-hidden />
                </div>
                <div>
                  <span className="text-[13.5px] font-medium text-slate-700 transition-colors group-hover:text-brand-600 dark:text-stone-200 dark:group-hover:text-brand-300">
                    新建角色
                  </span>
                  <p className="mt-0.5 text-[11.5px] text-slate-400 dark:text-stone-500">
                    自定义专属权限模板
                  </p>
                </div>
              </button>
            )}
          </div>
        )}
      </Panel>

      {/* ── 权限矩阵面板 ───────────────────────────────────────────── */}
      {selected ? (
        <Panel>
          {/* 权限资源分组与清单展示。
              角色身份（图标/名称/标识）已在上方角色卡片呈现，这里不再重复，
              只保留必要的动作入口。 */}
          <div className="flex flex-col gap-4 p-4 sm:p-5">
            <div className="flex items-center justify-end gap-2">
              {selected.is_builtin ? (
                <span
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/70 bg-slate-100/70 px-2.5 py-1.5 text-[12px] font-medium text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400"
                  title="内置角色是权限判定的兜底，改坏了 owner 会一起失去权限"
                >
                  <Lock className="h-3.5 w-3.5 text-slate-400 dark:text-stone-500" aria-hidden />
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
                    className="gap-1.5 shadow-xs hover:border-brand-300 hover:text-brand-600 dark:hover:border-brand-400 dark:hover:text-brand-300"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    编辑权限
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDeleteTarget(selected)}
                    disabled={busy}
                    className="gap-1.5 text-rose-600 hover:border-rose-200 hover:bg-rose-50/70 hover:text-rose-700 dark:text-rose-400 dark:hover:border-rose-500/30 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    删除
                  </Button>
                </>
              )}
            </div>
            {grouped.map(([resource, list]) => {
              const ResourceIcon = getResourceIcon(resource);
              const resourceGrantedCount = list.filter((p) => selected.permissions.includes(p.code)).length;

              return (
                <div
                  key={resource}
                  className="rounded-xl border border-slate-200/70 bg-white/40 p-4 transition-colors dark:border-white/5 dark:bg-white/[0.02]"
                >
                  {/* 分组头部 */}
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="flex h-6 w-6 items-center justify-center rounded-md bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                        <ResourceIcon className="h-3.5 w-3.5" aria-hidden />
                      </div>
                      <h3 className="text-[13px] font-semibold text-slate-800 dark:text-stone-200">
                        {RESOURCE_LABEL[resource] ?? resource}
                      </h3>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-600 dark:bg-white/10 dark:text-stone-300">
                      已启用 {resourceGrantedCount} / {list.length}
                    </span>
                  </div>

                  {/* 权限项网格 */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((p) => {
                      const on = selected.permissions.includes(p.code);
                      return (
                        <div
                          key={p.code}
                          className={cn(
                            "flex items-start gap-2.5 rounded-lg border p-2.5 transition-colors",
                            on
                              ? "border-emerald-200/90 bg-emerald-50/60 dark:border-emerald-500/20 dark:bg-emerald-500/10"
                              : "border-slate-200/50 bg-slate-50/30 opacity-60 dark:border-white/5 dark:bg-white/[0.01]",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] text-[11px] font-bold",
                              on
                                ? "bg-emerald-600 text-white dark:bg-emerald-500"
                                : "border border-slate-300 text-slate-300 dark:border-white/15 dark:text-stone-600",
                            )}
                          >
                            {on ? <Check className="h-3 w-3 stroke-[2.5]" /> : <Minus className="h-2.5 w-2.5 stroke-[2.5]" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                "text-[13px] font-medium leading-snug",
                                on
                                  ? "text-slate-800 dark:text-stone-100"
                                  : "text-slate-500 dark:text-stone-400",
                              )}
                            >
                              {p.description}
                            </p>
                            <p
                              className={cn(
                                "mt-1 font-mono text-[11px]",
                                on
                                  ? "text-emerald-700/80 dark:text-emerald-400/80"
                                  : "text-slate-400 dark:text-stone-500",
                              )}
                            >
                              {p.code}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {grouped.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-slate-500 dark:text-stone-400">
                权限目录为空。
              </p>
            ) : null}
          </div>

          {!selected.is_builtin ? (
            <div className="border-t border-slate-100/80 bg-amber-50/60 px-4 py-3 dark:border-white/10 dark:bg-amber-500/10">
              <div className="flex items-center gap-2 text-[12.5px] leading-snug text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                <span>
                  自定义角色的权限修改后将<strong className="font-semibold underline decoration-amber-400 decoration-2 underline-offset-2">立即生效</strong>，无需二次确认，请谨慎调整。
                </span>
              </div>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {/* ── 新建 / 编辑抽屉 ────────────────────────────────────────── */}
      <Sheet
        open={editorOpen}
        onOpenChange={(open) => !busy && setEditorOpen(open)}
        title={editing ? `编辑「${editing.name}」` : "新建角色"}
        subtitle={editing ? "权限是整份覆盖：提交的就是下面勾选的完整集合" : undefined}
      >
        <div className="flex flex-col gap-4">
          <SheetSection title="基本属性">
            <div className="flex flex-col gap-3.5">
              <div>
                <Label htmlFor="role-code" className="text-[13px] font-medium text-slate-700 dark:text-stone-200">
                  角色标识
                </Label>
                <Input
                  id="role-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="英文，如 auditor"
                  disabled={editing !== null}
                  className="mt-1.5 h-10 font-mono text-[13px] disabled:opacity-60"
                />
                {editing ? (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-stone-400">
                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    标识不可改 —— 改动会让关联的成员授权记录失效。
                  </p>
                ) : null}
              </div>
              <div>
                <Label htmlFor="role-name" className="text-[13px] font-medium text-slate-700 dark:text-stone-200">
                  显示名称
                </Label>
                <Input
                  id="role-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="如 审计员"
                  className="mt-1.5 h-10 text-[13.5px]"
                />
              </div>
              <div>
                <Label htmlFor="role-desc" className="text-[13px] font-medium text-slate-700 dark:text-stone-200">
                  说明
                </Label>
                <Input
                  id="role-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="可选，会显示在成员管理的角色提示里"
                  className="mt-1.5 h-10 text-[13.5px]"
                />
              </div>
            </div>
          </SheetSection>

          <SheetSection title={`配置权限（已选 ${picked.size} 项）`}>
            <div className="flex flex-col gap-3.5">
              {grouped.map(([resource, list]) => {
                const ResourceIcon = getResourceIcon(resource);
                const pickedCountInGroup = list.filter((p) => picked.has(p.code)).length;

                return (
                  <div
                    key={resource}
                    className="rounded-xl border border-slate-200/70 bg-white/50 p-3 dark:border-white/10 dark:bg-white/[0.02]"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <ResourceIcon className="h-3.5 w-3.5 text-slate-500 dark:text-stone-400" aria-hidden />
                        <h4 className="text-[12.5px] font-semibold text-slate-700 dark:text-stone-300">
                          {RESOURCE_LABEL[resource] ?? resource}
                        </h4>
                      </div>
                      <span className="text-[11.5px] font-medium text-slate-500 dark:text-stone-400">
                        {pickedCountInGroup} / {list.length}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      {list.map((p) => {
                        const isChecked = picked.has(p.code);
                        return (
                          <label
                            key={p.code}
                            className={cn(
                              "flex cursor-pointer items-start gap-2.5 rounded-lg border p-2 transition-all",
                              isChecked
                                ? "border-brand-400/80 bg-brand-50/70 shadow-xs dark:border-brand-500/40 dark:bg-brand-500/15"
                                : "border-transparent bg-white/40 hover:border-slate-200 hover:bg-white/80 dark:bg-white/[0.03] dark:hover:border-white/10 dark:hover:bg-white/[0.06]",
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => togglePermission(p.code)}
                              className="mt-0.5 h-4 w-4 shrink-0 rounded accent-brand-600"
                            />
                            <div className="min-w-0 flex-1">
                              <p className={cn(
                                "text-[13px] font-medium leading-snug",
                                isChecked
                                  ? "text-slate-900 dark:text-stone-100"
                                  : "text-slate-600 dark:text-stone-300",
                              )}>
                                {p.description}
                              </p>
                              <p className={cn(
                                "mt-0.5 font-mono text-[11px]",
                                isChecked
                                  ? "text-brand-700 dark:text-brand-300"
                                  : "text-slate-400 dark:text-stone-500",
                              )}>
                                {p.code}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </SheetSection>

          <div className="mt-2 flex justify-end gap-2 border-t border-slate-100/80 pt-3 dark:border-white/10">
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
              className="min-w-[76px]"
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
