/**
 * 画布交互测试：真的把 ReactFlow 挂进 jsdom 跑一遍。
 *
 * 之前只有 store 层的单测 + 直接调 adoptUserNodes 的同步测试，**没有一条覆盖
 * 「React 渲染 → 事件 → store」这条真实链路**。而这条链路上出过三个 bug：
 *   1. 单击节点只选中、不打开右侧面板（后来按要求改回单击打开）；
 *   2. 开始节点渲染了 target handle，可后端 validate_graph 禁止「开始节点作为连线目标」——
 *      那个入口能连、连完却存不下；
 *   3. 开始节点改成仿 Dify 版式后，拖拽把手从卡片页眉移到了标题栏。
 *
 * jsdom 里挂 ReactFlow 需要补几个浏览器 API（ResizeObserver / DOMMatrixReadOnly），
 * 并给容器一个真实尺寸 —— 否则 ReactFlow 认为视口是 0×0，什么都不渲染。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import WorkflowCanvas from "@/components/workflow/WorkflowCanvas";
import { useWorkflowStore, type EditorNode } from "@/components/workflow/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---- jsdom 缺失的浏览器 API ----
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverMock;
(globalThis as unknown as { DOMMatrixReadOnly: unknown }).DOMMatrixReadOnly = class {
  m22 = 1;
  m11 = 1;
};
// ReactFlow 靠容器尺寸算视口；jsdom 里全是 0，不给尺寸就渲染不出节点
const RECT = {
  width: 1200, height: 800, top: 0, left: 0, right: 1200, bottom: 800, x: 0, y: 0,
  toJSON: () => ({}),
};
HTMLElement.prototype.getBoundingClientRect = () => RECT as DOMRect;

const store = useWorkflowStore;

function node(
  id: string,
  nodeType: string,
  title: string,
  selected = false,
  /** 开始节点的配置；trigger 缺省 = 老工作流（视为已选 user_input，走标准版式） */
  startData: Record<string, unknown> = { variables: [] },
): EditorNode {
  return {
    id,
    type: "wf",
    position: { x: 0, y: 0 },
    data: { nodeType: nodeType as never, title, data: nodeType === "start" ? startData : {} },
    dragHandle: ".wf-node-drag-handle",
    selected,
    measured: { width: 256, height: 72 },
  } as EditorNode;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  store.setState({
    nodes: [node("start_1", "start", "开始"), node("llm_1", "llm", "问题改写")],
    edges: [],
    selectedNodeId: null,
    drawerOpen: false,
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const render = () =>
  act(() => {
    root.render(<WorkflowCanvas onSave={() => {}} onRun={() => {}} />);
  });

/** 找到某个节点在画布上的 DOM（ReactFlow 给节点根元素挂了 data-id） */
const nodeEl = (id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`);

describe("画布：ReactFlow 真实渲染", () => {
  it("两个节点都渲染出来了", () => {
    render();

    expect(nodeEl("start_1")).not.toBeNull();
    expect(nodeEl("llm_1")).not.toBeNull();
  });

  it("单击节点打开右侧参数面板（drawerOpen=true）", () => {
    render();

    act(() => {
      nodeEl("llm_1")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(store.getState().selectedNodeId).toBe("llm_1");
    expect(store.getState().drawerOpen).toBe(true);
  });

  it("单击空白画布清空选中并关掉面板", () => {
    render();
    act(() => {
      nodeEl("llm_1")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    act(() => {
      container.querySelector<HTMLElement>(".react-flow__pane")!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });

    expect(store.getState().selectedNodeId).toBeNull();
    expect(store.getState().drawerOpen).toBe(false);
  });
});

describe("画布：开始节点的两态版式", () => {
  // 引导态：还没选触发方式（新建工作流的初始态）
  const GUIDE_START = { trigger: null, variables: [] };
  // 选定态：用户在右侧面板选了「用户输入」（真实链路里节点名会同步改成触发方式名）
  const PICKED_START = {
    trigger: "user_input",
    variables: [{ name: "query", type: "string", required: true, description: "用户输入" }],
  };

  it("引导态：独立标题栏是拖拽把手，卡片保留「工作流开始」引导文案", () => {
    store.setState({ nodes: [node("start_1", "start", "开始", false, GUIDE_START)] });
    render();

    const el = nodeEl("start_1")!;
    const bar = el.querySelector(".wf-node-drag-handle");
    expect(bar).not.toBeNull();
    expect(bar!.textContent).toContain("开始");
    expect(el.textContent).toContain("工作流开始");
    expect(el.textContent).toContain("从右侧面板选择开始节点");
  });

  it("引导态：标题栏上的「···」按钮存在且可点", () => {
    store.setState({ nodes: [node("start_1", "start", "开始", false, GUIDE_START)] });
    render();

    const btn = nodeEl("start_1")!.querySelector<HTMLButtonElement>('button[title="打开参数配置"]');
    expect(btn).not.toBeNull();

    act(() => {
      btn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(store.getState().drawerOpen).toBe(true);
  });

  it("选定触发方式后：与其它节点同版式，「开始」标题栏与「工作流开始」都不再有", () => {
    store.setState({
      nodes: [node("start_1", "start", "用户输入", false, PICKED_START), node("llm_1", "llm", "问题改写")],
    });
    render();

    const el = nodeEl("start_1")!;
    expect(el.textContent).toContain("用户输入");
    expect(el.textContent).not.toContain("工作流开始");
    // ··· 按钮是仿 Dify 引导版式独有的；标准版式和其它节点一样靠单击打开配置面板
    expect(el.querySelector('button[title="打开参数配置"]')).toBeNull();
  });

  it("选定触发方式后：整个节点本体都是拖拽把手（此前只有标题栏可拖）", () => {
    store.setState({ nodes: [node("start_1", "start", "用户输入", false, PICKED_START)] });
    render();

    // 命中的第一个把手元素就是节点根元素（wf-node-drag-handle 追加在根上），
    // 它的内容覆盖整张卡片 —— 按卡片任意位置都能拖
    const handle = nodeEl("start_1")!.querySelector(".wf-node-drag-handle");
    expect(handle).not.toBeNull();
    expect(handle!.textContent).toContain("用户输入");
  });

  it("开始节点**不渲染 target handle**（后端禁止开始节点作为连线目标）", () => {
    render();

    const start = nodeEl("start_1")!;
    expect(start.querySelector(".react-flow__handle.target")).toBeNull();
    // 但出口（source）必须有，否则没法往外连
    expect(start.querySelector(".react-flow__handle.source")).not.toBeNull();
  });

  it("普通节点仍然有入口 handle（对照组，证明上面的断言不是恒真）", () => {
    render();

    expect(nodeEl("llm_1")!.querySelector(".react-flow__handle.target")).not.toBeNull();
  });

  it("普通节点沿用通用卡片，没有那条独立标题栏", () => {
    render();

    // 通用卡片的页眉本身就是 drag handle，但它包在卡片里；
    // 这里断言 llm 卡片上没有仿 Dify 版式的痕迹
    expect(nodeEl("llm_1")!.textContent).not.toContain("工作流开始");
    expect(nodeEl("llm_1")!.textContent).toContain("问题改写");
  });
});

/*
 * 为什么**没有**拖拽的端到端测试（试过，撤掉了）
 *
 * 试过用合成事件走一遍「mousedown → mousemove → mouseup」来验「拖副本不会带走原节点」，
 * 结论是**在 jsdom 里做不可靠**，两个硬伤：
 *
 *   1. 坐标算不准。ReactFlow 靠真实布局换算屏幕坐标 → 画布坐标，而 jsdom 不做布局，
 *      我们只能把 getBoundingClientRect 全局 mock 成固定值。结果拖 120px 实际只移动了 8px ——
 *      模拟出来的拖拽和真机不是一回事。
 *   2. 更要命的是它**给了假信心**：把代码改回历史 bug 状态（副本预选中 + 不清原节点选中态），
 *      这条测试**依然通过**。一条在 bug 代码上也是绿的测试，比没有测试更糟。
 *
 * 那个 bug 的**根因**（粘贴后的选中态）已经在 store.test.ts 与 store.reactflow-sync.test.ts
 * 里覆盖了 —— 它们断言的是「粘贴后没有任何节点处于选中态」以及
 * 「ReactFlow 内部 nodeLookup 里只有副本被选中」，正是 getDragItems 判定拖拽项的依据。
 * 拖拽真机行为仍靠手测。
 */
