import type { UseFormSetValue } from "react-hook-form";
import { listModels } from "@/lib/api";
import type { WizardFile, FileType, IntentType, StrategyPreset, WizardFormData } from "./types";
import { defaultValues } from "./schema";
import { capabilityAllows, type CapabilityMap, type WizardModality } from "./capabilities";

/* ── 可上传格式 ───────────────────────────────────────────────────────────────
 * 这一段是后端 `app/services/document_formats.py` 的镜像，以后端为准。
 * 改动时**两边必须一起改**，否则会出现「选得到但传上去被拒」或者反过来的情况。
 * ─────────────────────────────────────────────────────────────────────────── */

/** 音频扩展名。后端不走 docling，改用 faster-whisper 做 ASR 转写 */
export const AUDIO_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".flac",
  ".ogg",
  ".opus",
  ".wma",
] as const;

/** 视频扩展名。后端先做语音转写，深度模式再用 FFmpeg 间隔抽帧 */
export const VIDEO_EXTENSIONS = [
  ".mp4",
  ".mov",
  ".avi",
  ".mkv",
  ".wmv",
  ".flv",
  ".webm",
] as const;

/** 扩展名 -> 归类。键的集合等于后端的 SUPPORTED_EXTENSIONS */
export const SUPPORTED_EXTENSIONS: Record<string, FileType> = {
  ".pdf": "pdf",
  ".docx": "word",
  ".pptx": "ppt",
  ".xlsx": "sheet",
  ".csv": "sheet",
  ".md": "text",
  ".markdown": "text",
  ".html": "text",
  ".htm": "text",
  ".xhtml": "text",
  ".adoc": "text",
  ".asciidoc": "text",
  ".txt": "text",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".tif": "image",
  ".tiff": "image",
  ".bmp": "image",
  ".webp": "image",
  ...Object.fromEntries(AUDIO_EXTENSIONS.map((ext) => [ext, "audio" as FileType])),
  ...Object.fromEntries(VIDEO_EXTENSIONS.map((ext) => [ext, "video" as FileType])),
};

/** 用户容易传、但确实解析不了的格式，给一句能照着做的提示（文案与后端一致） */
const UNSUPPORTED_HINTS: Record<string, string> = {
  ".doc": "旧版 Word 格式无法解析，请用 Word 另存为 .docx 后再上传",
  ".ppt": "旧版 PowerPoint 格式无法解析，请另存为 .pptx 后再上传",
  ".xls": "旧版 Excel 格式无法解析，请另存为 .xlsx 后再上传",
  ".pages": "Pages 文档无法解析，请导出为 PDF 或 .docx 后再上传",
  ".key": "Keynote 文档无法解析，请导出为 PDF 或 .pptx 后再上传",
  ".numbers": "Numbers 文档无法解析，请导出为 .xlsx 或 CSV 后再上传",
  ".rtf": "RTF 无法解析，请另存为 .docx 或 PDF 后再上传",
  ".epub": "EPUB 暂未接入，请先转成 PDF",
  ".gif": "GIF 暂不支持，请转成 PNG 或 JPG 后再上传",
  ".zip": "请解压后单独上传每个文档",
  ".rar": "请解压后单独上传每个文档",
  ".7z": "请解压后单独上传每个文档",
};

/** 直接由白名单推导，避免再手写一份字符串跟它对不上 */
export const ACCEPTED_FILE_TYPES = Object.keys(SUPPORTED_EXTENSIONS).join(",");

/** 归类 -> 展示名，用于拼「支持哪些格式」的提示 */
const TYPE_LABELS: Partial<Record<FileType, string>> = {
  pdf: "PDF",
  word: "Word",
  ppt: "PPT",
  sheet: "Excel / CSV",
  text: "Markdown / HTML / txt",
  image: "图片",
  audio: "音频",
  video: "视频",
};

