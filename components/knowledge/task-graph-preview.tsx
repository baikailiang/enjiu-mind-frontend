"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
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
import type { ImportTask } from "@/types/knowledge";

/**
 * 任务知识图谱预览：只读画布，展示该文档抽取出的实体与关系。
 * 布局是确定性的「按实体类别分列」，不引入力导向等布局依赖——预览场景
 * 要的是看得清结构，不是物理仿真。
 */

/** 新 Schema 各类实体的配色（边框 / 底色 / 文字），与图例一致 */
const LABEL_STYLES: Record<string, string> = {
  ProgramMajor: "border-slate-300 dark:border-slate-500/50 bg-slate-50 dark:bg-slate-500/15 text-slate-700 dark:text-slate-200",
  CourseInstance: "border-blue-300 dark:border-blue-500/50 bg-blue-50 dark:bg-blue-500/15 text-blue-800 dark:text-blue-200",
  KnowledgePoint: "border-violet-300 dark:border-violet-500/50 bg-violet-50 dark:bg-violet-500/15 text-violet-800 dark:text-violet-200",
  PracticumProject: "border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200",
  ToolTechnology: "border-cyan-300 dark:border-cyan-500/50 bg-cyan-50 dark:bg-cyan-500/15 text-cyan-800 dark:text-cyan-200",
  IndustrySkillConcept: "border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  IndustryStandard: "border-rose-300 dark:border-rose-500/50 bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-200",
  RequiredSkill: "border-orange-300 dark:border-orange-500/50 bg-orange-50 dark:bg-orange-500/15 text-orange-800 dark:text-orange-200",
  JobRole: "border-pink-300 dark:border-pink-500/50 bg-pink-50 dark:bg-pink-500/15 text-pink-800 dark:text-pink-200",
  Student: "border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/15 text-teal-800 dark:text-teal-200",
  CompetencyBaseline: "border-lime-300 dark:border-lime-500/50 bg-lime-50 dark:bg-lime-500/15 text-lime-800 dark:text-lime-200",
};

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
 * 分列布局的几何参数。
 *
 * 一列最多排 {@link MAX_ROWS_PER_COLUMN} 个，超了就折到右侧的子列 —— 这是必须的：
 * 一份课程大纲动辄抽出几十个知识点，全堆在一列里会把整图拉成又高又窄的细条
 * （实测 56 个知识点 → 单列高约 4700px），`fitView` 缩到 minZoom 仍然看不清，
 * 用户打开只看到一条竖线。折成子列后宽高比回到正常区间，`fitView` 的缩放
 * 从「被 minZoom 截断」变成「真的装得下」。
 *
 * 列宽 / 行高同时收紧了一点：节点越多，同样的画布下缩放越小，
 * 尺寸小一些能换来更多可读字号。
 */
const MAX_ROWS_PER_COLUMN = 14;
const COLUMN_WIDTH = 180;
const ROW_HEIGHT = 54;
const NODE_WIDTH = 168;

/** 分列布局：一列一个实体类别，列内按出现顺序排；列太长则折成子列 */
function layoutNodes(graph: { nodes: GraphNodeData[] }): Node[] {
  const columns = new Map<string, GraphNodeData[]>();
  for (const node of graph.nodes) {
    const list = columns.get(node.label) ?? [];
    list.push(node);
    columns.set(node.label, list);
  }
  const orderedLabels = [
    ...LABEL_ORDER.filter((label) => columns.has(label)),
    ...[...columns.keys()].filter((label) => !LABEL_ORDER.includes(label)),
  ];

  const nodes: Node[] = [];
  // 已经用掉的列数：每个类别占用 ceil(节点数 / 每列上限) 个子列，依次向右排
  let usedColumns = 0;
  orderedLabels.forEach((label) => {
    const list = columns.get(label) ?? [];
    const subColumns = Math.max(1, Math.ceil(list.length / MAX_ROWS_PER_COLUMN));
    list.forEach((node, index) => {
      const subColumn = Math.floor(index / MAX_ROWS_PER_COLUMN);
      const row = index % MAX_ROWS_PER_COLUMN;
      nodes.push({
        id: node.uid,
        position: {
          x: (usedColumns + subColumn) * COLUMN_WIDTH,
          y: row * ROW_HEIGHT,
        },
        data: {
          label: (
            <div className="px-1 py-0.5 text-left" style={{ maxWidth: NODE_WIDTH - 20 }}>
              <p className="truncate text-xs font-medium" title={node.name}>
                {node.name}
              </p>
              <p className="text-[10px] opacity-70">{label}</p>
            </div>
          ),
        },
        style: {
          width: NODE_WIDTH,
          borderRadius: 10,
          border: "1.5px solid",
          padding: "6px 8px",
          fontSize: 12,
        },
        className: LABEL_STYLES[label] ?? LABEL_STYLES.KnowledgePoint,
      });
    });
    usedColumns += subColumns;
  });
  return nodes;
}

/** 图例：各类实体的配色说明（任务级 / 整库级两个弹窗共用） */
function GraphLegend() {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 px-6 py-2">
      {LABEL_ORDER.map((label) => (
        <span
          key={label}
          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${LABEL_STYLES[label]}`}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

/** 只读画布：加载态 / 错误态 / 空态 / 图，两个图谱弹窗共用一套渲染 */
function GraphCanvas({
  graph,
  loading,
  error,
  emptyHint,
}: {
  graph: { nodes: GraphNodeData[]; edges: GraphEdgeData[] } | null;
  loading: boolean;
  error: string | null;
  emptyHint: ReactNode;
}) {
  const nodes = useMemo(() => (graph ? layoutNodes(graph) : []), [graph]);
  const edges = useMemo<Edge[]>(
    () =>
      (graph?.edges ?? []).map((edge, index) => ({
        id: `${edge.source}-${edge.type}-${edge.target}-${index}`,
        source: edge.source,
        target: edge.target,
        label: RELATION_LABELS[edge.type] ?? edge.type,
        type: "smoothstep",
        style: { strokeWidth: 1.5 },
        labelStyle: { fontSize: 10 },
        labelBgPadding: [4, 1],
      })),
    [graph]
  );

  return (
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
      {!loading && !error && graph && graph.nodes.length > 0 && (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          minZoom={0.15}
          nodesDraggable
          nodesConnectable={false}
          elementsSelectable
        >
          <Background gap={20} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
      )}
    </div>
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

        <GraphLegend />
        <GraphCanvas
          graph={graph}
          loading={loading}
          error={error}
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
 * 整库图谱预览：把一个知识库下所有任务抽取出的实体与关系画在一张图上。
 *
 * 与任务级弹窗共用同一套渲染，区别只在数据源（`GET /knowledge/{kb}/graph`）
 * 与标题 —— 任务级看的是「这一份资料抽出了什么」，这里看的是「整个库的知识结构」。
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

        <GraphLegend />
        <GraphCanvas
          graph={graph}
          loading={loading}
          error={error}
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
