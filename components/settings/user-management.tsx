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
  listUsers,
  updateUser,
  type AdminUser,
  type OrgRole,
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
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  /** 筛选 */
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>(ALL);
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

  /** 重置密码 */
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  /** 更换所属组织（单人）与批量分配 */

  /** kb 域角色：把「知识库授权」里的 role **code** 翻成角色名 + 权限档位 */
  const [kbRoles, setKbRoles] = useState<OrgRole[]>([]);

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
      const [userRows, kbRoleRows] = await Promise.all([
        listUsers({ limit: 200 }),
        // 知识库角色：只用来把「知识库授权」里的 role code 显示成角色名 / 权限档位
        listRoles("kb").catch(() => [] as OrgRole[]),
      ]);
      setUsers(userRows);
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
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return users.filter((u) => {
      if (kw && !u.username.toLowerCase().includes(kw)) return false;
      if (statusFilter === "active" && !u.is_active) return false;
      if (statusFilter === "disabled" && u.is_active) return false;
      return true;
    });
  }, [users, keyword, statusFilter]);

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
      // 归属由后端按当前组织决定，这里只提交账号与密码
      await createUser({ username, password: newPassword });
      toast.success(`已邀请「${username}」加入本组织`);
      setNewUsername("");
      setNewPassword("");
      setCreateOpen(false);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "邀请失败");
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
                            </span>
                          </button>
                        </td>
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
                        </span>
                      </span>
                      <span className="mt-2 flex flex-wrap items-center gap-1.5">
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
                <SheetField label="组织角色">
                  {detail.tenant_role
                    ? (TENANT_ROLE_LABEL[detail.tenant_role] ?? detail.tenant_role)
                    : "—"}
                </SheetField>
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
            <DialogTitle>邀请成员加入组织</DialogTitle>
            <DialogDescription>
              新成员将加入你当前所在的组织，组织角色为「成员」。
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
