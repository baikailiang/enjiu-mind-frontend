/**
 * 工作流编辑器 store 的行为测试。
 *
 * 重点锁住「选中态」相关的三处回归 —— 这三个 bug 都真实发生过，且都是
 * **状态互相污染**，靠人工点界面很难覆盖：
 *   1. 单击节点就弹出配置抽屉（带全屏遮罩），打断 Ctrl+C 复制；
 *   2. Ctrl+V 粘贴后也弹出配置抽屉；
 *   3. 粘贴出的副本继承了原节点的 `selected: true`，导致原节点与副本同时选中，
 *      ReactFlow 按多选拖拽处理 —— 拖副本会把原节点一起拖走。
 *
 * 这里只测 store 的纯逻辑，不渲染组件：store 是 ReactFlow 的受控数据源，
 * 把它的状态断言钉死，上面三个问题就不会再悄悄回归。
 */
import { beforeEach, describe, expect, it } from "vitest";

import { useWorkflowStore, type EditorNode } from "@/components/workflow/store";

const store = useWorkflowStore;

/**
 * 造一个「刚被单击选中」的节点。
 *
 * 关键是要带上 ReactFlow 会挂上去的运行时字段（selected / measured / width / height）——
 * 第 3 个 bug 的根因正是复制时把整对象深拷贝，这些字段跟着进了剪贴板。
 */
function makeNode(id: string, nodeType = "llm", selected = true): EditorNode {
  return {
    id,
    type: "wf",
    position: { x: 0, y: 0 },
    data: { nodeType: nodeType as never, title: `${nodeType} 节点`, data: {} },
    dragHandle: ".wf-node-drag-handle",
    selected,
    measured: { width: 256, height: 72 },
    width: 256,
    height: 72,
  } as EditorNode;
}

const selectedIds = () => store.getState().nodes.filter((n) => n.selected).map((n) => n.id);

beforeEach(() => {
  store.setState({
    nodes: [],
    edges: [],
    past: [],
    future: [],
    selectedNodeId: null,
    drawerOpen: false,
    saveState: "saved",
  });
  delete (window as unknown as { __wfClipboard?: EditorNode }).__wfClipboard;
});

describe("单击 / 双击节点", () => {
  it("单击只选中，不打开配置抽屉", () => {
    store.getState().select("llm_1", false);

    expect(store.getState().selectedNodeId).toBe("llm_1");
    expect(store.getState().drawerOpen).toBe(false);
  });

  it("双击才打开配置抽屉", () => {
    store.getState().select("llm_1", true);

    expect(store.getState().selectedNodeId).toBe("llm_1");
    expect(store.getState().drawerOpen).toBe(true);
  });

  it("点空白处清空选中并关闭抽屉", () => {
    store.getState().select("llm_1", true);
    store.getState().select(null, false);

    expect(store.getState().selectedNodeId).toBeNull();
    expect(store.getState().drawerOpen).toBe(false);
  });
});

