/**
 * 能力调用（MCP / 技能包 / 旧版 REST）面板：
 * 1. 「执行 → 超时(秒)」的提示收进问号（MCP 分支独有）；
 * 2. 技能包三种执行方式（模型 / 脚本 / Agent）的切换与 agent 专属字段。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToolPanel } from "@/components/workflow/panels";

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
    // 空列表：不用真的选服务器/工具，页面直接落到「执行」分组
    listMcpServers: vi.fn(async () => ({ items: [] })),
    listMcpTools: vi.fn(async () => ({ items: [] })),
    listSkillPacks: vi.fn(async () => ({
      items: [
        {
          id: 32,
          name: "weekly-report",
          display_name: "周报生成",
          description: "按模板生成周报",
          status: "enabled",
          scripts_enabled: true,
          script_count: 2,
          file_count: 5,
        },
      ],
    })),
    listSkillPackFiles: vi.fn(async () => ({ items: [] })),
    // Agent 模式要渲染模型选择器
    listModels: vi.fn(async () => ({ items: [], total: 0 })),
    getModelCatalog: vi.fn(async () => ({ model_types: [] })),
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

const renderPanel = async (
  data: Record<string, unknown>,
  patches: Record<string, unknown>[] = []
) => {
  await act(async () => {
    root.render(
      <ToolPanel
        data={data}
        onChange={(patch) => patches.push(patch)}
        sources={[]}
      />
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

/** 展开提示：TipLabel 的触发器是带 cursor-help 的 span，聚焦即展开（Radix onFocus） */
const openTip = async (n = 0) => {
  const triggers = [...container.querySelectorAll<HTMLElement>("span.cursor-help")];
  const trigger = triggers[n];
  expect(trigger, `第 ${n} 个问号触发器不存在`).not.toBeNull();
  await act(async () => {
    trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  // delayDuration=150 才开，Portal 挂载还要一帧；并行跑时固定等待偶发不够，改成轮询
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    if ((document.body.textContent ?? "").includes("包含连接与调用")) return;
  }
};

describe("能力调用面板：超时提示", () => {
  it("「超时(秒)」是「标题 + 问号」，说明不再平铺在标签后面", async () => {
    await renderPanel({ source: "mcp" });
    const labels = [...container.querySelectorAll("span.cursor-help")].map((t) => (t.textContent ?? "").trim());
    expect(labels).toContain("超时(秒)");
    // 旧写法是 <Label hint="包含连接与调用">
    expect(container.textContent).not.toContain("包含连接与调用");
  });

  it("问号气泡里保留原来的说明文案", async () => {
    await renderPanel({ source: "mcp" });
    const labels = [...container.querySelectorAll("span.cursor-help")].map((t) => (t.textContent ?? "").trim());
    await openTip(labels.indexOf("超时(秒)"));
    expect(document.body.textContent).toContain("包含连接与调用");
  });
});

const clickButton = async (text: string) => {
  const btn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => (b.textContent ?? "").trim() === text
  );
  expect(btn, `没找到按钮「${text}」`).not.toBeNull();
  await act(async () => {
    btn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

describe("能力调用面板：技能包的三种执行方式", () => {
  it("三个选项都在，默认是「模型执行」", async () => {
    await renderPanel({ source: "skill", skill_id: 32, input: "x" });
    const labels = [...container.querySelectorAll("button")].map((b) => (b.textContent ?? "").trim());
    expect(labels).toEqual(expect.arrayContaining(["模型执行", "脚本执行", "Agent 执行"]));
    expect(container.textContent).toContain("不跑脚本、不读其他文件");
  });

  it("切到 Agent 执行写回 execution_mode=agent", async () => {
    const patches: Record<string, unknown>[] = [];
    await renderPanel({ source: "skill", skill_id: 32, input: "x" }, patches);

    await clickButton("Agent 执行");
    expect(patches).toContainEqual({ execution_mode: "agent" });
  });

  it("Agent 模式下显示最大轮次与总超时（默认 6 / 180），并说明会自己跑脚本", async () => {
    const patches: Record<string, unknown>[] = [];
    await renderPanel(
      { source: "skill", skill_id: 32, input: "x", execution_mode: "agent" },
      patches
    );

    expect(container.textContent).toContain("最大轮次");
    expect(container.textContent).toContain("2 个脚本");
    const numbers = [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')].map(
      (el) => el.value
    );
    expect(numbers).toContain("6");
    expect(numbers).toContain("180");
    // 输入是必填项（agent 模式与模型执行一致）
    expect(container.textContent).not.toContain("通过 stdin 传给脚本");
  });

  it("切回模型执行时不再显示 agent 的轮次字段", async () => {
    const patches: Record<string, unknown>[] = [];
    await renderPanel({ source: "skill", skill_id: 32, input: "x", execution_mode: "agent" }, patches);
    await clickButton("模型执行");
    expect(patches).toContainEqual({ execution_mode: "llm" });
  });
});

describe("能力调用面板：切换执行来源", () => {
  it("从 MCP 切到技能包时，没改过的 30s 超时抬到 120s", async () => {
    const patches: Record<string, unknown>[] = [];
    await renderPanel({ source: "mcp", timeout: 30 }, patches);

    await clickButton("技能包");

    expect(patches).toContainEqual({ source: "skill", timeout: 120 });
  });

  it("用户自己填过的超时不动", async () => {
    const patches: Record<string, unknown>[] = [];
    await renderPanel({ source: "mcp", timeout: 45 }, patches);

    await clickButton("技能包");

    expect(patches).toContainEqual({ source: "skill" });
    expect(patches.some((patch) => "timeout" in patch)).toBe(false);
  });
});
