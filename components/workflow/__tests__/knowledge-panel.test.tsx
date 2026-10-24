/**
 * 知识库检索面板：检索语句那一行的「标题 + 问号」提示。
 *
 * 锁的是「飘层里到底写了什么」——这段说明是纯展示内容，没有测试兜着，
 * 改文案时很容易顺手把它挪回行内（本项目之前就是这么退回去的）。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KnowledgePanel } from "@/components/workflow/panels";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverMock;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listKnowledgeBases: vi.fn(async () => ({
      items: [{ id: 12, name: "PRIVATE-校医院就诊与报销" }],
    })),
  };
});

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
});

const flush = async (ms = 0) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

const renderPanel = async () => {
  await act(async () => {
    root.render(
      <KnowledgePanel
        data={{ kb_id: 12, query: "{{#start_1.query#}}", top_k: 5 }}
        onChange={() => {}}
        sources={[]}
      />
    );
  });
  // 知识库下拉是动态 import 之后才填的，等它落地（避免断言停在加载态）
  for (let i = 0; i < 20; i++) {
    if ((container.textContent ?? "").includes("检索语句")) return;
    await flush();
  }
};

/** 展开提示：TipLabel 的触发器是带 cursor-help 的 span，聚焦即展开（Radix onFocus） */
const openTip = async () => {
  const trigger = container.querySelector<HTMLElement>("span.cursor-help");
  expect(trigger, "检索语句标题上没有问号触发器").not.toBeNull();
  expect(trigger!.querySelector("svg"), "提示触发器上没渲染问号图标").not.toBeNull();
  await act(async () => {
    trigger!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  // delayDuration=150 才开，Portal 挂载还要一帧；全量跑时（并行文件多）固定 300ms
  // 偶尔不够 —— 之前在 18 文件时稳过，加到 19 个文件就出现过一次气泡没挂上。
  // 所以改成「轮询到出现为止」，上限 1s，避免整体测试变慢。
  for (let i = 0; i < 10; i++) {
    await flush(100);
    if ((document.body.textContent ?? "").includes("拿去库里比对的文本")) return;
  }
};

describe("知识库检索面板：检索语句提示", () => {
  it("标题是「检索语句 / 查询变量」，不再把说明挂在标签后面", async () => {
    await renderPanel();
    expect(container.textContent).toContain("检索语句 / 查询变量");
    // 行内旧提示已撤掉，避免和问号里的说明重复
    expect(container.textContent).not.toContain("点 {} 引用上游变量");
  });

  it("问号里说明检索语句的语义、变量引用写法和手打节点 ID 的坑", async () => {
    await renderPanel();
    await openTip();
    const tip = document.body.textContent ?? "";
    expect(tip).toContain("拿去库里比对的文本");
    // 这段「只被向量化…怎么回答交给下游」属于对检索语义的解释，已按要求删除
    expect(tip).not.toContain("只被向量化");
    expect(tip).not.toContain("怎么回答交给下游");
    expect(tip).toContain("{{#start_1.query#}}");
    expect(tip).toContain("退换货政策 {{#start_1.product#}}");
    expect(tip).toContain("别手打节点");
    expect(tip).toContain("引用不存在的变量会直接报错");
  });
});
