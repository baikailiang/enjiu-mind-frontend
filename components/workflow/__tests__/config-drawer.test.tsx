/**
 * 右侧参数面板的渲染行为测试。
 *
 * 这里锁的是三个**改错了就会毁掉画布操作**的性质：
 *   1. 面板必须**渲染在原地**（不进 Portal）—— 它现在是编辑器主体里的一个 flex 兄弟节点，
 *      进了 Portal 就跑到 body 末尾，布局会塌；
 *   2. 面板打开时**不能抢焦点**。Radix 默认会聚焦第一个可聚焦元素（节点名输入框），
 *      而画布的键盘处理遇到 `e.target` 是 INPUT/TEXTAREA/SELECT 会整体跳过 ——
 *      焦点一旦落进输入框，Delete / Ctrl+C / Ctrl+V 全部失效。
 *      这正是用户最初反馈「点开节点后复制粘贴被打断」的一部分成因；
 *   3. 关掉时**什么都不渲染** —— 它是 flex 项，留个空壳会在画布右侧留一条缝。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import ConfigDrawer from "@/components/workflow/ConfigDrawer";
import { useWorkflowStore, type EditorNode } from "@/components/workflow/store";

// React 18 的 act() 要靠这个全局标志才认账，否则每次 act 都会刷一屏
// 「not configured to support act(...)」警告，把真正的报错淹掉。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = useWorkflowStore;

const node = (): EditorNode =>
  ({
    id: "llm_1",
    type: "wf",
    position: { x: 0, y: 0 },
    data: { nodeType: "llm", title: "问题改写", data: {} },
    dragHandle: ".wf-node-drag-handle",
  }) as EditorNode;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  store.setState({
    nodes: [node()],
    edges: [],
    selectedNodeId: "llm_1",
    drawerOpen: true,
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const render = () => act(() => root.render(<ConfigDrawer />));

describe("参数面板：非模态右侧常驻面板", () => {
  it("渲染在原地而不是 Portal 里（它要当画布的 flex 兄弟节点）", () => {
    render();

    // 关键：面板在**我们自己的容器内**。用了 Dialog.Portal 的话它会跑到 document.body
    // 末尾，flex 并排布局就不成立了。
    expect(container.querySelector("aside")).not.toBeNull();
    // 全文档只有这一个 aside，没有 Portal 复制品
    expect(document.body.querySelectorAll("aside")).toHaveLength(1);
    expect(container.querySelector("aside")?.parentElement).toBe(container);
  });

  it("面板里没有全屏遮罩层（不再糊住画布）", () => {
    render();

    const panel = container.querySelector("aside")!;
    // 遮罩的特征：fixed + inset-0 + 半透明底/背景模糊
    const overlays = [...container.querySelectorAll("div")].filter((el) => {
      const cls = el.className;
      return typeof cls === "string" && cls.includes("inset-0") && cls.includes("backdrop-blur");
    });
    expect(overlays).toHaveLength(0);
    // 面板本身也不应该是 fixed 定位（fixed 就说明它还在盖画布）
    expect(panel.className).not.toContain("fixed");
  });

  it("打开时不抢焦点（否则画布的 Delete / Ctrl+C / Ctrl+V 会失效）", () => {
    render();

    const active = document.activeElement as HTMLElement | null;
    expect(active?.tagName).not.toBe("INPUT");
    expect(active?.tagName).not.toBe("TEXTAREA");
  });

  it("关掉时整块不渲染（flex 项不占位，画布右侧不留缝）", () => {
    store.setState({ drawerOpen: false });
    render();

    expect(container.querySelector("aside")).toBeNull();
    expect(container.innerHTML).toBe("");
  });

  it("选中节点为空时给空态，而不是整块消失", () => {
    store.setState({ selectedNodeId: null });
    render();

    expect(container.querySelector("aside")).not.toBeNull();
    expect(container.textContent).toContain("未选中节点");
  });

  it("头部就地改名会写回 store", () => {
    render();

    const input = container.querySelector<HTMLInputElement>("input")!;
    expect(input.value).toBe("问题改写");

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "改写问题");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(store.getState().nodes[0].data.title).toBe("改写问题");
  });
});

describe("参数面板：开始节点选定触发方式", () => {
  const startNode = (title: string): EditorNode =>
    ({
      id: "start_1",
      type: "wf",
      position: { x: 0, y: 0 },
      data: { nodeType: "start", title, data: { trigger: null, variables: [] } },
      dragHandle: ".wf-node-drag-handle",
    }) as EditorNode;

  const pickUserInput = () => {
    const opt = container.querySelector<HTMLButtonElement>('button[title="使用「用户输入」"]');
    expect(opt).not.toBeNull();
    act(() => {
      opt!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  };

  it("选定瞬间把默认节点名「开始」同步成触发方式名（画布卡片标题与所选方式一致）", () => {
    store.setState({ nodes: [startNode("开始")], selectedNodeId: "start_1", drawerOpen: true });
    render();

    pickUserInput();

    const start = store.getState().nodes[0];
    expect(start.data.data.trigger).toBe("user_input");
    expect(start.data.title).toBe("用户输入");
    // 默认参数也一并补上（真实链路与选择器一致）
    expect(start.data.data.variables).toHaveLength(1);
  });

  it("节点名已被用户改过时不覆盖", () => {
    store.setState({ nodes: [startNode("我的入口")], selectedNodeId: "start_1", drawerOpen: true });
    render();

    pickUserInput();

    const start = store.getState().nodes[0];
    expect(start.data.data.trigger).toBe("user_input");
    expect(start.data.title).toBe("我的入口");
  });
});
