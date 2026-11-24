/**
 * 知识图谱预览的布局与聚合计算。
 *
 * 画布（ReactFlow）在 jsdom 里渲染不出来，所以最该守住的是坐标这一层：
 * 1. 分层必须按关系方向排，否则箭头和「谁在前谁在后」全是错的；
 * 2. 聚合视图的簇要落在该类实体的中心，展开/收起才不会跳位；
 * 3. 折叠后同类关系要合并成一条并保留最高对齐置信度——整库关系数上千，
 *    不合并就还是一团线；
 * 4. 自环和指向不存在实体的边要丢掉，否则 dagre 会画出悬空的线。
 */
import { describe, expect, it } from "vitest";
import type { GraphEdgeData, GraphNodeData } from "@/lib/api";
import { buildGraphView } from "@/components/knowledge/graph-layout";

const NODES: GraphNodeData[] = [
  { uid: "ProgramMajor:p1", label: "ProgramMajor", name: "软件技术", properties: {} },
  { uid: "CourseInstance:c1", label: "CourseInstance", name: "Python 程序设计", properties: {} },
  { uid: "CourseInstance:c2", label: "CourseInstance", name: "数据库原理", properties: {} },
  { uid: "KnowledgePoint:k1", label: "KnowledgePoint", name: "函数与模块", properties: {} },
  { uid: "KnowledgePoint:k2", label: "KnowledgePoint", name: "面向对象", properties: {} },
  { uid: "IndustrySkillConcept:s1", label: "IndustrySkillConcept", name: "接口设计", properties: {} },
];

const EDGES: GraphEdgeData[] = [
  { source: "ProgramMajor:p1", target: "CourseInstance:c1", type: "HAS_COURSE", properties: {} },
  { source: "ProgramMajor:p1", target: "CourseInstance:c2", type: "HAS_COURSE", properties: {} },
  { source: "CourseInstance:c1", target: "KnowledgePoint:k1", type: "CONTAINS", properties: {} },
  { source: "CourseInstance:c2", target: "KnowledgePoint:k2", type: "CONTAINS", properties: {} },
  { source: "KnowledgePoint:k1", target: "IndustrySkillConcept:s1", type: "RESOLVED_TO", properties: { similarity: 0.86 } },
  { source: "KnowledgePoint:k2", target: "IndustrySkillConcept:s1", type: "RESOLVED_TO", properties: { similarity: 0.93 } },
];

const ORDER = [
  "ProgramMajor",
  "CourseInstance",
  "KnowledgePoint",
  "IndustrySkillConcept",
];
const cn = (label: string) => label;