describe("复制粘贴", () => {
  beforeEach(() => {
    store.setState({ nodes: [makeNode("llm_1")], selectedNodeId: "llm_1" });
  });

  it("粘贴后没有任何节点处于选中态（原节点必须被取消，副本也不预选）", () => {
    store.getState().copySelection();
    store.getState().pasteClipboard();

    expect(store.getState().nodes).toHaveLength(2);
    // 为什么副本也不选中：ReactFlow 的 handleNodeClick 只在节点「未选中」时才调
    // addSelectedNodes 重置选中集；若副本预先选中，按下鼠标不会重置，拖拽会按
    // 「所有 selected 为真的节点」把旧选中集（原节点）一起拖走。
    // 保持全部未选中，用户一按下副本就会走 addSelectedNodes([副本])，干净重置。
    expect(selectedIds()).toEqual([]);
    // 但 store 侧的「当前节点」仍指向副本，Ctrl+C 复制的是它
    expect(store.getState().selectedNodeId).toBe("llm_2");
  });

  it("粘贴不会打开配置抽屉", () => {
    store.getState().copySelection();
    store.getState().pasteClipboard();

    expect(store.getState().drawerOpen).toBe(false);
  });

  it("副本不继承 ReactFlow 的运行时字段，但保留配置字段", () => {
    store.getState().copySelection();
    store.getState().pasteClipboard();

    const copy = store.getState().nodes.find((n) => n.id === "llm_2")!;
    // 测量值必须丢掉，交给 ReactFlow 重新测
    expect((copy as { measured?: unknown }).measured).toBeUndefined();
    expect((copy as { width?: unknown }).width).toBeUndefined();
    // 配置字段必须保留，否则卡片外观 / 拖拽行为会变
    expect(copy.type).toBe("wf");
    expect(copy.dragHandle).toBe(".wf-node-drag-handle");
    expect(copy.data.nodeType).toBe("llm");
    expect(copy.data.title).toContain("副本");
  });

  it("连粘两次得到两个副本，且始终没有任何节点被预选中", () => {
    store.getState().copySelection();
    store.getState().pasteClipboard();
    store.getState().pasteClipboard();

    expect(store.getState().nodes).toHaveLength(3);
    expect(selectedIds()).toEqual([]);
    expect(store.getState().selectedNodeId).toBe("llm_3");
  });

  it("剪贴板为空时粘贴是空操作", () => {
    store.getState().pasteClipboard();

    expect(store.getState().nodes).toHaveLength(1);
  });

  it("复制会把当前节点放进剪贴板，副本位置带偏移", () => {
    store.getState().copySelection();
    store.getState().pasteClipboard({ x: 40, y: 40 });

    const copy = store.getState().nodes.find((n) => n.id === "llm_2")!;
    expect(copy.position).toEqual({ x: 40, y: 40 });
  });
});

describe("复制节点（duplicateNode）", () => {
  it("副本不继承 ReactFlow 运行时字段，但保留配置字段", () => {
    store.setState({ nodes: [makeNode("llm_1")] });

    store.getState().duplicateNode("llm_1");

    const copy = store.getState().nodes.find((n) => n.id === "llm_2")!;
    expect((copy as { measured?: unknown }).measured).toBeUndefined();
    expect((copy as { width?: unknown }).width).toBeUndefined();
    expect(copy.type).toBe("wf");
    expect(copy.dragHandle).toBe(".wf-node-drag-handle");
    expect(copy.data.nodeType).toBe("llm");
    expect(copy.data.title).toContain("副本");
  });

  it("副本不预先选中，与粘贴同口径", () => {
    store.setState({ nodes: [makeNode("llm_1")] });

    store.getState().duplicateNode("llm_1");

    expect(selectedIds()).toEqual([]);
    expect(store.getState().selectedNodeId).toBe("llm_2");
  });

  it("连带复制原节点的出边", () => {
    store.setState({
      nodes: [makeNode("a", "code", false), makeNode("b", "llm", false)],
      edges: [{ id: "e1", source: "a", target: "b", type: "wf" }],
    });

    store.getState().duplicateNode("a");

    expect(store.getState().edges).toHaveLength(2);
    const dup = store.getState().edges.find((e) => e.source === "a_1" || e.source !== "a")!;
    expect(dup.source).not.toBe("a");
    expect(dup.target).toBe("b");
  });
});

