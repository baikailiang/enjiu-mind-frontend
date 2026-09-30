/**
 * MindmapView 的渲染测试（不依赖 markmap 真的画出图）。
 *
 * 覆盖用户直接反馈的两个问题：
 * 1. 画布太小 —— 高度必须是**固定值**，不能跟视口缩
 *    （之前写 min(58vh,34rem)，笔记本上 58vh≈445px，和旧的 26rem=416px 几乎没差）
 * 2. 右上角的「放大」按钮看不到 —— 之前靠 group-hover 浮出，
 *    但 markmap 的 SVG 铺满整块、悬停拿不到，用户根本看不见
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// markmap 在 jsdom 里画不出图（依赖真实布局计算），这里让它直接失败 ——
// 组件本身是 catch 住的，不影响按钮和画布的渲染
vi.mock("markmap-lib", () => ({ Transformer: class {} }));
vi.mock("markmap-view", () => ({ Markmap: { create: () => { throw new Error("jsdom"); } } }));

import { MindmapView } from "@/components/knowledge/mindmap-view";

describe("MindmapView 布局", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  async function render() {
    const root = createRoot(host);
    await act(async () => {
      root.render(<MindmapView markdown={"# 主题\n- 分支"} />);
    });
    return root;
  }

  it("画布高度是固定值，不跟视口缩", async () => {
    await render();
    const svg = host.querySelector("svg");
    expect(svg).not.toBeNull();
    const cls = svg!.getAttribute("class") ?? "";
    expect(cls).toContain("h-[40rem]");
    // 不能再出现 vh 参与的高度 —— 小屏上会被压回去
    expect(cls).not.toContain("vh");
  });

  it("「放大」按钮直接可见（不靠悬停浮出）", async () => {
    await render();
    const btn = host.querySelector("button");
    expect(btn).not.toBeNull();
    expect(btn!.getAttribute("aria-label")).toBe("放大思维导图");

    const cls = btn!.getAttribute("class") ?? "";
    // 不能有 opacity-0（那正是用户看不到的原因）
    expect(cls).not.toContain("opacity-0");
    expect(cls).not.toContain("group-hover");
    // 要压在 SVG 之上
    expect(cls).toContain("z-10");
  });

  it("点一下放大，画布变高、按钮文案变「还原」", async () => {
    const root = await render();
    const btn = host.querySelector("button")!;
    await act(async () => {
      btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const svg = host.querySelector("svg")!;
    expect(svg.getAttribute("class")).toContain("h-[78vh]");
    expect(host.querySelector("button")!.getAttribute("aria-label")).toBe("还原思维导图大小");

    await act(async () => {
      root.unmount();
    });
  });
});
