import { z } from "zod";
import type { WizardFormData } from "./types";

const fileSchema = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number(),
  // 与 types.ts 的 FileType 保持一致
  type: z.enum([
    "pdf",
    "word",
    "ppt",
    "sheet",
    "text",
    "image",
    "audio",
    "video",
    "unknown",
  ]),
  preview: z.string().optional(),
  rawFile: z.any().optional(),
});

export const wizardSchema = z
  .object({
    files: z.array(fileSchema),
    url: z.string().default(""),
    crawlDepth: z.number().min(1).max(5).default(2),
    includeAttachments: z.boolean().default(false),
    syncFrequency: z.enum(["manual", "daily", "weekly", "monthly"]).default("manual"),
    maxPages: z.number().min(1).max(10000).default(500),
    includePaths: z.string().default(""),
    excludePaths: z.string().default(""),
    attachmentFormats: z.array(z.enum(["pdf", "ppt", "word", "excel", "image"])).default([]),
    fileSizeMin: z.number().min(0).max(100).default(0),
    fileSizeMax: z.number().min(0).max(100).default(100),
    etagCheck: z.boolean().default(false),
    requestInterval: z.number().min(0).max(10000).default(500),
    intent: z.enum([
      "academic",
      "industry",
      "industry_education",
      "policy",
      "multimodal",
      "general",
    ]),
    advanced: z.object({
      // 文档配图的深度理解方式，可多选；空数组表示不做深度理解（只保留图上
      // 可直接提取的文字）。取值需与后端 picture_understanding.MODE_* 一致
      imageParse: z.array(z.enum(["visual_semantic", "chart_data"])).default([
        "visual_semantic",
        "chart_data",
      ]),
      asrModel: z.enum(["standard", "advanced"]).default("advanced"),
      speakerId: z.boolean().default(true),
      videoMode: z.enum(["fast", "deep"]).default("deep"),
      videoSampleRate: z.number().min(1).max(30).default(2),
      vlmVendor: z.string().min(1).default("qwen"),
      // 视觉模型名；空串表示「服务端默认」，由后端为该厂商配置的模型决定。
      // 不校验取值：候选来自模型中心，用户还能手填接入点 ID 这类标识符
      vlmModel: z.string().default(""),
    }),
    chunkStrategy: z.enum(["auto", "semantic", "structure", "timeline"]).default("auto"),
    semanticSensitivity: z.enum(["high", "medium", "low"]).default("medium"),
    maxChunkSize: z.number().min(1).max(2000).default(512),
    tableChunkSize: z.number().min(100).max(4000).default(4000),
    timeInterval: z.number().min(5).max(300).default(30),
    overlapTime: z.number().min(0).max(60).default(5),
    // 知识图谱开关：默认开启；关闭时显式提交 enable_kg: false
    enableKg: z.boolean().default(true),
    enableOverview: z.boolean().default(true),
    overviewModelId: z.number().nullable().default(null),
    kgModelId: z.number().nullable().default(null),
  })
  .refine((data) => data.files.length > 0 || data.url.trim().length > 0, {
    message: "请至少上传一个文件或输入一个网页链接",
    path: ["files"],
  });

export const defaultValues: WizardFormData = {
  files: [],
  url: "",
  crawlDepth: 2,
  includeAttachments: false,
  syncFrequency: "manual",
  maxPages: 500,
  includePaths: "",
  excludePaths: "",
  attachmentFormats: [],
  fileSizeMin: 0,
  fileSizeMax: 100,
  etagCheck: false,
  requestInterval: 500,
  intent: "general",
  advanced: {
    // 上传即执行：默认开启视觉语义描述 + 图表数据还原；
    // 若模型中心没有默认视觉模型，向导初始化时会自动关闭这两项并降级视频模式。
    imageParse: ["visual_semantic", "chart_data"],
    asrModel: "advanced",
    speakerId: true,
    videoMode: "deep",
    videoSampleRate: 2,
    vlmVendor: "qwen",
    vlmModel: "",
  },
  chunkStrategy: "auto",
  semanticSensitivity: "medium",
  maxChunkSize: 512,
  tableChunkSize: 4000,
  timeInterval: 30,
  overlapTime: 5,
  enableKg: true,
  enableOverview: true,
  overviewModelId: null,
  kgModelId: null,
};
