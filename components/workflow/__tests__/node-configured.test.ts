/**
 * 节点「已配置 / 待配置」判定（画布徽标与配置抽屉头部共用 `isNodeConfigured`）。
 *
 * 这两条都是真机测出来的偏差：
 * - LLM 选「视觉理解」+ 加图片、没写文字提示词时仍显示「待配置」，而后端其实允许
 *   纯图片请求（`executors/llm.py` 只在「无 system、无 prompt、无图片」时才报错）；
 * - 结束节点默认带一行 `result` 但值为空，卡片显示「已配置」，运行后结果却是空字符串。
 */
import { describe, expect, it } from "vitest";

import { isNodeConfigured, NODE_TYPE_MAP } from "@/components/workflow/constants";

describe("节点配置状态：LLM", () => {
  it("新建 LLM 节点不预填系统提示词", () => {
    const data = NODE_TYPE_MAP["llm"].defaultData() as Record<string, unknown>;
    expect(data.system_prompt).toBe("");
    expect(isNodeConfigured("llm", data)).toBe(false);
  });

  it("只选了模型 + 加了图片（视觉理解场景）也算已配置", () => {
    expect(
      isNodeConfigured("llm", { model: "qwen3.8-max", images: ["https://x/a.png"] })
    ).toBe(true);
  });

  it("只写了系统提示词也算已配置（后端允许）", () => {
    expect(isNodeConfigured("llm", { model: "m", system_prompt: "你是助手" })).toBe(true);
  });

  it("只有模型、没有任何输入来源 → 待配置", () => {
    expect(isNodeConfigured("llm", { model: "m" })).toBe(false);
  });

  it("图片数组是空数组不算输入", () => {
    expect(isNodeConfigured("llm", { model: "m", images: [] })).toBe(false);
  });
});

describe("节点配置状态：结束节点", () => {
  it("输出项存在但值为空 → 待配置（避免「看起来配好了、结果却是空串」）", () => {
    expect(isNodeConfigured("end", { outputs: [{ name: "result", value: "" }] })).toBe(false);
  });

  it("选了上游变量或写了字面量 → 已配置", () => {
    expect(
      isNodeConfigured("end", { outputs: [{ name: "result", value: "{{#llm_1.text#}}" }] })
    ).toBe(true);
    expect(isNodeConfigured("end", { outputs: [{ name: "ok", value: "固定值" }] })).toBe(true);
  });

  it("没有任何输出项 → 待配置", () => {
    expect(isNodeConfigured("end", { outputs: [] })).toBe(false);
  });
});
