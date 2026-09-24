/**
 * 工作流编辑器 store 的「图级」行为测试：DSL 产出、连线校验、全局变量。
 *
 * 与 store.test.ts（选中态）分开，这里管的是**数据正确性** —— 一旦这里出问题，
 * 影响的是保存/导出/发布的产物，比界面状态严重得多：
 *   1. `toGraph()` 曾经写死 `features: {}`，只要在编辑器里保存过一次，
 *      DSL 里声明的 features.global_variables 就被清空，变量赋值节点从此永远报
 *      「目标变量未在图的全局变量中声明」——**这是静默数据丢失**；
 *   2. `connect()` 的分支端点规则必须与后端 `validate_graph` 完全一致，
 *      否则画布上能连出来的边，保存/发布时会被后端打回。
 */
import { beforeEach, describe, expect, it } from "vitest";

import { useWorkflowStore, type EditorNode } from "@/components/workflow/store";
import type { Connection } from "@xyflow/react";

const store = useWorkflowStore;

function node(id: string, nodeType: string): EditorNode {
  return {
    id,
    type: "wf",
    position: { x: 0, y: 0 },
    data: { nodeType: nodeType as never, title: id, data: {} },
    dragHandle: ".wf-node-drag-handle",
  } as EditorNode;
}

const conn = (source: string, target: string, sourceHandle: string | null = null): Connection =>
  ({ source, target, sourceHandle, targetHandle: null }) as Connection;

beforeEach(() => {
  store.setState({
    nodes: [],
    edges: [],
    features: {},
    past: [],
    future: [],
    selectedNodeId: null,
    drawerOpen: false,
    saveState: "saved",
  });
});

describe("toGraph —— DSL 产出", () => {
  it("保留 features（回归：曾经写死 {} 导致全局变量被静默清空）", () => {
    store.setState({
      nodes: [node("a", "start")],
      features: { global_variables: [{ name: "counter", type: "number", value: 10 }] },
    });

    const graph = store.getState().toGraph();

    // 修复前这里是 {}，于是「导出 DSL 手改 features 再导入」的全局变量
    // 会在下一次自动保存时被抹掉
    expect(graph.features).toEqual({
      global_variables: [{ name: "counter", type: "number", value: 10 }],
    });
  });

  it("把画布节点/边转成 DSL 形状", () => {
    store.setState({
      nodes: [{ ...node("code_1", "code"), position: { x: 12, y: 34 } }],
      edges: [{ id: "e1", source: "code_1", target: "end_1", sourceHandle: null, type: "wf" }],
    });

    const graph = store.getState().toGraph();

    expect(graph.version).toBe("1.0");
    expect(graph.nodes[0]).toMatchObject({
      id: "code_1",
      type: "code",
      position: { x: 12, y: 34 },
    });
    expect(graph.edges[0]).toMatchObject({ id: "e1", source: "code_1", target: "end_1" });
  });

  it("setGlobalVariables 写进 features 并标脏", () => {
    store.getState().setGlobalVariables([{ name: "n", type: "number", value: 1 }]);

    expect(store.getState().features.global_variables).toEqual([{ name: "n", type: "number", value: 1 }]);
    expect(store.getState().saveState).toBe("dirty");
    expect(store.getState().toGraph().features.global_variables).toHaveLength(1);
  });

  it("setGlobalVariables 不会覆盖 features 里的其他键", () => {
    store.setState({ features: { some_other_flag: true } });

    store.getState().setGlobalVariables([{ name: "n", type: "number" }]);

    expect(store.getState().features.some_other_flag).toBe(true);
  });
});

describe("connect —— 连线校验（必须与后端 validate_graph 同口径）", () => {
  beforeEach(() => {
    store.setState({
      nodes: [node("start_1", "start"), node("llm_1", "llm"), node("end_1", "end"), node("if_1", "if_else")],
    });
  });

  it("普通节点之间的连线成功，并写入历史", () => {
    const result = store.getState().connect(conn("start_1", "llm_1"));

    expect(result).toEqual({ ok: true });
    expect(store.getState().edges).toHaveLength(1);
    expect(store.getState().past).toHaveLength(1);
  });

  it("结束节点不能作为起点", () => {
    const result = store.getState().connect(conn("end_1", "llm_1"));

    expect(result.ok).toBe(false);
    expect(store.getState().edges).toHaveLength(0);
  });

  it("开始节点不能作为终点", () => {
    const result = store.getState().connect(conn("llm_1", "start_1"));

    expect(result.ok).toBe(false);
  });

  it("不能自环", () => {
    expect(store.getState().connect(conn("llm_1", "llm_1")).ok).toBe(false);
  });

  it("分支节点必须从 case-xxx / else 端点拉线", () => {
    const bad = store.getState().connect(conn("if_1", "llm_1", null));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toContain("分支端点");

    const good = store.getState().connect(conn("if_1", "llm_1", "case-1"));
    expect(good.ok).toBe(true);
  });

  it("普通节点不能带分支端点", () => {
    const result = store.getState().connect(conn("llm_1", "end_1", "case-1"));

    expect(result.ok).toBe(false);
  });

  it("重复连线被拒（同一对端点只允许一条）", () => {
    expect(store.getState().connect(conn("start_1", "llm_1")).ok).toBe(true);

    const again = store.getState().connect(conn("start_1", "llm_1"));
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reason).toContain("已经有一条连线");
    expect(store.getState().edges).toHaveLength(1);
  });

  it("会成环的连线被拒", () => {
    store.getState().connect(conn("start_1", "llm_1"));
    store.getState().connect(conn("llm_1", "end_1"));

    const cyclic = store.getState().connect(conn("end_1", "llm_1"));

    // end 不能作源，所以先断言它被拒；真正测成环要用非 end 节点
    expect(cyclic.ok).toBe(false);

    store.setState({ nodes: [node("a", "code"), node("b", "code")] });
    store.getState().connect(conn("a", "b"));
    const loop = store.getState().connect(conn("b", "a"));
    expect(loop.ok).toBe(false);
    if (!loop.ok) expect(loop.reason).toContain("循环依赖");
  });

  it("被拒的连线不写入历史（不会污染撤销栈）", () => {
    store.getState().connect(conn("llm_1", "start_1"));

    expect(store.getState().past).toHaveLength(0);
  });
});

describe("历史（撤销/重做）", () => {
  it("撤销能把删除的节点找回来", () => {
    store.setState({ nodes: [node("a", "code")], past: [] });
    store.getState().deleteSelection.call(null);
    // 先选中再删
    store.setState({ nodes: [{ ...node("a", "code"), selected: true }], past: [] });
    store.getState().deleteSelection();
    expect(store.getState().nodes).toHaveLength(0);

    store.getState().undo();

    expect(store.getState().nodes.map((n) => n.id)).toEqual(["a"]);
  });

  it("重做能把撤销掉的操作再做一遍", () => {
    store.setState({ nodes: [{ ...node("a", "code"), selected: true }], past: [] });
    store.getState().deleteSelection();
    store.getState().undo();
    store.getState().redo();

    expect(store.getState().nodes).toHaveLength(0);
  });
});
