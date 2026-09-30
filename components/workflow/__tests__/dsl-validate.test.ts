/**
 * validateGraph 的结构校验必须和后端 parse_graph 对齐。
 *
 * 前端这层校验的唯一意义是「点保存之前就把话说清楚」，所以它和后端规则
 * 之间不能有缺口：凡是后端会拒绝的图，这里必须给出同一条可读错误。
 * 本文件专门盯住分支连线（sourceHandle）这一组规则 ——
 * 后端 dsl.py:275-293 会拒绝「非分支节点带分支端点」「分支节点的端点
 * 不在可用集合里（含未选择端点）」，前端原先一条都不查。
 */
import { describe, expect, it } from "vitest";
import { validateGraph } from "@/components/workflow/dsl";
import type { GraphDSL, WfEdge, WfNode } from "@/types/workflow";

function node(id: string, type: WfNode["type"], data: Record<string, unknown> = {}): WfNode {
  return { id, type, title: id, position: { x: 0, y: 0 }, data };
}

function edge(id: string, source: string, target: string, sourceHandle: string | null = null): WfEdge {
  return { id, source, target, sourceHandle };
}

function graph(nodes: WfNode[], edges: WfEdge[]): GraphDSL {
  return { version: "1.0", nodes, edges, features: {} };
}

/** 一条最常见的合法骨架：start -> ... -> end */
function skeleton(middle: WfNode[], edges: WfEdge[]): GraphDSL {
  return graph(
    [node("start_1", "start"), ...middle, node("end_1", "end")],
    [edge("e0", "start_1", middle.length ? middle[0].id : "end_1"), ...edges],
  );
}

describe("validateGraph：分支连线（对齐后端 parse_graph）", () => {
  it("普通节点上带 sourceHandle 的连线被拒绝", () => {
    const g = skeleton([node("llm_1", "llm")], [
      edge("e1", "llm_1", "end_1", "case-1"),
    ]);
    expect(validateGraph(g).some((m) => m.includes("只有条件分支/分类节点可以使用分支连线"))).toBe(true);
  });

  it("普通节点上 sourceHandle 为 null 的连线照旧通过", () => {
    const g = skeleton([node("llm_1", "llm")], [edge("e1", "llm_1", "end_1", null)]);
    expect(validateGraph(g)).toEqual([]);
  });

  it("if_else 的 else 分支可用", () => {
    const g = skeleton([node("if_1", "if_else", { cases: [{ id: "1" }] })], [
      edge("e1", "if_1", "end_1", "else"),
    ]);
    expect(validateGraph(g)).toEqual([]);
  });

  it("if_else 的 case-<id> 分支可用", () => {
    const g = skeleton([node("if_1", "if_else", { cases: [{ id: "1" }, { id: "2" }] })], [
      edge("e1", "if_1", "end_1", "case-2"),
    ]);
    expect(validateGraph(g)).toEqual([]);
  });

  it("if_else 引用了不存在的 case 报错，并列出可用分支", () => {
    const g = skeleton([node("if_1", "if_else", { cases: [{ id: "1" }] })], [
      edge("e1", "if_1", "end_1", "case-9"),
    ]);
    const errors = validateGraph(g);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("条件分支节点 if_1 的连线分支 case-9 不存在");
    expect(errors[0]).toContain("case-1");
    expect(errors[0]).toContain("else");
  });

  it("if_else 的出边没选分支（sourceHandle 为空）也要报错 —— 后端同样拒绝", () => {
    const g = skeleton([node("if_1", "if_else", { cases: [{ id: "1" }] })], [
      edge("e1", "if_1", "end_1", null),
    ]);
    expect(validateGraph(g).some((m) => m.includes("（未选择）"))).toBe(true);
  });

  it("question_classifier 用 classes 而不是 cases 算可用分支", () => {
    const ok = skeleton([node("qc_1", "question_classifier", { classes: [{ id: "a" }] })], [
      edge("e1", "qc_1", "end_1", "case-a"),
    ]);
    expect(validateGraph(ok)).toEqual([]);

    // cases 里写的 id 不该被当成分类节点的可用分支
    const bad = skeleton([node("qc_1", "question_classifier", { cases: [{ id: "a" }] })], [
      edge("e1", "qc_1", "end_1", "case-a"),
    ]);
    expect(validateGraph(bad).some((m) => m.includes("分类节点 qc_1 的连线分支 case-a 不存在"))).toBe(true);
  });

  it("分支列表里没有 id 的项不产出可用分支", () => {
    const g = skeleton([node("if_1", "if_else", { cases: [{}, { id: "" }] })], [
      edge("e1", "if_1", "end_1", "case-1"),
    ]);
    expect(validateGraph(g).some((m) => m.includes("case-1 不存在"))).toBe(true);
  });
});

describe("validateGraph：连线方向（同样对齐后端）", () => {
  it("连线指向开始节点被拒绝", () => {
    const g = graph([node("start_1", "start"), node("code_1", "code")], [
      edge("e1", "code_1", "start_1"),
    ]);
    expect(validateGraph(g).some((m) => m.includes("不能作为连线的目标"))).toBe(true);
  });

  it("结束节点作为连线源被拒绝", () => {
    const g = skeleton([], [edge("e1", "end_1", "start_1")]);
    expect(validateGraph(g).some((m) => m.includes("不能作为连线的源"))).toBe(true);
  });

  it("引用不存在节点时只报一条，不再级联出分支错误", () => {
    const g = skeleton([], [edge("e1", "ghost", "end_1", "case-1")]);
    const errors = validateGraph(g);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("连线引用了不存在的节点");
  });
});
