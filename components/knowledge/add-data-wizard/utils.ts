import type { UseFormSetValue } from "react-hook-form";
import type { WizardFile, FileType, IntentType, StrategyPreset, WizardFormData, CrawlPreset } from "./types";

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
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function generateFileId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export const MAX_FILE_SIZES: Record<FileType, number> = {
  image: 10 * 1024 * 1024,
  video: 500 * 1024 * 1024,
  audio: 100 * 1024 * 1024,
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
    visiblePanels: ["vision", "ocr", "table", "cleaning", "metadata"],
    metadataDescription: "自动提取标题、作者、DOI 等学术元数据",
    config: {
      layoutAnalysis: true,
      tableFormat: "markdown",
      imageParse: [],
      stripHeaderFooter: true,
      stripPageNumbers: true,
      filterReferences: true,
      stripWatermark: false,
      stripFillerWords: false,
      protectTocStructure: false,
      smartMetadataExtract: true,
    },
  },
  {
    id: "industry",
    label: "行业分析",
    description: "适用于市场报告、行业白皮书",
    tags: ["高精表格还原", "趋势数据提取", "图表OCR"],
    visiblePanels: ["vision", "ocr", "table", "cleaning", "metadata"],
    metadataDescription: "自动提取行业标签、发布机构、发布时间",
    config: {
      layoutAnalysis: true,
      tableFormat: "markdown",
      imageParse: ["chart_data"],
      stripHeaderFooter: false,
      stripPageNumbers: false,
      stripWatermark: true,
      filterReferences: false,
      stripFillerWords: false,
      protectTocStructure: false,
      smartMetadataExtract: true,
    },
  },
  {
    id: "industry_education",
    label: "产教融合",
    description: "适用于课程大纲、实训资料、技能标准",
    tags: ["标题层级识别", "技能点NER", "结构化解构"],
    visiblePanels: ["vision", "ocr", "table", "cleaning", "metadata"],
    metadataDescription: "自动识别技能点、知识点实体",
    config: {
      layoutAnalysis: true,
      imageParse: ["visual_semantic"],
      stripHeaderFooter: false,
      stripPageNumbers: false,
      stripWatermark: false,
      filterReferences: false,
      stripFillerWords: false,
      protectTocStructure: true,
      smartMetadataExtract: true,
      extractPublisher: true,
      tagSkills: true,
    },
  },
  {
    id: "policy",
    label: "政策法规",
    description: "适用于政府文件、标准规范、通知公告",
    tags: ["条款编号识别", "时效性检测", "发布机构提取"],
    visiblePanels: ["vision", "ocr", "table", "cleaning", "metadata"],
    metadataDescription: "自动提取发布机构、文号、生效日期",
    config: {
      layoutAnalysis: true,
      stripHeaderFooter: true,
      stripPageNumbers: true,
      stripWatermark: false,
      filterReferences: false,
      stripFillerWords: false,
      protectTocStructure: false,
      smartMetadataExtract: true,
      extractPublisher: true,
      detectTimeliness: true,
    },
  },
  {
    id: "multimodal",
    label: "多模态课件",
    description: "适用于音视频课程、讲座录音",
    tags: ["ASR语音转文字", "说话人识别", "画面理解"],
    visiblePanels: ["media", "vision", "ocr", "cleaning", "metadata"],
    metadataDescription: "自动提取课程标题、讲师、知识点",
    config: {
      asrModel: "advanced",
      speakerId: true,
      videoSampleRate: 5,
      // 多模态课件默认走深度模式：板书 / PPT 上的信息只在画面里
      videoMode: "deep",
      imageParse: ["visual_semantic"],
      stripHeaderFooter: false,
      stripPageNumbers: false,
      stripWatermark: false,
      filterReferences: false,
      stripFillerWords: true,
      protectTocStructure: false,
      smartMetadataExtract: true,
    },
  },
  {
    id: "general",
    label: "通用办公",
    description: "适用于日常文档、会议纪要、手册",
    tags: ["通用解析", "智能分块", "标准OCR"],
    visiblePanels: ["vision", "ocr", "media", "table", "cleaning", "metadata"],
    metadataDescription: "自动提取文档标题、作者、日期",
    config: {
      imageParse: [],
      stripHeaderFooter: false,
      stripPageNumbers: false,
      stripWatermark: false,
      filterReferences: false,
      stripFillerWords: false,
      protectTocStructure: false,
      smartMetadataExtract: false,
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
  if (cfg.tableFormat) set("advanced.tableFormat", cfg.tableFormat);
  if (cfg.layoutAnalysis !== undefined) set("advanced.layoutAnalysis", cfg.layoutAnalysis);
  if (cfg.stripHeaderFooter !== undefined) set("advanced.stripHeaderFooter", cfg.stripHeaderFooter);
  if (cfg.stripPageNumbers !== undefined) set("advanced.stripPageNumbers", cfg.stripPageNumbers);
  if (cfg.stripWatermark !== undefined) set("advanced.stripWatermark", cfg.stripWatermark);
  if (cfg.filterReferences !== undefined) set("advanced.filterReferences", cfg.filterReferences);
  if (cfg.stripFillerWords !== undefined) set("advanced.stripFillerWords", cfg.stripFillerWords);
  if (cfg.protectTocStructure !== undefined) set("advanced.protectTocStructure", cfg.protectTocStructure);
  if (cfg.smartMetadataExtract !== undefined) set("advanced.smartMetadataExtract", cfg.smartMetadataExtract);

  if (cfg.extractPublisher !== undefined) set("extractPublisher", cfg.extractPublisher);
  if (cfg.tagSkills !== undefined) set("tagSkills", cfg.tagSkills);
  if (cfg.detectTimeliness !== undefined) set("detectTimeliness", cfg.detectTimeliness);
}

export const EMBEDDING_MODELS = [
  { value: "bge-large-zh", label: "bge-large-zh (中文)", recommendMaxChars: 512 },
  { value: "bge-m3", label: "bge-m3 (多语言)", recommendMaxChars: 8192 }
];

export interface CrawlPresetConfig {
  id: CrawlPreset;
  label: string;
  description: string;
  tags: string[];
  autoSettings: Partial<WizardFormData>;
}

export const CRAWL_PRESETS: CrawlPresetConfig[] = [
  {
    id: "academic_site",
    label: "学术官网模式",
    description: "适合高校、研究院所官网，自动下载 PDF 附件，保留层级结构",
    tags: ["PDF附件下载", "剔除导航/页脚", "保留层级结构"],
    autoSettings: {
      includeAttachments: true,
      attachmentFormats: ["pdf"],
      archivedSnapshot: false,
    },
  },
  {
    id: "dynamic_news",
    label: "动态新闻模式",
    description: "适合新闻门户和动态网站，自动同步更新，支持 JS 渲染",
    tags: ["定期同步", "JS渲染", "提取发布日期"],
    autoSettings: {
      syncFrequency: "daily",
      waitDuration: 3,
      etagCheck: true,
      detectTimeliness: true,
    },
  },
  {
    id: "general_snapshot",
    label: "通用快照模式",
    description: "仅保存正文文字，追求极致解析速度",
    tags: ["纯文本", "最快速度", "零配置"],
    autoSettings: {
      includeAttachments: false,
      attachmentFormats: [],
      archivedSnapshot: false,
    },
  },
];

export function applyCrawlPreset(
  presetId: CrawlPreset,
  setValue: UseFormSetValue<WizardFormData>
) {
  const preset = CRAWL_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;

  const set = (field: string, value: unknown) => {
    setValue(field as Parameters<UseFormSetValue<WizardFormData>>[0], value as never);
  };

  for (const [key, value] of Object.entries(preset.autoSettings)) {
    set(key, value);
  }
}
