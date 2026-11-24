/**
 * 知识图谱预览的布局与聚合计算。
 *
 * 这个模块只管坐标，不管样式和文案：产出「视图项 + 视图边 + 层带」，渲染由
 * `task-graph-preview.tsx` 负责。布局是纯函数，所以能在 jsdom 里直接验证——
 * ReactFlow 画布本身在测试环境渲染不出来，最需要守住的恰恰是这套坐标逻辑。
 *
 * 四种画法：
 * - focus：关联视图（默认）。全图按类别排成扇区；点某个实体后只留它和一跳
 *   邻居，围成一圈、中心带光晕——「看关系」用它，信息密度最低；
 * - cluster：分层的坐标 + 一层类别折叠，整库的大图用它；
 * - layered：dagre 按关系方向分层；
 * - column：按类别分列平铺（历史实现）。
 */
import { Graph, layout as dagreLayout } from "@dagrejs/dagre";
import type { GraphEdgeData, GraphNodeData } from "@/lib/api";

export type GraphViewMode = "focus" | "cluster" | "layered" | "column";

/** 视图里的一个可画对象：真实实体，或同类别折叠出来的簇 */
export type GraphViewItem =
  | {
      id: string;
      kind: "entity";
      /** Neo4j 标签，即实体类别 */
      label: string;
      name: string;
      rank: number;
      /** 圆心（也是 dagre 给的坐标） */
      x: number;
      y: number;
      /** 节点盒尺寸：关联/分层/聚合是直径，平铺是矩形宽高 */
      width: number;
      height: number;
      degree: number;
      /** 关联视图里被点选的那个实体：画虚线光晕 */
      focused?: boolean;
    }
  | {
      id: string;
      kind: "cluster";
      label: string;
      count: number;
      rank: number;
      x: number;
      y: number;
      width: number;
      height: number;
    };

export interface GraphViewEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  /** 折叠进来的同类关系条数；实体之间的边恒为 1 */
  count: number;
  /** RESOLVED_TO 上的对齐置信度，聚合时取最高 */
  similarity: number | null;
}

