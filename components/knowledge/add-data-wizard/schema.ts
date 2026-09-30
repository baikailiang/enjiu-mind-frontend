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
      imageParse: z.array(z.enum(["visual_semantic", "chart_data"])).default([]),
      asrModel: z.enum(["standard", "advanced"]).default("standard"),
      speakerId: z.boolean().default(false),
      videoMode: z.enum(["fast", "deep"]).default("fast"),
      videoSampleRate: z.number().min(1).max(30).default(2),
      vlmVendor: z.string().min(1).default("qwen"),
      // 视觉模型名；空串表示「服务端默认」，由后端为该厂商配置的模型决定。
      // 不校验取值：候选来自模型中心，用户还能手填接入点 ID 这类标识符
      vlmModel: z.string().default(""),
    }),
    chunkStrategy: z.enum(["semantic", "timeline", "fixed"]).default("semantic"),
    semanticSensitivity: z.enum(["high", "medium", "low"]).default("medium"),
    maxChunkSize: z.number().min(1).max(2000).default(512),
    timeInterval: z.number().min(5).max(300).default(30),
    overlapTime: z.number().min(0).max(60).default(5),
    segmentLength: z.number().min(100).max(2000).default(512),
    overlapChars: z.number().min(0).max(200).default(50),
    // 知识图谱开关：默认关。开启时提交 enable_kg: true
    enableKg: z.boolean().default(false),
    enableOverview: z.boolean().default(true),
    overviewModelId: z.number().nullable().default(null),
    kgModelId: z.number().nullable().default(null),
    // 可见范围：默认全校公开（升级前行为）；SCOPE 必须带 visibilityScopeId
    visibility: z.enum(["PUBLIC_TENANT", "SCOPE", "PRIVATE"]).default("PUBLIC_TENANT"),
    visibilityScopeId: z.number().nullable().default(null),
    visibilityScopeType: z.string().nullable().default(null),
  })
  .refine((data) => data.files.length > 0 || data.url.trim().length > 0, {
    message: "请至少上传一个文件或输入一个网页链接",
    path: ["files"],
  })
  // 开了深度识图、或视频走了深度模式（批次里有视频）却没挑视觉模型：这一步等于
  // 没配完——挡在提交之前，别让任务跑到后端才失败。两种需要可能同时成立，
  // 提示语按实际需要生成，别让用户猜到底缺在哪
  .superRefine((data, ctx) => {
    // 指定组织可见但没选组织：挡在提交之前
    if (data.visibility === "SCOPE" && !data.visibilityScopeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["visibilityScopeId"],
        message: "请选择可见的组织（部门 / 班级）",
      });
    }
    const deepImage = data.advanced.imageParse.length > 0;
    const deepVideo =
      data.files.some((f) => f.type === "video") && data.advanced.videoMode === "deep";
    if (!data.advanced.vlmModel.trim() && (deepImage || deepVideo)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["advanced", "vlmModel"],
        message:
          deepImage && deepVideo
            ? "请选择视觉模型：深度识图与视频深度解析都需要"
            : deepImage
              ? "请选择用于深度识图的视觉模型"
              : "请选择用于视频深度解析的视觉模型",
      });
    }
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
    vlmModel: "",
  },
  chunkStrategy: "semantic",
  semanticSensitivity: "medium",
  maxChunkSize: 512,
  timeInterval: 30,
  overlapTime: 5,
  segmentLength: 512,
  overlapChars: 50,
  enableKg: false,
  enableOverview: true,
  overviewModelId: null,
  kgModelId: null,
  visibility: "PUBLIC_TENANT",
  visibilityScopeId: null,
  visibilityScopeType: null,
};
