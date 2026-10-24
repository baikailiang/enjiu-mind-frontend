/**
 * 问题分类面板的展示测试。
 *
 * 锁「配置建议」这句文案：真机验证过——模型被要求「从给定类别中选最匹配的一个」，
 * 没有「其他」类别时，连「你好，在吗」都会被硬塞进某个业务分支（实测分到了「查订单」）。
 * 这句话是纯引导，删了不影响逻辑，但删了用户就不知道要加兜底类别。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassifierPanel } from "@/components/workflow/panels";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listModels: vi.fn(async () => ({ items: [], total: 0 })),
    getModelCatalog: vi.fn(async () => ({ model_types: [] })),
  };
});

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
});

const renderPanel = async () => {
  await act(async () => {
    root.render(
      <ClassifierPanel
        data={{
          query: "{{#start_1.q#}}",
          classes: [{ id: "order", name: "查订单", description: "问物流" }],
          provider: "",
          model: "",
        }}
        onChange={() => {}}
        sources={[]}
      />
    );
  });
  // 模型选择器是动态 import 加载的，放过几轮宏任务再断言
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

describe("问题分类面板", () => {
  it("给出「加一个其他类别兜住无关问题」的配置建议", async () => {
    await renderPanel();

    expect(container.textContent).toContain("建议加一个「其他」类别");
    expect(container.textContent).toContain("无关问题会落进它");
  });

  it("类别与分支标识正常展示（改名字不影响已连线的 case-id）", async () => {
    await renderPanel();

    // 类别名是 <input value>，不进 textContent，要看 value
    const nameInput = container.querySelector<HTMLInputElement>('input[placeholder="分类名称"]');
    expect(nameInput?.value).toBe("查订单");
    expect(container.textContent).toContain("case-order");
  });
});
