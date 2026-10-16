/**
 * 全局变量弹窗的行为测试。
 *
 * 锁的是「**新增不能把已有的顶掉**」：features.global_variables 是整份列表，
 * 弹窗保存时整份覆写（setGlobalVariables），只要 rows 里少了已声明的项，
 * 那条声明就被静默删掉 —— 而变量赋值节点会立刻变成「目标变量未声明」。
 *
 * 注意：变量名是 `<input value=...>`，**不体现在 textContent 里**，断言要看 input.value。
 * 弹窗内容走 Radix Portal 渲染到 document.body，查询范围也是 body。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import GlobalVariablesDialog from "@/components/workflow/GlobalVariablesDialog";
import { useWorkflowStore } from "@/components/workflow/store";
import { getWorkflow } from "@/lib/api";

// 只替换 getWorkflow（弹窗打开时会拉一次服务端最新声明），其余导出保持真实
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, getWorkflow: vi.fn() };
});

const getWorkflowMock = vi.mocked(getWorkflow);

const serverDetail = (names: string[]) =>
  ({
    id: 7,
    name: "w",
    description: "",
    icon: "🧩",
    version: 0,
    revision: 3,
    is_published: false,
    created_by: 1,
    published_graph_dsl: null,
    graph_dsl: {
      version: "1.0",
      nodes: [],
      edges: [],
      features: { global_variables: names.map((n) => ({ name: n, type: "string", value: "" })) },
    },
  }) as never;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = useWorkflowStore;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  store.setState({ features: {}, globalVarsOpen: false, workflowId: null, saveState: "saved" });
  getWorkflowMock.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const render = () => act(() => root.render(<GlobalVariablesDialog />));

const openDialog = () => act(() => store.setState({ globalVarsOpen: true }));

const buttonByText = (text: string) => {
  const btn = [...document.querySelectorAll("button")].find((b) =>
    (b.textContent ?? "").includes(text)
  );
  expect(btn, `没找到按钮「${text}」`).not.toBeUndefined();
  return btn!;
};

const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

const typeInto = (input: HTMLInputElement, value: string) =>
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

/** 变量名输入框的 placeholder 是 "英文变量名"（初始值框的 placeholder 是别的） */
const nameInputs = () =>
  [...document.querySelectorAll<HTMLInputElement>('input[placeholder="英文变量名"]')];

const emptyNameInput = () => {
  const target = nameInputs().find((i) => i.value === "");
  expect(target, "没找到新增行的变量名输入框").not.toBeUndefined();
  return target!;
};

const formNames = () => nameInputs().map((i) => i.value);

const savedNames = () =>
  ((store.getState().features.global_variables ?? []) as { name: string }[]).map((v) => v.name);

describe("全局变量弹窗", () => {
  it("打开时把已声明的变量回填到表单", () => {
    store.setState({
      features: { global_variables: [{ name: "counter", type: "number", value: 0 }] },
    });
    render();
    openDialog();

    expect(formNames()).toEqual(["counter"]);
  });

  it("新增第二个变量时保留已声明的第一个", () => {
    store.setState({
      features: { global_variables: [{ name: "counter", type: "number", value: 0 }] },
    });
    render();
    openDialog();

    click(buttonByText("添加变量"));
    typeInto(emptyNameInput(), "note");
    click(buttonByText("保存"));

    expect(savedNames()).toEqual(["counter", "note"]);
  });

  it("反复开关弹窗不会丢声明", () => {
    store.setState({
      features: { global_variables: [{ name: "counter", type: "number", value: 0 }] },
    });
    render();

    // 第一次：开 → 什么都不改直接保存 → 声明必须原样保留
    openDialog();
    click(buttonByText("保存"));
    expect(savedNames()).toEqual(["counter"]);

    // 第二次：再开 → 再加一个
    openDialog();
    click(buttonByText("添加变量"));
    typeInto(emptyNameInput(), "note");
    click(buttonByText("保存"));
    expect(savedNames()).toEqual(["counter", "note"]);
  });

  it("点「取消」丢弃后再打开：按已保存的 features 回填，不残留被丢弃的编辑", () => {
    store.setState({
      features: { global_variables: [{ name: "counter", type: "number", value: 0 }] },
    });
    render();
    openDialog();
    click(buttonByText("添加变量"));
    typeInto(emptyNameInput(), "半途而废");
    // 「取消」是明确放弃：第一次点只提示，第二次（按钮变成「放弃编辑」）才真的关
    click(buttonByText("取消"));
    click(buttonByText("放弃编辑"));

    openDialog();
    expect(formNames()).toEqual(["counter"]);
  });
});