/** 层带：把同一层的类别名标在背景上，让「谁在哪一层」不用猜 */
export interface GraphBand {
  id: string;
  rank: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

export interface GraphView {
  mode: GraphViewMode;
  items: GraphViewItem[];
  edges: GraphViewEdge[];
  bands: GraphBand[];
}

/** 「按类别平铺」的格子尺寸：名字写在格子内，所以行高和间距都要留够 */
const COLUMN_CELL = { width: 168, height: 44, gapX: 30, gapY: 30, maxRows: 8 };
/** 分层：横向层距与层内间距。够宽才不会把关系线压成一团 */
const LAYER_SEP = 190;
const NODE_SEP = 44;

interface DagNodeLabel {
  width: number;
  height: number;
  x?: number;
  y?: number;
  rank?: number;
  [key: string]: unknown;
}

function countDegrees(
  nodes: GraphNodeData[],
  edges: GraphEdgeData[]
): Map<string, number> {
  const degree = new Map<string, number>();
  nodes.forEach((n) => degree.set(n.uid, 0));
  edges.forEach((e) => {
    if (e.source === e.target) return;
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  });
  return degree;
}

/** 连接数越多、圆越大：枢纽节点要在一眼之内跳出来（只用于关联视图） */
function entityDiameter(degree: number): number {
  return Math.round(Math.min(64, 34 + Math.sqrt(degree) * 7));
}

/**
 * 分层 / 平铺用胶囊节点：名字写在框里，框宽随名字长度走。
 *
 * 以前这两种画法用「圆 + 圆下方挂名字」，55 个节点时下方的字互相压住，
 * 看起来像挤在一起；改成定宽胶囊后行距可算，名字也不会跑到邻居身上。
 */
function pillSize(name: string): { width: number; height: number } {
  const width = Math.min(168, Math.max(84, name.length * 14 + 28));
  return { width, height: 38 };
}

/** 簇的圆按实体数放大，但封顶——整库某个类别上千个实体时不能把画布撑爆 */
function clusterDiameter(count: number): number {
  return Math.round(Math.min(112, 46 + Math.sqrt(count) * 14));
}

/** dagre 失败或图太碎时的退路：按类别顺序平铺，仍然确定、仍然可读 */
function columnPositions(
  nodes: GraphNodeData[],
  categoryOrder: string[]
): Map<string, { x: number; y: number; rank: number }> {
  const groups = new Map<string, GraphNodeData[]>();
  nodes.forEach((n) => {
    const list = groups.get(n.label) ?? [];
    list.push(n);
    groups.set(n.label, list);
  });
  const ordered = [
    ...categoryOrder.filter((label) => groups.has(label)),
    ...[...groups.keys()].filter((label) => !categoryOrder.includes(label)),
  ];
  const out = new Map<string, { x: number; y: number; rank: number }>();
  let column = 0;
  const cellW = COLUMN_CELL.width + COLUMN_CELL.gapX;
  const cellH = COLUMN_CELL.height + COLUMN_CELL.gapY;
  ordered.forEach((label, rank) => {
    const list = groups.get(label) ?? [];
    const columns = Math.max(1, Math.ceil(list.length / COLUMN_CELL.maxRows));
    list.forEach((n, index) => {
      out.set(n.uid, {
        x: (column + Math.floor(index / COLUMN_CELL.maxRows)) * cellW + COLUMN_CELL.width / 2,
        y: (index % COLUMN_CELL.maxRows) * cellH + COLUMN_CELL.height / 2,
        rank,
      });
    });
    column += columns;
  });
  return out;
}

/** 分层：最长路定层 + 层内重心排序（dagre 的 network-simplex 排序器） */
function layeredPositions(
  nodes: GraphNodeData[],
  edges: GraphEdgeData[],
  size: Map<string, { width: number; height: number }>,
  categoryOrder: string[],
  rankedBy?: (edge: GraphEdgeData) => boolean
): Map<string, { x: number; y: number; rank: number }> {
  // 多重图：同一对实体之间可能同时有「包含」和「先修」等多条关系，
  // 关掉 multigraph 时 graphlib 会直接对命名边抛错
  const g = new Graph<Record<string, unknown>, DagNodeLabel, Record<string, unknown>>({
    multigraph: true,
  });
  // dagre v3 的 layout() 会把 rankdir/nodesep 写回 g.graph()，而 graphlib 在
  // setGraph 之前让 graph() 返回 undefined —— 不先 setGraph 就会抛
  // 「Cannot set properties of undefined」，整张图静默退化成平铺
  g.setGraph({
    rankdir: "LR",
    nodesep: NODE_SEP,
    ranksep: LAYER_SEP,
    ranker: "network-simplex",
  });
  nodes.forEach((n) => {
    const s = size.get(n.uid) ?? { width: 40, height: 40 };
    g.setNode(n.uid, { width: s.width, height: s.height });
  });
  edges.forEach((e, index) => {
    if (e.source === e.target) return;
    if (!g.hasNode(e.source) || !g.hasNode(e.target)) return;
    // 不参与分层的关系只影响连线渲染，不影响定层
    if (rankedBy && !rankedBy(e)) return;
    // 同一对实体可能有多条不同类别的关系，必须给每条边唯一 name，否则被合并
    g.setEdge({ v: e.source, w: e.target, name: `e${index}` }, {});
  });
  try {
    dagreLayout(g);
  } catch {
    // 极端图（自环、孤立点组合）偶尔仍会抛；退化成按类别平铺，不能让弹窗空白
    return columnPositions(nodes, uniqueLabels(nodes, categoryOrder));
  }
  const out = new Map<string, { x: number; y: number; rank: number }>();
  g.nodes().forEach((id) => {
    const label = g.node(id);
    out.set(id, {
      x: Number(label?.x ?? 0),
      y: Number(label?.y ?? 0),
      rank: Number(label?.rank ?? 0),
    });
  });
  return out;
}

/** 类别顺序去重：退路里也要一列一个类别，重复顺序会把坐标推到上万 */
function uniqueLabels(nodes: GraphNodeData[], categoryOrder: string[]): string[] {
  const present = new Set(nodes.map((n) => n.label));
  return [...categoryOrder.filter((label) => present.has(label)), ...[...present].filter((l) => !categoryOrder.includes(l))];
}

/**
 * 径向树布局：根在中心，其余按 BFS 层级和子树角宽排开。
 *
 * 为什么不是「所有节点排一个环」：40 个节点、60 多条边排成一圈时，大量边横穿
 * 圆周（实测 550+ 次交叉），视觉上就是一团乱线。径向树让树边全部沿半径向外，
 * 天然不交叉；只有少量「跨分支」的关系会穿过，数量级降一个量级。
 *
 * 角度分配：每个子节点分到父节点扇区的一部分，宽度与它的子树规模成正比，
 * 保证子孙多的分支占更宽的角，叶子和叶子之间不会挤在一起。
 * 半径按层计算，并随该层节点数放大，避免环上相邻两个挨上。
 */
function radialTreePositions(
  nodes: GraphNodeData[],
  edges: GraphEdgeData[],
  degree: Map<string, number>,
  categoryOrder: string[],
  rootId: string | null,
  minRadius: number
): Map<string, { x: number; y: number; rank: number }> {
  const out = new Map<string, { x: number; y: number; rank: number }>();
  if (!nodes.length) return out;
  const byId = new Map(nodes.map((n) => [n.uid, n]));
  const rankOf = new Map<string, number>();
  nodes.forEach((n) => {
    const index = categoryOrder.indexOf(n.label);
    rankOf.set(n.uid, index >= 0 ? index : categoryOrder.length);
  });

  if (nodes.length === 1) {
    out.set(nodes[0].uid, { x: 0, y: 0, rank: rankOf.get(nodes[0].uid) ?? 0 });
    return out;
  }

  const adj = new Map<string, string[]>();
  nodes.forEach((n) => adj.set(n.uid, []));
  edges.forEach((e) => {
    if (!byId.has(e.source) || !byId.has(e.target) || e.source === e.target) return;
    adj.get(e.source)!.push(e.target);
    adj.get(e.target)!.push(e.source);
  });

  // 根：优先用传入的聚焦实体，否则选度数最高（同分按类别顺序、再按名字，保证稳定）
  const root =
    (rootId ? byId.get(rootId) : undefined) ??
    [...nodes].sort(
      (a, b) =>
        (degree.get(b.uid) ?? 0) - (degree.get(a.uid) ?? 0) ||
        (rankOf.get(a.uid) ?? 0) - (rankOf.get(b.uid) ?? 0) ||
        a.name.localeCompare(b.name, "zh")
    )[0];

  const level = new Map<string, number>([[root.uid, 0]]);
  const children = new Map<string, string[]>();
  nodes.forEach((n) => children.set(n.uid, []));
  const visited = new Set<string>([root.uid]);

  const queue = [root.uid];
  while (queue.length) {
    const uid = queue.shift()!;
    const next = [...(adj.get(uid) ?? [])].sort(
      (a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0)
    );
    next.forEach((child) => {
      if (visited.has(child)) return;
      visited.add(child);
      level.set(child, (level.get(uid) ?? 0) + 1);
      children.get(uid)!.push(child);
      queue.push(child);
    });
  }

  // 不连通的节点挂到最外层，避免整块消失
  let maxLevel = 0;
  level.forEach((value) => {
    maxLevel = Math.max(maxLevel, value);
  });
  const orphans = nodes.filter((n) => !visited.has(n.uid));
  orphans.forEach((n) => level.set(n.uid, maxLevel + 1));

  const size = new Map<string, number>();
  const computeSize = (uid: string): number => {
    const kids = children.get(uid) ?? [];
    const total = kids.length
      ? kids.reduce((sum, kid) => sum + computeSize(kid), 0)
      : 1;
    size.set(uid, total);
    return total;
  };
  computeSize(root.uid);
  orphans.forEach((n) => size.set(n.uid, 1));

  // 每层半径：层距随节点数放大，保证环上相邻两个有间距
  const levelCount = new Map<number, number>();
  nodes.forEach((n) => {
    const l = level.get(n.uid) ?? 0;
    levelCount.set(l, (levelCount.get(l) ?? 0) + 1);
  });
  const averageSize =
    nodes.reduce((sum, n) => sum + entityDiameter(degree.get(n.uid) ?? 0), 0) / nodes.length;
  const radii: number[] = [];
  let previous = 0;
  for (let l = 0; l <= maxLevel + 1; l++) {
    if (l === 0) {
      radii[0] = 0;
      continue;
    }
    const need = ((levelCount.get(l) ?? 1) * (averageSize + 24)) / (Math.PI * 2);
    previous = Math.max(previous + Math.max(minRadius, 150), need);
    radii[l] = previous;
  }

  out.set(root.uid, { x: 0, y: 0, rank: rankOf.get(root.uid) ?? 0 });
  const place = (uid: string, startAngle: number, endAngle: number) => {
    const kids = children.get(uid) ?? [];
    if (!kids.length) return;
    const totalSize = kids.reduce((sum, kid) => sum + (size.get(kid) ?? 1), 0);
    let cursor = startAngle;
    kids.forEach((kid) => {
      const share = ((size.get(kid) ?? 1) / totalSize) * (endAngle - startAngle);
      const angle = cursor + share / 2;
      const radius = radii[level.get(kid) ?? 1] ?? previous;
      out.set(kid, {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        rank: rankOf.get(kid) ?? 0,
      });
      place(kid, cursor, cursor + share);
      cursor += share;
    });
  };
  place(root.uid, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2);

  // 孤立点沿最外环均分剩余角度
  orphans.forEach((n, index) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * (index + 0.5)) / Math.max(1, orphans.length);
    const radius = radii[level.get(n.uid) ?? 1] ?? previous;
    out.set(n.uid, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, rank: rankOf.get(n.uid) ?? 0 });
  });

  return out;
}

