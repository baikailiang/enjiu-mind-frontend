/**
 * 导入配置组装：知识图谱 / 知识概览必须对音视频同样生效。
 *
 * 背景：音视频经 ASR 转写后同样有 Markdown 正文（深度视频模式还含画面描述），
 * 后端 `_build_knowledge_graph` 明确「不排除音视频」，能力清单里
 * `enable_kg` / `enable_overview` / `kg_model_id` / `overview_model_id`
 * 的 `applies_to` 也都写了四种模态。
 *
 * 但前端 `buildImportConfig` 把这几项写在了 `if (hasTextContent)` 分支里，
 * 而 `hasTextContent = hasDocument || hasImage` —— 只传音视频时整段被跳过，
 * 用户勾了「知识图谱」也不会进 payload，后端 `_kg_requested()` 读到的是空，
 * 于是音视频的转写文本根本没参与图谱抽取。这个文件就是钉住这个 bug 的。
 */
import { describe, expect, it } from "vitest";

import type { ImportCapability } from "@/lib/api";

import type { CapabilityMap } from "../capabilities";
import { defaultValues } from "../schema";
import type { WizardFile, WizardFormData } from "../types";
import { buildImportConfig } from "../utils";

function cap(key: string, appliesTo: string[]): ImportCapability {
  return {
    key,
    status: "implemented",
    value_type: "boolean",
    default: false,
    applies_to: appliesTo,
    description: "",
  };
}

/** 与后端 app/services/import_capabilities.py 的声明保持一致的子集 */
const CAPABILITIES: CapabilityMap = new Map(
  (
    [
      cap("chunkStrategy", ["document", "image"]),
      cap("semanticSensitivity", ["document", "image"]),
      cap("maxChunkSize", ["document", "image"]),
      cap("tableChunkSize", ["document", "image"]),
      cap("contentFormat", ["document"]),
      cap("enable_kg", ["document", "image", "audio", "video"]),
      cap("kg_model_id", ["document", "image", "audio", "video"]),
      cap("enable_overview", ["document", "image", "audio", "video"]),
      cap("overview_model_id", ["document", "image", "audio", "video"]),
      cap("timeInterval", ["audio", "video"]),
      cap("overlapTime", ["audio", "video"]),
      cap("advanced.asrModel", ["audio", "video"]),
      cap("advanced.speakerId", ["audio", "video"]),
      cap("advanced.videoMode", ["video"]),
      cap("advanced.videoSampleRate", ["video"]),
      cap("advanced.imageParse", ["document", "image"]),
      cap("advanced.vlmVendor", ["document", "image", "video"]),
      cap("advanced.vlmModel", ["document", "image", "video"]),
      // URL 侧（只取下面混传用例会用到的两个）
      cap("maxPages", ["url"]),
      cap("crawlDepth", ["url"]),
    ] as ImportCapability[]
  ).map((item) => [item.key, item]),
);

let seq = 0;
function file(type: WizardFile["type"], name: string): WizardFile {
  seq += 1;
  return { id: `f${seq}`, name, size: 1024, type };
}

function form(overrides: Partial<WizardFormData>): WizardFormData {
  return { ...defaultValues, ...overrides };
}

describe("buildImportConfig · 切片参数自动化", () => {
  it("文档导入不再携带任何切片参数，由后端自动决定", () => {
    const config = buildImportConfig(
      form({ files: [file("pdf", "方案.pdf")] }),
      CAPABILITIES
    );
    expect(config).not.toHaveProperty("chunkStrategy");
    expect(config).not.toHaveProperty("maxChunkSize");
    expect(config).not.toHaveProperty("tableChunkSize");
    expect(config).not.toHaveProperty("semanticSensitivity");
  });

  it("音视频只携带时间轴参数", () => {
    const config = buildImportConfig(
      form({ files: [file("audio", "讲座.mp3")] }),
      CAPABILITIES
    );
    expect(config.timeInterval).toBe(defaultValues.timeInterval);
    expect(config.overlapTime).toBe(defaultValues.overlapTime);
    expect(config).not.toHaveProperty("chunkStrategy");
  });
});

