"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertCircle, Loader2, Network } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ApiError,
  getImportTaskGraph,
  getKbGraph,
  type GraphEdgeData,
  type GraphNodeData,
  type KbGraphResponse,
  type TaskGraphResponse,
} from "@/lib/api";
import {
  buildGraphView,
  type GraphViewMode,
} from "@/components/knowledge/graph-layout";
import { KgG6Canvas } from "@/components/knowledge/kg-g6-canvas";
import type { ImportTask } from "@/types/knowledge";
import { cn } from "@/lib/utils";

/**
 * 知识图谱预览：只读画布，展示抽取出的实体与关系。
 *
 * 四种画法（`graph-layout.ts` 出坐标，这里只管样式），默认「关联」：
 * - focus 关联：彩色圆节点按类别排成扇区；点某个实体只留它和一跳邻居，
 *   围成一圈、中心带虚线光晕。看「这个实体和谁有关」用它；
 * - cluster 聚合：分层的坐标 + 一层类别折叠，点簇展开该类，整库大图用它；
 * - layered 分层：按关系方向分层，箭头表方向；
 * - column 按类别平铺：历史实现，保留成可选视图。
 *
 * 顶部两行胶囊是筛选（实体类别 / 关系类型），四种画法共用同一套过滤。
 *
 * 刻意不做力导向仿真：预览要的是「结构稳定、每次都长一个样」，
 * 力导会让同一份数据每次打开都不一样，反而更难核对抽取质量。
 */

/** 实体类别的中文名（图例、层带、簇都靠它，接口只回英文标签） */
const LABEL_NAMES: Record<string, string> = {
  ProgramMajor: "专业",
  CourseInstance: "课程",
  KnowledgePoint: "知识点",
  PracticumProject: "实训项目",
  ToolTechnology: "工具技术",
  IndustrySkillConcept: "行业技能概念",
  IndustryStandard: "行业标准",
  RequiredSkill: "岗位技能",
  JobRole: "岗位",
  Student: "学生",
  CompetencyBaseline: "能力基线",
};

/** 筛选条上的颜色圆点：取类别的实色，和画布上的节点同源 */
const CATEGORY_DOT: Record<string, string> = {
  ProgramMajor: "border-[#1f6fb2] bg-[#1f6fb2]",
  CourseInstance: "border-[#0e9488] bg-[#0e9488]",
  KnowledgePoint: "border-[#7c5cd6] bg-[#7c5cd6]",
  PracticumProject: "border-[#e08a1e] bg-[#e08a1e]",
  ToolTechnology: "border-[#d64570] bg-[#d64570]",
  IndustrySkillConcept: "border-[#3fa34d] bg-[#3fa34d]",
  IndustryStandard: "border-[#8d6e63] bg-[#8d6e63]",
  RequiredSkill: "border-[#4f46e5] bg-[#4f46e5]",
  JobRole: "border-[#0284c7] bg-[#0284c7]",
  Student: "border-[#65a30d] bg-[#65a30d]",
  CompetencyBaseline: "border-[#a21caf] bg-[#a21caf]",
};

/** 兜底：后端加了新标签时不能画成没样式 */
const FALLBACK_TONE = "border-brand-300 bg-brand-50 dark:border-brand-400/40 dark:bg-brand-400/20";

const LABEL_ORDER = [
  "ProgramMajor",
  "CourseInstance",
  "KnowledgePoint",
  "PracticumProject",
  "ToolTechnology",
  "IndustrySkillConcept",
  "IndustryStandard",
  "RequiredSkill",
  "JobRole",
  "Student",
  "CompetencyBaseline",
];

/**
 * 静态本体（标准 / 岗位 / 技能 / 概念）的标签。
 *
 * 任务级图谱接口除了本任务抽取出的实体，还会带上这些实体关系指向的本体节点
 * （对齐桥梁的另一端），否则 RESOLVED_TO 会因为端点缺失被前端丢掉。
 * 统计口径要把它们和「抽出来的实体」分开 —— 否则弹窗里的实体数会比
 * 任务详情卡片上的 `kg.node_count` 多，看着像 bug。
 */
