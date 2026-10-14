"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, History, Loader2, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";

import {
  listPermissionAudit,
  listTenants,
  listUsers,
  type PermissionAuditEntry,
  type TenantInfo,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  UserAvatar,
  type ChipTone,
} from "@/components/settings/section-ui";

const PAGE_SIZE = 30;
const ALL = "__all__";

/** 动作 → 中文标签与配色。取值为后端 record_audit 的 action 参数 */
const ACTION_META: Record<string, { label: string; tone: ChipTone }> = {
  grant: { label: "授权", tone: "green" },
  revoke: { label: "撤销", tone: "rose" },
  create_role: { label: "创建角色", tone: "sky" },
  update_role: { label: "修改角色", tone: "violet" },
  delete_role: { label: "删除角色", tone: "amber" },
  create_user: { label: "创建成员", tone: "sky" },
  update_user: { label: "修改成员", tone: "violet" },
  delete_user: { label: "删除成员", tone: "amber" },
  create_org_unit: { label: "新建部门", tone: "sky" },
  update_org_unit: { label: "修改部门", tone: "violet" },
  delete_org_unit: { label: "删除部门", tone: "amber" },
  seed: { label: "导入种子", tone: "gray" },
};

/** 时间范围选项。值是「往前推几天」，0 表示不限 */
const RANGE_OPTIONS = [
  { value: "1", label: "今天" },
  { value: "7", label: "近 7 天" },
  { value: "30", label: "近 30 天" },
  { value: "0", label: "全部时间" },
];

/**
 * 审计详情里的角色码 → 中文。
 *
 * 知识库的 viewer 已下线，这里不再列它；使用处都有 `?? detail.role` 兜底，
 * 未预置的角色码原样显示，不会变成空白。
 */
const ROLE_LABEL: Record<string, string> = {
  owner: "所有者",
  editor: "可编辑",
  admin: "管理员",
  member: "成员",
};

/** 用户字段名 → 中文。与后端 user_service.admin_update 返回的 fields 对应 */
const FIELD_LABEL: Record<string, string> = {
  password: "密码",
  is_active: "启用状态",
  is_superuser: "超管标记",
  tenant_id: "所属组织",
  org_unit_ids: "所属部门",
};

/** 把 target 字符串讲成人话 */
function describeTarget(target: string): string {
  const kb = target.match(/^kb:(\d+):user:(\d+)$/);
  if (kb) return `知识库 #${kb[1]} · 用户 #${kb[2]}`;
  const role = target.match(/^role:(\d+)$/);
  if (role) return `角色 #${role[1]}`;
  const user = target.match(/^user:(\d+)$/);
  if (user) return `成员 #${user[1]}`;
  const orgUnit = target.match(/^org_unit:(\d+)$/);
  if (orgUnit) return `部门 #${orgUnit[1]}`;
  return target || "—";
}

/** detail 里值得展示的条目（其余忽略，避免把内部结构糊到界面上）
 *
 * tenant_id 有三级兜底：后端在 detail 里同时塞 tenant_name（新记录），
 * 没有（历史记录）就查已加载的 tenants 列表，最后兜底 `#${id}`。
 */
function describeDetail(
  detail: Record<string, unknown>,
  tenantsMap?: Map<number, string>,
): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  if (typeof detail.username === "string") out.push({ label: "用户", value: detail.username });
  if (typeof detail.code === "string") out.push({ label: "角色标识", value: detail.code });
  if (typeof detail.role === "string") {
    out.push({ label: "角色", value: ROLE_LABEL[detail.role] ?? detail.role });
  }
  if (Array.isArray(detail.permissions)) {
    out.push({
      label: "权限",
      value: detail.permissions.length ? detail.permissions.join("、") : "（已清空）",
    });
  }
  if (Array.isArray(detail.fields)) {
    out.push({
      label: "变更字段",
      value: detail.fields.map((f) => FIELD_LABEL[String(f)] ?? String(f)).join("、"),
    });
  }
  // tenant_id：新记录 detail 里有 tenant_name；历史记录从 tenantsMap 查；都没有就兜底 #id
  if (typeof detail.tenant_id === "number") {
    const nameFromDetail = typeof detail.tenant_name === "string" ? detail.tenant_name : null;
    const nameFromMap = tenantsMap?.get(detail.tenant_id);
    const name = nameFromDetail ?? nameFromMap ?? `#${detail.tenant_id}`;
    out.push({ label: "组织", value: name });
  }
  if (typeof detail.is_superuser === "boolean") {
    out.push({ label: "超管", value: detail.is_superuser ? "是" : "否" });
  }
  return out;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 分组标题：今天 / 昨天 / 具体日期 */
function dayLabel(iso: string | null): string {
  if (!iso) return "未知时间";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const yest = new Date(now.getTime() - 86400000);
  const yesterday = `${yest.getFullYear()}-${pad(yest.getMonth() + 1)}-${pad(yest.getDate())}`;

  if (day === today) return `今天 · ${day}`;
  if (day === yesterday) return `昨天 · ${day}`;
  return day;
}

