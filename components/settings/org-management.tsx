"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Info,
  Layers,
  Loader2,
  Plus,
  School,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import {
  assignOrgMember,
  createOrgUnit,
  deleteOrgUnit,
  listOrgUnitMembers,
  listOrgUnits,
  listTenantMembers,
  removeOrgMember,
  type OrgUnitInfo,
  type OrgUnitMember,
  type TenantMember,
} from "@/lib/api";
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
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  UserAvatar,
  tableClass,
  tdClass,
  thClass,
  trClass,
  type ChipTone,
} from "@/components/settings/section-ui";

/** 部门类型的中文标签。后端 SCOPE_TYPE_VALUES 决定可选值 */
const UNIT_TYPE_LABEL: Record<string, string> = {
  college: "学院",
  department: "部门",
  class: "班级",
  team: "团队",
  company: "公司",
  division: "事业部",
  project: "项目组",
};

/** 每种单位类型对应的 Chip 色调，让类型一眼可辨 */
const UNIT_TYPE_TONE: Record<string, ChipTone> = {
  college: "sky",
  department: "gray",
  class: "amber",
  team: "violet",
  company: "green",
  division: "brand",
  project: "rose",
};

/** 可选的部门类型。与后端 SCOPE_TYPE_VALUES 保持一致。"部门"放在第一位是默认值 */
const UNIT_TYPES = ["department", "college", "class", "team"] as const;

const ROOT = "__root__";

/** 按类型给一个图标，让树不用读文字也能分辨层级 */
function UnitIcon({ type, className }: { type: string; className?: string }) {
  const Icon =
    type === "college" ? School : type === "class" ? GraduationCap : type === "team" ? Users : Building2;
  return <Icon className={className} aria-hidden />;
}

type TreeNode = OrgUnitInfo & { children: TreeNode[]; depth: number };

