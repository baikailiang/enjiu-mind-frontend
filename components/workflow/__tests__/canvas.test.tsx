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

  it("引导态：仿 Dify 版式与「工作流开始」引导文案都在，卡片仍可整块拖动", () => {
    store.setState({ nodes: [node("start_1", "start", "开始", false, GUIDE_START)] });
    render();

    const el = nodeEl("start_1")!;
    // 第一个命中的把手元素就是节点根元素（把手挂在卡片本体上，见 NodeShell / StartNodeShell），
    // 它的内容覆盖整张卡片 —— 按卡片任意位置都能拖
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

    // 这里断言 llm 卡片上没有仿 Dify 版式的痕迹
    expect(nodeEl("llm_1")!.textContent).not.toContain("工作流开始");
    expect(nodeEl("llm_1")!.textContent).toContain("问题改写");
  });

  it("普通节点：整个节点本体都是拖拽把手（此前只有页眉那一行可拖）", () => {
    render();

    // 回归用例。ReactFlow 判定「能否拖动」是从鼠标按下的元素沿 DOM 向上找
    // dragHandle（.wf-node-drag-handle），命中才起拖 —— 把手不在路径上，
    // 按下就完全没有反应。曾经把手只挂在 NodeShell 的页眉上，于是卡片正文
    // （参数摘要区，占卡片大半面积）按下去拖不动，偶尔按到页眉又能拖，
    // 表现为「有时能拖、有时不能拖」。
    const el = nodeEl("llm_1")!;
    const handles = el.querySelectorAll(".wf-node-drag-handle");
    // 全节点只有一个把手元素，且就是卡片根元素本身
    expect(handles).toHaveLength(1);
    expect(handles[0]).toBe(el.firstElementChild);
    expect(handles[0].classList.contains("cursor-grab")).toBe(true);

    // 「把手 == 整张卡片」的实证：把手元素的文本里既有页眉里的节点名，
    // 也有只在正文摘要区出现的字段名（llm 节点默认渲染「模型」一行）。
    expect(handles[0].textContent).toContain("问题改写");
    expect(handles[0].textContent).toContain("模型");
  });

  it("开始节点两种版式与普通节点的手感一致：把手都挂在根元素上", () => {
    store.setState({
      nodes: [
        node("start_1", "start", "开始", false, GUIDE_START),
        node("start_2", "start", "用户输入", false, PICKED_START),
        node("llm_1", "llm", "问题改写"),
      ],
    });
    render();

    for (const id of ["start_1", "start_2", "llm_1"]) {
      const el = nodeEl(id)!;
      expect(el.querySelectorAll(".wf-node-drag-handle")).toHaveLength(1);
      expect(el.firstElementChild!.classList.contains("wf-node-drag-handle")).toBe(true);
    }
  });

  it("可滚动 / 可点击的元素带 nodrag：整卡可拖之后它们仍然能正常交互", () => {
    store.setState({
      nodes: [node("llm_1", "llm", "问题改写"), node("start_1", "start", "开始", false, GUIDE_START)],
      nodeStates: { llm_1: { status: "running", stream_text: "流式输出内容" } },
    });
    render();

    // 流式输出框是可滚动区，被拖拽把手包住，必须显式 nodrag ——
    // 否则想在框里滚动看完整输出会变成拖走节点
    // （注意：连线端点 Handle 自带 nodrag，所以这里按自己的特征类 overflow-y-auto 定位，
    //  而不是简单地取第一个 .nodrag）
    const stream = nodeEl("llm_1")!.querySelector<HTMLElement>("div.overflow-y-auto");
    expect(stream).not.toBeNull();
    expect(stream!.classList.contains("nodrag")).toBe(true);
    expect(stream!.textContent).toContain("流式输出内容");

    // 引导态的「从右侧面板选择开始节点」按钮同样带 nodrag（不能因为整卡可拖就点不动）
    const guide = [...nodeEl("start_1")!.querySelectorAll<HTMLButtonElement>("button.nodrag")]
      .find((b) => b.textContent?.includes("从右侧面板选择开始节点"));
    expect(guide).toBeDefined();

    act(() => store.setState({ nodeStates: {} }));
  });
});