function viewEdgesOf(edges: GraphEdgeData[]): GraphViewEdge[] {
  return edges.map((e, index) => ({
    id: `${e.source}->${e.target}#${e.type}#${index}`,
    source: e.source,
    target: e.target,
    type: e.type,
    count: 1,
    similarity: typeof e.properties.similarity === "number" ? e.properties.similarity : null,
  }));
}

interface AssocInput {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  categoryOrder: string[];
  focusId?: string | null;
}

/**
 * 关联视图。
 *
 * 没有聚焦：全图按类别排成一个大扇区环，读的是「这个库有多少类、各类多少」；
 * 有聚焦：只留该实体和它的一跳邻居，围成一圈——这是截屏里那种「点开一个
 * 实体看它和谁有关」的形态，也顺便把大图的噪声降到最低。
 */
function assocView(input: AssocInput): GraphView {
  const { nodes, edges, categoryOrder } = input;
  const byId = new Map(nodes.map((n) => [n.uid, n]));
  const focus = input.focusId && byId.has(input.focusId) ? input.focusId : null;

  if (!focus) {
    const degree = countDegrees(nodes, edges);
    const positions = radialTreePositions(nodes, edges, degree, categoryOrder, null, 200);
    const items: GraphViewItem[] = nodes.map((n) => {
      const pos = positions.get(n.uid) ?? { x: 0, y: 0, rank: 0 };
      const size = entityDiameter(degree.get(n.uid) ?? 0);
      return {
        id: n.uid,
        kind: "entity",
        label: n.label,
        name: n.name,
        rank: pos.rank,
        x: pos.x,
        y: pos.y,
        width: size,
        height: size,
        degree: degree.get(n.uid) ?? 0,
      };
    });
    return { mode: "focus", items, edges: viewEdgesOf(edges), bands: [] };
  }

  const neighborIds = new Set<string>();
  edges.forEach((e) => {
    if (e.source === focus) neighborIds.add(e.target);
    else if (e.target === focus) neighborIds.add(e.source);
  });
  neighborIds.delete(focus);
  const visible = [focus, ...neighborIds].filter((id) => byId.has(id));
  const visibleSet = new Set(visible);
  const visibleEdges = edges.filter(
    (e) => visibleSet.has(e.source) && visibleSet.has(e.target) && e.source !== e.target
  );
  const degree = countDegrees(nodes, edges);

  const neighbors = visible.filter((id) => id !== focus).map((id) => byId.get(id)!);
  // 聚焦时根就是被点的实体，其余邻居按子树角宽铺满 360°
  const positions = radialTreePositions(visible.map((id) => byId.get(id)!), visibleEdges, degree, categoryOrder, focus, 190);

  const items: GraphViewItem[] = [focus].map((id) => {
    const n = byId.get(id)!;
    const size = entityDiameter(degree.get(id) ?? 0);
    const pos = positions.get(id) ?? { x: 0, y: 0, rank: 0 };
    return {
      id,
      kind: "entity" as const,
      label: n.label,
      name: n.name,
      rank: pos.rank,
      x: pos.x,
      y: pos.y,
      width: size,
      height: size,
      degree: degree.get(id) ?? 0,
      focused: true,
    };
  });
  neighbors.forEach((n) => {
    const pos = positions.get(n.uid) ?? { x: 0, y: 0, rank: 0 };
    const size = entityDiameter(degree.get(n.uid) ?? 0);
    items.push({
      id: n.uid,
      kind: "entity",
      label: n.label,
      name: n.name,
      rank: pos.rank + 1,
      x: pos.x,
      y: pos.y,
      width: size,
      height: size,
      degree: degree.get(n.uid) ?? 0,
    });
  });

  return { mode: "focus", items, edges: viewEdgesOf(visibleEdges), bands: [] };
}

