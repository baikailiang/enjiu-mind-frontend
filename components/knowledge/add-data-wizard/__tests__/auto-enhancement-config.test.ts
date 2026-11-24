/**
 * 零配置导入的增强配置：只认默认模型，缺哪个就跳过对应能力。
 *
 * 文件夹批量上传不走向导，走的是 `buildAutoEnhancementConfig`。它必须和向导的
 * 默认值保持同一口径，否则同一个知识库里「上传文件」与「上传文件夹」得到的
 * 解析结果会不一样。
 */
import { describe, expect, it } from "vitest";

import { defaultValues } from "../schema";
import { buildAutoEnhancementConfig } from "../utils";

describe("buildAutoEnhancementConfig", () => {
  it("有默认视觉模型与深度思考模型时，自动开启全部增强", () => {
    const config = buildAutoEnhancementConfig({
      vlm: { vendor: "qwen", modelName: "qwen-vl-max" },
      llmModelId: 7,
    });

    expect(config.enable_kg).toBe(true);
    expect(config.kg_model_id).toBe(7);
    expect(config.enable_overview).toBe(true);
    expect(config.overview_model_id).toBe(7);
    expect(config.advanced).toMatchObject({
      imageParse: defaultValues.advanced.imageParse,
      videoMode: defaultValues.advanced.videoMode,
      vlmVendor: "qwen",
      vlmModel: "qwen-vl-max",
      asrModel: defaultValues.advanced.asrModel,
      speakerId: defaultValues.advanced.speakerId,
    });
  });

  it("没有默认视觉模型：关掉识图与视频画面理解，其余照旧", () => {
    const config = buildAutoEnhancementConfig({ vlm: null, llmModelId: 7 });

    expect(config.advanced).toMatchObject({
      imageParse: [],
      videoMode: "fast",
    });
    expect(config.advanced).not.toHaveProperty("vlmVendor");
    expect(config.advanced).not.toHaveProperty("vlmModel");
    expect(config.enable_kg).toBe(true);
  });

  it("没有默认深度思考模型：图谱与概览都显式关闭", () => {
    const config = buildAutoEnhancementConfig({
      vlm: { vendor: "qwen", modelName: "qwen-vl-max" },
      llmModelId: null,
    });

    // 后端约定「不传 enable_kg = 开启」，没有模型时必须显式关闭
    expect(config.enable_kg).toBe(false);
    expect(config).not.toHaveProperty("kg_model_id");
    // 后端约定「不传 = 开启」，跳过时必须显式发 false
    expect(config.enable_overview).toBe(false);
    expect(config).not.toHaveProperty("overview_model_id");
  });
});
