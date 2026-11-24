/**
 * 模型中心表单：**手填模型名的入口应当对三类模型都关闭**。
 *
 * 为什么值得测：模型名不是自由文本 —— 服务端要按「厂商 + 模型名」去厂商目录里
 * 查向量维度、判断思考参数怎么设（kimi-k3 不支持 thinking_budget、
 * glm-5.3 只接受 enable_thinking=true…）。目录外的名字要么被 400 挡回来，
 * 要么被静默降级，用户看到的和实际跑的不是一回事。
 *
 * 弹窗走 Radix Portal，SSR 截不到图，所以用 jsdom 渲染来锁这个行为。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ModelDialog } from "@/components/models/model-dialog";
import type { ModelTypeCatalog, ModelType } from "@/types/model";

function catalogOf(value: ModelType): ModelTypeCatalog {
  return {
    value,
    label: value,
    description: "",
    allow_local: value === "embedding",
    vendors: [
      {
        value: "qwen",
        label: "阿里百炼",
        models: [
          { value: "qwen3.8-max", label: "qwen3.8-max（效果最好）" },
          { value: "qwen3.8-flash", label: "qwen3.8-flash（最快）" },
        ],
        api_base_template: "",
        api_base_vars: [],
      },
    ],
    local_models: [],
    local_api_base_placeholder: "",
  } as unknown as ModelTypeCatalog;
}

const TYPES: ModelType[] = ["embedding", "vlm", "llm"];

/**
 * 传一个 editing 记录，让表单直接落到「已选厂商」的状态 ——
 * 否则停在上一步「请先选择云厂商」，模型下拉根本没渲染，断言会假通过。
 * 模型名故意用一个**不在候选里**的名字，正好覆盖「存量目录外模型」这条路径。
 */
function editingOf(type: ModelType) {
  return {
    id: 1,
    name: "存量模型",
    model_type: type,
    deploy_type: "cloud",
    vendor: "qwen",
    model_name: "qwen-legacy-not-in-catalog",
    api_base: "https://x.aliyuncs.com/compatible-mode/v1",
    dimension: type === "embedding" ? 1024 : null,
    is_default: false,
    enabled: true,
    remark: "",
  } as unknown as import("@/types/model").AiModel;
}

describe("模型中心表单 · 手填模型名入口", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it.each(TYPES)("%s：不出现「手动填写」入口，模型名只能从候选里选", async (type) => {
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <ModelDialog
          open
          onOpenChange={() => undefined}
          catalog={catalogOf(type)}
          editing={editingOf(type)}
          isFirstOfType
          existing={[]}
          isSuperuser={false}
          onSaved={() => undefined}
        />,
      );
    });

    const text = document.body.textContent ?? "";
    expect(text).not.toContain("手动填写");
    expect(text).not.toContain("以上都不是");
    // 手填输入框也不该出现
    expect(document.querySelector('input[aria-label="模型名"]')).toBeNull();
    // 但候选下拉要在，否则用户无路可走
    expect(document.querySelector('[aria-label="模型"]')).not.toBeNull();
    // 且存量那个目录外的名字要被摆出来（否则 Select 的值找不到对应项会变空白）
    expect(text).toContain("qwen-legacy-not-in-catalog");
    expect(text).toContain("当前模型");
  });
});