/**
 * 拖拽把手的端到端回归。
 *
 * 为什么这里敢做「真的按下 → 移动 → 松手」的合成事件测试，而文末那段注释说这类测试
 * 不可靠？因为被验证的结论不同：
 *   - 不可靠的是**坐标断言**（jsdom 无布局，拖 120px 实际只走 8px，数值对不上真机）；
 *   - 可靠的是**「这一下到底有没有起拖」**。ReactFlow（@xyflow/system 的 XYDrag）
 *     在 pointerdown 的 filter 里做的是纯 DOM 判定 —— 从事件 target 沿 DOM 向上找
 *     dragHandle 选择器（hasSelector），命不中就整个事件被丢弃，节点一动不动。
 *     这是二值结果，不受坐标精度影响，正好能钉死本用例要防的那个 bug。
 *
 * 已实测非恒真：把手只挂在页眉时，本文件的「正文拖动」用例会红
 * （位置停在 {x:100,y:100} 不变），页眉对照组仍然是绿的。
 */

/** jsdom 的 MouseEvent 构造函数拒收 view（报 "member view is not of type Window"），
 *  而 d3-drag 用 event.view 挂 mousemove / mouseup 监听 —— 构造完再补上这个属性。
*/
function press(type: string, target: EventTarget, x: number, y: number) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: type === "mouseup" ? 0 : 1,
    clientX: x,
    clientY: y,
  });
  Object.defineProperty(event, "view", { value: document.defaultView });
  act(() => {
    target.dispatchEvent(event);
  });
}

const posOf = (id: string) => ({ ...store.getState().nodes.find((n) => n.id === id)!.position });

/** 通用卡片（NodeShell）的正文容器：节点参数摘要区，占卡片大半面积 */
const cardBody = (id: string) =>
  [...nodeEl(id)!.querySelectorAll<HTMLElement>("div")].find(
    (d) => d.className.includes("px-3") && d.className.includes("text-xs") && !d.className.includes("border-b"),
  )!;

/** 通用卡片（NodeShell）的页眉：节点名那一行 */
const cardHeader = (id: string) =>
  [...nodeEl(id)!.querySelectorAll<HTMLElement>("div")].find((d) => d.className.includes("border-b"))!;