function buildBands(items: GraphViewItem[], cnOf: (label: string) => string): GraphBand[] {
  const byRank = new Map<number, GraphViewItem[]>();
  items.forEach((it) => {
    const list = byRank.get(it.rank) ?? [];
    list.push(it);
    byRank.set(it.rank, list);
  });
  return [...byRank.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rank, list]) => {
      const names: string[] = [];
      list.forEach((it) => {
        const cn = cnOf(it.label);
        if (!names.includes(cn)) names.push(cn);
      });
      const left = Math.min(...list.map((it) => it.x - it.width / 2));
      const right = Math.max(...list.map((it) => it.x + it.width / 2));
      const top = Math.min(...list.map((it) => it.y - it.height / 2));
      const bottom = Math.max(...list.map((it) => it.y + it.height / 2));
      const shown = names.slice(0, 3).join(" / ");
      return {
        id: `band-${rank}`,
        rank,
        x: (left + right) / 2,
        y: (top + bottom) / 2,
        width: right - left + 32,
        height: bottom - top + 44,
        text: names.length > 3 ? `${shown} 等 ${names.length} 类` : shown,
      };
    });
}

/**
 * 平铺视图的列头：每个类别一条竖向泳道，标出类别名和数量。
 *
 * 平铺之前没有任何「这列是什么」的提示，读者只能靠颜色猜；加泳道后
 * 一眼能看出每列属于哪个类别、有多少个实体。
 */
