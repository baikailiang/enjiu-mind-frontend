"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  GitBranch,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  browseOntology,
  createOntologyEntry,
  createOntologyLink,
  deleteOntologyEntry,
  deleteOntologyLink,
  getOntologyStatus,
  importOntologySeed,
  listOntologyReleases,
  listTenants,
  publishOntology,
  seedOntology,
  updateOntologyEntry,
  type OntologyBrowse,
  type OntologyChangeItem,
  type OntologyEntityKind,
  type OntologyLinkKind,
  type OntologyRelease,
  type OntologyStatus,
  type TenantInfo,
} from "@/lib/api";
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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { KgraphHealthCard } from "@/components/settings/kgraph-health-card";
import {
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  StatStrip,
  StatTile,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/settings/section-ui";

/**
 * 知识图谱本体：把后端全部本体接口搬到页面上。
 *
 * 数据口径：MySQL 词表是权威源，Neo4j 静态层是只读投影。这里所有增删改
 * **只写 MySQL**，页面顶部的「未发布修改」按发布快照精确列出增删改，
 * 发布后才真正进入图库。
 *
 * 平台词条（tenant_id=0）全平台共享：平台超管切到「平台」范围即可编辑；
 * 组织管理员只能管理本组织，看到的平台词条是只读的。
 */

type OntologyRow = Record<string, unknown>;

interface FieldDef {
  key: string;
  label: string;
  type?: "text" | "textarea" | "select" | "list";
  options?: string[];
  placeholder?: string;
}

interface EntityDef {
  kind: OntologyEntityKind;
  label: string;
  singular: string;
  collection: (browse: OntologyBrowse) => OntologyRow[];
  fields: FieldDef[];
  tableFields: string[];
  /** 只读展示列（不在表单里编辑）的中文表头 */
  extraLabels?: Record<string, string>;
}

const STATUS_OPTIONS = ["draft", "published", "deprecated"];
const LEVEL_OPTIONS = ["L1", "L2", "L3"];

const ENTITY_DEFS: EntityDef[] = [
  {
    kind: "standards",
    label: "行业标准",
    singular: "标准",
    collection: (b) => b.standards as unknown as OntologyRow[],
    fields: [
      { key: "name", label: "名称" },
      { key: "version", label: "版本", placeholder: "如：2024" },
      { key: "issuer", label: "发布机构" },
      { key: "effective_date", label: "生效日期", placeholder: "如：2024-09-01" },
      {
        key: "status",
        label: "状态",
        type: "select",
        options: STATUS_OPTIONS,
      },
      { key: "source_url", label: "来源链接" },
      {
        key: "major_categories",
        label: "专业大类",
        type: "list",
        placeholder: "多个用逗号分隔，如：计算机类,电子信息类",
      },
    ],
    tableFields: ["version", "status", "major_categories"],
  },
  {
    kind: "job-roles",
    label: "岗位",
    singular: "岗位",
    collection: (b) => b.job_roles as unknown as OntologyRow[],
    fields: [
      { key: "name", label: "岗位名称" },
      { key: "level", label: "等级", type: "select", options: LEVEL_OPTIONS },
      { key: "description", label: "描述", type: "textarea" },
      {
        key: "major_categories",
        label: "专业大类",
        type: "list",
        placeholder: "多个用逗号分隔",
      },
      { key: "market_source", label: "市场来源" },
      { key: "review_due_date", label: "复核日期" },
    ],
    tableFields: ["level", "major_categories", "review_due_date"],
  },
  {
    kind: "skills",
    label: "技能",
    singular: "技能",
    collection: (b) => b.required_skills as unknown as OntologyRow[],
    fields: [
      { key: "name", label: "技能名称" },
      {
        key: "competency_level",
        label: "能力等级",
        type: "select",
        options: LEVEL_OPTIONS,
      },
      { key: "standard_code", label: "所属标准 code" },
    ],
    tableFields: ["competency_level", "standard_code"],
  },
  {
    kind: "concepts",
    label: "技能概念",
    singular: "概念",
    collection: (b) => b.concepts as unknown as OntologyRow[],
    fields: [
      { key: "name", label: "概念名称" },
      { key: "category", label: "分类", placeholder: "如：程序设计" },
    ],
    tableFields: ["category", "origin", "embedding_state"],
    extraLabels: { origin: "概念来源", embedding_state: "向量状态" },
  },
  {
    kind: "major-categories",
    label: "专业大类",
    singular: "专业大类",
    collection: (b) => b.major_categories as unknown as OntologyRow[],
    fields: [
      { key: "name", label: "名称" },
      { key: "parent_code", label: "上级 code", placeholder: "留空表示顶级" },
    ],
    tableFields: ["parent_code"],
  },
];

interface LinkDef {
  kind: OntologyLinkKind;
  label: string;
  leftLabel: string;
  rightLabel: string;
  leftKey: string;
  rightKey: string;
  leftCollection: (browse: OntologyBrowse) => OntologyRow[];
  rightCollection: (browse: OntologyBrowse) => OntologyRow[];
}

const LINK_DEFS: LinkDef[] = [
  {
    kind: "skill-role",
    label: "技能 → 岗位",
    leftLabel: "技能",
    rightLabel: "岗位",
    leftKey: "skill_code",
    rightKey: "role_code",
    leftCollection: (b) => b.required_skills as unknown as OntologyRow[],
    rightCollection: (b) => b.job_roles as unknown as OntologyRow[],
  },
  {
    kind: "concept-standard",
    label: "概念 → 标准",
    leftLabel: "概念",
    rightLabel: "标准",
    leftKey: "concept_code",
    rightKey: "standard_code",
    leftCollection: (b) => b.concepts as unknown as OntologyRow[],
    rightCollection: (b) => b.standards as unknown as OntologyRow[],
  },
  {
    kind: "skill-concept",
    label: "技能 → 概念",
    leftLabel: "技能",
    rightLabel: "概念",
    leftKey: "skill_code",
    rightKey: "concept_code",
    leftCollection: (b) => b.required_skills as unknown as OntologyRow[],
    rightCollection: (b) => b.concepts as unknown as OntologyRow[],
  },
];

const LINK_COLLECTIONS: {
  key: string;
  collection: (browse: OntologyBrowse) => OntologyRow[];
}[] = [
  { key: "skill_role_links", collection: (b) => b.skill_role_links as unknown as OntologyRow[] },
  {
    key: "concept_standard_links",
    collection: (b) => b.concept_standard_links as unknown as OntologyRow[],
  },
  { key: "skill_concept_links", collection: (b) => b.skill_concept_links as unknown as OntologyRow[] },
];

const KIND_LABELS: Record<string, string> = {
  standards: "标准",
  job_roles: "岗位",
  skills: "技能",
  concepts: "概念",
  major_categories: "专业大类",
  skill_role_links: "技能-岗位",
  concept_standard_links: "概念-标准",
  skill_concept_links: "技能-概念",
};

const TABLE_LABELS: Record<string, string> = {
  kg_industry_standard: "标准",
  kg_job_role: "岗位",
  kg_required_skill: "技能",
  kg_skill_concept: "概念",
  kg_major_category: "专业大类",
  kg_skill_role_link: "技能-岗位",
  kg_concept_standard_link: "概念-标准",
  kg_skill_concept_link: "技能-概念",
};

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

function listText(value: unknown): string {
  return Array.isArray(value) ? value.join(", ") : text(value);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN");
}

function rowCode(row: OntologyRow): string {
  return text(row.code);
}

function rowName(row: OntologyRow): string {
  return text(row.name);
}

function LinkOptions({
  rows,
  scope,
}: {
  rows: OntologyRow[];
  scope: number;
}) {
  const seen = new Map<string, { code: string; name: string; tenantId: number }>();
  for (const row of rows) {
    const code = rowCode(row);
    if (!code) continue;
    const tenantId = Number(row.tenant_id ?? 0);
    const existing = seen.get(code);
    // 同 code 平台/租户都可能存在：优先展示当前范围自己的那条
    if (!existing || tenantId === scope) {
      seen.set(code, { code, name: rowName(row), tenantId });
    }
  }
  return (
    <>
      {[...seen.values()]
        .sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.code.localeCompare(b.code))
        .map((item) => (
          <SelectItem key={`${item.code}-${item.tenantId}`} value={item.code}>
            {item.name}
            <span className="ml-1.5 text-[11px] text-slate-400">{item.code}</span>
            {item.tenantId === 0 && scope !== 0 ? (
              <span className="ml-1.5 text-[11px] text-brand-500">平台</span>
            ) : null}
          </SelectItem>
        ))}
    </>
  );
}

