"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Info,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import {
  createUser,
  deleteUser,
  getUserAccess,
  listRoles,
  listTenants,
  listUsers,
  updateTenantMemberModelRole,
  updateUser,
  type AdminUser,
  type OrgRole,
  type TenantInfo,
  type UserAccess,
} from "@/lib/api";
import { cachedOrgContext } from "@/lib/org-context";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BatchBar,
  Chip,
  type ChipTone,
  EmptyState,
  Panel,
  PanelToolbar,
  RowMenu,
  Sheet,
  SheetField,
  SheetSection,
  StatusDot,
  UserAvatar,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/settings/section-ui";

/** 组织内角色的中文标签，取值与后端一致 */
const TENANT_ROLE_LABEL: Record<string, string> = {
  owner: "所有者",
  admin: "管理员",
  member: "成员",
};

/** 下拉里表示「不指定组织」的哨兵值。Radix 的 Select 不接受空字符串 */
const NO_TENANT = "__none__";
/** 模型管理角色下拉里表示「不指定（按组织角色回落）」的哨兵值 */
const NO_MODEL_ROLE = "__none__";
/** 筛选下拉里表示「全部」的哨兵值 */
const ALL = "__all__";

/** 用户名/密码的本地校验：与后端规则一致，提交前就拦住 */
const USERNAME_RE = /^[A-Za-z0-9_.@-]{3,64}$/;

/**
 * 内置知识库角色的兜底名字（角色表拉不到时用）。
 *
 * 与 `kb-member-dialog` 的同名表保持一份：**只列真实存在的内置角色**。
 * 认不出的码不在这里假装，直接原样显示 code。
 */
const BUILTIN_KB_ROLE_LABEL: Record<string, string> = {
  editor: "可编辑",
};

/**
 * 「知识库授权」区块里那条角色徽标。
 *
 * 修复前这里是 `kb.role === "editor" ? "可编辑" : "只读"` —— 一个**二元映射**，
 * 是"知识库只有 editor / viewer 两档"年代写下的。现在成员角色已经是数据驱动的
 * （内置 editor + 本租户自定义的 kb 角色，见「角色管理 → 知识库角色」），于是
 * 一个带 `kb.content.write` 的自定义角色会被错标成「只读」——**与真实权限相反**。
 * 这块界面恰恰是管理员做权限核查的地方，标反比标错更危险：会漏检真正有写权限的人。
 *
 * 现在按角色**实际声明的权限**分档，文案用它自己的名字；查不到这个 code
 * （角色被删 / 属别家 / 角色表拉取失败）就原样显示 code 并把原因写进悬停提示，
 * 不假装它是「只读」。
 *
 * 导出是为了能直接单测这层映射（同 `addableCandidates` 的做法），
 * 不必去渲染整个成员管理页。
 */
export function kbGrantChip(
  roleCode: string,
  roleByCode: Map<string, OrgRole>,
): { label: string; tone: ChipTone; title: string } {
  const hit = roleByCode.get(roleCode);
  if (!hit) {
    return {
      label: BUILTIN_KB_ROLE_LABEL[roleCode] ?? roleCode,
      // 内置 editor 拉不到角色表时仍按"可写"显示（它就是有 kb.content.write），
      // 其余认不出的码给灰色 + 悬停说明，不冒充「只读」
      tone: roleCode === "editor" ? "green" : "gray",
      title: `角色码「${roleCode}」不在本组织的知识库角色列表里（可能已删除或属其他组织）`,
    };
  }
  const perms = hit.permissions ?? [];
  if (perms.includes("kb.manage")) {
    return {
      label: hit.name,
      tone: "violet",
      title: `${hit.name}：可管理该知识库（改名 / 删除库 / 成员管理）`,
    };
  }
  if (perms.includes("kb.content.write")) {
    return {
      label: hit.name,
      tone: "green",
      title: `${hit.name}：可写内容（上传文档 / 改抓取配置 / 触发同步）`,
    };
  }
  return {
    label: hit.name,
    tone: "gray",
    title: `${hit.name}：只读（既不能写内容，也不能管理该库）`,
  };
}

/**
 * 成员管理。
 *
 * **这是整条权限链路的起点** —— 项目没有自注册入口，`users` 表最初只有
 * 初始化脚本建的 admin 一个人；不在这里建人，组织和知识库的选人下拉永远是空的。
 *
 * 双模式（与后端 P1 权限对齐）：
 * - **平台超管**：看全平台成员、可选归属组织、可设超管 —— 平台运营动作；
 * - **组织管理员（owner/admin）**：只看本组织成员（后端过滤）、建人自动进本组织、
 *   没有超管开关也没有归属选择 —— 「邀人进组织」就这一个动作。
 *   单组织（绝大多数部署）时归属相关控件整体隐藏，用户无感知。
 *
 * 界面按「先看规模 → 再找目标 → 再操作」排成四层：
 * 指标条 → 工具栏 → 表格 → 批量操作条（仅勾选后出现）。
 * 复杂信息（所属组织、知识库授权、最近操作）进右侧详情抽屉，不塞进表格行。
 *
 * 两个刻意的取舍：
 * - **改归属不做列内下拉**，收进「⋯」菜单 + 二次确认。改归属会连带清掉旧组织的
 *   成员记录，影响面大，不该放在会被误点的一行里。
 * - 「未加入成员名单」用琥珀标签显出来。这类人**不会出现在任何选人下拉里**，
 *   不标出来用户只会以为下拉框坏了。
 */