function buildColumnBands(
  nodes: GraphNodeData[],
  positions: Map<string, { x: number; y: number; rank: number }>,
  cnOf: (label: string) => string
): GraphBand[] {
  const groups = new Map<string, GraphNodeData[]>();
  nodes.forEach((n) => {
    const list = groups.get(n.label) ?? [];
    list.push(n);
    groups.set(n.label, list);
  });
  const bands: GraphBand[] = [];
  groups.forEach((list, label) => {
    const ps = list.map((n) => positions.get(n.uid)).filter(Boolean) as { x: number; y: number; rank: number }[];
    if (!ps.length) return;
    const minX = Math.min(...ps.map((p) => p.x)) - COLUMN_CELL.width / 2 - 14;
    const maxX = Math.max(...ps.map((p) => p.x)) + COLUMN_CELL.width / 2 + 14;
    const minY = Math.min(...ps.map((p) => p.y)) - COLUMN_CELL.height / 2 - 44;
    const maxY = Math.max(...ps.map((p) => p.y)) + COLUMN_CELL.height / 2 + 16;
    bands.push({
      id: `band-col-${label}`,
      rank: ps[0].rank,
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      width: maxX - minX,
      height: maxY - minY,
      text: `${cnOf(label)} · ${list.length}`,
    });
  });
  return bands;
}

export interface BuildGraphViewParams {  mode: GraphViewMode;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  /** 类别的展示顺序；「按类别平铺」用它排列，层带文案也按它取前几类 */
  categoryOrder: string[];
  /** 实体类别 → 中文名，层带文案用 */
  categoryLabel: (label: string) => string;
  /** 聚合视图里已展开的类别；未展开的折叠成簇 */
  expanded?: ReadonlySet<string>;
  /**
   * 参与分层的关系。默认全部参与。
   *
   * 「先修」是课程之间的关系：让它参与定层，同为课程的实体会被逐级推远，
   * 结果是一个类别摊到好几层、层带文案变成「课程 / 知识点 / 概念 等 5 类」。
   * 所以调用方一般把同类之间的关系排除，仍然照常渲染，只是不作为定层依据。
   */
  rankedBy?: (edge: GraphEdgeData) => boolean;
  /** 关联视图里被点选的实体；其它画法忽略 */
  focusId?: string | null;
  /** 被关掉的类别 / 关系类型：先过滤再布局，四种画法一致 */
  hiddenCategories?: ReadonlySet<string>;
  hiddenRelations?: ReadonlySet<string>;
}

/**
 * 产出当前画法下的视图项、视图边与层带。
 *
 * 聚合视图折叠的是「还没展开的类别」，簇的坐标取该类实体在分层布局里的中心，
 * 所以展开/收起时其他元素都不会跳位——这是这个视图能用的前提。
 */