const ONTOLOGY_LABELS = new Set([
  "IndustryStandard",
  "JobRole",
  "RequiredSkill",
  "IndustrySkillConcept",
]);

/** 关系类型的中文名，画在连线中点 */
const RELATION_LABELS: Record<string, string> = {
  HAS_COURSE: "开设课程",
  CONTAINS: "包含",
  PREREQUISITE_OF: "先修",
  PRACTICED_BY: "配套实训",
  USES: "使用工具",
  RESOLVED_TO: "对标概念",
  ALIGNS_WITH: "对标标准",
  MANDATES: "规定技能",
  QUALIFIES: "胜任岗位",
  HAS_ENROLLMENT: "在读专业",
  CURRENT_COMPETENCY: "当前基线",
};

/**
 * 关系编码：**每种关系一个颜色**，线型（对标虚线 / 先修点线）作为辅助区分。
 *
 * 之前「包含」和「开设课程」同属结构线、颜色一样，筛选条上根本分不出来；
 * 现在 11 种关系各自取色，筛选条的线段样本与画布连线同源。
 */
type RelationKind = "struct" | "assoc" | "align" | "back";
const RELATION_KINDS: Record<RelationKind, { dash?: string; cn: string }> = {
  struct: { cn: "结构：开设 / 包含" },
  assoc: { cn: "配套：实训 / 工具" },
  align: { dash: "6 4", cn: "对标：概念 / 标准" },
  back: { dash: "2 3", cn: "先修：课程之间" },
};
const RELATION_COLORS: Record<string, string> = {
  HAS_COURSE: "#2563eb",
  CONTAINS: "#7c3aed",
  PRACTICED_BY: "#ea580c",
  USES: "#0891b2",
  PREREQUISITE_OF: "#ca8a04",
  RESOLVED_TO: "#059669",
  ALIGNS_WITH: "#db2777",
  MANDATES: "#9333ea",
  QUALIFIES: "#0d9488",
  HAS_ENROLLMENT: "#65a30d",
  CURRENT_COMPETENCY: "#b45309",
};
function relationColor(type: string): string {
  return RELATION_COLORS[type] ?? "#64748b";
}
const RELATION_OF: Record<string, RelationKind> = {
  HAS_COURSE: "struct",
  CONTAINS: "struct",
  PRACTICED_BY: "assoc",
  USES: "assoc",
  RESOLVED_TO: "align",
  ALIGNS_WITH: "align",
  MANDATES: "align",
  QUALIFIES: "align",
  PREREQUISITE_OF: "back",
  HAS_ENROLLMENT: "struct",
  CURRENT_COMPETENCY: "back",
};
function relationKind(type: string): RelationKind {
  return RELATION_OF[type] ?? "assoc";
}

const MODE_LABELS: Record<GraphViewMode, string> = {
  focus: "关联",
  cluster: "聚合",
  layered: "分层",
  column: "按类别平铺",
};

/** 缩放到这个级别才铺开关系标签：标签是次要信息，缩小时它只会糊成一片 */
const LABEL_ZOOM = 0.75;

