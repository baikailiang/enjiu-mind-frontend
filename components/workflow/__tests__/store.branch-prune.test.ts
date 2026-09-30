/**
 * 分支删除后的孤儿连线清理（回归测试）。
 *
 * 背景：if_else / question_classifier 的出边必须挂在 `case-<分支id>` 或 `else` 上，
 * 后端 `dsl.py` 的 validate_graph 只认这些 handle。用户在配置面板删掉一个分支后，
 * 挂在它上面的边成了孤儿 —— 后端直接拒绝保存，而画布上那个 handle 已不再渲染，
 * 连线既点不中也删不掉，用户会卡在「怎么改都保存不了」，自动保存持续失败。
 *
 * 修复收口在 store.updateNodeData（而不是删除按钮旁边），因为任何改动分支的路径
 * 都会经过它：面板删除、撤销/重做、导入、回滚。这里把这条口径钉死。
 */
import { beforeEach, describe, expect, it } from "vitest";

import { useWorkflowStore, type EditorEdge, type EditorNode } from "@/components/workflow/store";

const store = useWorkflowStore;

function branchNode(id: string, nodeType: "if_else" | "question_classifier", branchIds: string[]): EditorNode {
  const key = nodeType === "if_else" ? "cases" : "classes";
  return {
    id,
    type: "wf",
    position: { x: 0, y: 0 },
    data: {
      nodeType: nodeType as never,
      title: nodeType,
      data: { [key]: branchIds.map((bid) => ({ id: bid, name: bid })) },
    },
    dragHandle: ".wf-node-drag-handle",
  } as EditorNode;
}

function edge(id: string, source: string, target: string, sourceHandle: string | null): EditorEdge {
  return { id, source, target, sourceHandle, type: "wf" } as EditorEdge;
}

beforeEach(() => {
  store.setState({ nodes: [], edges: [], saveState: "saved", past: [], future: [] });
});

describe("分支删除后的孤儿连线清理", () => {
  it("删掉 if_else 的一个分支 → 该分支上的连线同时消失", () => {
    store.setState({
      nodes: [branchNode("b", "if_else", ["a1", "a2"]), branchNode("t", "if_else", [])],
      edges: [
        edge("e1", "b", "t", "case-a1"),
        edge("e2", "b", "t", "case-a2"),
        edge("e3", "b", "t", "else"),
      ],
    });

    // 只留 a1，等价于在面板里删掉 a2
    store.getState().updateNodeData("b", { cases: [{ id: "a1", name: "a1" }] });

    const ids = store.getState().edges.map((e) => e.id).sort();
    expect(ids).toEqual(["e1", "e3"]); // case-a2 的边被清掉，else 与 case-a1 保留
  });

  it("删掉全部分支 → 只剩 else 的连线", () => {
    store.setState({
      nodes: [branchNode("b", "if_else", ["a1"]), branchNode("t", "if_else", [])],
      edges: [edge("e1", "b", "t", "case-a1"), edge("e2", "b", "t", "else")],
    });

    store.getState().updateNodeData("b", { cases: [] });

    expect(store.getState().edges.map((e) => e.id)).toEqual(["e2"]);
  });

  it("question_classifier 用 classes 字段，同样清理", () => {
    store.setState({
      nodes: [branchNode("c", "question_classifier", ["k1", "k2"]), branchNode("t", "if_else", [])],
      edges: [edge("e1", "c", "t", "case-k1"), edge("e2", "c", "t", "case-k2")],
    });

    store.getState().updateNodeData("c", { classes: [{ id: "k2", name: "k2" }] });

    expect(store.getState().edges.map((e) => e.id)).toEqual(["e2"]);
  });

  it("改无关字段（如标题）不动任何连线，且保持数组引用", () => {
    store.setState({
      nodes: [branchNode("b", "if_else", ["a1"]), branchNode("t", "if_else", [])],
      edges: [edge("e1", "b", "t", "case-a1"), edge("e2", "b", "t", "else")],
    });
    const before = store.getState().edges;

    store.getState().updateNodeData("b", { description: "改个说明" });

    expect(store.getState().edges).toBe(before); // 引用相等：没有孤儿就不产生新数组
  });

  it("非分支节点的连线不受影响", () => {
    const llm = {
      id: "l", type: "wf", position: { x: 0, y: 0 },
      data: { nodeType: "llm" as never, title: "大模型", data: {} },
      dragHandle: ".wf-node-drag-handle",
    } as EditorNode;
    store.setState({
      nodes: [llm, branchNode("t", "if_else", [])],
      edges: [edge("e1", "l", "t", null)],
    });

    store.getState().updateNodeData("l", { model: "x" });

    expect(store.getState().edges.map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("全局变量改动会进文档签名（自动保存能感知到）", () => {
  it("setGlobalVariables 会替换 features 引用", () => {
    store.setState({ features: {} });
    const before = store.getState().features;

    store.getState().setGlobalVariables([{ name: "g1", type: "string", required: false }] as never);

    const after = store.getState().features;
    expect(after).not.toBe(before);
    expect(Array.isArray((after as { global_variables?: unknown[] }).global_variables)).toBe(true);
  });

  it("全局变量属于 features，不在 nodes/edges 上 —— 所以签名必须显式包含 features", () => {
    store.setState({ nodes: [], edges: [], features: {} });
    store.getState().setGlobalVariables([{ name: "g2", type: "string", required: false }] as never);

    const s = store.getState();
    expect(s.nodes).toEqual([]);
    expect(s.edges).toEqual([]);
    // 只改 features 时 nodes/edges 毫无变化，这正是旧实现漏掉它的原因
    expect((s.features as { global_variables?: unknown[] }).global_variables).toHaveLength(1);
  });
});