describe("知识图谱布局", () => {
  it("分层：沿关系方向逐层向右，同一类的实体落在同一层", () => {
    const view = buildGraphView({
      mode: "layered",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
    });
    const rankOf = (uid: string) => view.items.find((it) => it.id === uid)?.rank ?? -1;
    const xOf = (uid: string) => view.items.find((it) => it.id === uid)?.x ?? 0;

    expect(rankOf("ProgramMajor:p1")).toBeLessThan(rankOf("CourseInstance:c1"));
    expect(rankOf("CourseInstance:c1")).toBeLessThan(rankOf("KnowledgePoint:k1"));
    expect(rankOf("KnowledgePoint:k1")).toBeLessThan(rankOf("IndustrySkillConcept:s1"));
    expect(xOf("ProgramMajor:p1")).toBeLessThan(xOf("CourseInstance:c1"));
    expect(rankOf("KnowledgePoint:k1")).toBe(rankOf("KnowledgePoint:k2"));
    // 层带一层的：专业 / 课程 / 知识点 / 概念
    expect(view.bands).toHaveLength(4);
  });

  it("分层沿关系方向，不受类别顺序参数影响（dagre 退化成平铺时这条会红）", () => {
    // categoryOrder 只服务「按类别平铺」；分层顺序必须由关系方向决定。
    // 故意给一个反序：一旦退化成平铺，专业就会被推到最右边。
    const view = buildGraphView({
      mode: "layered",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: [...ORDER].reverse(),
      categoryLabel: cn,
    });
    const xOf = (uid: string) => view.items.find((it) => it.id === uid)?.x ?? 0;
    expect(xOf("ProgramMajor:p1")).toBeLessThan(xOf("KnowledgePoint:k1"));
    expect(xOf("KnowledgePoint:k1")).toBeLessThan(xOf("IndustrySkillConcept:s1"));
    // 兜底：真实 dagre 坐标在千级以内；重复列序的退化路径会冲到上万
    expect(Math.max(...view.items.map((it) => it.x))).toBeLessThan(2000);
  });

  it("聚合：未展开的类别折成簇，簇心取该类实体的中心", () => {
    const view = buildGraphView({
      mode: "cluster",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
    });
    const kp = view.items.find((it) => it.id === "cluster:KnowledgePoint");
    expect(kp?.kind).toBe("cluster");
    expect(kp && "count" in kp ? kp.count : 0).toBe(2);

    // 同类关系合并成一条，置信度取最高
    const merged = view.edges.filter((e) => e.source === "cluster:KnowledgePoint");
    expect(merged).toHaveLength(1);
    expect(merged[0].count).toBe(2);
    expect(merged[0].similarity).toBe(0.93);

    // 簇的横坐标落在该类两个实体的中点附近（分层坐标的质心）
    const layered = buildGraphView({
      mode: "layered",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
    });
    const a = layered.items.find((it) => it.id === "KnowledgePoint:k1")!.x;
    const b = layered.items.find((it) => it.id === "KnowledgePoint:k2")!.x;
    expect(Math.abs((kp?.x ?? 0) - (a + b) / 2)).toBeLessThan(1);
  });

  it("聚合：展开某一类后该类出实体，其余仍是簇", () => {
    const view = buildGraphView({
      mode: "cluster",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
      expanded: new Set(["KnowledgePoint"]),
    });
    expect(view.items.some((it) => it.id === "KnowledgePoint:k1")).toBe(true);
    expect(view.items.some((it) => it.id === "cluster:KnowledgePoint")).toBe(false);
    expect(view.items.some((it) => it.id === "cluster:IndustrySkillConcept")).toBe(true);
    // 展开后两条对齐关系各有自己的实体端点，不再合并
    expect(
      view.edges.filter((e) => e.target === "cluster:IndustrySkillConcept").map((e) => e.count)
    ).toEqual([1, 1]);
  });

  it("平铺：同类别同列，列序按类别顺序", () => {
    const view = buildGraphView({
      mode: "column",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
    });
    const k1 = view.items.find((it) => it.id === "KnowledgePoint:k1")!;
    const k2 = view.items.find((it) => it.id === "KnowledgePoint:k2")!;
    expect(k1.x).toBe(k2.x);
    expect(k1.y).not.toBe(k2.y);
    const course = view.items.find((it) => it.id === "CourseInstance:c1")!;
    expect(course.x).toBeLessThan(k1.x);
    expect(k1.height).toBeLessThanOrEqual(56);
    // 每个类别一条列头泳道，用户不用靠颜色猜这列是什么
    expect(view.bands).toHaveLength(4);
    expect(view.bands.map((b) => b.text)).toContain("KnowledgePoint · 2");
  });

  it("脏数据：自环与指向未知实体的边被丢弃，不产生悬空线", () => {
    const view = buildGraphView({
      mode: "layered",
      nodes: NODES,
      edges: [
        ...EDGES,
        { source: "KnowledgePoint:k1", target: "KnowledgePoint:k1", type: "CONTAINS", properties: {} },
        { source: "KnowledgePoint:k1", target: "KnowledgePoint:ghost", type: "CONTAINS", properties: {} },
      ],
      categoryOrder: ORDER,
      categoryLabel: cn,
    });
    expect(view.edges.some((e) => e.source === e.target)).toBe(false);
    expect(view.edges.some((e) => e.target === "KnowledgePoint:ghost")).toBe(false);
    expect(view.edges).toHaveLength(EDGES.length);
  });

  it("关联视图：未聚焦时全图按扇区排开，位置互不重合", () => {
    const view = buildGraphView({
      mode: "focus",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
    });
    expect(view.items).toHaveLength(NODES.length);
    expect(view.edges).toHaveLength(EDGES.length);
    const seen = new Set(view.items.map((it) => `${Math.round(it.x)},${Math.round(it.y)}`));
    expect(seen.size).toBe(NODES.length);
  });

  it("关联视图：点中实体只留它和一跳邻居，中心带聚焦标记", () => {
    const view = buildGraphView({
      mode: "focus",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
      focusId: "CourseInstance:c1",
    });
    const ids = view.items.map((it) => it.id).sort();
    // 课程 c1 的邻居：专业、知识点 k1，加上它自己
    expect(ids).toEqual(
      ["CourseInstance:c1", "KnowledgePoint:k1", "ProgramMajor:p1"].sort()
    );
    const center = view.items.find((it) => it.id === "CourseInstance:c1");
    expect(center?.kind === "entity" && center.focused).toBe(true);
    expect(center?.x).toBe(0);
    expect(center?.y).toBe(0);
    // 连线只保留两个端点都可见的
    expect(view.edges.every((e) => ids.includes(e.source) && ids.includes(e.target))).toBe(true);
  });

  it("筛选：关掉类别或关系后，节点和连线一起消失", () => {
    const hiddenCats = buildGraphView({
      mode: "focus",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
      hiddenCategories: new Set(["KnowledgePoint"]),
    });
    expect(hiddenCats.items.some((it) => it.id.startsWith("KnowledgePoint:"))).toBe(false);
    expect(
      hiddenCats.edges.some((e) => e.source.startsWith("KnowledgePoint:") || e.target.startsWith("KnowledgePoint:"))
    ).toBe(false);

    const hiddenRels = buildGraphView({
      mode: "layered",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
      hiddenRelations: new Set(["RESOLVED_TO"]),
    });
    expect(hiddenRels.edges.some((e) => e.type === "RESOLVED_TO")).toBe(false);
    expect(hiddenRels.items).toHaveLength(NODES.length);
  });

  it("关联视图：邻居均匀铺满四周，而不是挤在同一个方向", () => {
    const view = buildGraphView({
      mode: "focus",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
      focusId: "IndustrySkillConcept:s1",
    });
    const neighbors = view.items.filter((it) => it.id !== "IndustrySkillConcept:s1");
    expect(neighbors).toHaveLength(2);
    const angles = neighbors.map((n) => Math.atan2(n.y, n.x)).sort((a, b) => a - b);
    // 两个邻居应相隔 180°，而不是都落在同一侧
    expect(Math.abs(Math.abs(angles[1] - angles[0]) - Math.PI)).toBeLessThan(0.01);
    // 两个邻居到中心的距离一致
    const radii = neighbors.map((n) => Math.hypot(n.x, n.y));
    expect(Math.abs(radii[0] - radii[1])).toBeLessThan(0.01);
  });

  it("关联视图：树边沿半径向外，链状结构零交叉", () => {
    const chain = ["n1", "n2", "n3", "n4", "n5", "n6"].map((id) => ({
      uid: `KnowledgePoint:${id}`,
      label: "KnowledgePoint",
      name: id,
      properties: {},
    }));
    const chainEdges = [0, 1, 2, 3, 4].map((i) => ({
      source: chain[i].uid,
      target: chain[i + 1].uid,
      type: "CONTAINS",
      properties: {},
    }));
    const view = buildGraphView({
      mode: "focus",
      nodes: chain,
      edges: chainEdges,
      categoryOrder: ORDER,
      categoryLabel: cn,
    });
    const pos = new Map(view.items.map((it) => [it.id, { x: it.x, y: it.y }]));
    const segs = chainEdges.map((e) => ({
      a: pos.get(e.source)!,
      b: pos.get(e.target)!,
    }));
    const side = (
      p: { x: number; y: number },
      q: { x: number; y: number },
      r: { x: number; y: number }
    ) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    let crossings = 0;
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const d1 = side(segs[i].a, segs[i].b, segs[j].a);
        const d2 = side(segs[i].a, segs[i].b, segs[j].b);
        const d3 = side(segs[j].a, segs[j].b, segs[i].a);
        const d4 = side(segs[j].a, segs[j].b, segs[i].b);
        if (d1 * d2 < 0 && d3 * d4 < 0) crossings += 1;
      }
    }
    expect(crossings).toBe(0);
  });

  it("关联视图：focusId 指向不存在的实体时退回全图", () => {
    const view = buildGraphView({
      mode: "focus",
      nodes: NODES,
      edges: EDGES,
      categoryOrder: ORDER,
      categoryLabel: cn,
      focusId: "KnowledgePoint:ghost",
    });
    expect(view.items).toHaveLength(NODES.length);
    expect(view.items.every((it) => it.kind === "entity" && !it.focused)).toBe(true);
  });
});