/**
 * 权限变更记录（审计）。
 *
 * 三个可用性上的改进（相对「一行一句摘要」的旧版）：
 * 1. **按天分组** —— 「上周三改了什么」是审计最常问的问题，平铺列表要一条条数日期；
 * 2. **筛选补齐** —— 动作、操作者、时间范围、对象搜索（原来只有动作）；
 * 3. **可展开明细** —— 点开看具体改了什么，不用再去猜。
 */
export function PermissionAuditList() {
  const [items, setItems] = useState<PermissionAuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyMore, setBusyMore] = useState(false);

  const [action, setAction] = useState<string>(ALL);
  const [actorId, setActorId] = useState<string>(ALL);
  const [range, setRange] = useState<string>("30");
  const [targetInput, setTargetInput] = useState("");
  const [target, setTarget] = useState("");

  /** 操作者下拉的候选。走用户列表，比从已加载的记录里猜要全 */
  const [actors, setActors] = useState<{ id: number; username: string }[]>([]);
  /** 组织名映射 —— 审计 detail 里只存 tenant_id 时查名字 */
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  // 搜索框防抖：每敲一个字就重查一次太浪费
  useEffect(() => {
    const timer = setTimeout(() => setTarget(targetInput.trim()), 350);
    return () => clearTimeout(timer);
  }, [targetInput]);

  const since = useMemo(() => {
    const days = Number(range);
    if (!days) return undefined;
    const d = new Date(Date.now() - (days - 1) * 86400000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, [range]);

  const load = useCallback(
    async (offset: number, append: boolean) => {
      if (append) setBusyMore(true);
      else setLoading(true);
      try {
        const res = await listPermissionAudit({
          action: action === ALL ? undefined : action,
          actorId: actorId === ALL ? undefined : Number(actorId),
          target: target || undefined,
          since,
          limit: PAGE_SIZE,
          offset,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotal(res.total);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "加载审计记录失败（需要管理员权限）");
      } finally {
        setLoading(false);
        setBusyMore(false);
      }
    },
    [action, actorId, target, since],
  );

  useEffect(() => {
    void load(0, false);
  }, [load]);

  useEffect(() => {
    listUsers({ limit: 200 })
      .then((rows) => setActors(rows.map((u) => ({ id: u.id, username: u.username }))))
      .catch(() => setActors([]));
    listTenants()
      .then((rows) => setTenants(rows))
      .catch(() => setTenants([]));
  }, []);

  /** tenant_id → 组织名，给 describeDetail 查名字用 */
  const tenantsMap = useMemo(() => {
    const m = new Map<number, string>();
    tenants.forEach((t) => m.set(t.id, t.name));
    return m;
  }, [tenants]);

  /** 按天分组。数据本来就是倒序的，顺序扫一遍即可，不用排序 */
  const groups = useMemo(() => {
    const out: { day: string; rows: PermissionAuditEntry[] }[] = [];
    for (const item of items) {
      const day = dayLabel(item.created_at);
      const last = out[out.length - 1];
      if (last && last.day === day) last.rows.push(item);
      else out.push({ day, rows: [item] });
    }
    return out;
  }, [items]);

  function toggle(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const hasFilter = action !== ALL || actorId !== ALL || range !== "0" || target !== "";

  return (
    <Panel>
      <PanelToolbar>
        <Select value={action} onValueChange={setAction}>
          <SelectTrigger className="h-9 w-[120px] text-[13px]" aria-label="按动作筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部动作</SelectItem>
            {Object.entries(ACTION_META).map(([code, meta]) => (
              <SelectItem key={code} value={code}>
                {meta.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={actorId} onValueChange={setActorId}>
          <SelectTrigger className="h-9 w-[136px] text-[13px]" aria-label="按操作者筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>全部操作者</SelectItem>
            {actors.map((a) => (
              <SelectItem key={a.id} value={String(a.id)}>
                {a.username}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={range} onValueChange={setRange}>
          <SelectTrigger className="h-9 w-[112px] text-[13px]" aria-label="按时间范围筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGE_OPTIONS.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative min-w-0 flex-1 sm:max-w-48">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-stone-400"
            aria-hidden
          />
          <Input
            value={targetInput}
            onChange={(e) => setTargetInput(e.target.value)}
            placeholder="搜索对象，如 user:3"
            className="h-9 pl-9 text-[13px]"
          />
        </div>

        <span className="ml-auto text-[12.5px] text-slate-500 dark:text-stone-400">
          共 {total} 条
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load(0, false)}
          disabled={loading}
          aria-label="刷新"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} aria-hidden />
        </Button>
      </PanelToolbar>

      {loading && items.length === 0 ? (
        <p className="flex items-center justify-center gap-2 py-14 text-[13px] text-slate-500 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          加载中
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          className="m-3 border-0"
          icon={<History className="h-6 w-6" aria-hidden />}
          title={hasFilter ? "没有符合条件的记录" : "还没有权限变更记录"}
          description={
            hasFilter
              ? "把时间范围放宽，或清掉动作/操作者筛选试试。"
              : "授权、撤销、建删角色、建改用户都会在这里留痕。"
          }
        />
      ) : (
        <div className="px-1 py-1">
          {groups.map((group) => (
            <section key={group.day}>
              <h3 className="px-3.5 pb-1.5 pt-3.5 text-[12.5px] font-semibold tracking-wide text-slate-500 dark:text-stone-400">
                {group.day}
              </h3>
              <ul>
                {group.rows.map((item) => {
                  const meta = ACTION_META[item.action] ?? { label: item.action, tone: "gray" as ChipTone };
                  const extras = describeDetail(item.detail, tenantsMap);
                  const open = expanded.has(item.id);
                  return (
                    <li key={item.id} className="px-1">
                      <div className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-white/60 dark:hover:bg-white/[0.04]">
                        <Chip tone={meta.tone} className="mt-0.5 shrink-0">
                          {meta.label}
                        </Chip>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 text-[13.5px] text-slate-600 dark:text-stone-300">
                            <UserAvatar name={item.actor_name} id={item.actor_id} size="sm" />
                            <b className="font-medium text-slate-700 dark:text-stone-200">
                              {item.actor_name}
                            </b>
                            <span>{describeAction(item)}</span>
                            <span className="text-[12px] text-slate-500 dark:text-stone-400">
                              {formatTime(item.created_at)}
                            </span>
                          </div>

                          {/* 明细：只在展开时渲染，长列表不会因为隐藏内容变重 */}
                          {open ? (
                            extras.length ? (
                              <div className="mt-2.5 rounded-lg border border-slate-100 bg-white/60 px-3 py-2 text-[12.5px] dark:border-white/10 dark:bg-white/[0.03]">
                                <div className="mb-2 text-[11.5px] font-medium tracking-wide text-slate-400 dark:text-stone-500">
                                  变更明细
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {extras.map((e) => (
                                    <span
                                      key={e.label}
                                      title={e.value}
                                      className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] text-slate-600 dark:bg-white/10 dark:text-stone-300"
                                    >
                                      <span className="text-slate-400 dark:text-stone-500">{e.label}:</span>
                                      <span className="ml-1 text-slate-700 dark:text-stone-200">{e.value}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <p className="mt-2 text-[12.5px] text-slate-500 dark:text-stone-400">
                                这条记录没有附明细。
                              </p>
                            )
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggle(item.id)}
                          aria-expanded={open}
                          className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] text-brand-600 transition-colors hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/15"
                        >
                          {open ? (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                          )}
                          {open ? "收起" : "展开"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {items.length < total ? (
            <div className="flex justify-center px-3 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void load(items.length, true)}
                disabled={busyMore}
              >
                {busyMore ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
                ) : null}
                加载更多
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/**
 * 把一条记录讲成完整的一句话（不含操作者）。
 *
 * 为什么要拼整句而不是「动词 + 对象」两段：动作 chip 已经说明了类别，
 * 再单独列一个动词会重复（「创建用户 · 创建了 · 用户 #2」），
 * 而 grant 这种还需要把角色补进去才读得通。
 */
function describeAction(entry: PermissionAuditEntry): string {
  const detail = entry.detail ?? {};
  const role = typeof detail.role === "string" ? (ROLE_LABEL[detail.role] ?? detail.role) : null;
  const kbUser = entry.target.match(/^kb:(\d+):user:(\d+)$/);
  const userName = typeof detail.username === "string" ? detail.username : null;
  // 动词里已经带了「用户」「角色」，后面就只补 id，别再说一遍
  const shortId = entry.target.match(/^(?:user|role):(\d+)$/)?.[1] ?? describeTarget(entry.target);

  switch (entry.action) {
    case "grant":
      return kbUser
        ? `给 成员 #${kbUser[2]} 授了 知识库 #${kbUser[1]} 的「${role ?? "成员"}」`
        : `授了 ${describeTarget(entry.target)}`;
    case "revoke":
      return kbUser
        ? `撤销了 成员 #${kbUser[2]} 在 知识库 #${kbUser[1]} 的授权`
        : `撤销了 ${describeTarget(entry.target)}`;
    case "create_user":
      return `创建了成员 ${userName ?? `#${shortId}`}`;
    case "update_user":
      return `修改了成员 ${userName ?? `#${shortId}`}`;
    case "delete_user":
      return `删除了成员 ${userName ?? `#${shortId}`}`;
    case "create_role":
      return `创建了角色 #${shortId}`;
    case "update_role":
      return `修改了角色 #${shortId}`;
    case "delete_role":
      return `删除了角色 #${shortId}`;
    case "create_org_unit":
      return `新建了部门 ${userName ?? describeTarget(entry.target)}`;
    case "update_org_unit":
      return `修改了部门 ${userName ?? describeTarget(entry.target)}`;
    case "delete_org_unit":
      return `删除了部门 ${userName ?? describeTarget(entry.target)}`;
    default:
      return `操作了 ${describeTarget(entry.target)}`;
  }
}
