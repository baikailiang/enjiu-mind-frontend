/**
 * MermaidView 回归测试。
 *
 * 这个组件踩过的坑按时间顺序：
 * 1. 容器同时挂 `dangerouslySetInnerHTML` 和 `{!svg && <p/>}` —— svg 到位后
 *    children 是 `false`（不是 null），React 校验不认，直接抛
 *    「Can only set one of children or props.dangerouslySetInnerHTML」。
 * 2. 流式期间每个增量都调一次 `mermaid.render` —— 它用的是全局状态、不可重入，
 *    两次重叠就失败；表现是「输出完了图出不来，重新点页签又好了」。
 * 3. 源码块一直摆着，占地方。
 *
 * 现在锁住的行为：防抖渲染、语法不完整时保留上一次成功的图、源码默认不展示。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({
      svg: '<svg data-testid="fake"><text>图解</text></svg>',
    }),
  },
}));

import { MermaidView } from "@/components/knowledge/mermaid-view";

/** 组件内部有 250ms 防抖，测试要等过它 */
const DEBOUNCE_MS = 250;

async function settle(ms = DEBOUNCE_MS + 120) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function mermaidMock() {
  return (await import("mermaid")).default as unknown as {
    render: ReturnType<typeof vi.fn>;
  };
}

describe("MermaidView", () => {
  let host: HTMLDivElement;
  let errors: string[];

  beforeEach(async () => {
    errors = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map((a) => String(a)).join(" "));
    });
    // afterEach 里的 restoreAllMocks 会把工厂里设的默认实现一并清掉，
    // 所以每个用例开始前重新设一遍，否则第二个用例起 render 会返回 undefined
    const mermaid = await mermaidMock();
    mermaid.render.mockReset();
    mermaid.render.mockResolvedValue({
      svg: '<svg data-testid="fake"><text>图解</text></svg>',
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("渲染出 SVG，且不展示 Mermaid 源码", async () => {
    const root = createRoot(host);
    await act(async () => {
      root.render(<MermaidView code={'flowchart TD\n  A["甲"] --> B["乙"]'} />);
    });
    // 防抖期内应该还是占位文案
    expect(host.textContent).toContain("正在渲染图解");

    await settle();

    expect(host.innerHTML).toContain("fake");
    expect(host.textContent).not.toContain("正在渲染图解");
    // 源码默认不展示：既没有 <pre>，也没有「Mermaid 源码」字样
    expect(host.querySelector("pre")).toBeNull();
    expect(host.textContent).not.toContain("Mermaid 源码");
    // 没报错
    expect(errors.filter((e) => e.includes("Can only set one of"))).toEqual([]);
  });

  it("语法暂时不完整时，保留上一次成功的图（流式期间不闪白、不报错）", async () => {
    const mermaid = await mermaidMock();
    const root = createRoot(host);

    // 第一次：完整语法，渲染成功
    await act(async () => {
      root.render(<MermaidView code={'flowchart TD\n  A["甲"] --> B["乙"]'} />);
    });
    await settle();
    expect(host.innerHTML).toContain("fake");

    // 第二次：流式中途的半截语法，渲染失败
    mermaid.render.mockRejectedValueOnce(new Error("Parse error on line 3"));
    await act(async () => {
      root.render(<MermaidView code={'flowchart TD\n  A["甲"] --> B["乙"]\n  B -->'} />);
    });
    await settle();

    // 关键：图还在（保留上一版），也没有弹错误
    expect(host.innerHTML).toContain("fake");
    expect(host.textContent).not.toContain("没能渲染出来");
  });

  it("从头到尾都渲染不出来时才报错，并给一个复制源码的出口", async () => {
    const mermaid = await mermaidMock();
    mermaid.render.mockRejectedValue(new Error("Parse error"));
    const root = createRoot(host);

    await act(async () => {
      root.render(<MermaidView code="这不是 mermaid 语法" />);
    });
    await settle();

    expect(host.textContent).toContain("没能渲染出来");
    // 源码不铺出来，但给一个复制按钮
    expect(host.querySelector("pre")).toBeNull();
    expect(host.textContent).toContain("复制源码");
  });
  it("语法不完整时逐行回退：丢掉残行也能把前面画出来（流式渲染的核心）", async () => {
    const mermaid = await mermaidMock();
    // 第一次（含残行）失败 → 丢掉最后一行再试 → 成功
    mermaid.render
      .mockRejectedValueOnce(new Error("Parse error on line 4"))
      .mockResolvedValueOnce({
        svg: '<svg data-testid="partial"><text>已完整的前半部分</text></svg>',
      });
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <MermaidView code={'flowchart TD\n  A["甲"] --> B["乙"]\n  B --> C["丙"]\n  C --> D["残'} />,
      );
    });
    await settle();

    // 图出来了（不是等全部生成完才出）
    expect(host.innerHTML).toContain("partial");
    // 而且是退了一行才成功的：render 被调了两次
    expect(mermaid.render).toHaveBeenCalledTimes(2);
    // 第二次送进去的源码不含那个残行
    const secondCall = mermaid.render.mock.calls[1][1] as string;
    expect(secondCall).not.toContain("残");
    expect(secondCall).toContain("丙");
  });
});