describe("开始节点规则（只能有一个）", () => {
  it("画布上已有开始节点时，粘贴开始节点被拒并给出原因", () => {
    store.setState({ nodes: [makeNode("start_1", "start")], selectedNodeId: "start_1" });
    store.getState().copySelection();

    const reason = store.getState().pasteClipboard();

    expect(reason).toContain("开始节点只能有一个");
    // 关键：不能真的粘出来，否则图立刻不合法、保存会一直被后端拒绝
    expect(store.getState().nodes).toHaveLength(1);
  });

  it("画布上没有开始节点时，粘贴开始节点是允许的", () => {
    store.setState({ nodes: [makeNode("start_1", "start")], selectedNodeId: "start_1" });
    store.getState().copySelection();
    // 模拟「原来的开始节点已经没了」
    store.setState({ nodes: [makeNode("llm_1", "llm")] });

    const reason = store.getState().pasteClipboard();

    expect(reason).toBeNull();
    expect(store.getState().nodes.some((n) => n.data.nodeType === "start")).toBe(true);
  });

  it("复制开始节点被拒并给出原因", () => {
    store.setState({ nodes: [makeNode("start_1", "start")] });

    const reason = store.getState().duplicateNode("start_1");

    expect(reason).toContain("开始节点只能有一个");
    expect(store.getState().nodes).toHaveLength(1);
  });

  it("只有一个开始节点时删不掉", () => {
    store.setState({ nodes: [makeNode("start_1", "start", true)] });

    store.getState().deleteSelection();

    expect(store.getState().nodes.map((n) => n.id)).toEqual(["start_1"]);
  });

  it("出现两个开始节点时，多余的那个可以删掉（否则用户会被卡死）", () => {
    // 这是用户实际踩到的状态：图里有两个开始节点 → 保存被后端拒绝，
    // 而开始节点又删不掉 → 完全没法收拾
    store.setState({
      nodes: [makeNode("start_1", "start", true), makeNode("start_2", "start", false)],
    });

    store.getState().deleteSelection();

    expect(store.getState().nodes.map((n) => n.id)).toEqual(["start_2"]);
  });

  it("两个开始节点都在选中态时，一次删掉多余的那个也不报错", () => {
    store.setState({
      nodes: [makeNode("start_1", "start", true), makeNode("start_2", "start", true)],
    });

    store.getState().deleteSelection();

    // 两个都能删（此时删到只剩 0 个，用户再拖一个进来即可），关键是不能再被卡住
    expect(store.getState().nodes).toHaveLength(0);
  });
});

describe("粘贴后的 Delete", () => {
  it("粘贴完直接按 Delete 能删掉刚粘出来的副本", () => {
    store.setState({ nodes: [makeNode("llm_1")], selectedNodeId: "llm_1" });
    store.getState().copySelection();
    store.getState().pasteClipboard();

    // 粘贴后没有任何节点带 selected 标记（刻意的，见 pasteClipboard 说明），
    // 但用户按 Delete 显然是想删掉刚粘的那个
    expect(selectedIds()).toEqual([]);
    store.getState().deleteSelection();

    expect(store.getState().nodes.map((n) => n.id)).toEqual(["llm_1"]);
  });
});

describe("删除选中项", () => {
  it("删掉选中节点，并连带清掉挂在它上面的连线（不留悬空边）", () => {
    store.setState({
      nodes: [makeNode("a", "code", true), makeNode("b", "llm", false)],
      edges: [
        { id: "e1", source: "a", target: "b", type: "wf" },
        { id: "e2", source: "b", target: "a", type: "wf" },
      ],
    });

    store.getState().deleteSelection();

    expect(store.getState().nodes.map((n) => n.id)).toEqual(["b"]);
    expect(store.getState().edges).toEqual([]);
  });

  it("选中的连线单独删除", () => {
    store.setState({
      nodes: [makeNode("a", "code", false), makeNode("b", "llm", false)],
      edges: [
        { id: "e1", source: "a", target: "b", type: "wf", selected: true },
        { id: "e2", source: "b", target: "a", type: "wf" },
      ],
    });

    store.getState().deleteSelection();

    expect(store.getState().edges.map((e) => e.id)).toEqual(["e2"]);
  });

  it("一次删除只压一条历史（撤销一次就回到删除前）", () => {
    store.setState({
      nodes: [makeNode("a", "code", true), makeNode("b", "llm", true)],
      past: [],
    });

    store.getState().deleteSelection();

    expect(store.getState().past).toHaveLength(1);
  });

  it("开始节点不允许删除", () => {
    store.setState({ nodes: [makeNode("start_1", "start", true)] });

    store.getState().deleteSelection();

    expect(store.getState().nodes.map((n) => n.id)).toEqual(["start_1"]);
  });

  it("没有选中项时是空操作，不压历史", () => {
    store.setState({ nodes: [makeNode("a", "code", false)], past: [] });

    store.getState().deleteSelection();

    expect(store.getState().past).toHaveLength(0);
  });
});
