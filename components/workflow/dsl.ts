/**
 * 前端 DSL 工具层：GraphDSL <-> ReactFlow 节点/边 转换、结构校验、环检测、
 * YAML/JSON 导入导出（js-yaml）。
 */
import { dump as yamlDump, load as yamlLoad } from "js-yaml";
import type { GraphDSL, WfEdge, WfNode, WorkflowNodeType } from "@/types/workflow";

export function emptyGraph(): GraphDSL {
  return { version: "1.0", nodes: [], edges: [], features: {} };
}

/** 后端 DSL 转换已天然对齐（id/type/title/position/data + sourceHandle），这里做防御性规整 */
export function normalizeGraph(raw: unknown): GraphDSL {
  const obj = (raw || {}) as Partial<GraphDSL> & Record<string, unknown>;
  const nodes = Array.isArray(obj.nodes) ? obj.nodes : [];
  const edges = Array.isArray(obj.edges) ? obj.edges : [];
  return {
    version: typeof obj.version === "string" ? obj.version : "1.0",
    nodes: nodes.map((n, i) => ({
      id: String(n?.id ?? `node_${i + 1}`),
      type: (n?.type || "code") as WorkflowNodeType,
      title: String(n?.title || n?.type || "节点"),
      position: {
        x: Number(n?.position?.x ?? 0),
        y: Number(n?.position?.y ?? 0),
      },
      data: (n?.data && typeof n.data === "object" ? n.data : {}) as Record<string, unknown>,
    })),
    edges: edges.map((e, i) => ({
      id: String(e?.id ?? `edge_${i + 1}`),
      source: String(e?.source ?? ""),
      target: String(e?.target ?? ""),
      sourceHandle: e?.sourceHandle ?? null,
    })),
    features: (obj.features && typeof obj.features === "object" ? obj.features : {}) as Record<string, unknown>,
  };
}

export function isValidNodeId(id: string): boolean {
  return /^[A-Za-z0-9_\-]{1,64}$/.test(id);
}

/** 允许带分支端点（sourceHandle）的节点类型 —— 与后端 dsl.py 的放行名单一致 */
const BRANCH_NODE_TYPES: ReadonlySet<WorkflowNodeType> = new Set<WorkflowNodeType>([
  "if_else",
  "question_classifier",
]);

/**
 * 某个节点的分支端点是否可用（对齐后端 dsl.py:283-292）。
 *
 * 后端对 if_else / question_classifier 的每条出边都要求 `sourceHandle` ∈
 * { "else" } ∪ { `case-<id>` }。前端此前完全不校验，于是「分支节点上拖了一根
 * 没选分支的线」「分支 case 改名后旧线还挂着 `case-旧名`」这类图能画出来、
 * 能点保存，直到后端返回一句笼统的 400 才知道有问题 —— 而且错误信息里
 * 只提到边 ID，用户很难把它对应到画布上那根线。
 */
function branchHandlesOf(node: WfNode): string[] {
  const key = node.type === "if_else" ? "cases" : "classes";
  const raw = (node.data as Record<string, unknown> | undefined)?.[key];
  const list = Array.isArray(raw) ? raw : [];
  const handles = new Set<string>(["else"]);
  for (const item of list) {
    const id = (item as { id?: unknown } | null | undefined)?.id;
    if (id) handles.add(`case-${String(id)}`);
  }
  return [...handles].sort();
}

export interface GraphWarning {
  nodeId: string;
  title: string;
  message: string;
}

/**
 * 「变量聚合」节点的供线体检（保存 / 试运行 / 发布时的非阻断提醒）。
 *
 * 背景（真机测试实测）：引擎里「节点执行」的前提是至少一条入边被激活。条件分支
 * 的出口线是否激活取决于运行期判断——如果聚合节点的输入**全部**来自这些出口线，
 * 一旦分支全都没命中（典型：条件分支没连「否则」），所有分支节点被跳过，聚合
 * 节点自己也会被跳过，下游引用到的是空值而运行仍显示成功，问题非常隐蔽。
 *
 * 判定口径（保守、可解释，只报「确定有风险」的图）：
 *   安全一：至少一条入边来自「必然执行」的节点。从开始节点沿无条件连线
 *          （sourceHandle 为空）能走到的节点必然执行——分支节点的每条出边都带
 *          sourceHandle，所以这条传播链不会穿过分支节点，口径不会被「分支后面
 *          的下游」污染。
 *   安全二：存在一个条件分支节点，把它的每一个出口（含「否则」）都连到了
 *          「能流入本聚合节点」的节点上。运行时该分支必然恰好命中一个出口，
 *          无论命中哪个，聚合节点都能拿到至少一条激活的输入线。
 *   两条都不满足才报警告，正常的「分支全覆盖」画法（case→甲→聚合，否则→乙→聚合）
 *   不会误报。
 */
