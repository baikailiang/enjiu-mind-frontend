/**
 * 列表操作节点字段选择器。
 *
 * 锁两类行为：
 * 1. 从实际数组样本反推字段（顶层优先、支持 a.b 嵌套、基本类型列表不瞎给字段）；
 * 2. 选择器既能点选，也能把用户手输的字段原样提交（拿不到建议时不能把路堵死）。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ListFieldCombobox,
  digOutput,
  fieldPathsFromItems,
  parseJsonArrayLiteral,
  parseListInputRef,
} from "@/components/workflow/list-field-input";
import { ListPanel } from "@/components/workflow/panels";
import { useWorkflowStore } from "@/components/workflow/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  useWorkflowStore.setState({ workflowId: null, nodes: [], edges: [], nodeStates: {} });
});

const setInputValue = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const renderCombobox = async (onChange = vi.fn(), value = "") => {
  await act(async () => {
    root.render(
      <ListFieldCombobox
        value={value}
        onChange={onChange}
        options={["score", "title", "user.name"]}
        source="live"
        primitiveOnly={false}
        loading={false}
        emptyOptionLabel="元素本身（留空）"
        placeholder="选择或输入字段"
      />,
    );
  });
  return container.querySelector<HTMLInputElement>('input[aria-label="字段"]')!;
};

describe("列表输入解析", () => {
  it("只把完整的 {{#节点.字段#}} 认作数组引用", () => {
    expect(parseListInputRef("{{#iter_1.results#}}")).toEqual({ nodeId: "iter_1", path: "results" });
    expect(parseListInputRef("  {{#start.names#}}  ")).toEqual({ nodeId: "start", path: "names" });
    expect(parseListInputRef("{{#start#}}")).toBeNull();
    expect(parseListInputRef("{{#start.names#}} 前缀")).toBeNull();
  });

  it("JSON 数组字面量能解析，坏格式返回 null", () => {
    expect(parseJsonArrayLiteral(' [{"score": 1}] ')).toEqual([{ score: 1 }]);
    expect(parseJsonArrayLiteral("[not-json")).toBeNull();
    expect(parseJsonArrayLiteral("{}")).toBeNull();
  });

  it("按后端 _dig 的规则取嵌套值与数组下标", () => {
    const outputs = { results: [{ text: "A" }, { text: "B" }] };
    expect(digOutput(outputs, "results")).toEqual(outputs.results);
    expect(digOutput(outputs, "results.1.text")).toBe("B");
    expect(digOutput(outputs, "results.x")).toBeUndefined();
  });
});

describe("字段建议提取", () => {
  it("顶层字段在前，嵌套字段支持一层 a.b", () => {
    expect(
      fieldPathsFromItems([
        { title: "A", score: 1, user: { name: "小明" } },
        { title: "B", user: { name: "小红", age: 8 } },
      ]),
    ).toEqual(["title", "score", "user", "user.name", "user.age"]);
  });

  it("基本类型元素不产出字段", () => {
    expect(fieldPathsFromItems(["A", "B"])).toEqual([]);
    expect(fieldPathsFromItems([1, 2, null])).toEqual([]);
  });
});

describe("ListFieldCombobox", () => {
  it("点开下拉能直接选字段；空值选项可清空", async () => {
    const onChange = vi.fn();
    const input = await renderCombobox(onChange);

    await act(async () => input.click());
    const menu = document.querySelector('[data-list-field-menu]');
    expect(menu?.textContent).toContain("元素本身（留空）");
    expect(menu?.textContent).toContain("score");

    const score = Array.from(document.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes("score"),
    );
    await act(async () => (score as HTMLElement).click());
    expect(onChange).toHaveBeenCalledWith("score");
  });

  it("没有匹配项时可把输入的字段原样用上", async () => {
    const onChange = vi.fn();
    const input = await renderCombobox(onChange);

    await act(async () => input.click());
    await setInputValue(input, "custom_field");
    // 受控组件：打字后父组件把新值传回来，下拉才会按新关键字重算
    await renderCombobox(onChange, "custom_field");

    const free = Array.from(document.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes("使用「custom_field」"),
    );
    expect(free).toBeTruthy();

    onChange.mockClear();
    await act(async () => (free as HTMLElement).click());
    expect(onChange).toHaveBeenCalledWith("custom_field");
  });

  it("菜单里说明字段来源，并保留手输入口", async () => {
    const input = await renderCombobox();
    await act(async () => input.click());

    const menu = document.querySelector('[data-list-field-menu]');
    expect(menu?.textContent).toContain("字段来自本次运行的上游输出");
    expect(menu?.textContent).toContain("可直接输入字段名，支持 a.b 嵌套路径");
  });
});

describe("ListPanel 字段选择", () => {
  it("从本次运行的上游输出里给出过滤/排序字段建议", async () => {
    useWorkflowStore.setState({
      nodes: [
        {
          id: "start_1",
          type: "wf",
          position: { x: 0, y: 0 },
          data: {
            nodeType: "start",
            title: "开始",
            data: { variables: [{ name: "names", type: "object" }] },
          },
        },
      ] as never,
      nodeStates: {
        start_1: { outputs: { names: [{ title: "张三", score: 91 }, { title: "李四", score: 82 }] } },
      } as never,
    });

    await act(async () => {
      root.render(<ListPanel data={{ input: "{{#start_1.names#}}" }} onChange={() => {}} sources={[]} />);
    });

    const filterInput = container.querySelector<HTMLInputElement>('input[placeholder="选择或输入字段，留空用元素本身"]')!;
    await act(async () => filterInput.click());

    const menu = document.querySelector('[data-list-field-menu]');
    expect(menu?.textContent).toContain("title");
    expect(menu?.textContent).toContain("score");
  });

  it("没有运行数据时，从迭代子图结束节点的输出给出静态建议", async () => {
    useWorkflowStore.setState({
      nodes: [
        {
          id: "iter_1",
          type: "wf",
          position: { x: 0, y: 0 },
          data: {
            nodeType: "iteration",
            title: "迭代",
            data: {
              items: "{{#start_1.data#}}",
              subgraph: {
                nodes: [
                  {
                    id: "end_1",
                    type: "end",
                    title: "结束",
                    position: { x: 0, y: 0 },
                    data: { outputs: [{ name: "text" }, { name: "score" }] },
                  },
                ],
                edges: [],
              },
            },
          },
        },
      ] as never,
      nodeStates: {} as never,
    });

    await act(async () => {
      root.render(<ListPanel data={{ input: "{{#iter_1.results#}}" }} onChange={() => {}} sources={[]} />);
    });

    const filterInput = container.querySelector<HTMLInputElement>('input[placeholder="选择或输入字段，留空用元素本身"]')!;
    await act(async () => filterInput.click());

    const menu = document.querySelector('[data-list-field-menu]');
    expect(menu?.textContent).toContain("text");
    expect(menu?.textContent).toContain("score");
    expect(menu?.textContent).toContain("字段来自上游迭代节点的结束输出");
  });

  it("基本类型列表不硬凑字段，并说明字段应留空", async () => {
    useWorkflowStore.setState({
      nodes: [],
      nodeStates: { start_1: { outputs: { names: ["张三", "李四"] } } } as never,
    });

    await act(async () => {
      root.render(<ListPanel data={{ input: "{{#start_1.names#}}" }} onChange={() => {}} sources={[]} />);
    });

    const filterInput = container.querySelector<HTMLInputElement>('input[placeholder="选择或输入字段，留空用元素本身"]')!;
    await act(async () => filterInput.click());

    const menu = document.querySelector('[data-list-field-menu]');
    expect(menu?.textContent).toContain("上游列表是基本类型");
    expect(menu?.textContent).toContain("元素本身（留空）");
  });

  it("过滤/排序字段说明按「字段/留空/下拉建议/手动输入」分行展示", async () => {
    await act(async () => {
      root.render(<ListPanel data={{ input: "{{#start_1.names#}}" }} onChange={() => {}} sources={[]} />);
    });

    const filterHelp = container.querySelector<HTMLButtonElement>('button[aria-label="过滤字段说明"]')!;
    await act(async () => {
      filterHelp.focus();
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(document.body.textContent).toContain("过滤字段怎么填");
    expect(document.body.textContent).toContain("下拉建议");
    expect(document.body.textContent).toContain("手动输入");

    const sortLabel = Array.from(container.querySelectorAll('span[tabindex="0"]')).find((el) =>
      el.textContent?.includes("排序字段（可选）"),
    ) as HTMLElement;
    await act(async () => {
      sortLabel.focus();
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(document.body.textContent).toContain("排序字段怎么填");
    expect(document.body.textContent).toContain("留空");
  });

  it("删掉了两条行内说明；Limit 说明只放在问号提示里", async () => {
    await act(async () => {
      root.render(<ListPanel data={{ input: "{{#start_1.names#}}" }} onChange={() => {}} sources={[]} />);
    });

    expect(container.textContent).not.toContain("会先把两侧转成数字");
    expect(container.textContent).not.toContain("可转数字的值先按方向排序");
    expect(container.textContent).not.toContain("留空表示不限，0 表示取 0 条");

    const limitLabel = Array.from(container.querySelectorAll('span[tabindex="0"]')).find((el) =>
      el.textContent?.includes("数量 Limit"),
    );
    expect(limitLabel).toBeTruthy();

    await act(async () => {
      (limitLabel as HTMLElement).focus();
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(document.body.textContent).toContain("留空表示不限，0 表示取 0 条");
  });
});