describe("打开弹窗时同步服务端最新声明（防止旧页面空表单覆盖别人的声明）", () => {
  const openWithLocal = async (localNames: string[]) => {
    store.setState({
      workflowId: 7,
      saveState: "saved",
      features: {
        global_variables: localNames.map((n) => ({ name: n, type: "string", value: "" })),
      },
    });
    render();
    openDialog();
    // 等同步用的那个 promise 落地
    await act(async () => {});
    return formNames();
  };

  it("本地是干净的：以服务端为准填表单（本地空也不会把表单留空）", async () => {
    getWorkflowMock.mockResolvedValue(serverDetail(["counter"]));
    const names = await openWithLocal([]);
    expect(getWorkflowMock).toHaveBeenCalledTimes(1);
    expect(names).toEqual(["counter"]);
  });

  it("本地有未保存改动：不拉服务端，以本地为准（别把本地改动覆盖掉）", async () => {
    store.setState({
      workflowId: 7,
      saveState: "dirty",
      features: { global_variables: [{ name: "note", type: "string", value: "" }] },
    });
    render();
    openDialog();
    await act(async () => {});
    expect(getWorkflowMock).not.toHaveBeenCalled();
    expect(formNames()).toEqual(["note"]);
  });

  it("拉不到就退回本地，不能因为一次网络抖动把用户挡在弹窗外", async () => {
    getWorkflowMock.mockRejectedValue(new Error("网络抖动"));
    const names = await openWithLocal(["counter"]);
    expect(names).toEqual(["counter"]);
  });
});

describe("打开时不闪「还没有声明全局变量」的空表单", () => {
  /**
   * 用户报的现象：点「全局变量」先闪一下空表单，再变出已声明的变量。
   *
   * 原因是表单初值是 `[]`，而「本地为空」不等于「真的没有声明」—— 声明要等一次
   * `getWorkflow` 往返才拿得到，那段时间原先会渲染空态分支（一个错误结论）。
   * 现在同步期间渲染骨架、不下结论，所以这两个断言就是在钉住「别提前下结论」。
   */
  const skeletonCount = () => document.querySelectorAll(".animate-pulse").length;

  it("同步还没回来时显示骨架，不显示「还没有声明全局变量」", async () => {
    let resolveFetch: (v: unknown) => void = () => {};
    getWorkflowMock.mockImplementation(
      () => new Promise((resolve) => { resolveFetch = resolve as (v: unknown) => void; }) as never
    );
    store.setState({ workflowId: 7, saveState: "saved", features: {} });
    render();
    openDialog();

    // 请求在飞：既不能下「没有变量」的结论，也要有明确的加载中反馈
    expect(document.body.textContent).not.toContain("还没有声明全局变量");
    expect(document.body.textContent).toContain("正在同步最新声明");
    expect(skeletonCount()).toBeGreaterThan(0);

    // 服务端返回后落到真实内容上
    await act(async () => {
      resolveFetch(serverDetail(["counter"]));
    });
    expect(formNames()).toEqual(["counter"]);
    expect(skeletonCount()).toBe(0);
    expect(document.body.textContent).not.toContain("还没有声明全局变量");
  });

  it("本地已有声明时，打开的第一帧就直接显示内容（不经过骨架/空态）", () => {
    // 请求永远不返回：验证「首帧」这一点，不依赖网络
    getWorkflowMock.mockImplementation(() => new Promise(() => {}) as never);
    store.setState({
      workflowId: 7,
      saveState: "saved",
      features: { global_variables: [{ name: "counter", type: "string", value: "" }] },
    });
    render();
    openDialog();

    expect(formNames()).toEqual(["counter"]);
    expect(skeletonCount()).toBe(0);
    expect(document.body.textContent).not.toContain("还没有声明全局变量");
  });

  it("服务端确实没有声明时，同步结束后才显示空态", async () => {
    getWorkflowMock.mockResolvedValue(serverDetail([]));
    store.setState({ workflowId: 7, saveState: "saved", features: {} });
    render();
    openDialog();

    // 同步期间不下结论
    expect(document.body.textContent).not.toContain("还没有声明全局变量");

    await act(async () => {});
    expect(document.body.textContent).toContain("还没有声明全局变量");
    expect(skeletonCount()).toBe(0);
  });
});

