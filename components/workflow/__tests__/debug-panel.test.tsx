import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DebugPanel from "@/components/workflow/DebugPanel";
import { useWorkflowStore as store, type EditorNode } from "@/components/workflow/store";

/** 面板只关心 LLM 节点的标题和 nodeType，其余字段给最小占位 */
function llmNode(id: string): EditorNode {
  return {
    id,
    type: "wf",
    position: { x: 0, y: 0 },
    data: { nodeType: "llm" as never, title: "LLM", data: {} },
    dragHandle: ".wf-node-drag-handle",
    selected: false,
    measured: { width: 256, height: 72 },
  } as EditorNode;
}

vi.mock("@/components/workflow/RunHistoryPanel", () => ({
  default: () => <div>历史运行记录</div>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STORAGE_KEY = "enjiu_wf_debug_panel_rect_v1";
const INITIAL_RECT = { x: 20, y: 460, w: 1000, h: 320 };
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_RECT));
  store.setState({
    ...store.getInitialState(),
    debugOpen: true,
    runStatus: "done",
    runInfo: { status: "succeeded" },
  });
  container = document.createElement("div");
  Object.defineProperties(container, {
    clientWidth: { value: 1200 },
    clientHeight: { value: 800 },
  });
  document.body.appendChild(container);
  root = createRoot(container);
  Object.defineProperties(HTMLElement.prototype, {
    setPointerCapture: { configurable: true, value: vi.fn() },
    releasePointerCapture: { configurable: true, value: vi.fn() },
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
  Reflect.deleteProperty(HTMLElement.prototype, "releasePointerCapture");
});

function render() {
  act(() => root.render(<DebugPanel />));
  const panel = container.querySelector<HTMLElement>('[aria-label="运行调试面板"]')!;
  Object.defineProperty(panel, "offsetParent", { value: container, configurable: true });
  return panel;
}

function pointer(element: HTMLElement, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, "pointerId", { value: 1 });
  act(() => element.dispatchEvent(event));
}

function resizeTop(panel: HTMLElement, deltaY: number) {
  const handle = panel.querySelector<HTMLElement>('[title="向上拖动增高面板，向下拖动缩小"]')!;
  pointer(handle, "pointerdown", 500, 460);
  pointer(panel, "pointermove", 500, 460 + deltaY);
  pointer(handle, "pointerup", 500, 460 + deltaY);
}

