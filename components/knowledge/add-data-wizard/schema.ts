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
      // 文档配图的深度理解方式，可多选；空数组表示只做 OCR 取字。
      // 取值需与后端 picture_understanding.MODE_* 一致
      imageParse: z.array(z.enum(["visual_semantic", "chart_data"])).default([]),
      asrModel: z.enum(["standard", "advanced"]).default("standard"),
      speakerId: z.boolean().default(false),
      videoMode: z.enum(["fast", "deep"]).default("fast"),
      videoSampleRate: z.number().min(1).max(30).default(2),
      vlmVendor: z.string().min(1).default("qwen"),
    }),
    chunkStrategy: z.enum(["semantic", "timeline", "fixed", "qa"]).default("semantic"),
    semanticSensitivity: z.enum(["high", "medium", "low"]).default("medium"),
    maxChunkSize: z.number().min(1).max(2000).default(512),
    timeInterval: z.number().min(5).max(300).default(30),
    overlapTime: z.number().min(0).max(60).default(5),
    segmentLength: z.number().min(100).max(2000).default(512),
    overlapChars: z.number().min(0).max(200).default(50),
    qaMode: z.enum(["auto", "marker", "dialogue"]).default("auto"),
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
    imageParse: [],
    asrModel: "standard",
    speakerId: false,
    videoMode: "fast",
    videoSampleRate: 2,
    vlmVendor: "qwen",
  },
  chunkStrategy: "semantic",
  semanticSensitivity: "medium",
  maxChunkSize: 512,
  timeInterval: 30,
  overlapTime: 5,
  segmentLength: 512,
  overlapChars: 50,
  qaMode: "auto",
};