describe("画布：拖拽把手（整卡可拖的回归）", () => {
  /** d3-drag 把 mousemove / mouseup 挂在 event.view 上，所以必须往同一个对象上派发 */
  const view = () => document.defaultView ?? window;

  /**
   * 把节点摆到非原点。
   *
   * 位置为 0,0 时不能用「位置变了」来断言拖拽生效：画布开了 snapToGrid([16,16])，
   * jsdom 又没有真实布局（位移被换算成几像素），几像素的位移会被吸附规则直接归零 ——
   * 拖是拖起来了，落点却还是 0,0，断言恒假。起点给个非零值就能避开这个陷阱。
   */
  function placed(id: string, nodeType: string, title: string) {
    const n = node(id, nodeType, title);
    n.position = { x: 160, y: 160 };
    return n;
  }

  const showPlaced = () => {
    store.setState({ nodes: [placed("llm_1", "llm", "问题改写"), placed("start_1", "start", "开始")], edges: [], nodeStates: {} });
    render();
  };

  /**
   * 从 handle 上按下并拖动一段距离。
   *
   * 必须多走几步：jsdom 没有真实布局，缩放/坐标换算会把「屏幕位移」压得很小
   * （实测一步 mousemove 只换来 4px 的节点位移），而画布开着 snapToGrid([16,16])，
   * 4px 会被吸附回原位 —— 那样断言「位置变了」恒假，测试就成了摆设。
   */
  const dragFrom = async (target: Element) => {
    press("mousedown", target, 200, 200);
    for (const [x, y] of [[400, 300], [800, 600], [1200, 900]]) press("mousemove", view(), x, y);
    press("mouseup", view(), 1200, 900);
    /**
     * 必须让出一次宏任务。
     *
     * d3-drag 在拖拽**真的发生过**（指针移动过）之后会给 documentElement 挂一个
     * click 捕获监听，专门吞掉紧跟拖拽之后的那一次 click，并靠 `setTimeout(…, 0)`
     * 自己摘掉。不同步等这一拍，监听就会漏到下一个用例，把下一次 click 吃掉 ——
     * 现象是「后面某个用例里单击节点选不中」（本文件里就撞上过这个坑）。
     */
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it("从卡片正文按下并拖动，节点会真的移动（此前这里完全拖不动）", async () => {
    showPlaced();
    const before = posOf("llm_1");
    const body = cardBody("llm_1");
    // 前提：正文确实落在拖拽把手内 —— 这正是修复的核心
    expect(body.closest(".wf-node-drag-handle")).not.toBeNull();

    await dragFrom(body);

    expect(posOf("llm_1")).not.toEqual(before);
  });

  it("从卡片页眉按下并拖动同样有效（对照组，证明上面不是因为选错元素才通过）", async () => {
    showPlaced();
    const before = posOf("llm_1");

    await dragFrom(cardHeader("llm_1"));

    expect(posOf("llm_1")).not.toEqual(before);
  });

  it("把手挂在根元素上：从正文到页眉的整块区域都能起拖", () => {
    render();
    // 页眉与正文共享同一个把手元素（即卡片根元素），所以不存在「有的地方能拖、
    // 有的地方不能拖」的分裂手感
    expect(cardBody("llm_1").closest(".wf-node-drag-handle")).toBe(cardHeader("llm_1").closest(".wf-node-drag-handle"));
    expect(cardBody("llm_1").closest(".wf-node-drag-handle")).toBe(nodeEl("llm_1")!.firstElementChild);
  });

  it("正文里的可滚动区带 nodrag：在流式输出框上按下不会拖走节点", async () => {
    store.setState({
      nodes: [placed("llm_1", "llm", "问题改写")],
      nodeStates: { llm_1: { status: "running", stream_text: "流式输出内容" } },
    });
    render();

    const stream = nodeEl("llm_1")!.querySelector<HTMLElement>("div.overflow-y-auto")!;
    expect(stream).not.toBeNull();
    const before = posOf("llm_1");
    expect(before).toEqual({ x: 160, y: 160 }); // 非原点，下面的「没动」才有意义

    await dragFrom(stream);

    // nodrag 命中 → d3-drag 的 filter 直接否决，节点不动（框内滚动因此仍然可用）
    expect(posOf("llm_1")).toEqual(before);

    act(() => store.setState({ nodeStates: {} }));
  });
});

describe("画布：输入、代码和结束节点的内容摘要", () => {
  function configured(id: string, type: string, title: string, data: Record<string, unknown>) {
    const result = node(id, type, title);
    result.data.data = data;
    return result;
  }

  function show(nodes: EditorNode[]) {
    store.setState({ nodes, nodeStates: {}, saveState: "saved" });
    render();
  }

  it("用户输入展示类型、必填、说明与默认值，兼容缺省类型", () => {
    show([configured("start_1", "start", "用户输入", {
      variables: [
        { name: "query", required: true, description: "请输入问题", default: "" },
        { name: "count", type: "number", default: 0 },
        { name: "options", type: "object", default: { enabled: false } },
      ],
    })]);

    const el = nodeEl("start_1")!;
    // 标题后面不再跟「N 项」计数（冗余展示已去掉），直接跟内容
    expect(el.textContent).toContain("输入参数query必填string");
    expect(el.textContent).not.toMatch(/输入参数\d+\s*项/);
    expect(el.textContent).toContain("query必填string");
    expect(el.textContent).toContain("请输入问题");
    expect(el.textContent).toContain('默认值：""（空字符串）');
    expect(el.textContent).toContain("默认值：0");
    expect(el.textContent).toContain('默认值：{"enabled":false}');
    expect(el.textContent).not.toContain("undefined");
  });

  it("未设置默认值时不展示默认值行，空输入不提示配置错误", () => {
    show([configured("start_1", "start", "用户输入", {
      trigger: "user_input", variables: [{ name: "query", default: null }],
    })]);
    expect(nodeEl("start_1")!.textContent).not.toContain("默认值");
    act(() => store.getState().updateNodeData("start_1", { variables: [] }));
    expect(nodeEl("start_1")!.textContent).toContain("无需输入参数");
  });

  it.each([['python3', 'Python 3'], ['javascript', 'JavaScript']])("代码节点展示 %s 与真实输入输出配置", (language, label) => {
    show([
      configured("start_1", "start", "用户输入", { variables: [{ name: "query", type: "string" }] }),
      configured("code_1", "code", "代码执行", {
        language, code: "main(variables)",
        variables: [{ name: "question", value: "{{#start_1.query#}}" }],
        outputs: [{ name: "result", type: "object" }],
      }),
    ]);

    const el = nodeEl("code_1")!;
    expect(el.textContent).toContain(label);
    expect(el.textContent).toContain("输入变量question");
    expect(el.textContent).not.toMatch(/输入变量\d+\s*项/);
    expect(el.textContent).toContain("question引用用户输入 · query");
    expect(el.textContent).toContain("输出变量result");
    expect(el.textContent).not.toMatch(/输出变量\d+\s*项/);
    expect(el.textContent).toContain("resultobject");
    expect(el.textContent).not.toContain("main(variables)");
  });

  it("代码节点无声明时不误报没有运行输出，也支持字典输入", () => {
    show([configured("code_1", "code", "代码执行", { variables: { count: 0, enabled: false } })]);
    const el = nodeEl("code_1")!;
    expect(el.textContent).toContain("Python 3");
    expect(el.textContent).toContain("尚未编写代码");
    expect(el.textContent).toContain("count固定值0");
    expect(el.textContent).toContain("enabled固定值false");
    expect(el.textContent).toContain("未声明输出，以代码返回值为准");
    act(() => store.getState().updateNodeData("code_1", { variables: [] }));
    expect(el.textContent).toContain("未配置输入变量");
  });

  it("结束节点显示嵌套引用与文本模板，上游重命名实时生效且不改写表达式", () => {
    const expression = "{{#code_1.result.items.0.name#}}";
    const outputs = [
      { name: "result", value: expression },
      { name: "summary", value: "结果：{{#code_1.result#}} / {{#start_1.query#}}" },
      { name: "unresolved", value: "{{#missing.value#}}" },
    ];
    show([
      configured("start_1", "start", "用户输入", { variables: [] }),
      configured("code_1", "code", "代码执行", { code: "main(variables)", outputs: [] }),
      configured("end_1", "end", "结束", { outputs }),
    ]);

    const el = nodeEl("end_1")!;
    expect(el.textContent).toContain("引用代码执行 · result.items.0.name");
    expect(el.textContent).toContain("模板结果：代码执行 · result / 用户输入 · query");
    expect(el.textContent).toContain("{{#missing.value#}}");
    expect(el.querySelector('[title*="code_1.result.items.0.name"]')).not.toBeNull();

    act(() => store.getState().renameNode("code_1", "整理结果"));
    expect(el.textContent).toContain("引用整理结果 · result.items.0.name");
    expect(el.textContent).not.toContain("引用代码执行");
    expect(store.getState().nodes.find((n) => n.id === "end_1")!.data.data.outputs).toEqual(outputs);
  });

  it.each([
    ["", '\"\"（空字符串）'], [0, "0"], [false, "false"], [null, "null"],
    [undefined, "未设置"], [{ nested: "{{#code_1.result#}}" }, '{"nested":"{{#code_1.result#}}"}'],
    [[1, 2], "[1,2]"], ["<img src=x onerror=alert(1)>", '\"<img src=x onerror=alert(1)>\"'],
  ])("结束节点保留字面量语义：%j", (value, display) => {
    show([configured("end_1", "end", "结束", { outputs: [{ name: "result", value }] })]);
    const el = nodeEl("end_1")!;
    expect(el.textContent).toContain(display);
    expect(el.querySelector("img")).toBeNull();
  });

  it("结束节点没有输出时明确返回空对象", () => {
    show([configured("end_1", "end", "结束", { outputs: [] })]);
    expect(nodeEl("end_1")!.textContent).not.toMatch(/输出变量\d+\s*项/);
    expect(nodeEl("end_1")!.textContent).toContain("未配置输出，返回空对象");
  });

  it("三个节点限制长列表，长字段可查看完整内容，未命名草稿仍可渲染", () => {
    const longName = "long_variable_name_".repeat(8);
    const entries = Array.from({ length: 5 }, (_, i) => ({ name: i === 0 ? longName : i === 1 ? "" : `field_${i}`, type: "string", value: `value_${i}` }));
    show([
      configured("start_1", "start", "用户输入", { variables: entries }),
      configured("code_1", "code", "代码执行", { code: "main(variables)", variables: entries, outputs: entries }),
      configured("end_1", "end", "结束", { outputs: entries }),
    ]);
    for (const id of ["start_1", "code_1", "end_1"]) {
      const el = nodeEl(id)!;
      // 标题上的「  项」已去掉；只剩「还有几项没显示」这条有信息量的提示
      expect(el.textContent).not.toMatch(/(输入参数|输入变量|输出变量)\d+\s*项/);
      expect(el.textContent).toContain("另有 2 项，点击节点查看");
      expect(el.textContent).toContain("未命名");
      expect(el.textContent).not.toContain("field_3");
      expect(el.querySelector(`[title="${longName}"]`)).not.toBeNull();
    }
  });

  it("摘要渲染、状态更新和节点点击不改变 DSL，其他节点内容不变", () => {
    store.setState({
      nodes: [
        configured("start_1", "start", "用户输入", { variables: [{ name: "query", type: "string" }] }),
        configured("code_1", "code", "代码执行", { code: "main(variables)", variables: [{ name: "q", value: "{{#start_1.query#}}" }], outputs: [] }),
        configured("end_1", "end", "结束", { outputs: [{ name: "result", value: "{{#code_1.result#}}" }] }),
        configured("llm_1", "llm", "问题改写", { model: "qwen-plus", prompt: "原有提示词" }),
      ],
      nodeStates: {}, saveState: "saved",
    });
    const before = store.getState().toGraph();
    render();
    act(() => store.setState({ nodeStates: { code_1: { status: "succeeded", elapsed_time: 0.1 } } }));
    act(() => nodeEl("end_1")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(store.getState().toGraph()).toEqual(before);
    expect(store.getState().saveState).toBe("saved");
    expect(store.getState().selectedNodeId).toBe("end_1");
    expect(store.getState().drawerOpen).toBe(true);
    expect(nodeEl("code_1")!.textContent).toContain("100ms");
    expect(nodeEl("llm_1")!.textContent).toContain("模型qwen-plus提示词原有提示词");
    act(() => store.setState({ nodeStates: {} }));
  });
});

/*
 * 一段被推翻的结论：曾经认为「jsdom 里做不了拖拽的端到端测试」
 *
 * 早先试过用合成事件走一遍「mousedown → mousemove → mouseup」来验「拖副本不会带走原节点」，
 * 当时撤掉了，理由是它**给了假信心**：把代码改回历史 bug 状态（副本预选中 + 不清原节点选中态），
 * 测试**依然通过**。一条在 bug 代码上也是绿的测试，比没有测试更糟。
 *
 * 但那个结论只对**基于坐标的断言**成立，不该推广到所有拖拽测试：
 *
 *   1. 坐标确实算不准。ReactFlow 靠真实布局换算屏幕坐标 → 画布坐标，而 jsdom 不做布局，
 *      我们只能把 getBoundingClientRect 全局 mock 成固定值 —— 拖 120px 只走 8px。
 *      所以**任何断言具体位移量/落点的测试都不可信**，本文件也不再写这种。
 *   2. 可「副本预选中」那个 bug 的判定依据是 getDragItems（拖谁），与「能否起拖」无关，
 *      合成事件天然验不出来 —— 它本来就不该用端到端拖拽来验。
 *
 * 「能否起拖」是另一回事：XYDrag 在 pointerdown 上做的是**纯 DOM 判定**（nodrag / dragHandle
 * 两个选择器沿 DOM 向上匹配），命不中就整个事件被丢弃，节点一动不动。这是二值结果，
 * 与坐标精度无关，因此可靠 —— 上面的「拖拽把手」用例就是这么写的，并且已实测
 * 在「把手只挂在页眉」的坏代码上会红、在修复后转绿。
 *
 * 仍然靠单测覆盖的部分：那个选中态 bug 的**根因**在 store.test.ts 与
 * store.reactflow-sync.test.ts —— 它们断言「粘贴后没有任何节点处于选中态」以及
 * 「ReactFlow 内部 nodeLookup 里只有副本被选中」，正是 getDragItems 判定拖拽项的依据。
 * 拖拽的**手感/位移**仍靠手测。
 */