export function aggregatorFeederWarnings(graph: GraphDSL): GraphWarning[] {
  const warnings: GraphWarning[] = [];
  const aggs = graph.nodes.filter((n) => n.type === "variable_aggregator");
  if (!aggs.length) return warnings;

  // 必然执行集：从开始节点沿无条件连线 BFS
  const alwaysRuns = new Set<string>();
  const start = graph.nodes.find((n) => n.type === "start");
  if (start) {
    alwaysRuns.add(start.id);
    const queue = [start.id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of graph.edges) {
        if (e.source === cur && e.sourceHandle == null && !alwaysRuns.has(e.target)) {
          alwaysRuns.add(e.target);
          queue.push(e.target);
        }
      }
    }
  }

  for (const agg of aggs) {
    const inEdges = graph.edges.filter((e) => e.target === agg.id);
    if (!inEdges.length) continue; // 完全没连线的由「未配置聚合变量」提示负责
    if (inEdges.some((e) => alwaysRuns.has(e.source))) continue;

    // 能流入本节点的节点集：从本节点沿无条件连线反向 BFS
    const flowsIn = new Set<string>([agg.id]);
    const queue = [agg.id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of graph.edges) {
        if (e.target === cur && e.sourceHandle == null && !flowsIn.has(e.source)) {
          flowsIn.add(e.source);
          queue.push(e.source);
        }
      }
    }

    // 某个分支节点的所有出口都指向「能流入本节点」→ 必有输入线激活
    let covered = false;
    for (const src of graph.nodes) {
      if (!BRANCH_NODE_TYPES.has(src.type)) continue;
      const handles = branchHandlesOf(src);
      const byHandle = new Map<string, string>();
      for (const e of graph.edges) {
        if (e.source === src.id) byHandle.set(e.sourceHandle ?? "", e.target);
      }
      if (handles.every((h) => {
        const t = byHandle.get(h);
        return t != null && flowsIn.has(t);
      })) {
        covered = true;
        break;
      }
    }
    if (covered) continue;

    const label = agg.title || agg.id;
    warnings.push({
      nodeId: agg.id,
      title: "条件不满足时，「变量聚合」不会有结果",
      message:
        `「${label}」的所有输入都连在条件分支后面。如果用户输入不满足任何条件，所有分支都不会执行，` +
        "这里和最终回复都会是空的，而且不会报错。\n" +
        "改法任选其一：\n" +
        "① 给条件分支加一条「否则」连线，连到本节点；\n" +
        "② 或从「开始」接一个「模板转换」节点，写上一句默认回复，再连到本节点。",
    });
  }
  return warnings;
}

/** 轻量结构校验（提交后端前的前置反馈；权威校验在后端 parse_graph） */
export function validateGraph(graph: GraphDSL): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (!graph.nodes.length) errors.push("画布为空，请先添加节点");
  for (const n of graph.nodes) {
    if (!isValidNodeId(n.id)) errors.push(`节点 ID 非法：${n.id}`);
    if (ids.has(n.id)) errors.push(`节点 ID 重复：${n.id}`);
    ids.add(n.id);
  }
  const starts = graph.nodes.filter((n) => n.type === "start");
  if (starts.length > 1) errors.push("开始节点最多只能有一个");
  if (graph.nodes.length > 0 && starts.length === 0) errors.push("缺少开始节点");

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const e of graph.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) {
      errors.push(`连线引用了不存在的节点：${e.source} → ${e.target}`);
      continue;
    }
    const src = byId.get(e.source)!;
    const dst = byId.get(e.target)!;
    // 以下规则逐条对应后端 dsl.py:275-293：后端会拒绝的图，这里必须先给出
    // 同一条错误，否则用户只看到「保存失败」却不知道该动哪根线。
    if (dst.type === "start") errors.push(`开始节点 ${e.target} 不能作为连线的目标`);
    if (src.type === "end") errors.push(`结束节点 ${e.source} 不能作为连线的源`);
    if (!BRANCH_NODE_TYPES.has(src.type)) {
      if (e.sourceHandle != null) errors.push(`只有条件分支/分类节点可以使用分支连线（边 ${e.id}）`);
      continue;
    }
    const valid = branchHandlesOf(src);
    if (e.sourceHandle == null || !valid.includes(e.sourceHandle)) {
      const label = src.type === "if_else" ? "条件分支节点" : "分类节点";
      errors.push(
        `${label} ${src.id} 的连线分支 ${e.sourceHandle ?? "（未选择）"} 不存在（可用：${valid.join("、")}）`,
      );
    }
  }
  if (detectCycle(graph)) errors.push("存在循环依赖，请检查连线");
  return errors;
}

