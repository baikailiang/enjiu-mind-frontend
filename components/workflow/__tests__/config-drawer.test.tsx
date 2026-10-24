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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ConfigDrawer from "@/components/workflow/ConfigDrawer";
import { useWorkflowStore, type EditorNode } from "@/components/workflow/store";
import { testWorkflowNode } from "@/lib/api";

// 只替换试跑这一个请求，其余 lib/api 保持真实（部分替换，避免把别的导出打断）
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    testWorkflowNode: vi.fn(async () => ({
      status: "succeeded" as const,
      outputs: {},
      metadata: {},
      elapsed_time: 0,
      total_tokens: 0,
    })),
  };
});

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

  it("焦点跑到面板外不会关掉面板（切应用再切回浏览器时抽屉必须还在）", () => {
    render();

    // 切到别的应用再切回来，浏览器会先 blur 掉面板内的元素、再把焦点落回来；
    // Radix 的 DismissableLayer 把「focusin 时焦点不在层内」当成点了外面，
    // 于是面板自己关掉，用户每次都得重新点节点。这里模拟那一次层外 focusin。
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    act(() => {
      outside.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });

    expect(store.getState().drawerOpen).toBe(true);
    expect(container.querySelector("aside")).not.toBeNull();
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

describe("参数面板：变量赋值节点（全局变量订阅必须引用稳定）", () => {
  const assignerNode = (): EditorNode =>
    ({
      id: "assign_1",
      type: "wf",
      position: { x: 0, y: 0 },
      data: {
        nodeType: "variable_assigner",
        title: "变量赋值",
        data: { target: "counter", action: "overwrite", value: "1" },
      },
      dragHandle: ".wf-node-drag-handle",
    }) as EditorNode;

  it("拖入变量赋值节点后打开面板不会无限重渲染", () => {
    // 这条锁的是 zustand v5 的一个坑：selector 每次返回新数组（如
    // `(s) => globalVariablesOf(s.features)`）时，快照比对永远「不相等」，
    // React 会渲染 → 发现快照变了 → 再渲染，直接炸
    // 「Maximum update depth exceeded」。拖入该节点即触发（节点选中 + 面板打开）。
    store.setState({
      nodes: [assignerNode()],
      edges: [],
      selectedNodeId: "assign_1",
      drawerOpen: true,
      features: {
        global_variables: [{ name: "counter", type: "number", value: 0 }],
      },
    });

    expect(() => render()).not.toThrow();

    // 已声明的变量要出现在下拉里（说明面板确实渲染出来了，不是被错误打断）
    expect(container.textContent).toContain("counter");
    expect(container.textContent).toContain("覆盖");

    // 换一份声明后要跟着更新 —— 锁住 useMemo 的依赖是 features 本身，
    // 别为了消掉循环把派生列表缓存成「永远不更新」的另一种错
    store.setState({
      features: {
        global_variables: [
          { name: "counter", type: "number", value: 0 },
          { name: "history_text", type: "string", value: "" },
        ],
      },
    });
    render();
    expect(container.textContent).toContain("history_text");
  });
});

/**
 * 变量弹层的断言范围。
 *
 * 弹层现在用 createPortal 渲染到 document.body —— 配置抽屉主体是 overflow-y-auto，
 * 弹层挂在里面会被裁掉（左值那块按钮贴着抽屉右缘时，弹层向左伸出去的 88px 直接看不见）。
 * 所以**不能再用 container 去找弹层**，要按 body 范围挑那个 z-[60] 的浮层。
 */
const popoverEl = () => {
  const pops = [...document.body.querySelectorAll("div")].filter((d) => {
    const c = typeof d.className === "string" ? d.className : "";
    // w-80：变量树（320px）；w-60：空态（240px，只有两行说明，收窄后贴着按钮）
    return c.includes("z-[60]") && (c.includes("w-80") || c.includes("w-64") || c.includes("w-60"));
  });
  return pops.length ? pops[pops.length - 1] : null;
};
const popoverText = () => popoverEl()?.textContent ?? "";
const popoverButtonTexts = () =>
  [...(popoverEl()?.querySelectorAll("button") ?? [])].map((b) => b.textContent ?? "");

describe("变量选择器：全局变量可以直接选（不用手打引用）", () => {
  // 用回复节点：它只有一个变量引用输入框，选择器按钮唯一，断言不会被别的字段干扰
  const answerNode = (): EditorNode =>
    ({
      id: "answer_1",
      type: "wf",
      position: { x: 0, y: 0 },
      data: { nodeType: "answer", title: "回复", data: { answer: "" } },
      dragHandle: ".wf-node-drag-handle",
    }) as EditorNode;

  const openPicker = () => {
    const btn = container.querySelector<HTMLButtonElement>('button[title^="插入上游变量"]');
    expect(btn).not.toBeNull();
    act(() => {
      btn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  };

  const clickByText = (text: string) => {
    const target = [...(popoverEl()?.querySelectorAll("button") ?? [])].find((b) =>
      (b.textContent ?? "").includes(text)
    );
    expect(target, `选择器里没找到「${text}」`).not.toBeUndefined();
    act(() => {
      target!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  };

  it("已声明的全局变量出现在选择器里，点一下插入 {{#_global.名字#}}", () => {
    store.setState({
      nodes: [answerNode()],
      edges: [], // 故意不连任何上游节点：全局变量与连线无关，照样能选
      selectedNodeId: "answer_1",
      drawerOpen: true,
      features: {
        global_variables: [{ name: "counter", type: "number", value: 0 }],
      },
    });
    render();

    openPicker();

    // 全局变量是列表里的第一组、且默认展开（不用再点一次组标题）
    expect(popoverText()).toContain("全局变量");
    clickByText("counter");

    expect(store.getState().nodes[0].data.data.answer).toBe("{{#_global.counter#}}");
  });

  it("没声明全局变量时不出这一组，空态文案照旧", () => {
    store.setState({
      nodes: [answerNode()],
      edges: [],
      selectedNodeId: "answer_1",
      drawerOpen: true,
      features: {},
    });
    render();

    openPicker();

    expect(popoverText()).not.toContain("全局变量");
    expect(popoverText()).toContain("暂无可用变量");
    // 空态只有两行说明：弹层收窄到 240px（w-60）并右对齐 {}，否则文案会孤零零贴在
    // 320px 弹层的最左缘、离按钮将近 300px（实测就是这个观感）
    expect(popoverEl()?.className).toContain("w-60");
  });
});

describe("单节点试跑：请求里要带上图级配置（features）", () => {
  const answerNode = (): EditorNode =>
    ({
      id: "answer_1",
      type: "wf",
      position: { x: 0, y: 0 },
      data: { nodeType: "answer", title: "回复", data: { answer: "" } },
      dragHandle: ".wf-node-drag-handle",
    }) as EditorNode;

  it("点「试跑」时把 features 一起发出去", async () => {
    // 后端试跑是临时造一张单节点图跑的，不带全局变量声明的话：赋值节点必失败
    // （目标变量未声明）、引用 {{#_global.x#}} 的节点也会报变量不存在。
    // 后端支持了、前端不发 —— 功能照样是断的，所以这条必须锁住。
    const mock = vi.mocked(testWorkflowNode);
    mock.mockClear();

    const features = { global_variables: [{ name: "counter", type: "number", value: 0 }] };
    store.setState({
      nodes: [answerNode()],
      edges: [],
      selectedNodeId: "answer_1",
      drawerOpen: true,
      features,
    });
    render();

    const btn = [...container.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").trim() === "试跑"
    );
    expect(btn, "没找到「试跑」按钮").not.toBeUndefined();
    await act(async () => {
      btn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0][0]).toMatchObject({ node_type: "answer", features });
  });
});

describe("变量赋值节点：值选择器里不出现自己的目标变量", () => {
  const assignerNode = (target: string): EditorNode =>
    ({
      id: "assign_1",
      type: "wf",
      position: { x: 0, y: 0 },
      data: {
        nodeType: "variable_assigner",
        title: "变量赋值",
        data: { target, action: "append", value: "1" },
      },
      dragHandle: ".wf-node-drag-handle",
    }) as EditorNode;

  const renderAssigner = (target: string, globals: { name: string; type: string }[]) => {
    store.setState({
      nodes: [assignerNode(target)],
      edges: [],
      selectedNodeId: "assign_1",
      drawerOpen: true,
      features: { global_variables: globals },
    });
    render();
  };

  const openPicker = () => {
    const btn = container.querySelector<HTMLButtonElement>('button[title^="插入上游变量"]');
    expect(btn, "没找到 {x} 变量选择器按钮").not.toBeNull();
    act(() => {
      btn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  };

  const pickerButtonTexts = () => popoverButtonTexts();

  it("目标变量被排除，其它全局变量照常可选", () => {
    // 读自己语法上合法，但 append 选自己 = 数字翻倍、overwrite 选自己 = 白写，
    // 而且运行时不报错 —— 这种选项不该出现在列表里
    renderAssigner("counter", [
      { name: "counter", type: "number" },
      { name: "note", type: "string" },
    ]);
    openPicker();

    const texts = pickerButtonTexts();
    expect(texts.some((t) => t.includes("counter"))).toBe(false);
    expect(texts.some((t) => t.includes("note"))).toBe(true);
  });

  it("目标变量换了之后，排除的也跟着换（不是写死某个名字）", () => {
    renderAssigner("note", [
      { name: "counter", type: "number" },
      { name: "note", type: "string" },
    ]);
    openPicker();

    const texts = pickerButtonTexts();
    expect(texts.some((t) => t.includes("note"))).toBe(false);
    expect(texts.some((t) => t.includes("counter"))).toBe(true);
  });

  it("只有一个全局变量且它就是目标时，不留一个空的「全局变量」组", () => {
    renderAssigner("counter", [{ name: "counter", type: "number" }]);
    openPicker();

    // 组没了、也没有上游节点 → 走「暂无可用变量」空态，而不是显示「全局变量 0 项」。
    // 断言用「运行时」这个只出现在全局变量组标题上的小标，避免误伤面板里的其它文案
    expect(popoverText()).toContain("暂无可用变量");
    expect(popoverText()).not.toContain("运行时");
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