/** 只读画布：加载态 / 错误态 / 空态 / 图，两个图谱弹窗共用一套渲染 */
function GraphCanvas({
  graph,
  loading,
  error,
  emptyHint,
  modes,
}: {
  graph: { nodes: GraphNodeData[]; edges: GraphEdgeData[] } | null;
  loading: boolean;
  error: string | null;
  emptyHint: ReactNode;
  /** 可选画法，第一个是默认 */
  modes: GraphViewMode[];
}) {
  const [mode, setMode] = useState<GraphViewMode>(modes[0]);
  /** 聚合视图里已展开的类别；收起即从集合里去掉 */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** 被关掉的类别 / 关系：顶部筛选条，默认全开 */
  const [hiddenCats, setHiddenCats] = useState<ReadonlySet<string>>(new Set());
  const [hiddenRels, setHiddenRels] = useState<ReadonlySet<string>>(new Set());

  const view = useMemo(
    () =>
      graph
        ? buildGraphView({
            mode,
            nodes: graph.nodes,
            edges: graph.edges,
            categoryOrder: LABEL_ORDER,
            categoryLabel: (label) => LABEL_NAMES[label] ?? label,
            expanded,
            // 先修是「课程 → 课程」，参与定层会把同类摊到好几层
            rankedBy: (e) => relationKind(e.type) !== "back",
            // 关联视图：点中的实体只留它和一跳邻居
            focusId: mode === "focus" ? selected : null,
            hiddenCategories: hiddenCats,
            hiddenRelations: hiddenRels,
          })
        : null,
    [graph, mode, expanded, selected, hiddenCats, hiddenRels]
  );

  /** 邻接表：悬停/选中时只点亮相连的点和线 */
  const adjacency = useMemo(() => {
    const map = new Map<string, { refs: Set<string>; edges: Set<string> }>();
    if (!view) return map;
    view.items.forEach((it) => map.set(it.id, { refs: new Set([it.id]), edges: new Set() }));
    view.edges.forEach((e) => {
      map.get(e.source)?.refs.add(e.target);
      map.get(e.target)?.refs.add(e.source);
      map.get(e.source)?.edges.add(e.id);
      map.get(e.target)?.edges.add(e.id);
    });
    return map;
  }, [view]);

  /**
   * 悬停时做邻接淡出。
   *
   * 关联视图里 `selected` 是「当前聚焦的实体」，它决定的是布局而不是高亮，
   * 所以那种画法只认悬停；其它画法保留「点一下钉住」的行为。
   */
  const dimFocusId = mode === "focus" ? hovered : (hovered ?? selected);

  const counts = useMemo(() => {
    const cats = new Map<string, number>();
    const rels = new Map<string, number>();
    graph?.nodes.forEach((n) => cats.set(n.label, (cats.get(n.label) ?? 0) + 1));
    graph?.edges.forEach((e) => rels.set(e.type, (rels.get(e.type) ?? 0) + 1));
    return { cats, rels };
  }, [graph]);

  function toggleCat(label: string) {
    setHiddenCats((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }
  function toggleRel(type: string) {
    setHiddenRels((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }
  function resetFilters() {
    setHiddenCats(new Set());
    setHiddenRels(new Set());
  }

  const focusNode = mode === "focus" && selected ? graph?.nodes.find((n) => n.uid === selected) : undefined;
  const visibleCount = view?.items.filter((it) => it.kind === "entity").length ?? 0;
  /** 换画法或换聚焦对象时重新取景；筛选、展开不打断当前视口 */
  const fitKey =
    mode === "focus"
      ? `focus-${selected ?? "all"}-${visibleCount}`
      : `${graph?.nodes.length ?? 0}-${graph?.edges.length ?? 0}-${mode}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {graph && graph.nodes.length > 0 && (
        <div className="shrink-0 border-b border-slate-100 px-4 py-2 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] text-slate-400 dark:text-stone-500">实体</span>
            {LABEL_ORDER.filter((label) => counts.cats.has(label)).map((label) => (
              <FilterChip
                key={label}
                active={!hiddenCats.has(label)}
                onClick={() => toggleCat(label)}
                dot={CATEGORY_DOT[label] ?? FALLBACK_TONE}
              >
                {LABEL_NAMES[label] ?? label} {counts.cats.get(label)}
              </FilterChip>
            ))}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] text-slate-400 dark:text-stone-500">关系</span>
            {[...counts.rels.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([type, count]) => (
                <FilterChip
                  key={type}
                  active={!hiddenRels.has(type)}
                  onClick={() => toggleRel(type)}
                  line={{
                    stroke: relationColor(type),
                    dash: RELATION_KINDS[relationKind(type)].dash,
                  }}
                >
                  {RELATION_LABELS[type] ?? type} {count}
                </FilterChip>
              ))}
          </div>
        </div>
      )}

      <div className="relative min-h-0 flex-1 bg-white/60 dark:bg-white/5">
        {loading && (
          <p className="absolute inset-0 z-10 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            正在加载知识图谱…
          </p>
        )}
        {error && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 px-6 text-center">
            <AlertCircle className="h-6 w-6 text-rose-400" aria-hidden />
            <p className="text-sm text-slate-600 dark:text-stone-300">{error}</p>
          </div>
        )}
        {!loading && !error && graph && graph.nodes.length === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 text-center">
            <Network className="h-6 w-6 text-slate-300 dark:text-stone-600" aria-hidden />
            {emptyHint}
          </div>
        )}
        {!loading && !error && graph && graph.nodes.length > 0 && view && view.items.length === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm text-slate-500 dark:text-stone-400">当前筛选下没有实体</p>
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs text-brand-600 hover:underline dark:text-brand-300"
            >
              重置筛选
            </button>
          </div>
        )}
        {!loading && !error && graph && graph.nodes.length > 0 && view && view.items.length > 0 && (
          <>
            <KgG6Canvas
              view={view}
              fitKey={fitKey}
              zoom={zoom}
              showEdgeLabels={zoom >= LABEL_ZOOM}
              hovered={hovered}
              selected={selected}
              dimFocusId={dimFocusId}
              adjacency={adjacency}
              categoryLabel={(label) => LABEL_NAMES[label] ?? label}
              relationLabel={(type) => RELATION_LABELS[type] ?? type}
              relationColor={relationColor}
              relationDash={(type) => RELATION_KINDS[relationKind(type)].dash}
              onHoverChange={setHovered}
              onNodeClick={(id) => {
                if (id.startsWith("cluster:")) {
                  const label = id.slice("cluster:".length);
                  setExpanded((prev) => {
                    const next = new Set(prev);
                    if (next.has(label)) next.delete(label);
                    else next.add(label);
                    return next;
                  });
                  return;
                }
                // 关联视图：点实体 = 只留它和一跳邻居；再点一次或点空白回到全图
                setSelected((prev) => (prev === id ? null : id));
              }}
              onCanvasClick={() => setSelected(null)}
              onZoomChange={setZoom}
            />

            <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-lg border border-brand-100/80 bg-white/85 p-1 backdrop-blur dark:border-white/10 dark:bg-stone-900/80">
              {modes.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setMode(item)}
                  aria-pressed={item === mode}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] transition-colors",
                    item === mode
                      ? "bg-brand-600 text-white dark:bg-brand-500"
                      : "text-slate-500 hover:bg-brand-50 dark:text-stone-400 dark:hover:bg-white/10"
                  )}
                >
                  {MODE_LABELS[item]}
                </button>
              ))}
            </div>

            {focusNode && (
              <div className="absolute left-3 top-3 z-20 flex items-center gap-2 rounded-lg border border-brand-100/80 bg-white/90 px-2.5 py-1 text-[11px] text-slate-600 backdrop-blur dark:border-white/10 dark:bg-stone-900/85 dark:text-stone-300">
                <span className="max-w-[220px] truncate">聚焦：{focusNode.name}</span>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-brand-600 hover:underline dark:text-brand-300"
                >
                  返回全图
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** 顶部筛选胶囊：彩色圆点 / 线型样本 + 名称 + 数量，点一下开关 */
function FilterChip({
  active,
  onClick,
  dot,
  line,
  children,
}: {
  active: boolean;
  onClick: () => void;
  dot?: string;
  line?: { stroke: string; dash?: string };
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[11px] leading-none transition-opacity",
        active
          ? "text-slate-600 hover:opacity-70 dark:text-stone-300"
          : "text-slate-400 line-through decoration-slate-300 opacity-70 dark:text-stone-500"
      )}
    >
      {dot ? <span className={cn("h-2 w-2 rounded-full border", dot)} aria-hidden /> : null}
      {line ? (
        <svg width="16" height="6" aria-hidden>
          <line
            x1="0"
            y1="3"
            x2="13"
            y2="3"
            stroke={line.stroke}
            strokeWidth="1.6"
            strokeDasharray={line.dash}
          />
        </svg>
      ) : null}
      {children}
    </button>
  );
}

export function TaskGraphPreviewDialog({
  kbId,
  task,
  onOpenChange,
}: {
  kbId: number;
  task: ImportTask | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [graph, setGraph] = useState<TaskGraphResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = task !== null;

  useEffect(() => {
    if (!task) {
      setGraph(null);
      setError(null);
      return;
    }
    let alive = true;
    setGraph(null);
    setError(null);
    setLoading(true);
    getImportTaskGraph(kbId, task.task_id)
      .then((res) => {
        if (alive) setGraph(res);
      })
      .catch((err) => {
        if (alive) setError(err instanceof ApiError ? err.message : "加载知识图谱失败");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, task]);

  /** 抽取出的实体数（不含接口补进来的静态本体节点，口径与任务详情卡片一致） */
  const ownNodeCount = useMemo(
    () => (graph ? graph.nodes.filter((n) => !ONTOLOGY_LABELS.has(n.label)).length : 0),
    [graph]
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[85vh] max-h-[860px] max-w-6xl flex-col overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-slate-100 dark:border-white/10 px-6 pb-3 pt-5">
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            知识图谱
          </DialogTitle>
          <DialogDescription asChild>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className="max-w-[280px] truncate text-sm font-medium text-slate-700 dark:text-stone-200"
                title={task?.filename ?? undefined}
              >
                {task?.filename ?? ""}
              </span>
              {graph && (
                <span className="text-xs text-slate-400 dark:text-stone-500">
                  {ownNodeCount} 个实体 · {graph.edges.length} 条关系
                  {/* 接口为了不让对标关系缺端点，会额外带上本体节点 —— 单独说明，
                      不然这里的实体数会比任务详情卡片上的 kg.node_count 多 */}
                  {graph.nodes.length > ownNodeCount
                    ? `（另含 ${graph.nodes.length - ownNodeCount} 个对标概念）`
                    : ""}
                  {graph.kg?.model ? ` · 抽取模型 ${graph.kg.model}` : ""}
                </span>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <GraphCanvas
          graph={graph}
          loading={loading}
          error={error}
          modes={["focus", "layered", "column"]}
          emptyHint={
            <>
              <p className="text-sm text-slate-500 dark:text-stone-400">
                没有抽取到图谱数据
              </p>
              <p className="text-xs text-slate-400 dark:text-stone-500">
                该任务未开启知识图谱构建，或抽取结果为空
              </p>
            </>
          }
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * 整库图谱预览：默认给关联视图，并保留聚合视图。
 *
 * 整库的噪声主要来自「一次看太多」：关联视图先按类别排开、点某个实体
 * 只留它的一跳邻居；需要总量感时切「聚合」，按类别折叠成簇（圆大小 =
 * 实体数，线粗细 = 关系数），点簇展开该类且坐标不跳位。
 */
export function KbGraphPreviewDialog({
  kbId,
  kbName,
  open,
  onOpenChange,
}: {
  kbId: number;
  kbName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [graph, setGraph] = useState<KbGraphResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setGraph(null);
      setError(null);
      return;
    }
    let alive = true;
    setGraph(null);
    setError(null);
    setLoading(true);
    getKbGraph(kbId)
      .then((res) => {
        if (alive) setGraph(res);
      })
      .catch((err) => {
        if (alive) setError(err instanceof ApiError ? err.message : "加载整库图谱失败");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[85vh] max-h-[860px] max-w-6xl flex-col overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-slate-100 dark:border-white/10 px-6 pb-3 pt-5">
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden />
            整库知识图谱
          </DialogTitle>
          <DialogDescription asChild>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className="max-w-[280px] truncate text-sm font-medium text-slate-700 dark:text-stone-200"
                title={kbName}
              >
                {kbName ?? `知识库 ${kbId}`}
              </span>
              {graph && (
                <span className="text-xs text-slate-400 dark:text-stone-500">
                  {graph.nodes.length} 个实体 · {graph.edges.length} 条关系
                  {/* 接口按关系数截断，命中上限时说明一句，免得用户以为图谱就这么多 */}
                  {graph.edges.length >= 500 ? "（已达返回上限，仅展示前 500 条关系）" : ""}
                </span>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        <GraphCanvas
          graph={graph}
          loading={loading}
          error={error}
          modes={["focus", "cluster", "layered", "column"]}
          emptyHint={
            <>
              <p className="text-sm text-slate-500 dark:text-stone-400">
                这个知识库还没有图谱数据
              </p>
              <p className="text-xs text-slate-400 dark:text-stone-500">
                导入资料时勾选「知识图谱」，或等构建完成后刷新
              </p>
            </>
          }
        />
      </DialogContent>
    </Dialog>
  );
}