/** DFS 环检测，返回是否成环 */
export function detectCycle(graph: GraphDSL): boolean {
  const adj = new Map<string, string[]>();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) adj.get(e.source)?.push(e.target);
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map<string, number>(graph.nodes.map((n) => [n.id, WHITE]));
  for (const root of graph.nodes.map((n) => n.id)) {
    if (color.get(root) !== WHITE) continue;
    const stack: { node: string; rest: string[] }[] = [{ node: root, rest: [...(adj.get(root) || [])] }];
    color.set(root, GRAY);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const next = top.rest.shift();
      if (next === undefined) {
        color.set(top.node, BLACK);
        stack.pop();
        continue;
      }
      const c = color.get(next);
      if (c === GRAY) return true;
      if (c === WHITE) {
        color.set(next, GRAY);
        stack.push({ node: next, rest: [...(adj.get(next) || [])] });
      }
    }
  }
  return false;
}

/** 加节点后是否会成环（连线预检） */
export function wouldCreateCycle(graph: GraphDSL, source: string, target: string): boolean {
  // 从 target 出发沿现有边能否到达 source
  const adj = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source)!.push(e.target);
  }
  const seen = new Set<string>();
  const stack = [target];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === source) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const nxt of adj.get(cur) || []) stack.push(nxt);
  }
  return false;
}

// ---------- 序列化 ----------
export interface DslEnvelope {
  kind: string;
  version: string;
  app: { name: string; description: string; icon: string };
  workflow: GraphDSL;
}

export function toYamlEnvelope(graph: GraphDSL, meta: { name: string; description: string; icon: string }): string {
  const envelope: DslEnvelope = { kind: "enjiu-workflow", version: "1.0", app: meta, workflow: graph };
  return yamlDump(envelope, { noRefs: true, lineWidth: -1 });
}

export function toJsonEnvelope(graph: GraphDSL, meta: { name: string; description: string; icon: string }): string {
  const envelope: DslEnvelope = { kind: "enjiu-workflow", version: "1.0", app: meta, workflow: graph };
  return JSON.stringify(envelope, null, 2);
}

/** 解析导入文本（YAML / JSON 自动识别），返回图与元信息 */
export function parseDslText(
  text: string,
): { graph: GraphDSL; name: string; description: string; icon: string } {
  let doc: unknown;
  try {
    doc = yamlLoad(text);
  } catch (err) {
    throw new Error(`DSL 解析失败：${err instanceof Error ? err.message : String(err)}`);
  }
  if (!doc || typeof doc !== "object") throw new Error("DSL 必须是对象");
  const obj = doc as Record<string, unknown>;
  const workflowPart = (obj.workflow && typeof obj.workflow === "object" ? obj.workflow : obj) as Record<string, unknown>;
  if (!Array.isArray(workflowPart.nodes)) throw new Error("DSL 缺少 nodes 图定义");
  const app = (obj.app && typeof obj.app === "object" ? obj.app : {}) as Record<string, unknown>;
  return {
    graph: normalizeGraph(workflowPart),
    name: String(app.name || "导入的工作流"),
    description: String(app.description || ""),
    icon: String(app.icon || "🧩"),
  };
}

export function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** 生成唯一节点 ID：type_N */
export function genNodeId(type: string, existing: Set<string>): string {
  const base = type === "http_request" ? "http" : type === "variable_aggregator" ? "agg" : type;
  let n = 1;
  while (existing.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export function genEdgeId(source: string, target: string, handle: string | null, existing: Set<string>): string {
  let n = 1;
  let id = `edge_${source}_${target}${handle ? `_${handle}` : ""}`;
  const base = id;
  while (existing.has(id)) id = `${base}_${n++}`;
  return id;
}

export function edgeToKey(e: Pick<WfEdge, "source" | "target" | "sourceHandle">): string {
  return `${e.source}::${e.sourceHandle || ""}::${e.target}`;
}

export type { WfNode, WfEdge };
