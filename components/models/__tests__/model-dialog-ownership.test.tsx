/**
 * 模型弹窗的**归属与共享**这一段。
 *
 * 背景：加隔离之前模型是全局资源 —— 任一组织的管理员新建一条，其余组织的列表里
 * 立刻出现它、并且能用它调模型，等于把自家密钥共享给了全平台。现在的口径是
 * 「默认归本组织 + 显式勾选才能共享」，而「显式勾选」这个入口**只有超管有**。
 *
 * 这组用例锁三件事：
 * 1. 非超管看不到「共享给全平台」开关（后端也会 403，但不该先把开关亮出来）；
 * 2. 超管看到开关且**默认关**，打开后给出「地址与密钥对所有组织可见」的警告；
 * 3. 提交时的 `share_platform` 与开关一致 —— 关着是 false（落本组织），
 *    开着才是 true。
 *
 * 用**本地部署的向量模型**这一支来跑提交：它不需要选厂商和模型名（预置值直接填好），
 * 用例因此可以把注意力放在归属那一段上，不必去驱动 Radix 的两个下拉。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ModelDialog } from "@/components/models/model-dialog";
import type { AiModel, ModelTypeCatalog } from "@/types/model";

const { createModelMock, updateModelMock } = vi.hoisted(() => ({
  // 形参写成 unknown 而不是留空：留空的话 mock.calls 是 [] 元组，
  // 取 mock.calls[0][0] 会在 tsc 下报「Tuple type '[]' has no element at index 0」
  createModelMock: vi.fn((payload: unknown) => Promise.resolve({})),
  updateModelMock: vi.fn((id: number, payload: unknown) => Promise.resolve({})),
}));

vi.mock("@/lib/api", () => ({
  // 弹窗只用它做 `err instanceof ApiError` 判断
  ApiError: class ApiError extends Error {},
  createModel: createModelMock,
  updateModel: updateModelMock,
}));

/**
 * 本地部署的向量模型目录：`local_models` 非空，打开弹窗就能直接保存
 * （模型名与地址走 localPreset，API Key 在本地那一支不渲染也不需要填）。
 */
function localEmbeddingCatalog(): ModelTypeCatalog {
  return {
    value: "embedding",
    label: "向量模型",
    description: "",
    allow_local: true,
    vendors: [],
    local_models: [
      { value: "bge-m3", label: "bge-m3（推荐，多语言）", dimension: 1024 },
    ],
    local_api_base_placeholder: "http://127.0.0.1:9997/v1",
  } as unknown as ModelTypeCatalog;
}

function editingOf(scope: "platform" | "tenant", overrides: Partial<AiModel> = {}) {
  return {
    id: 9,
    name: "待编辑的模型",
    model_type: "embedding",
    deploy_type: "cloud",
    vendor: "qwen",
    model_name: "text-embedding-v3",
    api_base: "https://x.aliyuncs.com/compatible-mode/v1",
    api_key_masked: "********abcd",
    has_api_key: true,
    dimension: 1024,
    is_default: false,
    enabled: true,
    remark: "",
    tenant_id: scope === "platform" ? 0 : 1,
    scope,
    owner_id: 2,
    visibility: "PUBLIC_TENANT",
    scope_id: null,
    can_manage: true,
    created_at: "",
    updated_at: "",
    ...overrides,
  } as unknown as AiModel;
}

/**
 * 初始 render 必须包在 `act` 里：React 19 下裸调 `root.render()` 不会同步刷新，
 * `await act(async () => {})` 之后再断言会拿到一个空文档（用例假失败）。
 */
async function render(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
}

function text(): string {
  return document.body.textContent ?? "";
}

function buttonByText(label: string): HTMLButtonElement {
  const hit = Array.from(document.querySelectorAll("button")).find(
    (b) => (b.textContent ?? "").trim() === label,
  );
  if (!hit) throw new Error(`找不到按钮：${label}`);
  return hit as HTMLButtonElement;
}