/** 提示文案也从白名单推导：以后加格式只改一处，界面上的说明跟着变 */
export function supportedFormatsHint(): string {
  const labels: string[] = [];
  for (const type of Object.values(SUPPORTED_EXTENSIONS)) {
    const label = TYPE_LABELS[type];
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels.join("、");
}

/** 归类 -> 该类的扩展名列表，同样从白名单推导，用于按模态展示支持的格式 */
export function extensionsByType(): Partial<Record<FileType, string[]>> {
  const grouped: Partial<Record<FileType, string[]>> = {};
  for (const [ext, type] of Object.entries(SUPPORTED_EXTENSIONS)) {
    (grouped[type] ??= []).push(ext.replace(".", "").toUpperCase());
  }
  return grouped;
}

/** 白名单里一共有多少种扩展名，用于「共 N 种格式」这类文案 */
export function supportedExtensionCount(): number {
  return Object.keys(SUPPORTED_EXTENSIONS).length;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  // 开头的点是隐藏文件（".pdf"），不算扩展名
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

export function detectFileType(name: string): FileType {
  return SUPPORTED_EXTENSIONS[extensionOf(name)] ?? "unknown";
}

/** 是不是要走「语音转写 + 可选抽帧」的视频文件，用于向导里显示导入模式选择 */
export function isVideo(name: string): boolean {
  return detectFileType(name) === "video";
}

/** 返回拒绝理由；null 表示格式可以接收。与后端 rejection_reason 同构 */
export function rejectionReason(name: string): string | null {
  const ext = extensionOf(name);
  if (!ext) return "无法识别文件类型（缺少扩展名）";
  if (ext in SUPPORTED_EXTENSIONS) return null;
  const hint = UNSUPPORTED_HINTS[ext];
  if (hint) return hint;
  return `不支持的文件格式 ${ext}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function generateFileId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export const MAX_FILE_SIZES: Record<FileType, number> = {
  image: 10 * 1024 * 1024,
  video: 1024 * 1024 * 1024,
  audio: 300 * 1024 * 1024,
  pdf: 100 * 1024 * 1024,
  word: 100 * 1024 * 1024,
  ppt: 100 * 1024 * 1024,
  sheet: 50 * 1024 * 1024,
  text: 20 * 1024 * 1024,
  unknown: 100 * 1024 * 1024,
};

export interface FileValidationError {
  fileName: string;
  reason: string;
}

/**
 * 一次最多能添加多少个文件。
 *
 * 「上传文件」与「问答对文档」两种形态共用这个上限：它们走的是同一批
 * 落盘 + 建任务的请求，一次几十个会把 API 进程与解析队列挤住，所以在向导
 * 这一层就拦住——第 6 个起不收，并在界面上逐个说明「没有添加」。
 */
export const MAX_UPLOAD_FILES = 5;

export function validateFile(file: File): FileValidationError | null {
  const reason = rejectionReason(file.name);
  if (reason) {
    return { fileName: file.name, reason };
  }
  const type = detectFileType(file.name);
  const maxSize = MAX_FILE_SIZES[type];
  if (file.size > maxSize) {
    return {
      fileName: file.name,
      reason: `文件超过大小限制（上限 ${formatFileSize(maxSize)}）`,
    };
  }
  return null;
}

/**
 * 问答对文档支持的扩展名。与后端 `qa_document.QA_EXTENSIONS` 一一对应：
 * txt 是手写最常见的形式，xlsx 是运营维护表的标准形式，csv 是 Excel 另存为的交换格式。
 * `.xls`（老版二进制）后端读不了，与整体白名单口径一致——引导用户另存为 .xlsx。
 */
export const QA_EXTENSIONS = [".txt", ".xlsx", ".csv"] as const;

/** 文件选择框里给系统的过滤条件 */
export const QA_ACCEPTED_TYPES = QA_EXTENSIONS.join(",");

/** 问答对文档的校验：先按整站的格式规则拦（含 .xls 这类提示），再按问答对的接受列表拦 */
export function validateQaFile(file: File): FileValidationError | null {
  const reason = rejectionReason(file.name);
  if (reason) {
    return { fileName: file.name, reason };
  }
  const ext = extensionOf(file.name);
  if (!(QA_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      fileName: file.name,
      reason: `问答对文档只支持 ${QA_EXTENSIONS.join(" / ")}，当前是 ${ext}`,
    };
  }
  const maxSize = MAX_FILE_SIZES[detectFileType(file.name)];
  if (file.size > maxSize) {
    return {
      fileName: file.name,
      reason: `文件超过大小限制（上限 ${formatFileSize(maxSize)}）`,
    };
  }
  return null;
}

/**
 * 下载用的示例模板。内容与界面上展示的例子一致——用户下载下来照着填就能用，
 * 不用回头对着说明猜格式。
 */
export const QA_TEMPLATE_SAMPLE = [
  "问题：整机保修期到底是多久，",
  "主要部件也一样吗？",
  "答案：整机 12 个月，主要部件 24 个月，",
  "都从开票日期起算。",
  "",
  "问题：可以上门维修吗？",
  "答案：城区 24 小时内上门，郊区 48 小时内响应。",
].join("\n");

export async function createVideoThumbnail(file: File): Promise<string> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.src = URL.createObjectURL(file);
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;

    video.addEventListener("loadeddata", () => {
      video.currentTime = Math.min(1, video.duration / 10);
    });

    video.addEventListener("seeked", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      } else {
        resolve("");
      }
      URL.revokeObjectURL(video.src);
    });

    video.addEventListener("error", () => {
      resolve("");
      URL.revokeObjectURL(video.src);
    });
  });
}

export async function createImagePreview(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

export async function fileToWizardFile(file: File): Promise<WizardFile> {
  const type = detectFileType(file.name);
  let preview: string | undefined;

  if (type === "video") {
    preview = await createVideoThumbnail(file);
  } else if (type === "image") {
    preview = await createImagePreview(file);
  }

  return {
    id: generateFileId(),
    name: file.name,
    size: file.size,
    type,
    preview,
    rawFile: file,
  };
}

export const STRATEGY_PRESETS: StrategyPreset[] = [
  {
    id: "academic",
    label: "学术论文",
    description: "适用于期刊、学位论文、研究报告",
    tags: ["双栏识别", "剥离引文/页眉页脚"],
    visiblePanels: ["vision"],
    config: {
      imageParse: [],
    },
  },
  {
    id: "industry",
    label: "行业分析",
    description: "适用于市场报告、行业白皮书",
    tags: ["高精表格还原", "趋势数据提取", "图表OCR"],
    visiblePanels: ["vision"],
    config: {
      imageParse: ["chart_data"],
    },
  },
  {
    id: "industry_education",
    label: "产教融合",
    description: "适用于课程大纲、实训资料、技能标准",
    tags: ["标题层级识别", "技能点NER", "结构化解构"],
    visiblePanels: ["vision"],
    config: {
      imageParse: ["visual_semantic"],
    },
  },
  {
    id: "policy",
    label: "政策法规",
    description: "适用于政府文件、标准规范、通知公告",
    tags: ["条款编号识别", "时效性检测", "发布机构提取"],
    visiblePanels: ["vision"],
    config: {
      imageParse: [],
    },
  },
  {
    id: "multimodal",
    label: "多模态课件",
    description: "适用于音视频课程、讲座录音",
    tags: ["ASR语音转文字", "说话人识别", "画面理解"],
    visiblePanels: ["media", "vision"],
    config: {
      asrModel: "advanced",
      speakerId: true,
      videoSampleRate: 2,
      videoMode: "deep",
      imageParse: ["visual_semantic"],
    },
  },
  {
    id: "general",
    label: "通用办公",
    description: "适用于日常文档、会议纪要、手册",
    tags: ["通用解析", "智能切片", "标准OCR"],
    visiblePanels: ["vision", "media"],
    config: {
      imageParse: [],
    },
  },
];

export function applyPreset(
  intent: IntentType,
  setValue: UseFormSetValue<WizardFormData>
) {
  const preset = STRATEGY_PRESETS.find((p) => p.id === intent);
  if (!preset) return;

  const cfg = preset.config;
  const set = (field: string, value: unknown) => {
    setValue(field as Parameters<UseFormSetValue<WizardFormData>>[0], value as never);
  };

  if (cfg.imageParse) set("advanced.imageParse", cfg.imageParse);
  if (cfg.asrModel) set("advanced.asrModel", cfg.asrModel);
  if (cfg.speakerId !== undefined) set("advanced.speakerId", cfg.speakerId);
  if (cfg.videoSampleRate !== undefined) set("advanced.videoSampleRate", cfg.videoSampleRate);
  if (cfg.videoMode) set("advanced.videoMode", cfg.videoMode);
  if (cfg.vlmVendor) set("advanced.vlmVendor", cfg.vlmVendor);
  if (cfg.vlmModel) set("advanced.vlmModel", cfg.vlmModel);
}

/** 零配置导入要用的默认模型：模型中心里启用的、标了默认的那一条 */
export interface AutoModelDefaults {
  vlm: { vendor: string; modelName: string } | null;
  llmModelId: number | null;
}

/**
 * 解析自动增强要用的默认模型。
 *
 * 只认模型中心里 `enabled && is_default` 的记录；没有默认模型时对应增强能力
 * 直接跳过，不阻塞解析与入库。调用方负责捕获请求失败并降级。
 */
export async function resolveAutoModelDefaults(): Promise<AutoModelDefaults> {
  const [vlmRes, llmRes] = await Promise.all([listModels("vlm"), listModels("llm")]);
  const vlm = vlmRes.items.find((model) => model.enabled && model.is_default);
  const llm = llmRes.items.find((model) => model.enabled && model.is_default);
  return {
    vlm: vlm ? { vendor: vlm.vendor, modelName: vlm.model_name } : null,
    llmModelId: llm?.id ?? null,
  };
}

/**
 * 文件夹批量上传等不走向导的入口，用同一套自动增强配置。
 *
 * 取值与向导的默认值保持一致：有默认视觉模型就开深度识图与视频深度模式，
 * 有默认深度思考模型就开图谱与概览；缺哪个就只跳过对应能力。
 */
export function buildAutoEnhancementConfig(
  defaults: AutoModelDefaults,
): Record<string, unknown> {
  const config: Record<string, unknown> = {
    advanced: {
      imageParse: defaults.vlm ? [...defaultValues.advanced.imageParse] : [],
      asrModel: defaultValues.advanced.asrModel,
      speakerId: defaultValues.advanced.speakerId,
      videoMode: defaults.vlm ? defaultValues.advanced.videoMode : "fast",
      videoSampleRate: defaultValues.advanced.videoSampleRate,
      ...(defaults.vlm
        ? { vlmVendor: defaults.vlm.vendor, vlmModel: defaults.vlm.modelName }
        : {}),
    },
  };
  // 知识图谱默认开启；后端「不传 = 开启」，所以没有可用模型时要显式发 false，
  // 避免派发一个必然失败的图谱任务。知识概览同理。
  config.enable_kg = defaults.llmModelId != null;
  if (defaults.llmModelId != null) {
    config.kg_model_id = defaults.llmModelId;
    config.enable_overview = true;
    config.overview_model_id = defaults.llmModelId;
  } else {
    config.enable_overview = false;
  }
  return config;
}

/**
 * 只序列化当前导入来源确实会消费的配置。
 * 这里是前端提交边界，不能把向导中的展示字段原样传给后端。
 *
 * capabilities 是后端能力清单（拉取失败时为 null，按全量发送的原行为兜底）：
 * 不在清单 / 不适用当前模态的键一律不进 payload——后端对未知键是直接 400 的，
 * 带着表单默认值硬发会让整批导入失败。
 */
export function buildImportConfig(
  values: WizardFormData,
  capabilities?: CapabilityMap | null,
  /** 向导当前的上传形态：问答对文档走的是另一条解析与分块链路 */
  contentFormat: "document" | "qa" = "document"
): Record<string, unknown> {
  const hasUrl = values.url.trim().length > 0;
  const hasDocument = values.files.some((file) =>
    ["pdf", "word", "ppt", "sheet", "text"].includes(file.type),
  );
  const hasImage = values.files.some((file) => file.type === "image");
  const hasAudio = values.files.some((file) => file.type === "audio");
  const hasVideo = values.files.some((file) => file.type === "video");
  const hasTextContent = hasDocument || hasImage;
  const hasMedia = hasAudio || hasVideo;
  // 「有没有文件」与「有没有文档 / 图片正文」是两回事：音视频经 ASR 转写后同样有
  // Markdown 正文，只是不走 text_chunker 那套分块参数。凡是「只要有文件就成立」
  // 的配置都必须按这个判断，不能按 hasTextContent。
  const hasFiles = values.files.length > 0;
  const config: Record<string, unknown> = {};

  const allows = (key: string, modalities: WizardModality[]) =>
    capabilityAllows(capabilities ?? null, key, modalities);

  // 知识图谱与知识概览：对**所有文件模态**都生效 —— 文档正文、图片 OCR、
  // 音视频 ASR 转写文本（深度视频模式还含画面描述）、问答对文档正文都能被抽取，
  // 后端 `_build_knowledge_graph` 也明确不排除音视频。
  //
  // 这两项原先写在 `if (hasTextContent)`（= 文档或图片）里，于是「只传音视频」
  // 时整段被跳过：用户明明勾了知识图谱，enable_kg 却不进 payload，后端
  // `_kg_requested()` 读到空值就不建图，音视频的转写文本完全没参与抽取。
  //
  // 放在问答对文档的早返回**之前**，是因为问答对文档同样产出 Markdown 正文，
  // 原先也被这个早返回一并跳过了。
  //
  // 只对「有文件」的来源发：这几个键不在 URL 白名单里（见后端
  // `import_capabilities.reject_unconsumed_keys`），纯链接导入带上会被 400 拒掉。
  if (hasFiles) {
    // 知识图谱：默认开启，开关状态总是显式发送 —— 关闭时必须发 false，
    // 否则后端按「不传 = 开启」处理，用户关了也会继续建图
    if (allows("enable_kg", ["document", "image", "audio", "video"])) {
      config.enable_kg = values.enableKg;
    }
    // 知识概览：开关**总是**发（关掉时要明确告诉后端跳过，否则后端按
    // 「不传=开启」处理，用户关了也没用）。
    // 模型 id 则只在选了的时候发 —— 不选表示「用服务端默认记录」，
    // 和 vlmModel 同一个约定：少一个键少一处歧义
    if (allows("enable_overview", ["document", "image", "audio", "video"])) {
      config.enable_overview = values.enableOverview;
    }
    if (
      values.enableOverview &&
      values.overviewModelId != null &&
      allows("overview_model_id", ["document", "image", "audio", "video"])
    ) {
      config.overview_model_id = values.overviewModelId;
    }
    // 知识图谱用哪个模型抽取：和概览同一个约定，选了才发
    if (
      values.enableKg &&
      values.kgModelId != null &&
      allows("kg_model_id", ["document", "image", "audio", "video"])
    ) {
      config.kg_model_id = values.kgModelId;
    }
  }

  if (contentFormat === "qa") {
    // 问答对文档：一组问答就是一块，分块策略与媒体处理都不参与——
    // 传过去只会让后端收到一堆不起作用的键（后端会按「不支持」拒掉）
    if (allows("contentFormat", ["document"])) {
      config.contentFormat = "qa";
    }
    return config;
  }

  if (hasUrl) {
    const urlKeys: (keyof WizardFormData)[] = [
      "syncFrequency",
      "crawlDepth",
      "maxPages",
      "requestInterval",
      "includePaths",
      "excludePaths",
      "includeAttachments",
      "attachmentFormats",
      "fileSizeMin",
      "fileSizeMax",
      "etagCheck",
    ];
    for (const key of urlKeys) {
      if (allows(key, ["url"])) {
        config[key] = values[key];
      }
    }
  }

  if (hasTextContent) {
    // 文档 / 图片的切片策略、块大小、灵敏度全部由后端按文档画像自动决定，
    // 向导不再携带任何切片参数；服务端拿不到这些键时默认就是 auto。
    // 知识图谱 / 知识概览不在这里：它们对所有文件模态都生效，见上面的 hasFiles 分支
    const advanced: Record<string, unknown> = {};
    if (allows("advanced.imageParse", ["document", "image"])) {
      advanced.imageParse = values.advanced.imageParse;
    }
    if (allows("advanced.vlmVendor", ["document", "image"])) {
      advanced.vlmVendor = values.advanced.vlmVendor;
    }
    // 留空表示「服务端默认」，没有信息量也就不发——后端拿不到这个键时会用
    // 服务端为该厂商配置的模型，两种写法结果一致，少一个键少一处歧义
    if (allows("advanced.vlmModel", ["document", "image"]) && values.advanced.vlmModel) {
      advanced.vlmModel = values.advanced.vlmModel;
    }
    if (Object.keys(advanced).length > 0) {
      config.advanced = advanced;
    }
  }

  if (hasMedia) {
    const advanced: Record<string, unknown> = {};
    if (allows("advanced.asrModel", ["audio", "video"])) {
      advanced.asrModel = values.advanced.asrModel;
    }
    if (allows("advanced.speakerId", ["audio", "video"])) {
      advanced.speakerId = values.advanced.speakerId;
    }
    if (hasVideo) {
      if (allows("advanced.videoMode", ["video"])) {
        advanced.videoMode = values.advanced.videoMode;
      }
      if (allows("advanced.videoSampleRate", ["video"])) {
        advanced.videoSampleRate = values.advanced.videoSampleRate;
      }
      if (allows("advanced.vlmVendor", ["video"])) {
        advanced.vlmVendor = values.advanced.vlmVendor;
      }
      if (allows("advanced.vlmModel", ["video"]) && values.advanced.vlmModel) {
        advanced.vlmModel = values.advanced.vlmModel;
      }
    }
    if (Object.keys(advanced).length > 0) {
      config.advanced = { ...((config.advanced as Record<string, unknown>) ?? {}), ...advanced };
    }
    if (allows("timeInterval", ["audio", "video"])) {
      config.timeInterval = values.timeInterval;
    }
    if (allows("overlapTime", ["audio", "video"])) {
      config.overlapTime = values.overlapTime;
    }
  }

  return config;
}