function click(label: string) {
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    (el) => el.textContent === label || el.getAttribute("aria-label") === label || el.title === label,
  )!;
  act(() => button.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

describe("运行结果面板拉伸", () => {
  it("向上拖动增高面板并固定底边，不再改变字号", () => {
    localStorage.setItem("enjiu_wf_debug_panel_font_v1", "2.5");
    const panel = render();
    resizeTop(panel, -240);
    expect(panel.style.top).toBe("220px");
    expect(panel.style.height).toBe("560px");
    expect(panel.style.width).toBe("1000px");
    expect(Number.parseFloat(panel.style.top) + Number.parseFloat(panel.style.height)).toBe(780);
    expect(panel.querySelector('[style*="zoom"]')).toBeNull();
    expect(panel.textContent).not.toContain("250%");
  });

  it("向上不能越过容器顶部，向下不能小于最小高度", () => {
    const panel = render();
    resizeTop(panel, -2000);
    expect(panel.style.top).toBe("0px");
    expect(panel.style.height).toBe("780px");
    resizeTop(panel, 2000);
    expect(panel.style.top).toBe("600px");
    expect(panel.style.height).toBe("180px");
  });

  it("默认贴底时按实际尺寸开始拉伸", () => {
    localStorage.removeItem(STORAGE_KEY);
    const panel = render();
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue({ left: 10, top: 50 } as DOMRect);
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({ left: 30, top: 510, width: 1000, height: 320 } as DOMRect);
    resizeTop(panel, -100);
    expect(panel.style.left).toBe("20px");
    expect(panel.style.top).toBe("360px");
    expect(panel.style.height).toBe("420px");
  });

  it("尺寸可持久化，重新挂载恢复，重置后回到默认贴底", () => {
    let panel = render();
    resizeTop(panel, -200);
    act(() => vi.advanceTimersByTime(300));
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ ...INITIAL_RECT, y: 260, h: 520 });
    act(() => root.unmount());
    root = createRoot(container);
    panel = render();
    expect(panel.style.height).toBe("520px");
    click("还原默认（位置 + 大小）");
    expect(panel.style.height).toBe("");
    expect(panel.style.top).toBe("");
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("取消手势后不会继续改变尺寸", () => {
    const panel = render();
    const handle = panel.querySelector<HTMLElement>('[title="向上拖动增高面板，向下拖动缩小"]')!;
    pointer(handle, "pointerdown", 500, 460);
    pointer(panel, "pointermove", 500, 360);
    pointer(handle, "pointercancel", 500, 360);
    pointer(panel, "pointermove", 500, 160);
    expect(panel.style.height).toBe("420px");
  });

  it("标题栏移动和右下角缩放仍可用，按钮不会触发移动", () => {
    const panel = render();
    const header = panel.querySelector("header")!;
    pointer(header, "pointerdown", 100, 470);
    pointer(panel, "pointermove", 150, 370);
    pointer(header, "pointerup", 150, 370);
    expect(panel.style.left).toBe("70px");
    expect(panel.style.top).toBe("360px");
    expect(panel.style.height).toBe("320px");
    const handle = panel.querySelector<HTMLElement>('[title="拖动调整面板大小"]')!;
    pointer(handle, "pointerdown", 1070, 680);
    pointer(panel, "pointermove", 1120, 700);
    pointer(handle, "pointerup", 1120, 700);
    expect(panel.style.width).toBe("1050px");
    expect(panel.style.height).toBe("340px");
    const button = panel.querySelector<HTMLButtonElement>("button")!;
    pointer(button, "pointerdown", 100, 370);
    pointer(panel, "pointermove", 100, 170);
    expect(panel.style.top).toBe("360px");
  });

  it("拉高后可收起为标题栏，再展开恢复高度", () => {
    const panel = render();
    resizeTop(panel, -240);
    click("收起运行结果");
    expect(panel.style.height).toBe("");
    expect(panel.querySelector('[title="向上拖动增高面板，向下拖动缩小"]')).toBeNull();
    expect(panel.querySelector('[title="拖动调整面板大小"]')).toBeNull();
    click("展开运行结果");
    expect(panel.style.height).toBe("560px");
    click("关闭运行结果");
    expect(store.getState().debugOpen).toBe(false);
  });

  it("完整运行结果放在内容区而非标题栏", () => {
    const output = "完整结果".repeat(250);
    store.setState({ runInfo: { status: "succeeded", outputs: { result: output } } });
    const panel = render();
    const result = panel.querySelector<HTMLElement>('[aria-label="运行结果"]')!;
    expect(result.textContent).toContain(output);
    expect(panel.querySelector("header")!.querySelector("pre")).toBeNull();
    expect(result.closest(".overflow-y-auto")).not.toBeNull();
    expect(result.querySelector("pre")!.className).not.toContain("max-h-");
  });

  it("运行结果的 text 按 Markdown 渲染，可切回源码，也能放大查看", () => {
    store.setState({
      runInfo: { status: "succeeded", outputs: { text: "## 读取结果\n\n- 第一项\n- 第二项" } },
    });
    const panel = render();
    const result = panel.querySelector<HTMLElement>('[aria-label="运行结果"]')!;

    // 默认给渲染后的排版：标题 / 列表都成了真元素，而不是一串 "##" "-"
    expect(result.querySelector("h2")?.textContent).toBe("读取结果");
    expect(result.querySelectorAll("li")).toHaveLength(2);
    expect(result.querySelector("pre")).toBeNull();

    // 切回源码仍能看到原始 Markdown 与完整 outputs 结构
    click("看源码");
    expect(result.querySelector("pre")!.textContent).toContain("## 读取结果");
    expect(result.querySelector("h2")).toBeNull();
    click("看渲染效果");
    expect(result.querySelector("h2")).not.toBeNull();

    // 放大查看：独立弹层里按正文大小渲染同一段内容
    click("放大查看");
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.textContent).toContain("Markdown 预览");
    // Dialog.Title 自己就是个 <h2>，这里要限定到正文容器里找
    expect(dialog?.querySelector(".rag-markdown h2")?.textContent).toBe("读取结果");
  });

  it("结束节点把正文起名叫 answer 时也按 Markdown 渲染", () => {
    // 知识库问答工作流就是这样：end 的 outputs 是 [{name: "answer", value: "{{#llm_1.text#}}"}]
    store.setState({
      runInfo: {
        status: "succeeded",
        outputs: { answer: "## 回答\n\n1. **要点**\n\n   - 细节" },
      },
    });
    const panel = render();
    const result = panel.querySelector<HTMLElement>('[aria-label="运行结果"]')!;

    expect(result.querySelector("h2")?.textContent).toBe("回答");
    expect(result.querySelector("strong")?.textContent).toBe("要点");
    expect(result.querySelector("pre")).toBeNull();
    // 放大查看同样可用
    click("放大查看");
    expect(document.querySelector<HTMLElement>('[role="dialog"] .rag-markdown h2')?.textContent).toBe("回答");
  });

  it("不带 Markdown 标记的 answer 仍显示完整 JSON", () => {
    store.setState({ runInfo: { status: "succeeded", outputs: { answer: "好的" } } });
    const panel = render();
    const result = panel.querySelector<HTMLElement>('[aria-label="运行结果"]')!;

    expect(result.querySelector("pre")?.textContent).toContain('"answer": "好的"');
    expect(result.textContent).not.toContain("放大查看");
  });

  it("最终用户看到的回复与模型输出重复时只显示一处", () => {
    const text = "## 回答\n\n- 第一项";
    store.setState({
      nodes: [llmNode("llm_1")],
      nodeStates: { llm_1: { status: "succeeded", stream_text: text } },
      answerText: text,
    });
    const panel = render();

    expect(panel.querySelector('[aria-label="模型输出（流式）"]')).toBeNull();
    expect(panel.textContent).toContain("最终用户看到的回复（流式）");
    expect(panel.querySelector('[aria-label="最终用户回复"] h2')?.textContent).toBe("回答");
  });

  it("两段内容不同时模型输出照常展示", () => {
    store.setState({
      nodes: [llmNode("llm_1")],
      nodeStates: { llm_1: { status: "succeeded", stream_text: "## 草稿" } },
      answerText: "## 终稿",
    });
    const panel = render();

    expect(panel.querySelector('[aria-label="模型输出（流式）"]')).not.toBeNull();
    expect(panel.querySelector('[aria-label="最终用户回复"]')).not.toBeNull();
  });

  it("日志使用面板内容区滚动，不再被固定高度限制", () => {
    store.setState({ debugView: "logs" });
    const panel = render();
    const scroll = panel.querySelector<HTMLElement>(".overflow-y-auto")!;
    Object.defineProperty(scroll, "scrollHeight", { value: 1800 });
    act(() => store.setState({ liveLogs: [{ node_id: "code_1", node_title: "代码执行", ts: 1, level: "info", message: "日志尾部" }] }));
    expect(scroll.scrollTop).toBe(1800);
    expect(scroll.querySelector(".max-h-64")).toBeNull();
    expect(scroll.querySelector(".overflow-y-auto")).toBeNull();
    expect(scroll.textContent).toContain("日志尾部");
    click("运行历史");
    expect(scroll.textContent).toContain("历史运行记录");
    click("时间轴");
    expect(store.getState().debugView).toBe("timeline");
  });

  it("拉伸只改变界面布局，不改写工作流或运行数据", () => {
    const panel = render();
    const graph = store.getState().toGraph();
    const info = store.getState().runInfo;
    resizeTop(panel, -240);
    expect(store.getState().toGraph()).toEqual(graph);
    expect(store.getState().runInfo).toBe(info);
    expect(store.getState().saveState).toBe("saved");
  });
});

describe("失败标题栏信息顺序", () => {
  it("耗时与 tokens 在前，错误码紧邻错误正文，中间不夹时间", () => {
    store.setState({
      runStatus: "done",
      runInfo: {
        status: "failed",
        elapsedTime: 1.234,
        totalTokens: 56,
        errorCode: "CODE_RUNTIME_ERROR",
        error: "节点「代码执行」执行失败：代码还没有开始运行：后端当前以热重载模式（--reload）启动，Windows 下无法执行代码节点",
      },
    });
    const panel = render();
    const text = panel.querySelector("header")!.textContent!;
    const iTime = text.indexOf("1234ms");
    const iTokens = text.indexOf("56 tokens");
    const iStatus = text.indexOf("失败");
    const iCode = text.indexOf("CODE_RUNTIME_ERROR");
    const iBody = text.indexOf("节点「代码执行」");
    expect(iTime).toBeGreaterThan(-1);
    expect(iTokens).toBeGreaterThan(iTime);
    expect(iStatus).toBeGreaterThan(iTokens);
    expect(iCode).toBeGreaterThan(iStatus);
    expect(iBody).toBeGreaterThan(iCode);
  });
});