describe("模型弹窗 · 归属与共享", () => {
  beforeEach(() => {
    createModelMock.mockClear();
    updateModelMock.mockClear();
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("非超管：不给「共享给全平台」入口，明确写出归属是本组织私有", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={null}
        isFirstOfType
        existing={[]}
        isSuperuser={false}
        onSaved={() => undefined}
      />,
    );

    expect(document.querySelector("#model-share-platform")).toBeNull();
    // 「共享给全平台所有组织」是超管那一支的开关标签，非超管这里不该出现
    expect(text()).not.toContain("共享给全平台所有组织");
    expect(text()).toContain("本组织私有");
    expect(text()).toContain("其他组织完全看不到");
  });

  it("超管：开关在、且默认关闭（默认关 = 落本组织）", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={null}
        isFirstOfType
        existing={[]}
        isSuperuser
        onSaved={() => undefined}
      />,
    );

    const sw = document.querySelector<HTMLButtonElement>("#model-share-platform");
    expect(sw).not.toBeNull();
    expect(sw!.getAttribute("aria-checked")).toBe("false");
    expect(text()).toContain("关闭（默认）：只属于你当前所在的组织");
  });

  it("超管打开开关：给出「地址与密钥对所有组织可见」的警告", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={null}
        isFirstOfType
        existing={[]}
        isSuperuser
        onSaved={() => undefined}
      />,
    );

    const sw = document.querySelector<HTMLButtonElement>("#model-share-platform")!;
    await act(async () => {
      sw.click();
    });

    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(text()).toContain("建成平台级");
    expect(text()).toContain("接口地址与密钥对所有组织可见");
  });

  it("非超管提交：payload 带 share_platform=false（落本组织）", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={null}
        isFirstOfType
        existing={[]}
        isSuperuser={false}
        onSaved={() => undefined}
      />,
    );

    await act(async () => {
      buttonByText("保存").click();
    });

    expect(createModelMock).toHaveBeenCalledTimes(1);
    const payload = createModelMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.share_platform).toBe(false);
    // 可见性默认与存量行为一致：本组织公开
    expect(payload.visibility).toBe("PUBLIC_TENANT");
    // 非 SCOPE 不该带 scope_id
    expect(payload.scope_id).toBeUndefined();
  });

  it("超管勾选后提交：payload 带 share_platform=true（建成平台级）", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={null}
        isFirstOfType
        existing={[]}
        isSuperuser
        onSaved={() => undefined}
      />,
    );

    await act(async () => {
      document.querySelector<HTMLButtonElement>("#model-share-platform")!.click();
    });
    await act(async () => {
      buttonByText("保存").click();
    });

    expect(createModelMock).toHaveBeenCalledTimes(1);
    expect(
      (createModelMock.mock.calls[0][0] as Record<string, unknown>).share_platform,
    ).toBe(true);
  });

  it("编辑平台级记录：归属只读展示为「平台级」，不给改归属的开关", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={editingOf("platform")}
        isFirstOfType={false}
        existing={[editingOf("platform")]}
        isSuperuser
        onSaved={() => undefined}
      />,
    );

    expect(document.querySelector("#model-share-platform")).toBeNull();
    expect(text()).toContain("平台级");
    expect(text()).toContain("全平台所有组织都能看到并使用它");
    // 归属创建后不可改，这一句必须在
    expect(text()).toContain("归属创建后不可更改");
  });

  it("编辑本组织记录：归属只读展示为「本组织」", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={editingOf("tenant")}
        isFirstOfType={false}
        existing={[editingOf("tenant")]}
        isSuperuser={false}
        onSaved={() => undefined}
      />,
    );

    expect(text()).toContain("本组织私有：其他组织看不到、也用不到它");
    expect(text()).toContain("归属创建后不可更改");
  });

  it("编辑提交：payload 里**没有** share_platform（归属不是一个可编辑字段）", async () => {
    await render(
      <ModelDialog
        open
        onOpenChange={() => undefined}
        catalog={localEmbeddingCatalog()}
        editing={editingOf("tenant")}
        isFirstOfType={false}
        existing={[editingOf("tenant")]}
        isSuperuser
        onSaved={() => undefined}
      />,
    );

    await act(async () => {
      buttonByText("保存").click();
    });

    expect(updateModelMock).toHaveBeenCalledTimes(1);
    const payload = updateModelMock.mock.calls[0][1] as Record<string, unknown>;
    expect("share_platform" in payload).toBe(false);
    expect(payload.visibility).toBe("PUBLIC_TENANT");
  });
});
