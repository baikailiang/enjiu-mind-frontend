/**
 * MermaidView 回归测试。
 *
 * 曾经的 bug：容器上同时挂了 dangerouslySetInnerHTML 和 `{!svg && <p/>}`。
 * svg 到位后 children 是 `false`（不是 null），React 的校验只认 null，
 * 于是抛「Can only set one of `children` or `props.dangerouslySetInnerHTML`」，
 * 整页变成 Unhandled Runtime Error。
 *
 * 这里把 mermaid 打桩成「立刻返回一段 SVG」，让出问题的那条分支真的执行到。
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

describe("MermaidView", () => {
  let host: HTMLDivElement;
  let errors: string[];

  beforeEach(() => {
    errors = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map((a) => String(a)).join(" "));
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("SVG 到位后不抛 children / dangerouslySetInnerHTML 冲突", async () => {
    const root = createRoot(host);
    let thrown: unknown = null;

    try {
      await act(async () => {
        root.render(<MermaidView code={"flowchart TD\n  A[\"甲\"] --> B[\"乙\"]"} />);
      });
      // 动态 import 与 mermaid.render 都是 promise，等它们落定
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    } catch (err) {
      thrown = err;
    }

    const conflict = errors.filter((e) =>
      e.includes("Can only set one of") || e.includes("dangerouslySetInnerHTML"),
    );
    if (conflict.length > 0) {
      console.log("=== 冲突报错 ===", conflict.join("\n").slice(0, 2000));
    }
    if (thrown) {
      console.log("=== 抛出的异常 ===", String(thrown).slice(0, 1000));
    }

    expect(conflict).toEqual([]);
    expect(thrown).toBeNull();
    // SVG 真的渲染进去了
    expect(host.innerHTML).toContain("fake");
    // 占位文案不该和 SVG 同时存在
    expect(host.textContent).not.toContain("正在渲染图解");
  });

  it("渲染完成前只显示占位文案", async () => {
    const root = createRoot(host);
    // 先让 mermaid.render 挂住，观察初始渲染
    const mermaid = (await import("mermaid")).default as unknown as {
      render: ReturnType<typeof vi.fn>;
    };
    let release: (v: { svg: string }) => void = () => undefined;
    mermaid.render.mockImplementationOnce(
      () => new Promise((resolve) => { release = resolve; }),
    );

    await act(async () => {
      root.render(<MermaidView code={"flowchart TD\n  A --> B"} />);
    });
    expect(host.textContent).toContain("正在渲染图解");

    await act(async () => {
      release({ svg: '<svg data-testid="fake"><text>好了</text></svg>' });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain("好了");
    expect(host.textContent).not.toContain("正在渲染图解");
  });
});