describe("buildImportConfig · 知识图谱与知识概览的模态覆盖", () => {
  it("只传音频时，勾选的知识图谱要进 config", () => {
    const config = buildImportConfig(
      form({
        files: [file("audio", "lecture.mp3")],
        enableKg: true,
        kgModelId: 7,
      }),
      CAPABILITIES,
    );
    expect(config.enable_kg).toBe(true);
    expect(config.kg_model_id).toBe(7);
  });

  it("只传视频时，勾选的知识图谱要进 config", () => {
    const config = buildImportConfig(
      form({
        files: [file("video", "lesson.mp4")],
        enableKg: true,
        kgModelId: 7,
      }),
      CAPABILITIES,
    );
    expect(config.enable_kg).toBe(true);
    expect(config.kg_model_id).toBe(7);
  });

  it("只传音视频时，关掉的知识概览要显式告知后端", () => {
    // 后端对 enable_overview 的约定是「不传 = 开启」，所以关掉时必须发 false，
    // 否则用户关了也没用
    const config = buildImportConfig(
      form({
        files: [file("audio", "a.wav"), file("video", "b.mp4")],
        enableOverview: false,
      }),
      CAPABILITIES,
    );
    expect(config.enable_overview).toBe(false);
  });

  it("只传音视频时，知识概览指定的模型要进 config", () => {
    const config = buildImportConfig(
      form({
        files: [file("video", "b.mp4")],
        enableOverview: true,
        overviewModelId: 9,
      }),
      CAPABILITIES,
    );
    expect(config.overview_model_id).toBe(9);
  });

  it("文档 / 图片路径不受影响（回归保护）", () => {
    const doc = buildImportConfig(
      form({ files: [file("pdf", "a.pdf")], enableKg: true }),
      CAPABILITIES,
    );
    expect(doc.enable_kg).toBe(true);

    const image = buildImportConfig(
      form({ files: [file("image", "a.png")], enableKg: true }),
      CAPABILITIES,
    );
    expect(image.enable_kg).toBe(true);
  });

  it("关闭知识图谱时显式告诉后端", () => {
    const config = buildImportConfig(
      form({ files: [file("audio", "a.mp3")], enableKg: false }),
      CAPABILITIES,
    );
    // 后端「不传 = 开启」，关闭时必须发 false
    expect(config.enable_kg).toBe(false);
    expect(config).not.toHaveProperty("kg_model_id");
  });

  it("音视频专属参数照旧发送（确认没被改动波及）", () => {
    const config = buildImportConfig(
      form({ files: [file("video", "a.mp4")], timeInterval: 20, overlapTime: 3 }),
      CAPABILITIES,
    );
    expect(config.timeInterval).toBe(20);
    expect(config.overlapTime).toBe(3);
    // 默认走深度模式（零配置导入时自动开启画面理解），这里只确认字段照发不丢
    expect((config.advanced as Record<string, unknown>).videoMode).toBe(
      defaultValues.advanced.videoMode,
    );
  });

  it("纯链接导入不能带图谱键（后端 URL 白名单里没有，带了会 400）", () => {
    const config = buildImportConfig(
      form({ files: [], url: "https://example.com/a", enableKg: true }),
      CAPABILITIES,
    );
    expect(config).not.toHaveProperty("enable_kg");
    expect(config).not.toHaveProperty("enable_overview");
  });

  it("问答对文档同样能带图谱与概览（它也有 Markdown 正文）", () => {
    const config = buildImportConfig(
      form({ files: [file("text", "qa.txt")], enableKg: true, enableOverview: false }),
      CAPABILITIES,
      "qa",
    );
    expect(config.contentFormat).toBe("qa");
    expect(config.enable_kg).toBe(true);
    expect(config.enable_overview).toBe(false);
  });

  it("链接 + 音视频混传时，图谱键照发（后端按来源切开，文件侧认它）", () => {
    const config = buildImportConfig(
      form({
        files: [file("audio", "a.mp3")],
        url: "https://example.com/feed",
        enableKg: true,
      }),
      CAPABILITIES,
    );
    expect(config.enable_kg).toBe(true);
    // URL 侧参数也在，两条链路各取所需
    expect(config.maxPages).toBe(defaultValues.maxPages);
  });
});
