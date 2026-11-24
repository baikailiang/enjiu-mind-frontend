/**
 * 深度思考模型列表的共享加载器：
 * - 挂载后先进入 loading，成功后才展示模型；
 * - 多个面板共用同一次请求 / 同一份缓存；
 * - 拉取失败会给出错误，重试可以恢复。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ listModels: vi.fn() }));
vi.mock("@/lib/api", () => apiMock);

import type { AiModel } from "@/types/model";

type HookModule = typeof import("../use-llm-models");

const mounted: { container: HTMLDivElement; root: Root }[] = [];

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  apiMock.listModels.mockReset();
});

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => item.root.unmount());
    item.container.remove();
  }
});

const enabledModel = {
  id: 1,
  name: "DeepSeek · deepseek-flash",
  model_name: "deepseek-flash",
  enabled: true,
} as AiModel;

const disabledModel = {
  id: 2,
  name: "停用模型",
  model_name: "disabled",
  enabled: false,
} as AiModel;

/** 每个用例重新 import 一次模块，拿到全新的模块级缓存 */
async function loadHook(): Promise<HookModule> {
  vi.resetModules();
  return import("../use-llm-models");
}

function makeHarness(useLlmModels: HookModule["useLlmModels"]) {
  return function Harness() {
    const { models, loading, error, reload } = useLlmModels();
    return (
      <div>
        <span data-testid="status">
          {loading
            ? "loading"
            : error
              ? `error:${error}`
              : models.map((m) => m.name).join("|") || "empty"}
        </span>
        <button type="button" onClick={reload}>
          reload
        </button>
      </div>
    );
  };
}

async function render(useLlmModels: HookModule["useLlmModels"]) {
  const Harness = makeHarness(useLlmModels);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ container, root });
  await act(async () => {
    root.render(<Harness />);
  });
  return container;
}

function status(container: HTMLElement): string {
  return container.querySelector('[data-testid="status"]')?.textContent ?? "";
}

describe("useLlmModels", () => {
  it("先 loading，成功后只展示启用的模型", async () => {
    const { useLlmModels } = await loadHook();
    let resolve!: (value: unknown) => void;
    apiMock.listModels.mockReturnValue(new Promise((r) => (resolve = r)));

    const el = await render(useLlmModels);
    expect(status(el)).toBe("loading");

    await act(async () => {
      resolve({ items: [enabledModel, disabledModel], total: 2 });
    });

    expect(status(el)).toBe("DeepSeek · deepseek-flash");
  });

  it("多个面板共用同一次请求，后续挂载直接吃缓存", async () => {
    const { useLlmModels } = await loadHook();
    apiMock.listModels.mockResolvedValue({
      items: [enabledModel],
      total: 1,
    });

    const first = await render(useLlmModels);
    expect(status(first)).toBe("DeepSeek · deepseek-flash");
    expect(apiMock.listModels).toHaveBeenCalledTimes(1);

    const second = await render(useLlmModels);
    expect(status(second)).toBe("DeepSeek · deepseek-flash");
    // 第二次挂载没有再打接口
    expect(apiMock.listModels).toHaveBeenCalledTimes(1);
  });

  it("失败后展示错误，重试能恢复", async () => {
    const { useLlmModels } = await loadHook();
    apiMock.listModels.mockRejectedValueOnce(new Error("模型中心不可用"));

    const el = await render(useLlmModels);
    expect(status(el)).toContain("error:");

    apiMock.listModels.mockResolvedValueOnce({
      items: [enabledModel],
      total: 1,
    });
    const reload = Array.from(el.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "reload",
    );
    await act(async () => reload!.click());

    expect(status(el)).toBe("DeepSeek · deepseek-flash");
    expect(apiMock.listModels).toHaveBeenCalledTimes(2);
  });
});