export function buildGraphView(params: BuildGraphViewParams): GraphView {
  const { mode, categoryOrder, categoryLabel } = params;
  const hiddenCategories = params.hiddenCategories;
  const hiddenRelations = params.hiddenRelations;

  const nodes = hiddenCategories?.size
    ? params.nodes.filter((n) => !hiddenCategories.has(n.label))
    : params.nodes;
  const known = new Set(nodes.map((n) => n.uid));
  const edges = params.edges.filter(
    (e) =>
      e.source !== e.target &&
      known.has(e.source) &&
      known.has(e.target) &&
      !(hiddenRelations?.size && hiddenRelations.has(e.type))
  );

  if (mode === "focus") {
    return assocView({
      nodes,
      edges,
      categoryOrder,
      focusId: params.focusId,
    });
  }

  const degree = countDegrees(nodes, edges);
  const entityMode = mode === "column";

  const sizes = new Map<string, { width: number; height: number }>();
  nodes.forEach((n) => {
    sizes.set(
      n.uid,
      entityMode
        ? { width: COLUMN_CELL.width, height: COLUMN_CELL.height }
        : pillSize(n.name)
    );
  });

  const positions = entityMode
    ? columnPositions(nodes, categoryOrder)
    : layeredPositions(nodes, edges, sizes, categoryOrder, params.rankedBy);

  if (mode !== "cluster") {
    const items: GraphViewItem[] = nodes.map((n) => {
      const pos = positions.get(n.uid) ?? { x: 0, y: 0, rank: 0 };
      const size = sizes.get(n.uid) ?? { width: 40, height: 40 };
      return {
        id: n.uid,
        kind: "entity",
        label: n.label,
        name: n.name,
        rank: pos.rank,
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        degree: degree.get(n.uid) ?? 0,
      };
    });
    return {
      mode,
      items,
      edges: viewEdgesOf(edges),
      bands: mode === "layered" ? buildBands(items, categoryLabel) : buildColumnBands(nodes, positions, categoryLabel),
    };
  }

  // ── 聚合：先折叠，再把边映射到折叠后的 id ──────────────────────────────
  const expanded = params.expanded ?? new Set<string>();
  const byCategory = new Map<string, GraphNodeData[]>();
  nodes.forEach((n) => {
    const list = byCategory.get(n.label) ?? [];
    list.push(n);
    byCategory.set(n.label, list);
  });

  const items: GraphViewItem[] = [];
  const idOf = new Map<string, string>();
  [...byCategory.entries()].forEach(([label, list]) => {
    if (expanded.has(label)) {
      list.forEach((n) => {
        const pos = positions.get(n.uid) ?? { x: 0, y: 0, rank: 0 };
        const size = sizes.get(n.uid) ?? { width: 40, height: 40 };
        idOf.set(n.uid, n.uid);
        items.push({
          id: n.uid,
          kind: "entity",
          label,
          name: n.name,
          rank: pos.rank,
          x: pos.x,
          y: pos.y,
          width: size.width,
          height: size.height,
          degree: degree.get(n.uid) ?? 0,
        });
      });
      return;
    }
    const clusterId = `cluster:${label}`;
    list.forEach((n) => idOf.set(n.uid, clusterId));
    const ranks = list.map((n) => positions.get(n.uid)?.rank ?? 0);
    items.push({
      id: clusterId,
      kind: "cluster",
      label,
      count: list.length,
      rank: Math.min(...ranks),
      x: list.reduce((sum, n) => sum + (positions.get(n.uid)?.x ?? 0), 0) / list.length,
      y: list.reduce((sum, n) => sum + (positions.get(n.uid)?.y ?? 0), 0) / list.length,
      width: clusterDiameter(list.length),
      height: clusterDiameter(list.length),
    });
  });

  const merged = new Map<string, GraphViewEdge>();
  edges.forEach((e) => {
    const source = idOf.get(e.source);
    const target = idOf.get(e.target);
    if (!source || !target || source === target) return;
    const key = `${source}->${target}#${e.type}`;
    const similarity = typeof e.properties.similarity === "number" ? e.properties.similarity : null;
    const existing = merged.get(key);
    if (existing) {
      existing.count += 1;
      if (similarity != null && (existing.similarity == null || similarity > existing.similarity)) {
        existing.similarity = similarity;
      }
      return;
    }
    merged.set(key, { id: key, source, target, type: e.type, count: 1, similarity });
  });

  return { mode, items, edges: [...merged.values()], bands: buildBands(items, categoryLabel) };
}