export function UserManagement() {
  /** 平台超管 = 显示归属选择与超管开关；组织管理员 = 精简模式 */
  const isPlatform = useMemo(() => {
    const ctx = cachedOrgContext();
    return Boolean(ctx?.is_superuser);
  }, []);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  /** 筛选 */
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>(ALL);
  const [tenantFilter, setTenantFilter] = useState<string>(ALL);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  /** 详情抽屉 */
  const [detail, setDetail] = useState<AdminUser | null>(null);
  const [access, setAccess] = useState<UserAccess | null>(null);
  const [accessBusy, setAccessBusy] = useState(false);

  /** 新建成员 */
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  /** 初始密码默认明文显示（管理员要当面把密码转告给成员），可切换隐藏 */
  const [showPassword, setShowPassword] = useState(true);
  const [newTenant, setNewTenant] = useState<string>(NO_TENANT);
  const [newTenantRole, setNewTenantRole] = useState<string>("member");

  /** 重置密码 */
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  /** 更换所属组织（单人）与批量分配 */
  const [tenantTarget, setTenantTarget] = useState<AdminUser | null>(null);
  const [tenantPick, setTenantPick] = useState<string>(NO_TENANT);
  const [batchTenantOpen, setBatchTenantOpen] = useState(false);
  const [batchTenant, setBatchTenant] = useState<string>(NO_TENANT);

  /** 「模型管理角色」（scope=org 的角色候选）—— 给组织成员设/清模型权限 */
  const [orgRoles, setOrgRoles] = useState<OrgRole[]>([]);
  /** kb 域角色：把「知识库授权」里的 role **code** 翻成角色名 + 权限档位 */
  const [kbRoles, setKbRoles] = useState<OrgRole[]>([]);
  const [modelRoleTarget, setModelRoleTarget] = useState<AdminUser | null>(null);
  const [modelRolePick, setModelRolePick] = useState<string>(NO_MODEL_ROLE);

  /** 删除成员确认 */
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);

  /** role code → kb 域角色。认不出的 code 取不到值，由 kbGrantChip 原样显示 */
  const kbRoleByCode = useMemo(
    () => new Map(kbRoles.map((r) => [r.code, r])),
    [kbRoles],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      // 组织列表仅平台超管可拉（组织管理员调用只会得到 403），
      // 单组织部署下组织管理员也不需要它 —— 归属控件本就隐藏
      const [userRows, tenantRows, roleRows, kbRoleRows] = await Promise.all([
        listUsers({ limit: 200 }),
        isPlatform ? listTenants().catch(() => [] as TenantInfo[]) : Promise.resolve([] as TenantInfo[]),
        // 模型管理角色候选：只要 org 域的角色
        listRoles("org").catch(() => [] as OrgRole[]),
        // 知识库角色：只用来把「知识库授权」里的 role code 显示成角色名 / 权限档位
        listRoles("kb").catch(() => [] as OrgRole[]),
      ]);
      setUsers(userRows);
      setTenants(tenantRows);
      setOrgRoles(roleRows);
      setKbRoles(kbRoleRows);
      // 选中的用户可能已经被删，清掉不存在的选择，避免批量操作打在空气上
      setSelected((prev) => {
        const alive = new Set(userRows.map((u) => u.id));
        return new Set([...prev].filter((id) => alive.has(id)));
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载成员失败（需要管理员权限）");
    } finally {
      setLoading(false);
    }
  }, [isPlatform]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 默认选中默认组织 —— 绝大多数情况都是把人建进默认组织
  useEffect(() => {
    if (tenants.length === 0) return;
    setNewTenant((prev) => {
      if (prev !== NO_TENANT) return prev;
      const fallback = tenants.find((t) => t.is_default) ?? tenants[0];
      return fallback ? String(fallback.id) : NO_TENANT;
    });
  }, [tenants]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return users.filter((u) => {
      if (kw && !u.username.toLowerCase().includes(kw)) return false;
      if (statusFilter === "active" && !u.is_active) return false;
      if (statusFilter === "disabled" && u.is_active) return false;
      if (tenantFilter !== ALL && String(u.tenant_id) !== tenantFilter) {
        return false;
      }
      return true;
    });
  }, [users, keyword, statusFilter, tenantFilter]);

  const allChecked = filtered.length > 0 && filtered.every((u) => selected.has(u.id));

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allChecked) filtered.forEach((u) => next.delete(u.id));
      else filtered.forEach((u) => next.add(u.id));
      return next;
    });
  }

  function toggleOne(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** 单条改人：所有行内操作都走它，保证反馈一致 */
  async function patchUser(
    user: AdminUser,
    patch: Parameters<typeof updateUser>[1],
    okText: string,
  ) {
    setBusy(true);
    try {
      await updateUser(user.id, patch);
      toast.success(okText);
      await reload();
      // 抽屉开着时同步刷新里面的数据，不然改完状态抽屉还显示旧值
      setDetail((cur) => (cur && cur.id === user.id ? { ...cur, ...patch } as AdminUser : cur));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  /**
   * 批量改人。
   *
   * 逐个发请求而不是做一个批量接口：改动本来就是逐条的 —— 后端每条都要写审计，
   * 每条都可能因为「不能停用自己」这类规则被拒。做成批量接口反而要把
   * 部分失败的结果再拆回来。这里收集成功/失败数，给一句人话总结。
   */
  async function batchPatch(patch: Parameters<typeof updateUser>[1], okText: string) {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBusy(true);
    let ok = 0;
    const failed: string[] = [];
    for (const id of ids) {
      const user = users.find((u) => u.id === id);
      try {
        await updateUser(id, patch);
        ok += 1;
      } catch (err) {
        failed.push(`${user?.username ?? `#${id}`}：${err instanceof Error ? err.message : "失败"}`);
      }
    }
    setBusy(false);
    setSelected(new Set());
    if (failed.length === 0) toast.success(`${okText}（${ok} 项）`);
    else
      toast.error(`成功 ${ok} 项，失败 ${failed.length} 项`, {
        description: failed.slice(0, 3).join("；"),
      });
    await reload();
  }

  async function openDetail(user: AdminUser) {
    setDetail(user);
    setAccess(null);
    setAccessBusy(true);
    try {
      setAccess(await getUserAccess(user.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载授权信息失败");
    } finally {
      setAccessBusy(false);
    }
  }

  async function handleCreate() {
    const username = newUsername.trim();
    if (!username || newPassword.length < 6) return;
    setBusy(true);
    try {
      // 每个成员都必须归属组织：平台超管按表单选择，组织管理员强制本组织
      // （后端 require_org_admin 也会强制，这里先收敛表单值避免界面与结果不一致）
      const tenantId = isPlatform ? Number(newTenant) : null;
      await createUser({
        username,
        password: newPassword,
        tenant_id: tenantId,
        tenant_role:
          tenantId == null
            ? undefined
            : (isPlatform ? newTenantRole : "member") as "admin" | "member",
      });
      toast.success(
        isPlatform
          ? `已创建成员「${username}」`
          : `已邀请「${username}」加入本组织`,
      );
      setNewUsername("");
      setNewPassword("");
      setNewTenantRole("member");
      setCreateOpen(false);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : isPlatform ? "创建失败" : "邀请失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword() {
    if (!resetTarget) return;
    if (resetPassword.length < 6) {
      toast.error("密码至少 6 位");
      return;
    }
    setBusy(true);
    try {
      await updateUser(resetTarget.id, { password: resetPassword });
      toast.success(`已重置 ${resetTarget.username} 的密码`);
      setResetTarget(null);
      setResetPassword("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "重置失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleChangeTenant() {
    if (!tenantTarget) return;
    const next = Number(tenantPick);
    const label = tenants.find((t) => t.id === next)?.name ?? `#${next}`;
    setBusy(true);
    try {
      await updateUser(tenantTarget.id, { tenant_id: next });
      toast.success(`已把「${tenantTarget.username}」的所属组织改为「${label}」`);
      setTenantTarget(null);
      await reload();
      if (detail?.id === tenantTarget.id) await openDetail({ ...tenantTarget, tenant_id: next });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "更换组织失败");
    } finally {
      setBusy(false);
    }
  }

  /** 模型管理角色 code → 显示名；认不出就原样显示 code，未指定给一句人话 */
  function modelRoleLabel(code: string | null | undefined): string {
    if (!code) return "未指定（按组织角色）";
    return orgRoles.find((r) => r.code === code)?.name ?? code;
  }

  /** 打开「设置模型管理角色」对话框，回填成员当前值 */
  function openModelRole(user: AdminUser) {
    setModelRolePick(user.org_role_code ?? NO_MODEL_ROLE);
    setModelRoleTarget(user);
  }

  /** 设置 / 清空模型管理角色。清空 = 传 null，回落组织角色映射 */
  async function handleSetModelRole() {
    if (!modelRoleTarget) return;
    const targetId = modelRoleTarget.id;
    const next = modelRolePick === NO_MODEL_ROLE ? null : modelRolePick;
    setBusy(true);
    try {
      await updateTenantMemberModelRole(targetId, next);
      toast.success(
        next
          ? `已把「${modelRoleTarget.username}」的模型管理角色设为「${modelRoleLabel(next)}」`
          : `已清空「${modelRoleTarget.username}」的模型管理角色`,
      );
      setModelRoleTarget(null);
      await reload();
      // 抽屉开着时同步更新，不然详情还显示旧值
      setDetail((cur) => (cur && cur.id === targetId ? { ...cur, org_role_code: next } : cur));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "设置模型管理角色失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUser() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteUser(deleteTarget.id);
      toast.success(`已删除成员「${deleteTarget.username}」`);
      setDeleteTarget(null);
      // 如果删的是详情抽屉里的人，关掉抽屉
      if (detail?.id === deleteTarget.id) setDetail(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  const createValid = USERNAME_RE.test(newUsername.trim()) && newPassword.length >= 6;

  return (
    <div className="flex flex-col gap-4">
      <Panel>
        {/* 工具栏：搜索筛选靠左，主操作靠右 */}
        <PanelToolbar>
          <div className="relative min-w-0 flex-1 sm:max-w-56">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-stone-400"
              aria-hidden
            />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索成员用户名"
              className="h-9 pl-9 text-sm"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-[116px] text-sm" aria-label="按状态筛选">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>全部状态</SelectItem>
              <SelectItem value="active">已启用</SelectItem>
              <SelectItem value="disabled">已停用</SelectItem>
            </SelectContent>
          </Select>
          {isPlatform && tenants.length > 1 ? (
            <Select value={tenantFilter} onValueChange={setTenantFilter}>
              <SelectTrigger className="h-9 w-[140px] text-sm" aria-label="按组织筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>全部组织</SelectItem>
                {tenants.map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <span className="ml-auto text-[12.5px] tabular-nums text-slate-500 dark:text-stone-400">
            共 {filtered.length} 人
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void reload()}
            disabled={loading || busy}
            aria-label="刷新"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} aria-hidden />
          </Button>
          <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="mr-1.5 h-4 w-4" aria-hidden />
            新建成员
          </Button>
        </PanelToolbar>

        {/* ③ 内容区 */}
        {loading && users.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-14 text-[12.5px] text-slate-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </p>
        ) : filtered.length === 0 ? (
          <EmptyState
            className="m-3 border-0"
            icon={<Users className="h-6 w-6" aria-hidden />}
            title={users.length === 0 ? "还没有成员" : "没有匹配的成员"}
            description={
              users.length === 0
                ? "先建成员，才能把他加进组织架构，再授知识库角色。"
                : "换个关键词，或清掉状态筛选试试。"
            }
            action={
              users.length === 0 ? (
                <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                  新建成员
                </Button>
              ) : null
            }
          />
        ) : (
          <>
            {/* 桌面：表格 */}
            <div className="hidden overflow-x-auto sm:block">
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th className={cn(thClass, "w-9")}>
                      {/* 用 flex 壳居中：裸 <input> 走基线对齐，会比单元格中心高 2-3px */}
                      <span className="flex items-center">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          onChange={toggleAll}
                          aria-label="全选"
                          className="h-4 w-4 accent-brand-600"
                        />
                      </span>
                    </th>
                    {/* 标题与「数据文字」同一条左边缘：单元格默认内边距 14px，
                        再补上该列数据前置装饰的宽度——头像 36+间距 10、胶囊内边距 10、
                        状态按钮内边距 8+圆点 8+间隔 6。不补的话标题只跟装饰盒子的
                        左边缘对齐，看上去就像标题和数据各管各的左对齐。 */}
                    <th className={cn(thClass, "pl-[60px]")}>成员</th>
                    {isPlatform && tenants.length > 1 ? <th className={cn(thClass, "pl-[24px]")}>所属组织</th> : null}
                    <th className={thClass}>组织角色</th>
                    <th className={cn(thClass, "pl-[36px]")}>状态</th>
                    <th className={thClass}>最近更新</th>
                    <th className={cn(thClass, "w-11")} />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((u) => {
                    const orphan = u.tenant_id != null && u.tenant_role == null;
                    return (
                      <tr
                        key={u.id}
                        onClick={() => void openDetail(u)}
                        className={cn(
                          trClass,
                          "cursor-pointer",
                          selected.has(u.id) && "bg-brand-50/50 dark:bg-brand-500/10",
                        )}
                      >
                        <td className={tdClass} onClick={(e) => e.stopPropagation()}>
                          <span className="flex items-center">
                            <input
                              type="checkbox"
                              checked={selected.has(u.id)}
                              onChange={() => toggleOne(u.id)}
                              aria-label={`选择 ${u.username}`}
                              className="h-4 w-4 accent-brand-600"
                            />
                          </span>
                        </td>
                        <td className={tdClass}>
                          <button
                            type="button"
                            className="flex w-full min-w-0 items-center gap-2.5 text-left"
                          >
                            <UserAvatar name={u.username} id={u.id} />
                            <span className="flex min-w-0 flex-1 items-baseline gap-2">
                              <span className="truncate text-[14px] font-medium text-slate-700 dark:text-stone-200">
                                {u.username}
                              </span>
                              {u.is_superuser ? (
                                <span className="shrink-0 text-[12.5px] text-slate-500 dark:text-stone-400">
                                  超级管理员
                                </span>
                              ) : null}
                            </span>
                          </button>
                        </td>
                        {isPlatform && tenants.length > 1 ? (
                          <td className={tdClass}>
                            {u.tenant_id == null ? (
                              <Chip tone="gray">未加入组织</Chip>
                            ) : (
                              <Chip tone="brand">{u.tenant_name ?? `#${u.tenant_id}`}</Chip>
                            )}
                          </td>
                        ) : null}
                        <td className={tdClass}>
                          {orphan ? (
                            <Chip tone="amber">未加入成员名单</Chip>
                          ) : u.tenant_role ? (
                            (TENANT_ROLE_LABEL[u.tenant_role] ?? u.tenant_role)
                          ) : (
                            <span className="text-slate-300 dark:text-stone-600">—</span>
                          )}
                        </td>
                        <td className={tdClass} onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void patchUser(
                                u,
                                { is_active: !u.is_active },
                                u.is_active ? `已停用「${u.username}」` : `已启用「${u.username}」`,
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[14px] transition-colors hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-white/10"
                            title={u.is_active ? "点击停用" : "点击启用"}
                          >
                            <StatusDot on={u.is_active} />
                            {u.is_active ? "启用" : "已停用"}
                          </button>
                        </td>
                        <td className={cn(tdClass, "whitespace-nowrap text-[12.5px] tabular-nums text-slate-500 dark:text-stone-400")}>
                          {u.updated_at ? u.updated_at.slice(0, 10) : "—"}
                        </td>
                        <td className={tdClass} onClick={(e) => e.stopPropagation()}>
                          <RowMenu
                            label={`${u.username} 的更多操作`}
                            items={[
                              { label: "查看详情", onSelect: () => void openDetail(u) },
                              { label: "重置密码", onSelect: () => setResetTarget(u) },
                              {
                                label: "设置模型管理角色",
                                disabled: u.tenant_role == null,
                                onSelect: () => openModelRole(u),
                              },
                              ...(isPlatform && tenants.length > 1
                                ? [
                                    {
                                      label: "更换所属组织",
                                      onSelect: () => {
                                        setTenantPick(u.tenant_id == null ? NO_TENANT : String(u.tenant_id));
                                        setTenantTarget(u);
                                      },
                                    },
                                  ]
                                : []),
                              {
                                label: "删除成员",
                                tone: "danger",
                                onSelect: () => setDeleteTarget(u),
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* 窄屏：同样的数据改成卡片列表 —— 7 列表格在 390px 上没法用 */}
            <ul className="divide-y divide-slate-100/70 sm:hidden dark:divide-white/5">
              {filtered.map((u) => {
                const orphan = u.tenant_id != null && u.tenant_role == null;
                return (
                  <li key={u.id} className="flex items-start gap-3 px-3.5 py-3.5">
                    <input
                      type="checkbox"
                      checked={selected.has(u.id)}
                      onChange={() => toggleOne(u.id)}
                      aria-label={`选择 ${u.username}`}
                      className="mt-2 h-4 w-4 shrink-0 accent-brand-600"
                    />
                    <button
                      type="button"
                      onClick={() => void openDetail(u)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="flex items-center gap-2.5">
                        <UserAvatar name={u.username} id={u.id} />
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-medium text-slate-700 dark:text-stone-200">
                            {u.username}
                          </span>
                          {u.is_superuser ? (
                            <span className="block text-[12.5px] text-slate-500 dark:text-stone-400">
                              超级管理员
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="mt-2 flex flex-wrap items-center gap-1.5">
                        {isPlatform && tenants.length > 1 ? (
                          u.tenant_id == null ? (
                            <Chip tone="gray">未加入组织</Chip>
                          ) : (
                            <Chip tone="brand">{u.tenant_name ?? `#${u.tenant_id}`}</Chip>
                          )
                        ) : null}
                        {orphan ? <Chip tone="amber">未加入成员名单</Chip> : null}
                        <span className="inline-flex items-center gap-1.5 text-[14px] text-slate-500 dark:text-stone-400">
                          <StatusDot on={u.is_active} />
                          {u.is_active ? "启用" : "已停用"}
                        </span>
                      </span>
                    </button>
                    <RowMenu
                      label={`${u.username} 的更多操作`}
                      items={[
                        { label: "查看详情", onSelect: () => void openDetail(u) },
                        {
                          label: u.is_active ? "停用账号" : "启用账号",
                          onSelect: () =>
                            void patchUser(
                              u,
                              { is_active: !u.is_active },
                              u.is_active ? `已停用「${u.username}」` : `已启用「${u.username}」`,
                            ),
                        },
                        { label: "重置密码", onSelect: () => setResetTarget(u) },
                        {
                          label: "设置模型管理角色",
                          disabled: u.tenant_role == null,
                          onSelect: () => openModelRole(u),
                        },
                        ...(isPlatform && tenants.length > 1
                          ? [
                              {
                                label: "更换所属组织",
                                onSelect: () => {
                                  setTenantPick(u.tenant_id == null ? NO_TENANT : String(u.tenant_id));
                                  setTenantTarget(u);
                                },
                              },
                            ]
                          : []),
                        {
                          label: "删除成员",
                          tone: "danger",
                          onSelect: () => setDeleteTarget(u),
                        },
                      ]}
                    />
                  </li>
                );
              })}
            </ul>

            {/* ④ 批量操作条：只在勾选后出现 */}
            <BatchBar count={selected.size} onClear={() => setSelected(new Set())}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void batchPatch({ is_active: true }, "已批量启用")}
              >
                批量启用
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void batchPatch({ is_active: false }, "已批量停用")}
              >
                批量停用
              </Button>
              {isPlatform && tenants.length > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setBatchTenant(NO_TENANT);
                    setBatchTenantOpen(true);
                  }}
                >
                  分配组织
                </Button>
              ) : null}
            </BatchBar>
          </>
        )}
      </Panel>

      {/* ── 详情抽屉 ───────────────────────────────────────────────── */}
      <Sheet
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
        title={
          detail ? (
            <span className="flex items-center gap-2.5">
              <UserAvatar name={detail.username} id={detail.id} />
              {detail.username}
            </span>
          ) : (
            ""
          )
        }
        subtitle={
          detail ? `创建于 ${detail.created_at?.slice(0, 10) ?? "—"}` : undefined
        }
        headerExtra={
          detail ? (
            <Chip tone={detail.is_active ? "green" : "gray"}>
              {detail.is_active ? "已启用" : "已停用"}
            </Chip>
          ) : null
        }
      >
        {detail ? (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void patchUser(
                    detail,
                    { is_active: !detail.is_active },
                    detail.is_active ? `已停用「${detail.username}」` : `已启用「${detail.username}」`,
                  )
                }
              >
                {detail.is_active ? "停用账号" : "启用账号"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setResetTarget(detail)}
              >
                重置密码
              </Button>
            </div>

            <SheetSection title="基本信息">
              <div className="flex flex-col gap-2">
                <SheetField label="状态">
                  <span className="inline-flex items-center gap-1.5">
                    <StatusDot on={detail.is_active} />
                    {detail.is_active ? "已启用" : "已停用"}
                  </span>
                </SheetField>
                <SheetField label="所属组织">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {detail.tenant_id == null ? (
                      <Chip tone="gray">未加入组织</Chip>
                    ) : (
                      <Chip tone="brand">{detail.tenant_name ?? `#${detail.tenant_id}`}</Chip>
                    )}
                    {isPlatform && tenants.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setTenantPick(
                            detail.tenant_id == null ? NO_TENANT : String(detail.tenant_id),
                          );
                          setTenantTarget(detail);
                        }}
                        className="text-[12.5px] text-brand-600 hover:underline dark:text-brand-300"
                      >
                        更换
                      </button>
                    ) : null}
                  </span>
                </SheetField>
                <SheetField label="组织角色">
                  {detail.tenant_role
                    ? (TENANT_ROLE_LABEL[detail.tenant_role] ?? detail.tenant_role)
                    : "—"}
                </SheetField>
                <SheetField label="模型管理角色">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>{modelRoleLabel(detail.org_role_code)}</span>
                    <button
                      type="button"
                      disabled={busy || detail.tenant_role == null}
                      onClick={() => openModelRole(detail)}
                      className="text-[12.5px] text-brand-600 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline dark:text-brand-300 dark:disabled:text-stone-500"
                    >
                      设置
                    </button>
                  </span>
                </SheetField>
                <SheetField label="超级管理员">{detail.is_superuser ? "是" : "否"}</SheetField>
                <SheetField label="最近更新">
                  {detail.updated_at ? detail.updated_at.replace("T", " ").slice(0, 16) : "—"}
                </SheetField>
              </div>
            </SheetSection>

            {accessBusy ? (
              <p className="flex items-center gap-2 py-4 text-[12.5px] text-slate-500 dark:text-stone-400">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                加载授权信息
              </p>
            ) : access ? (
              <>
                <SheetSection title={`所属部门 · ${access.orgs.length}`}>
                  {access.orgs.length === 0 ? (
                    <p className="text-[12.5px] text-slate-500 dark:text-stone-400">
                      还没有加入任何部门，到「组织架构」分区添加。
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {access.orgs.map((o) => (
                        <Chip key={o.id} tone="brand">
                          {o.name}
                        </Chip>
                      ))}
                    </div>
                  )}
                </SheetSection>

                <SheetSection
                  title={`知识库授权 · ${access.kb_grants.length + access.owned_kbs.length}`}
                >
                  {access.kb_grants.length === 0 && access.owned_kbs.length === 0 ? (
                    <p className="text-[12.5px] text-slate-500 dark:text-stone-400">
                      还没有被授予任何知识库权限。
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2 text-[14px]">
                      {access.owned_kbs.map((kb) => (
                        <div key={`own-${kb.kb_id}`} className="flex items-center gap-2">
                          <span className="min-w-0 truncate text-slate-700 dark:text-stone-200">
                            {kb.name}
                          </span>
                          <Chip tone="violet">创建者</Chip>
                        </div>
                      ))}
                      {access.kb_grants.map((kb) => {
                        // 按角色实际声明的权限分档，而不是"是不是 editor"两档 ——
                        // 详情见 kbGrantChip 的说明
                        const chip = kbGrantChip(kb.role, kbRoleByCode);
                        return (
                          <div key={`grant-${kb.kb_id}`} className="flex items-center gap-2">
                            <span className="min-w-0 truncate text-slate-700 dark:text-stone-200">
                              {kb.name}
                            </span>
                            {/* title 挂在外层 span：Chip 只接受 tone/children/className */}
                            <span className="shrink-0" title={chip.title}>
                              <Chip tone={chip.tone}>{chip.label}</Chip>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </SheetSection>

                <SheetSection title="最近操作">
                  {access.recent_audit.length === 0 ? (
                    <p className="text-[12.5px] text-slate-500 dark:text-stone-400">
                      还没有操作记录。
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2 text-[12.5px] text-slate-600 dark:text-stone-300">
                      {access.recent_audit.map((a) => (
                        <li key={a.id} className="flex items-start gap-2">
                          <span className="mt-1.5 shrink-0">
                            <StatusDot on={a.action === "create_user"} />
                          </span>
                          <span className="min-w-0">
                            <span className="text-slate-500 dark:text-stone-400">
                              {a.created_at ? a.created_at.replace("T", " ").slice(5, 16) : "—"}
                            </span>{" "}
                            {describeAuditAction(a.action)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </SheetSection>
              </>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      {/* ── 新建成员 ───────────────────────────────────────────────── */}
      <Dialog open={createOpen} onOpenChange={(next) => !busy && setCreateOpen(next)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{isPlatform ? "新建成员" : "邀请成员加入组织"}</DialogTitle>
            <DialogDescription>
              {isPlatform ? "创建后可随时调整归属与权限。" : "新成员将加入你当前所在的组织。"}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div>
              <Label htmlFor="nu-name">用户名</Label>
              <Input
                id="nu-name"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="字母 / 数字 / 下划线，至少 3 位"
                className="mt-2 h-10"
              />
            </div>
            <div>
              <Label htmlFor="nu-pwd">初始密码</Label>
              <div className="relative mt-2">
                <Input
                  id="nu-pwd"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="至少 6 位"
                  autoComplete="new-password"
                  className="h-10 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  title={showPassword ? "隐藏密码" : "显示密码"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[12.5px] text-brand-600 hover:underline dark:text-brand-300"
                >
                  {showPassword ? "隐藏" : "显示"}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {isPlatform && tenants.length > 0 ? (
                <div>
                  <Label>所属组织</Label>
                  <Select value={newTenant} onValueChange={setNewTenant}>
                    <SelectTrigger className="mt-2 h-10">
                      <SelectValue placeholder="所属组织" />
                    </SelectTrigger>
                    <SelectContent>
                      {/* 每个成员都必须有组织归属（权限判定与选人下拉都以它为准），
                          所以不提供「不指定」选项 */}
                      {tenants.map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.name}
                          {t.is_default ? "（默认）" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <div>
                <Label>组织角色</Label>
                {/* 组织管理员建人只能给「成员」角色——「管理员」会让邀请者把自己
                    的组织管出去，平台超管才有这个权限 */}
                {isPlatform ? (
                  <Select
                    value={newTenantRole}
                    onValueChange={setNewTenantRole}
                    disabled={newTenant === NO_TENANT}
                  >
                    <SelectTrigger className="mt-2 h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">成员</SelectItem>
                      <SelectItem value="admin">管理员</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <Select value="member" onValueChange={() => {}}>
                    <SelectTrigger className="mt-2 h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">成员</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
            <p className="text-[12.5px] leading-relaxed text-slate-500 dark:text-stone-400">
              成员建好即可被选为知识库 / 组织架构成员。
            </p>
          </div>
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
              disabled={busy}
            >
              取消
            </Button>
            <Button type="button" onClick={() => void handleCreate()} disabled={!createValid || busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 重置密码 ───────────────────────────────────────────────── */}
      <Dialog open={resetTarget !== null} onOpenChange={(next) => !next && setResetTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4" aria-hidden />
              重置密码
            </DialogTitle>
            <DialogDescription>
              给「{resetTarget?.username}」设置新密码，至少 6 位。
            </DialogDescription>
          </DialogHeader>
          <Input
            type="text"
            value={resetPassword}
            onChange={(e) => setResetPassword(e.target.value)}
            placeholder="新密码（至少 6 位）"
            autoComplete="new-password"
            className="mt-3 h-10"
          />
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setResetTarget(null)}
              disabled={busy}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={() => void handleResetPassword()}
              disabled={resetPassword.length < 6 || busy}
            >
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 删除成员确认 ─────────────────────────────────────────────── */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (busy) return;
          if (!next) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除成员</DialogTitle>
            <DialogDescription>
              确定要从系统里删除「{deleteTarget?.username}」吗？
              <br />
              <span className="text-red-500">
                这不是停用账号，是物理移除 —— 该成员的所有组织 / 部门 / 知识库归属都会被清掉，且不可恢复。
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
              onClick={() => void handleDeleteUser()}
              disabled={busy}
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 更换所属组织（单人）────────────────────────────────────── */}
      <Dialog open={tenantTarget !== null} onOpenChange={(next) => !next && setTenantTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>更换所属组织</DialogTitle>
            <DialogDescription>把「{tenantTarget?.username}」改到别的组织。</DialogDescription>
          </DialogHeader>
          <Select value={tenantPick} onValueChange={setTenantPick}>
            <SelectTrigger className="mt-3 h-10">
              <SelectValue placeholder="选择组织" />
            </SelectTrigger>
            <SelectContent>
              {tenants.map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setTenantTarget(null)}
              disabled={busy}
            >
              取消
            </Button>
            <Button type="button" onClick={() => void handleChangeTenant()} disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              确定更换
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 批量分配组织 ───────────────────────────────────────────── */}
      <Dialog open={batchTenantOpen} onOpenChange={(next) => !busy && setBatchTenantOpen(next)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" aria-hidden />
              分配组织
            </DialogTitle>
            <DialogDescription>
              把选中的 <b className="font-medium">{selected.size}</b> 个人改到同一个组织。
            </DialogDescription>
          </DialogHeader>
          <Select value={batchTenant} onValueChange={setBatchTenant}>
            <SelectTrigger className="mt-3 h-10">
              <SelectValue placeholder="选择组织" />
            </SelectTrigger>
            <SelectContent>
              {tenants.map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBatchTenantOpen(false)}
              disabled={busy}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                setBatchTenantOpen(false);
                void batchPatch(
                  { tenant_id: Number(batchTenant) },
                  "已批量分配组织",
                );
              }}
            >
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 设置模型管理角色 ───────────────────────────────────────── */}
      <Dialog
        open={modelRoleTarget !== null}
        onOpenChange={(next) => !busy && next === false && setModelRoleTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                <ShieldCheck className="h-4 w-4" aria-hidden />
              </span>
              设置模型管理角色
            </DialogTitle>
            <DialogDescription>
              决定「{modelRoleTarget?.username}」在模型中心可以做什么。
            </DialogDescription>
          </DialogHeader>
          <Select value={modelRolePick} onValueChange={setModelRolePick}>
            <SelectTrigger className="mt-3 h-10">
              <SelectValue placeholder="选择模型管理角色" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_MODEL_ROLE}>未指定（按组织角色）</SelectItem>
              {orgRoles.map((r) => (
                <SelectItem key={r.code} value={r.code}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-brand-100/70 bg-brand-50/40 px-3 py-2.5 dark:border-brand-500/20 dark:bg-brand-500/[0.06]">
            <Info className="mt-px h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden />
            <div className="min-w-0 space-y-0.5">
              <p className="text-[12.5px] font-medium text-brand-800 dark:text-brand-200">
                {modelRolePick === NO_MODEL_ROLE
                  ? "按组织角色回落"
                  : modelRoleLabel(modelRolePick)}
              </p>
              <p className="text-[12px] leading-relaxed text-slate-600 dark:text-stone-300">
                {modelRolePick === NO_MODEL_ROLE
                  ? "清空后回落到组织角色：所有者/管理员全量，成员只读。"
                  : (orgRoles.find((r) => r.code === modelRolePick)?.description ||
                    "只控制模型中心的查看与增删改。")}
              </p>
              <p className="text-[12px] leading-relaxed text-slate-500 dark:text-stone-400">
                不影响知识库权限，也不限定任务和问答中可选的模型范围。
              </p>
            </div>
          </div>
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModelRoleTarget(null)}
              disabled={busy}
            >
              取消
            </Button>
            <Button type="button" onClick={() => void handleSetModelRole()} disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 审计动作 → 人话。抽屉里的「最近操作」用它 */
function describeAuditAction(action: string): string {
  const map: Record<string, string> = {
    create_user: "被创建",
    update_user: "被修改",
    grant: "被授权",
    revoke: "被撤销授权",
  };
  return map[action] ?? action;
}
