/**
 * 直接验证「我们的 nodes 数组 → ReactFlow 内部 nodeLookup」这一步是否真的把
 * `selected` 同步过去了。
 *
 * 为什么要单独测这个：ReactFlow 拖拽时按 `getDragItems(nodeLookup, ...)` 取节点，
 * 判据是 **内部节点** 的 `node.selected`（不是我们传进去的数组元素）：
 *
 *   function getDragItems(nodeLookup, nodesDraggable, mousePos, nodeId) {
 *     for (const [id, node] of nodeLookup) {
 *       if ((node.selected || node.id === nodeId) && ...) dragItems.set(id, ...);
 *     }
 *   }
 *
 * 而内部节点由 `adoptUserNodes` 生成，它有个「引用相等就复用旧内部节点」的优化：
 *
 *   if (checkEquality && userNode === internalNode?.internals.userNode) {
 *     nodeLookup.set(userNode.id, internalNode);   // 复用，selected 保持旧值
 *   } else {
 *     internalNode = { ...defaults, ...userNode, ... };  // 重建，selected 跟随 userNode
 *   }
 *
 * 也就是说：**改 selected 时必须换一个新对象引用**，原地改（`n.selected = false`）
 * 会被这个优化吃掉、内部状态不更新，表现为「选中态看起来改了，但拖拽时还是老的」。
 * 这里就把这条约束钉死。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { adoptUserNodes } from "@xyflow/system";

import { useWorkflowStore, type EditorNode } from "@/components/workflow/store";

const store = useWorkflowStore;

function node(id: string, selected: boolean): EditorNode {
  return {
    id,
    type: "wf",
    position: { x: 0, y: 0 },
    data: { nodeType: "llm" as never, title: id, data: {} },
    dragHandle: ".wf-node-drag-handle",
    selected,
    measured: { width: 256, height: 72 },
  } as EditorNode;
}

/** 模拟 ReactFlow 收到新的 nodes prop 后同步内部 lookup 的过程 */
function adopt(nodes: EditorNode[], lookup = new Map<string, { selected?: boolean }>()) {
  adoptUserNodes(nodes as never, lookup as never, new Map() as never, {
    checkEquality: true,
  } as never);
  return lookup;
}

const selectedInLookup = (lookup: Map<string, { selected?: boolean }>) =>
  [...lookup.entries()].filter(([, n]) => n.selected).map(([id]) => id);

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

describe("粘贴后 ReactFlow 内部选中态", () => {
  it("内部 nodeLookup 里没有任何节点被选中（原节点与副本都不能是选中态）", () => {
    // 1) 用户单击选中 llm_1，ReactFlow 同步进内部 lookup
    store.setState({ nodes: [node("llm_1", true)], selectedNodeId: "llm_1" });
    const lookup = adopt(store.getState().nodes);
    expect(selectedInLookup(lookup)).toEqual(["llm_1"]);

    // 2) Ctrl+C → Ctrl+V
    store.getState().copySelection();
    store.getState().pasteClipboard();

    // 3) ReactFlow 收到新的 nodes prop，再次同步
    adopt(store.getState().nodes, lookup);

    // 原节点必须被取消（否则 getDragItems 会把它算进拖拽项，拖副本时一起动）；
    // 副本也不预选，好让用户按下鼠标时走 addSelectedNodes 重置选中集。
    expect(selectedInLookup(lookup)).toEqual([]);
  });

  it("原地改 selected 不换引用会被 ReactFlow 的复用优化吃掉（说明为什么必须新建对象）", () => {
    store.setState({ nodes: [node("llm_1", true)] });
    const lookup = adopt(store.getState().nodes);

    // 原地修改：引用没变
    store.getState().nodes[0].selected = false;
    adopt(store.getState().nodes, lookup);

    // 内部 lookup 仍然认为它是选中的 —— 这正是「看起来改了、拖起来没改」的成因
    expect(selectedInLookup(lookup)).toEqual(["llm_1"]);
  });
});