describe("关窗即保存（加完直接关，下次打开还在 —— 用户报的场景）", () => {
  const isOpen = () => document.querySelector('[role="dialog"]') !== null;

  /** 模拟 X / 遮罩 / Esc 关窗（都走 Radix 的 onOpenChange(false)） */
  const pressEscape = () =>
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
      );
    });

  const openWithCounter = () => {
    store.setState({
      workflowId: null,
      saveState: "saved",
      features: { global_variables: [{ name: "counter", type: "number", value: 0 }] },
    });
    render();
    openDialog();
  };

  it("加一个变量后直接关窗（Esc）→ 已经保存，不是「白加」", () => {
    store.setState({ saveRequestedAt: 0, workflowId: null, saveState: "saved", features: {} });
    render();
    openDialog();
    click(buttonByText("添加变量"));
    typeInto(emptyNameInput(), "note");
    pressEscape();

    expect(isOpen()).toBe(false);
    expect(savedNames()).toEqual(["note"]);
    expect(store.getState().saveRequestedAt).toBeGreaterThan(0);
  });

  it("「加一个 → 关窗 → 再开 → 再加一个」两个都在（用户报的场景）", () => {
    store.setState({ workflowId: null, saveState: "saved", features: {} });
    render();
    openDialog();
    click(buttonByText("添加变量"));
    typeInto(emptyNameInput(), "counter");
    pressEscape();
    expect(savedNames()).toEqual(["counter"]);

    openDialog();
    expect(formNames()).toEqual(["counter"]);
    click(buttonByText("添加变量"));
    typeInto(emptyNameInput(), "note");
    pressEscape();
    expect(savedNames()).toEqual(["counter", "note"]);
  });

  it("删了变量直接关窗 → 删除同样生效（不会再「删了又回来」）", () => {
    openWithCounter();
    click(document.querySelector<HTMLButtonElement>('button[title="删除该变量"]')!);
    pressEscape();
    expect(isOpen()).toBe(false);
    expect(savedNames()).toEqual([]);
  });

  it("只点了「添加变量」没填名字就关窗：空白行被忽略，不算错误", () => {
    openWithCounter();
    click(buttonByText("添加变量"));
    pressEscape();
    expect(isOpen()).toBe(false);
    expect(savedNames()).toEqual(["counter"]);
  });

  it("名字非法时关窗不生效：留在弹窗里并给出原因", () => {
    openWithCounter();
    click(buttonByText("添加变量"));
    typeInto(emptyNameInput(), "1bad");
    pressEscape();
    expect(isOpen()).toBe(true);
    expect(document.body.textContent).toContain("非法");
    expect(savedNames()).toEqual(["counter"]);
  });

  it("点「保存」＝应用并关闭，并要求立刻落库（不等自动保存防抖）", () => {
    store.setState({ saveRequestedAt: 0 });
    openWithCounter();
    click(document.querySelector<HTMLButtonElement>('button[title="删除该变量"]')!);
    click(buttonByText("保存"));

    expect(isOpen()).toBe(false);
    expect(savedNames()).toEqual([]);
    expect(store.getState().saveRequestedAt).toBeGreaterThan(0);
  });

  it("点「取消」：第一次只提示，第二次才真的放弃本次编辑", () => {
    openWithCounter();
    click(document.querySelector<HTMLButtonElement>('button[title="删除该变量"]')!);
    click(buttonByText("取消"));
    expect(isOpen()).toBe(true);
    expect(document.body.textContent).toContain("有改动未保存");
    expect(savedNames()).toEqual(["counter"]);

    click(buttonByText("放弃编辑"));
    expect(isOpen()).toBe(false);
    expect(savedNames()).toEqual(["counter"]);
  });

  it("没动过就直接关：不提示、直接关", () => {
    openWithCounter();
    pressEscape();
    expect(isOpen()).toBe(false);
    expect(document.body.textContent).not.toContain("有改动未保存");
  });
});