export function OntologyManagement({
  tenantId,
  isSuperuser,
}: {
  tenantId: number;
  isSuperuser: boolean;
}) {
  const [scope, setScope] = useState<number>(tenantId);
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [browse, setBrowse] = useState<OntologyBrowse | null>(null);
  const [status, setStatus] = useState<OntologyStatus | null>(null);
  const [releases, setReleases] = useState<OntologyRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const requestSeq = useRef(0);

  const [entityKind, setEntityKind] = useState<OntologyEntityKind>("standards");
  const [linkKind, setLinkKind] = useState<OntologyLinkKind>("skill-role");
  const [keyword, setKeyword] = useState("");
  const [visible, setVisible] = useState(50);

  const [forceVectors, setForceVectors] = useState(false);
  const [strictVectors, setStrictVectors] = useState(true);
  const [seedForce, setSeedForce] = useState(false);

  const [entryForm, setEntryForm] = useState<{
    def: EntityDef;
    code: string;
    values: Record<string, string>;
    editing: boolean;
  } | null>(null);
  const [entryDelete, setEntryDelete] = useState<{ def: EntityDef; row: OntologyRow } | null>(null);
  const [linkForm, setLinkForm] = useState<{
    def: LinkDef;
    left: string;
    right: string;
  } | null>(null);
  const [linkDelete, setLinkDelete] = useState<{ def: LinkDef; row: OntologyRow } | null>(null);

  useEffect(() => {
    setScope(tenantId);
  }, [tenantId]);

  useEffect(() => {
    if (!isSuperuser) return;
    let alive = true;
    void listTenants()
      .then((items) => {
        if (alive) setTenants(items);
      })
      .catch(() => {
        if (alive) setTenants([]);
      });
    return () => {
      alive = false;
    };
  }, [isSuperuser]);

  const reload = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      const [nextBrowse, nextStatus] = await Promise.all([
        browseOntology(scope),
        getOntologyStatus(scope),
      ]);
      if (seq !== requestSeq.current) return;
      setBrowse(nextBrowse);
      setStatus(nextStatus);
      try {
        const history = await listOntologyReleases({ tenantId: scope, exact: true, limit: 20 });
        if (seq === requestSeq.current) setReleases(history.items);
      } catch {
        if (seq === requestSeq.current) setReleases([]);
      }
    } catch (err) {
      if (seq === requestSeq.current) {
        toast.error(err instanceof Error ? err.message : "加载词表失败");
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    setKeyword("");
    setVisible(50);
  }, [scope, entityKind, linkKind]);

  const scopeName = useMemo(() => {
    if (scope === 0) return "平台词表";
    const tenant = tenants.find((item) => item.id === scope);
    if (tenant) return tenant.name;
    return scope === tenantId ? "本组织" : `组织 #${scope}`;
  }, [scope, tenants, tenantId]);

  const currentEntity = ENTITY_DEFS.find((item) => item.kind === entityKind) ?? ENTITY_DEFS[0];
  const currentLink = LINK_DEFS.find((item) => item.kind === linkKind) ?? LINK_DEFS[0];

  const scopeLabel = useCallback(
    (id: number) => {
      if (id === 0) return "平台";
      const tenant = tenants.find((item) => item.id === id);
      if (tenant) return tenant.name;
      return id === tenantId ? "本组织" : `组织 #${id}`;
    },
    [tenants, tenantId],
  );

  const entityRows = useMemo(() => {
    if (!browse) return [];
    const rows = currentEntity.collection(browse);
    const q = keyword.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      `${rowCode(row)} ${rowName(row)} ${text(row.category)} ${text(row.standard_code ?? row.standard)}`
        .toLowerCase()
        .includes(q),
    );
  }, [browse, currentEntity, keyword]);

  const linkRows = useMemo(() => {
    if (!browse) return [];
    const rows = LINK_COLLECTIONS.find((item) => item.key === kindToCollection(linkKind))?.collection(browse) ?? [];
    const q = keyword.trim().toLowerCase();
    const filtered = q
      ? rows.filter((row) => `${text(row[currentLink.leftKey])} ${text(row[currentLink.rightKey])}`.toLowerCase().includes(q))
      : rows;
    return [...filtered].sort(
      (a, b) =>
        text(a[currentLink.leftKey]).localeCompare(text(b[currentLink.leftKey])) ||
        text(a[currentLink.rightKey]).localeCompare(text(b[currentLink.rightKey])),
    );
  }, [browse, currentLink, keyword, linkKind]);

  const scopeEditable = scope !== 0 || isSuperuser;
  const canEditRow = useCallback(
    (row: OntologyRow) => scopeEditable && Number(row.tenant_id ?? 0) === scope,
    [scope, scopeEditable],
  );

  function openCreate() {
    const values: Record<string, string> = {};
    for (const field of currentEntity.fields) {
      if (field.key === "status") values[field.key] = "published";
      else if (field.key === "level" || field.key === "competency_level") values[field.key] = "L2";
      else values[field.key] = "";
    }
    setEntryForm({ def: currentEntity, code: "", values, editing: false });
  }

  function openEdit(def: EntityDef, row: OntologyRow) {
    const values: Record<string, string> = {};
    for (const field of def.fields) {
      if (field.type === "list") {
        values[field.key] = listText(row[field.key]);
      } else if (field.key === "standard_code") {
        // 浏览接口把所属标准放在 standard 字段，写入接口叫 standard_code
        values[field.key] = text(row.standard_code ?? row.standard);
      } else {
        values[field.key] = text(row[field.key]);
      }
    }
    setEntryForm({ def, code: rowCode(row), values, editing: true });
  }

  async function submitEntry() {
    if (!entryForm) return;
    const { def, code, values, editing } = entryForm;
    const payload: Record<string, unknown> = {};
    if (!editing) {
      if (!code.trim()) {
        toast.error("code 不能为空");
        return;
      }
      payload.code = code.trim();
    }
    for (const field of def.fields) {
      const raw = values[field.key] ?? "";
      if (field.type === "list") {
        payload[field.key] = raw
          .split(/[,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean);
      } else {
        payload[field.key] = raw.trim();
      }
    }
    setBusy(true);
    try {
      if (editing) {
        await updateOntologyEntry(def.kind, code, payload, scope);
        toast.success(`${def.singular}已更新，属于未发布修改`);
      } else {
        await createOntologyEntry(def.kind, payload, scope);
        toast.success(`${def.singular}已新增，属于未发布修改`);
      }
      setEntryForm(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function submitEntryDelete() {
    if (!entryDelete) return;
    setBusy(true);
    try {
      await deleteOntologyEntry(entryDelete.def.kind, rowCode(entryDelete.row), scope);
      toast.success(`${entryDelete.def.singular}已删除，属于未发布修改`);
      setEntryDelete(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  async function submitLink() {
    if (!linkForm) return;
    if (!linkForm.left || !linkForm.right) {
      toast.error("两端都要选择");
      return;
    }
    setBusy(true);
    try {
      await createOntologyLink(linkForm.def.kind, linkForm.left, linkForm.right, scope);
      toast.success("关系已新增，属于未发布修改");
      setLinkForm(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function submitLinkDelete() {
    if (!linkDelete) return;
    setBusy(true);
    try {
      await deleteOntologyLink(
        linkDelete.def.kind,
        text(linkDelete.row[linkDelete.def.leftKey]),
        text(linkDelete.row[linkDelete.def.rightKey]),
        scope,
      );
      toast.success("关系已删除，属于未发布修改");
      setLinkDelete(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    setPublishing(true);
    try {
      const result = await publishOntology({
        tenantId: scope,
        force: forceVectors,
        strictVectors,
      });
      const pruned = result.pruned
        ? Object.values(result.pruned).reduce((sum, value) => sum + Number(value || 0), 0)
        : 0;
      toast.success(
        `发布完成：#${result.release_id}${pruned > 0 ? `，清理 ${pruned} 个图节点` : ""}`,
      );
      if (result.warning) toast.warning(result.warning);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "发布失败");
    } finally {
      setPublishing(false);
    }
  }

  async function handleImportSeed() {
    setBusy(true);
    try {
      const counts = await importOntologySeed();
      toast.success(
        `平台种子已导入：标准 ${counts.standards ?? 0}、岗位 ${counts.job_roles ?? 0}、技能 ${counts.skills ?? 0}、概念 ${counts.concepts ?? 0}`,
      );
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "导入失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleSeedPublish() {
    setBusy(true);
    try {
      const result = await seedOntology(seedForce);
      toast.success(`平台种子已导入并发布：#${result.release_id}`);
      if (result.warning) toast.warning(String(result.warning));
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "种子导入与发布失败");
    } finally {
      setBusy(false);
    }
  }

  const counts = status?.counts ?? {};
  const linkTotal =
    (counts.skill_role_links ?? 0) +
    (counts.concept_standard_links ?? 0) +
    (counts.skill_concept_links ?? 0);

  return (
    <div className="flex flex-col gap-4">
      <Panel className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Layers className="h-4 w-4 text-slate-400 dark:text-stone-500" aria-hidden />
        <span className="text-[13px] font-medium text-slate-500 dark:text-stone-400">管理范围</span>
        {isSuperuser ? (
          <Select value={String(scope)} onValueChange={(value) => setScope(Number(value))}>
            <SelectTrigger className="h-9 w-[240px]">
              <SelectValue placeholder="选择范围" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">平台词表（全平台共享）</SelectItem>
              {tenants.map((tenant) => (
                <SelectItem key={tenant.id} value={String(tenant.id)}>
                  {tenant.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Chip tone="brand">{scopeName}</Chip>
        )}
        <span className="text-[12.5px] text-slate-400 dark:text-stone-500">
          {scope === 0
            ? "平台词条对所有组织可见，只有平台超管能修改"
            : "可见范围 = 平台词条 + 本组织自定义词条"}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={() => void reload()}
          disabled={loading}
        >
          <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
          刷新
        </Button>
      </Panel>

      <StatusPanel status={status} scopeName={scopeName} scopeLabel={scopeLabel} />

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">概览</TabsTrigger>
          <TabsTrigger value="vocabulary">词表</TabsTrigger>
          <TabsTrigger value="relations">关系</TabsTrigger>
          <TabsTrigger value="release">发布</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="flex flex-col gap-4">
          <StatStrip className="lg:grid-cols-5">
            <StatTile label="行业标准" value={counts.standards ?? 0} />
            <StatTile label="岗位" value={counts.job_roles ?? 0} />
            <StatTile label="技能" value={counts.skills ?? 0} />
            <StatTile label="技能概念" value={counts.concepts ?? 0} />
            <StatTile label="关系总数" value={linkTotal} />
          </StatStrip>

          <Panel>
            <PanelToolbar>
              <Database className="h-4 w-4 text-slate-400 dark:text-stone-500" aria-hidden />
              <span className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                最近一次发布
              </span>
              <span className="text-[12.5px] text-slate-400 dark:text-stone-500">
                {scope === 0 ? "平台范围" : "本范围自己的发布"}
              </span>
            </PanelToolbar>
            {status?.release ? (
              <div className="grid gap-3 px-4 py-4 text-[13px] text-slate-600 sm:grid-cols-2 dark:text-stone-300">
                <span>发布编号：#{status.release.release_id}</span>
                <span>状态：{status.release.status}</span>
                <span>向量模型：{status.release.vector_model || "—"}</span>
                <span>发布时间：{formatDate(status.release.created_at)}</span>
                <span>节点：{Object.values(status.release.node_counts).reduce((a, b) => a + b, 0)}</span>
                <span>关系：{Object.values(status.release.rel_counts).reduce((a, b) => a + b, 0)}</span>
              </div>
            ) : (
              <EmptyState
                className="m-3 border-0"
                icon={<Rocket className="h-6 w-6" aria-hidden />}
                title="这个范围还没有发布记录"
                description="先在「发布」页签把词表投影到图库静态层。"
              />
            )}
          </Panel>

          {isSuperuser ? <KgraphHealthCard /> : null}
        </TabsContent>

        <TabsContent value="vocabulary">
          <Panel>
            <PanelToolbar>
              <div className="flex flex-wrap gap-1">
                {ENTITY_DEFS.map((def) => (
                  <button
                    key={def.kind}
                    type="button"
                    onClick={() => setEntityKind(def.kind)}
                    className={
                      entityKind === def.kind
                        ? "rounded-lg bg-brand-100 px-2.5 py-1.5 text-[13px] font-medium text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"
                        : "rounded-lg px-2.5 py-1.5 text-[13px] text-slate-500 transition-colors hover:bg-white/70 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-300"
                    }
                  >
                    {def.label}
                  </button>
                ))}
              </div>
              <div className="relative ml-auto">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden
                />
                <Input
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索 code / 名称"
                  className="h-9 w-[200px] pl-8"
                />
              </div>
              <Button type="button" size="sm" onClick={openCreate} disabled={busy || !scopeEditable}>
                <Plus className="h-4 w-4" aria-hidden />
                新增{currentEntity.singular}
              </Button>
            </PanelToolbar>

            {loading ? (
              <LoadingRow />
            ) : entityRows.length === 0 ? (
              <EmptyState
                className="m-3 border-0"
                icon={<Database className="h-6 w-6" aria-hidden />}
                title={keyword ? "没有匹配的词条" : `还没有${currentEntity.label}`}
                description={
                  keyword
                    ? "换个关键词，或清空搜索。"
                    : scopeEditable
                      ? `点右上角「新增${currentEntity.singular}」开始维护；保存后属于未发布修改。`
                      : "当前范围只读。"
                }
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className={tableClass}>
                    <thead>
                      <tr>
                        <th className={thClass}>code</th>
                        <th className={thClass}>名称</th>
                        {currentEntity.tableFields.map((field) => (
                          <th key={field} className={thClass}>
                            {currentEntity.fields.find((item) => item.key === field)?.label ??
                              currentEntity.extraLabels?.[field] ??
                              field}
                          </th>
                        ))}
                        <th className={thClass}>来源</th>
                        <th className={thClass}>
                          <span className="sr-only">操作</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {entityRows.slice(0, visible).map((row) => (
                        <tr key={`${row.tenant_id}-${rowCode(row)}`} className={trClass}>
                          <td className={tdClass}>
                            <span className="font-mono text-[12.5px] text-slate-500 dark:text-stone-400">
                              {rowCode(row)}
                            </span>
                          </td>
                          <td className={tdClass}>
                            <span className="font-medium text-slate-700 dark:text-stone-200">
                              {rowName(row)}
                            </span>
                          </td>
                          {currentEntity.tableFields.map((field) => (
                            <td key={field} className={tdClass}>
                              <span className="line-clamp-1 max-w-[240px]">
                                {field === "origin"
                                  ? text(row[field]) === "promoted"
                                    ? "复核晋升"
                                    : "种子"
                                  : field === "embedding_state"
                                    ? text(row[field]) === "ready"
                                      ? "已就绪"
                                      : text(row[field])
                                    : field === "status"
                                      ? statusLabel(text(row[field]))
                                      : field === "standard_code"
                                        ? text(row.standard_code ?? row.standard) || "—"
                                        : listText(row[field]) || "—"}
                              </span>
                            </td>
                          ))}
                          <td className={tdClass}>
                            <TenantChip tenantId={Number(row.tenant_id ?? 0)} scope={scope} />
                          </td>
                          <td className={tdClass}>
                            {canEditRow(row) ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label="编辑"
                                  disabled={busy}
                                  onClick={() => openEdit(currentEntity, row)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 disabled:opacity-40 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                                </button>
                                <button
                                  type="button"
                                  aria-label="删除"
                                  disabled={busy}
                                  onClick={() => setEntryDelete({ def: currentEntity, row })}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                </button>
                              </div>
                            ) : (
                              <span
                                className="text-[12px] text-slate-400 dark:text-stone-500"
                                title={scope === 0 ? "平台词条仅平台超管可改" : "平台词条请在「平台」范围下修改"}
                              >
                                只读
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {entityRows.length > visible ? (
                  <div className="flex justify-center border-t border-slate-100/80 p-3 dark:border-white/10">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisible((value) => value + 50)}
                    >
                      再显示 50 条（共 {entityRows.length} 条）
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="relations">
          <Panel>
            <PanelToolbar>
              <div className="flex flex-wrap gap-1">
                {LINK_DEFS.map((def) => (
                  <button
                    key={def.kind}
                    type="button"
                    onClick={() => setLinkKind(def.kind)}
                    className={
                      linkKind === def.kind
                        ? "rounded-lg bg-brand-100 px-2.5 py-1.5 text-[13px] font-medium text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"
                        : "rounded-lg px-2.5 py-1.5 text-[13px] text-slate-500 transition-colors hover:bg-white/70 hover:text-brand-700 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-brand-300"
                    }
                  >
                    {def.label}
                  </button>
                ))}
              </div>
              <div className="relative ml-auto">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden
                />
                <Input
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索两端 code"
                  className="h-9 w-[200px] pl-8"
                />
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setLinkForm({ def: currentLink, left: "", right: "" })}
                disabled={busy || !scopeEditable || !browse}
              >
                <GitBranch className="h-4 w-4" aria-hidden />
                新增关系
              </Button>
            </PanelToolbar>

            {loading ? (
              <LoadingRow />
            ) : linkRows.length === 0 ? (
              <EmptyState
                className="m-3 border-0"
                icon={<GitBranch className="h-6 w-6" aria-hidden />}
                title={keyword ? "没有匹配的关系" : "还没有关系"}
                description={
                  keyword ? "换一个 code 试试。" : "新增后属于未发布修改，发布后才会写入图库。"
                }
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className={tableClass}>
                    <thead>
                      <tr>
                        <th className={thClass}>{currentLink.leftLabel} code</th>
                        <th className={thClass}>{currentLink.rightLabel} code</th>
                        <th className={thClass}>来源</th>
                        <th className={thClass}>
                          <span className="sr-only">操作</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {linkRows.slice(0, visible).map((row) => (
                        <tr
                          key={`${row.tenant_id}-${text(row[currentLink.leftKey])}-${text(row[currentLink.rightKey])}`}
                          className={trClass}
                        >
                          <td className={tdClass}>
                            <span className="font-mono text-[12.5px] text-slate-500 dark:text-stone-400">
                              {text(row[currentLink.leftKey])}
                            </span>
                          </td>
                          <td className={tdClass}>
                            <span className="font-mono text-[12.5px] text-slate-500 dark:text-stone-400">
                              {text(row[currentLink.rightKey])}
                            </span>
                          </td>
                          <td className={tdClass}>
                            <TenantChip tenantId={Number(row.tenant_id ?? 0)} scope={scope} />
                          </td>
                          <td className={tdClass}>
                            {canEditRow(row) ? (
                              <button
                                type="button"
                                aria-label="删除关系"
                                disabled={busy}
                                onClick={() => setLinkDelete({ def: currentLink, row })}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                              </button>
                            ) : (
                              <span className="text-[12px] text-slate-400 dark:text-stone-500">
                                只读
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {linkRows.length > visible ? (
                  <div className="flex justify-center border-t border-slate-100/80 p-3 dark:border-white/10">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisible((value) => value + 50)}
                    >
                      再显示 50 条（共 {linkRows.length} 条）
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="release" className="flex flex-col gap-4">
          <Panel>
            <PanelToolbar>
              <Rocket className="h-4 w-4 text-slate-400 dark:text-stone-500" aria-hidden />
              <span className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                发布到知识图谱
              </span>
              <Chip tone={scope === 0 ? "brand" : "sky"}>{scopeName}</Chip>
            </PanelToolbar>
            <div className="flex flex-col gap-4 px-4 py-4">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <label className="flex items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
                  <Switch checked={forceVectors} onCheckedChange={setForceVectors} />
                  重算全部概念向量
                </label>
                <label className="flex items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
                  <Switch checked={strictVectors} onCheckedChange={setStrictVectors} />
                  向量未就绪则中止（推荐）
                </label>
                <Button
                  type="button"
                  className="ml-auto"
                  onClick={() => void handlePublish()}
                  disabled={publishing || loading || !scopeEditable}
                >
                  {publishing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Rocket className="h-4 w-4" aria-hidden />
                  )}
                  {status?.dirty ? "发布未发布修改" : "重新发布"}
                </Button>
              </div>
              {!scopeEditable ? (
                <p className="text-[12.5px] text-amber-600 dark:text-amber-300">
                  当前范围只读：平台词条由平台超管发布，组织词条由本组织管理员发布。
                </p>
              ) : null}
            </div>
          </Panel>

          {isSuperuser ? (
            <Panel>
              <PanelToolbar>
                <Database className="h-4 w-4 text-slate-400 dark:text-stone-500" aria-hidden />
                <span className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                  平台种子（仅超管）
                </span>
              </PanelToolbar>
              <div className="flex flex-col gap-4 px-4 py-4">
                <p className="text-[13px] leading-relaxed text-slate-500 dark:text-stone-400">
                  写入内置的平台基础词表，适合首次部署或内置词条更新后使用。
                </p>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                  <label className="flex items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
                    <Switch checked={seedForce} onCheckedChange={setSeedForce} />
                    重算概念向量
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleImportSeed()}
                    disabled={busy}
                  >
                    仅导入词表（不发布）
                  </Button>
                  <Button type="button" onClick={() => void handleSeedPublish()} disabled={busy}>
                    导入并发布
                  </Button>
                </div>
              </div>
            </Panel>
          ) : null}

          <Panel>
            <PanelToolbar>
              <span className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                发布历史
              </span>
              <span className="text-[12.5px] text-slate-400 dark:text-stone-500">
                只显示 {scopeName} 自己的发布
              </span>
            </PanelToolbar>
            {releases.length === 0 ? (
              <EmptyState
                className="m-3 border-0"
                icon={<Rocket className="h-6 w-6" aria-hidden />}
                title="还没有发布记录"
                description="发布成功后这里会留下节点/关系数量、向量模型与操作人。"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th className={thClass}>编号</th>
                      <th className={thClass}>状态</th>
                      <th className={thClass}>节点</th>
                      <th className={thClass}>关系</th>
                      <th className={thClass}>向量模型</th>
                      <th className={thClass}>精确比对</th>
                      <th className={thClass}>时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {releases.map((release) => (
                      <tr key={release.release_id} className={trClass}>
                        <td className={tdClass}>#{release.release_id}</td>
                        <td className={tdClass}>
                          <Chip
                            tone={
                              release.status === "projected"
                                ? "green"
                                : release.status === "failed"
                                  ? "rose"
                                  : "amber"
                            }
                          >
                            {release.status === "projected"
                              ? "已发布"
                              : release.status === "failed"
                                ? "失败"
                                : release.status}
                          </Chip>
                        </td>
                        <td className={tdClass}>
                          {Object.values(release.node_counts).reduce((a, b) => a + b, 0)}
                        </td>
                        <td className={tdClass}>
                          {Object.values(release.rel_counts).reduce((a, b) => a + b, 0)}
                        </td>
                        <td className={tdClass}>{release.vector_model || "—"}</td>
                        <td className={tdClass}>
                          {release.has_snapshot ? (
                            <span className="text-emerald-600 dark:text-emerald-400">可用</span>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-300">无快照</span>
                          )}
                        </td>
                        <td className={tdClass}>{formatDate(release.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {releases.some((release) => release.status === "failed") ? (
                  <div className="border-t border-slate-100/80 px-4 py-3 text-[12.5px] text-red-600 dark:border-white/10 dark:text-red-400">
                    {releases
                      .filter((release) => release.status === "failed" && release.error)
                      .slice(0, 1)
                      .map((release) => (
                        <p key={release.release_id}>
                          失败原因 #{release.release_id}：{release.error}
                        </p>
                      ))}
                  </div>
                ) : null}
              </div>
            )}
          </Panel>
        </TabsContent>
      </Tabs>

      <EntryDialog
        state={entryForm}
        onChange={setEntryForm}
        onClose={() => setEntryForm(null)}
        onSubmit={() => void submitEntry()}
        busy={busy}
      />

      <ConfirmDialog
        open={entryDelete !== null}
        onOpenChange={(open) => {
          if (!open) setEntryDelete(null);
        }}
        title={`删除${entryDelete?.def.singular ?? ""}「${entryDelete ? rowName(entryDelete.row) : ""}」`}
        description="只删除 MySQL 词表，图库节点要等下一次发布才会被清理；属于未发布修改。"
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => void submitEntryDelete()}
      />

      <Dialog open={linkForm !== null} onOpenChange={(open) => !busy && !open && setLinkForm(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>新增{linkForm?.def.label ?? "关系"}</DialogTitle>
            <DialogDescription className="whitespace-nowrap text-[12px]">
              两端都必须已存在且在当前可见范围内；保存后属于未发布修改。
            </DialogDescription>
          </DialogHeader>
          {linkForm && browse ? (
            <div className="mt-3 flex flex-col gap-3">
              <div>
                <Label>{linkForm.def.leftLabel}</Label>
                <Select
                  value={linkForm.left}
                  onValueChange={(value) => setLinkForm({ ...linkForm, left: value })}
                >
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder={`选择${linkForm.def.leftLabel}`} />
                  </SelectTrigger>
                  <SelectContent>
                    <LinkOptions rows={linkForm.def.leftCollection(browse)} scope={scope} />
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{linkForm.def.rightLabel}</Label>
                <Select
                  value={linkForm.right}
                  onValueChange={(value) => setLinkForm({ ...linkForm, right: value })}
                >
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder={`选择${linkForm.def.rightLabel}`} />
                  </SelectTrigger>
                  <SelectContent>
                    <LinkOptions rows={linkForm.def.rightCollection(browse)} scope={scope} />
                  </SelectContent>
                </Select>
              </div>
            </div>
          ) : null}
          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLinkForm(null)}
              disabled={busy}
            >
              取消
            </Button>
            <Button type="button" onClick={() => void submitLink()} disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={linkDelete !== null}
        onOpenChange={(open) => {
          if (!open) setLinkDelete(null);
        }}
        title="删除这条关系"
        description={
          linkDelete
            ? `${text(linkDelete.row[linkDelete.def.leftKey])} → ${text(linkDelete.row[linkDelete.def.rightKey])}。只改 MySQL，发布后才会从图库移除。`
            : undefined
        }
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => void submitLinkDelete()}
      />
    </div>
  );
}

function kindToCollection(kind: OntologyLinkKind): string {
  if (kind === "skill-role") return "skill_role_links";
  if (kind === "concept-standard") return "concept_standard_links";
  return "skill_concept_links";
}

function statusLabel(value: string): string {
  if (value === "published") return "已发布";
  if (value === "deprecated") return "已废弃";
  if (value === "draft") return "草稿";
  return value || "—";
}

function TenantChip({ tenantId, scope }: { tenantId: number; scope: number }) {
  if (tenantId === 0) return <Chip tone="gray">平台</Chip>;
  return <Chip tone="sky">{tenantId === scope ? "本组织" : `组织 ${tenantId}`}</Chip>;
}

function LoadingRow() {
  return (
    <p className="flex items-center justify-center gap-2 py-14 text-[13px] text-slate-500 dark:text-stone-400">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      加载中
    </p>
  );
}

function ChangeItems({ items }: { items: OntologyChangeItem[] }) {
  return (
    <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
      {items.map((item) => (
        <Chip key={`${item.table}-${item.tenant_id}-${item.key}`} tone="gray">
          {KIND_LABELS[item.kind] ?? TABLE_LABELS[item.table] ?? item.kind}
          <span className="font-mono">{item.key}</span>
          {item.name ? <span className="text-slate-400">{item.name}</span> : null}
          {item.tenant_id === 0 ? <span className="text-brand-500">平台</span> : null}
        </Chip>
      ))}
    </div>
  );
}

function StatusPanel({
  status,
  scopeName,
  scopeLabel,
}: {
  status: OntologyStatus | null;
  scopeName: string;
  scopeLabel: (id: number) => string;
}) {
  if (!status) {
    return (
      <Panel className="flex items-center gap-2 px-4 py-3 text-[13px] text-slate-400 dark:text-stone-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        正在比对未发布修改…
      </Panel>
    );
  }

  if (!status.dirty) {
    const empty = status.counts.total === 0;
    return (
      <Panel className="flex flex-wrap items-center gap-2 px-4 py-3">
        <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden />
        <span className="text-[13.5px] font-medium text-emerald-700 dark:text-emerald-300">
          {empty && !status.release
            ? `${scopeName} 还没有词条`
            : `${scopeName} 的词表与最近一次发布一致`}
        </span>
        <span className="text-[12.5px] text-slate-400 dark:text-stone-500">
          {empty && !status.release ? "先在「词表」页签新增词条" : "没有未发布修改"}
        </span>
      </Panel>
    );
  }

  const changes = status.changes;
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-amber-200/70 bg-amber-50/80 px-4 py-3 dark:border-amber-500/25 dark:bg-amber-500/10">
        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-300" aria-hidden />
        <span className="text-[13.5px] font-medium text-amber-800 dark:text-amber-200">
          {scopeName} 有未发布修改
        </span>
        {changes ? (
          <span className="text-[12.5px] tabular-nums text-amber-700 dark:text-amber-300">
            新增 {changes.added.total} · 更新 {changes.updated.total} · 删除 {changes.removed.total}
          </span>
        ) : null}
        <span className="ml-auto flex flex-wrap gap-1.5">
          {status.pieces.map((piece) => (
            <Chip key={piece.tenant_id} tone={piece.dirty ? "amber" : "green"}>
              {scopeLabel(piece.tenant_id)}
              {piece.dirty ? "待发布" : "已一致"}
            </Chip>
          ))}
        </span>
      </div>

      {changes ? (
        <div className="grid gap-3 px-4 py-3 text-[13px] sm:grid-cols-3">
          <div>
            <p className="mb-1.5 font-medium text-emerald-700 dark:text-emerald-300">
              新增 {changes.added.total}
            </p>
            {changes.added.total > 0 ? (
              <ChangeItems items={changes.added.items} />
            ) : (
              <p className="text-[12.5px] text-slate-400 dark:text-stone-500">—</p>
            )}
          </div>
          <div>
            <p className="mb-1.5 font-medium text-sky-700 dark:text-sky-300">
              更新 {changes.updated.total}
            </p>
            {changes.updated.total > 0 ? (
              <ChangeItems items={changes.updated.items} />
            ) : (
              <p className="text-[12.5px] text-slate-400 dark:text-stone-500">—</p>
            )}
          </div>
          <div>
            <p className="mb-1.5 font-medium text-rose-700 dark:text-rose-300">
              删除 {changes.removed.total}
            </p>
            {changes.removed.total > 0 ? (
              <ChangeItems items={changes.removed.items} />
            ) : (
              <p className="text-[12.5px] text-slate-400 dark:text-stone-500">—</p>
            )}
          </div>
        </div>
      ) : (
        <p className="px-4 py-3 text-[12.5px] leading-relaxed text-amber-700 dark:text-amber-300">
          最近一次发布没有快照，只能确认词表有变化，无法列出增删改明细。
          发布一次后即可恢复精确比对（{status.diff_available ? "" : "历史记录缺少快照"}）。
        </p>
      )}
    </Panel>
  );
}

function EntryDialog({
  state,
  onChange,
  onClose,
  onSubmit,
  busy,
}: {
  state: {
    def: EntityDef;
    code: string;
    values: Record<string, string>;
    editing: boolean;
  } | null;
  onChange: (
    next: {
      def: EntityDef;
      code: string;
      values: Record<string, string>;
      editing: boolean;
    } | null,
  ) => void;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
}) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !busy && !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {state?.editing ? `编辑${state.def.singular}` : `新增${state?.def.singular ?? "词条"}`}
          </DialogTitle>
          {state?.editing ? (
            <DialogDescription>code 与所属范围不可改；保存后属于未发布修改。</DialogDescription>
          ) : null}
        </DialogHeader>

        {state ? (
          <div className="mt-3 grid gap-3">
            <div>
              <Label htmlFor="ontology-code">code</Label>
              <Input
                id="ontology-code"
                value={state.code}
                disabled={state.editing}
                onChange={(event) => onChange({ ...state, code: event.target.value })}
                placeholder="唯一标识，如 CS2024"
                className="mt-2 h-10 font-mono"
              />
            </div>
            {state.def.fields.map((field) => (
              <div key={field.key}>
                <Label htmlFor={`ontology-${field.key}`}>{field.label}</Label>
                {field.type === "select" ? (
                  <Select
                    value={state.values[field.key] ?? ""}
                    onValueChange={(value) =>
                      onChange({ ...state, values: { ...state.values, [field.key]: value } })
                    }
                  >
                    <SelectTrigger className="mt-2" id={`ontology-${field.key}`}>
                      <SelectValue placeholder={`选择${field.label}`} />
                    </SelectTrigger>
                    <SelectContent>
                      {(field.options ?? []).map((option) => (
                        <SelectItem key={option} value={option}>
                          {field.key === "status" ? statusLabel(option) : option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : field.type === "textarea" ? (
                  <textarea
                    id={`ontology-${field.key}`}
                    value={state.values[field.key] ?? ""}
                    onChange={(event) =>
                      onChange({ ...state, values: { ...state.values, [field.key]: event.target.value } })
                    }
                    rows={3}
                    placeholder={field.placeholder}
                    className="mt-2 w-full rounded-xl border border-brand-200/70 bg-white/70 px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-brand-500 focus:bg-white dark:border-brand-500/30 dark:bg-white/5 dark:text-stone-200 dark:focus:border-brand-400 dark:focus:bg-white/10"
                  />
                ) : (
                  <Input
                    id={`ontology-${field.key}`}
                    value={state.values[field.key] ?? ""}
                    onChange={(event) =>
                      onChange({ ...state, values: { ...state.values, [field.key]: event.target.value } })
                    }
                    placeholder={field.placeholder}
                    className="mt-2 h-10"
                  />
                )}
              </div>
            ))}
          </div>
        ) : null}

        <DialogFooter className="mt-5">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button type="button" onClick={onSubmit} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