/** 把扁平列表拼成树，并给每个节点标好层级（渲染时用来做缩进） */
function buildTree(units: OrgUnitInfo[]): TreeNode[] {
  const byId = new Map<number, TreeNode>();
  units.forEach((u) => byId.set(u.id, { ...u, children: [], depth: 0 }));
  const roots: TreeNode[] = [];
  byId.forEach((node) => {
    const parent = node.parent_id != null ? byId.get(node.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  });
  const assign = (nodes: TreeNode[], depth: number) => {
    nodes.forEach((n) => {
      n.depth = depth;
      assign(n.children, depth + 1);
    });
  };
  assign(roots, 0);
  return roots;
}

/**
 * 部门管理。
 *
 * **左树右面板**的主从布局。左侧是部门树（带成员数徽标），右侧是选中部门的成员。
 *
 * 成员面板把「直接成员」和「继承自上级」**分开列**，这是这次重做的重点：
 * 后端 `_load_user_org_scopes` 会沿 parent 链向上追溯，所以把人加进「软件工程系」，
 * 他自动持有「计算机学院」的钥匙。旧界面完全看不出这件事，于是总有
 * 「我明明把他移出去了，怎么还有权限」的困惑 —— 分开列之后来源一目了然。
 */
export function OrgManagement() {
  const [units, setUnits] = useState<OrgUnitInfo[]>([]);
  const [candidates, setCandidates] = useState<TenantMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  /** 只自动展开一次，之后尊重用户的折叠操作 */
  const expandedOnce = useRef(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [keyword, setKeyword] = useState("");

  /** 直接成员（按部门缓存，避免来回切换时重复请求） */
  const [direct, setDirect] = useState<Record<number, OrgUnitMember[]>>({});
  const [membersBusy, setMembersBusy] = useState(false);
  /** 继承自上级的成员：[{ 来源部门, 成员 }] */
  const [inherited, setInherited] = useState<{ from: string; rows: OrgUnitMember[] }[]>([]);

  /** 新建部门 */
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<string>(UNIT_TYPES[0]);
  const [newParent, setNewParent] = useState<string>(ROOT);
  /** 点树节点的「＋」时预设的上级部门 */
  const [createParentHint, setCreateParentHint] = useState<number | null>(null);

  /** 删除部门确认弹窗 */
  const [deleteTarget, setDeleteTarget] = useState<OrgUnitInfo | null>(null);

  /** 添加成员 */
  const [addPick, setAddPick] = useState<string>("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, tenant] = await Promise.all([
        listOrgUnits(),
        listTenantMembers().catch(() => [] as TenantMember[]),
      ]);
      setUnits(rows);
      setCandidates(tenant);
      // 首次加载把所有「有下级的节点」展开 —— 否则进来只看到一行折叠的根节点，
      // 完全看不出这棵树长什么样。只做一次，之后尊重用户的折叠操作
      if (!expandedOnce.current) {
        expandedOnce.current = true;
        setExpanded(
          new Set(rows.filter((u) => rows.some((c) => c.parent_id === u.id)).map((u) => u.id)),
        );
      }
      // 默认选中第一个根节点，右面板不至于空着
      setSelectedId((prev) => {
        if (prev != null && rows.some((u) => u.id === prev)) return prev;
        return rows.find((u) => u.parent_id == null)?.id ?? rows[0]?.id ?? null;
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载部门失败（需要管理员权限）");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const tree = useMemo(() => buildTree(units), [units]);

  /** 按关键词过滤后要高亮的节点 id（命中的节点及其祖先链） */
  const matched = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return null;
    const byId = new Map(units.map((u) => [u.id, u]));
    const keep = new Set<number>();
    units
      .filter((u) => u.name.toLowerCase().includes(kw))
      .forEach((u) => {
        let cur: OrgUnitInfo | undefined = u;
        while (cur) {
          keep.add(cur.id);
          cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined;
        }
      });
    return keep;
  }, [units, keyword]);

  // 搜索时自动展开命中路径
  useEffect(() => {
    if (!matched) return;
    setExpanded((prev) => new Set([...prev, ...matched]));
  }, [matched]);

  const selected = useMemo(
    () => units.find((u) => u.id === selectedId) ?? null,
    [units, selectedId],
  );

  /** 选中部门的祖先链（由近到远），用于算「继承自上级」 */
  const ancestors = useMemo(() => {
    if (!selected) return [];
    const byId = new Map(units.map((u) => [u.id, u]));
    const chain: OrgUnitInfo[] = [];
    let cur = selected.parent_id != null ? byId.get(selected.parent_id) : undefined;
    while (cur) {
      chain.push(cur);
      cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined;
    }
    return chain;
  }, [units, selected]);

  const loadMembers = useCallback(
    async (unitId: number, chain: OrgUnitInfo[]) => {
      setMembersBusy(true);
      try {
        const [self, ...ups] = await Promise.all([
          listOrgUnitMembers(unitId),
          ...chain.map((a) => listOrgUnitMembers(a.id)),
        ]);
        setDirect((prev) => ({ ...prev, [unitId]: self }));
        // 直接成员优先 —— 同一个人既在本部门又在上级时，只算「直接」
        const seen = new Set(self.map((m) => m.user_id));
        const groups: { from: string; rows: OrgUnitMember[] }[] = [];
        chain.forEach((ancestor, i) => {
          const rows = (ups[i] ?? []).filter((m) => !seen.has(m.user_id));
          rows.forEach((m) => seen.add(m.user_id));
          if (rows.length) groups.push({ from: ancestor.name, rows });
        });
        setInherited(groups);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "加载成员失败");
      } finally {
        setMembersBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!selected) {
      setInherited([]);
      return;
    }
    void loadMembers(selected.id, ancestors);
    // ancestors 由 units + selected 派生，依赖它们即可
  }, [selected, ancestors, loadMembers]);

  const directRows = selected ? direct[selected.id] ?? [] : [];
  const directIds = new Set(directRows.map((m) => m.user_id));
  const inheritedIds = new Set(inherited.flatMap((g) => g.rows.map((m) => m.user_id)));
  const addable = candidates.filter((c) => !directIds.has(c.user_id));

  function toggleUnit(unitId: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  }

  async function handleCreate() {
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await createOrgUnit({
        unit_type: newType,
        name: newName.trim(),
        parent_id: newParent === ROOT ? null : Number(newParent),
      });
      toast.success(`已创建「${newName.trim()}」`);
      setCreateOpen(false);
      setNewName("");
      setNewParent(ROOT);
      setCreateParentHint(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember() {
    if (!selected || !addPick) return;
    setBusy(true);
    try {
      await assignOrgMember({ user_id: Number(addPick), org_unit_id: selected.id });
      toast.success("成员已加入");
      setAddPick("");
      await loadMembers(selected.id, ancestors);
      // 成员数变了，刷新树上的徽标
      setUnits(await listOrgUnits());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "添加成员失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(userId: number, username: string) {
    if (!selected) return;
    setBusy(true);
    try {
      await removeOrgMember(userId, selected.id);
      toast.success(`已把 ${username} 移出「${selected.name}」`);
      await loadMembers(selected.id, ancestors);
      setUnits(await listOrgUnits());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移除失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteOrgUnit() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteOrgUnit(deleteTarget.id);
      toast.success(`已删除「${deleteTarget.name}」`);
      setDeleteTarget(null);
      // 如果删的是当前选中的部门，选中上级（或清空）
      if (selectedId === deleteTarget.id) {
        setSelectedId(deleteTarget.parent_id);
      }
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  function renderNode(node: TreeNode): React.ReactNode {
    const hasChildren = node.children.length > 0;
    const isOpen = expanded.has(node.id);
    const isActive = selectedId === node.id;
    const dimmed = matched ? !matched.has(node.id) : false;

    return (
      <li key={node.id}>
        <div
          className={cn(
            "group flex items-center gap-2 rounded-lg py-2 pr-2 transition-colors",
            isActive
              ? "bg-brand-100/90 text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"
              : "hover:bg-white/70 dark:hover:bg-white/[0.06]",
            dimmed && "opacity-35",
          )}
          style={{ paddingLeft: `${node.depth * 16 + 4}px` }}
        >
          <button
            type="button"
            onClick={() => toggleUnit(node.id)}
            aria-label={isOpen ? "折叠" : "展开"}
            className={cn(
              "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-white/70 dark:hover:bg-white/10",
              !hasChildren && "invisible",
            )}
          >
            {isOpen ? (
              <ChevronDown className="h-4 w-4" aria-hidden />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSelectedId(node.id)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <UnitIcon
              type={node.unit_type}
              className={cn(
                "h-4 w-4 shrink-0",
                isActive ? "text-brand-600 dark:text-brand-300" : "text-slate-500 dark:text-stone-400",
              )}
            />
            <span className="min-w-0 truncate text-[14px]">{node.name}</span>
            <span className="ml-auto shrink-0 text-[12.5px] tabular-nums text-slate-500 dark:text-stone-400">
              {node.member_count}
            </span>
          </button>

          {/* 悬停才出现的「加下级」——不占常驻空间，也不至于找不到 */}
          <button
            type="button"
            aria-label={`在「${node.name}」下新建`}
            title="新建下级部门"
            onClick={() => {
              setNewParent(String(node.id));
              setCreateParentHint(node.id);
              setCreateOpen(true);
            }}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-300 opacity-0 transition-all hover:bg-white/80 hover:text-brand-600 focus-visible:opacity-100 group-hover:opacity-100 dark:text-stone-600 dark:hover:bg-white/10 dark:hover:text-brand-300"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </button>

          {/* 悬停才出现的「删除」——放最后，避免误点 */}
          <button
            type="button"
            aria-label={`删除「${node.name}」`}
            title="删除部门"
            onClick={() => setDeleteTarget(node)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-300 opacity-0 transition-all hover:bg-red-50 hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100 dark:text-stone-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>

        {isOpen && hasChildren ? <ul>{node.children.map(renderNode)}</ul> : null}
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      {/* ── 左：部门树 ─────────────────────────────────────────────── */}
      <Panel className="lg:w-[300px] lg:shrink-0">
        <PanelToolbar>
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索部门"
            className="h-9 flex-1 text-[13px]"
          />
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setNewParent(ROOT);
              setCreateParentHint(null);
              setCreateOpen(true);
            }}
            aria-label="新建部门"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </Button>
        </PanelToolbar>

        {loading && units.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-10 text-[13px] text-slate-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </p>
        ) : tree.length === 0 ? (
          <EmptyState
            className="m-3 border-0"
            icon={<Building2 className="h-6 w-6" aria-hidden />}
            title="还没有部门"
            description="部门用来划分可见范围：给一个部门授权后，它的成员自动可见。"
            action={
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setNewParent(ROOT);
                  setCreateOpen(true);
                }}
              >
                <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                新建部门
              </Button>
            }
          />
        ) : (
          <ul className="max-h-[60vh] overflow-y-auto p-2">{tree.map(renderNode)}</ul>
        )}
      </Panel>

      {/* ── 右：成员面板 ───────────────────────────────────────────── */}
      <div className="min-w-0 flex-1">
        {selected ? (
          <Panel>
            <PanelToolbar>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                    {selected.name}
                  </span>
                  <Chip tone={UNIT_TYPE_TONE[selected.unit_type] ?? "gray"}>
                    {UNIT_TYPE_LABEL[selected.unit_type] ?? selected.unit_type}
                  </Chip>
                </div>
                <div className="mt-1 text-[12px] text-slate-400 dark:text-stone-500">
                  {ancestors[0] ? `上级：${ancestors[0].name}` : "顶级部门"}
                </div>
              </div>

              <div className="ml-auto flex items-center gap-2">
                <Select value={addPick} onValueChange={setAddPick}>
                  <SelectTrigger className="h-9 w-[160px] text-[13px]" aria-label="选择要加入的成员">
                    <SelectValue placeholder="选择成员" />
                  </SelectTrigger>
                  <SelectContent>
                    {addable.length === 0 ? (
                      <div className="px-2 py-1.5 text-[13px] text-slate-500 dark:text-stone-400">
                        没有可添加的人
                      </div>
                    ) : (
                      addable.map((c) => (
                        <SelectItem key={c.user_id} value={String(c.user_id)}>
                          {c.username}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleAddMember()}
                  disabled={!addPick || busy}
                >
                  添加成员
                </Button>
              </div>
            </PanelToolbar>

            {membersBusy ? (
              <p className="flex items-center justify-center gap-2 py-10 text-[13px] text-slate-500 dark:text-stone-400">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                加载成员
              </p>
            ) : (
              <>
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th className={thClass}>直接成员 · {directRows.length}</th>
                      <th className={cn(thClass, "w-16")} />
                    </tr>
                  </thead>
                  <tbody>
                    {directRows.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="px-3.5 py-5">
                          <div className="flex items-center justify-center gap-2 text-[12.5px] text-slate-400 dark:text-stone-500">
                            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            <span>
                              这个部门还没有直接成员，用右上角的选择器把人加进来。
                            </span>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      directRows.map((m) => (
                        <tr key={m.user_id} className={trClass}>
                          <td className={tdClass}>
                            <span className="flex items-center gap-2">
                              <UserAvatar name={m.username} id={m.user_id} size="sm" />
                              <span className="truncate text-[14px] text-slate-700 dark:text-stone-200">
                                {m.username}
                              </span>
                            </span>
                          </td>
                          <td className={tdClass}>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRemoveMember(m.user_id, m.username)}
                              className="whitespace-nowrap rounded-lg px-2 py-1 text-[12.5px] text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                            >
                              移除
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>

                {inherited.length > 0 ? (
                  <div className="border-t border-slate-100/80 dark:border-white/10">
                    <table className={tableClass}>
                      <thead>
                        <tr>
                          <th className={cn(thClass, "text-slate-400")}>
                            继承自上级 · {inheritedIds.size}
                          </th>
                          <th className={cn(thClass, "w-16")} />
                        </tr>
                      </thead>
                      <tbody>
                        {inherited.flatMap((group) =>
                          group.rows.map((m) => (
                            <tr key={`inh-${m.user_id}`}>
                              <td className={tdClass}>
                                <span className="flex items-center gap-2">
                                  <UserAvatar name={m.username} id={m.user_id} size="sm" />
                                  <span className="truncate text-[14px] text-slate-500 dark:text-stone-400">
                                    {m.username}
                                  </span>
                                  <span className="shrink-0 text-[12px] text-slate-400 dark:text-stone-500">
                                    · 来自 {group.from}
                                  </span>
                                </span>
                              </td>
                              <td className={tdClass}>
                                <Chip tone="gray">只读</Chip>
                              </td>
                            </tr>
                          )),
                        )}
                      </tbody>
                    </table>
                    <p className="mx-3.5 my-2 flex items-center gap-1.5 rounded-lg border border-amber-200/60 bg-amber-50/70 px-2.5 py-1.5 text-[12px] leading-snug text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300">
                      <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      上级成员自动继承权限，需到上级部门移除。
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </Panel>
        ) : (
          <Panel>
            <EmptyState
              className="m-3 border-0"
              icon={<Layers className="h-6 w-6" aria-hidden />}
              title="先选一个部门"
              description="左边选一个部门，这里会显示它的成员，以及从上级继承来的成员。"
            />
          </Panel>
        )}
      </div>

      {/* ── 删除确认 ───────────────────────────────────────────────── */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (busy) return;
          if (!next) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除部门</DialogTitle>
            <DialogDescription>
              确定要删除「{deleteTarget?.name}」吗？
              <br />
              <span className="text-red-500">
                该部门必须没有下级部门、没有直接成员才能删除。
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
              onClick={() => void handleDeleteOrgUnit()}
              disabled={busy}
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 新建部门 ───────────────────────────────────────────────── */}
      <Dialog
        open={createOpen}
        onOpenChange={(next) => {
          if (busy) return;
          setCreateOpen(next);
          if (!next) setCreateParentHint(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>新建部门</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div>
              <Label htmlFor="ou-name">名称</Label>
              <Input
                id="ou-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="如 软件工程系"
                className="mt-2 h-10"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>类型</Label>
                <Select value={newType} onValueChange={setNewType}>
                  <SelectTrigger className="mt-2 h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {UNIT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {UNIT_TYPE_LABEL[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>上级部门</Label>
                <Select value={newParent} onValueChange={setNewParent}>
                  <SelectTrigger className="mt-2 h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ROOT}>无上级（顶级部门）</SelectItem>
                    {units.map((u) => (
                      <SelectItem key={u.id} value={String(u.id)}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {createParentHint != null ? (
              <p className="text-[12.5px] text-slate-500 dark:text-stone-400">
                已在「{units.find((u) => u.id === createParentHint)?.name}」下新建，
                其成员会自动继承该部门的权限。
              </p>
            ) : null}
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
            <Button type="button" onClick={() => void handleCreate()} disabled={!newName.trim() || busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
