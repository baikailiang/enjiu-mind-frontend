import type { Control } from "react-hook-form";

export type WizardControl = Control<WizardFormData, any, any>;

export type IntentType =
  | "academic"
  | "industry"
  | "industry_education"
  | "policy"
  | "multimodal"
  | "general";

/**
 * 文件归类。可选集合与后端 `app/services/document_formats.py` 的白名单保持一致，
 * 具体扩展名映射见 `utils.ts` 的 SUPPORTED_EXTENSIONS。
 */
export type FileType =
  | "pdf"
  | "word"
  | "ppt"
  | "sheet"
  | "text"
  | "image"
  | "audio"
  | "video"
  | "unknown";

export interface WizardFile {
  id: string;
  name: string;
  size: number;
  type: FileType;
  preview?: string;
  rawFile?: File;
}

/**
 * 文档配图的深度理解方式，可多选（两者可同时开启）：
 * - visual_semantic 视觉语义描述：让多模态模型描述图片画了什么
 * - chart_data 图表数据还原：把趋势图、柱状图读成 Markdown 表格
 * 取值需与后端 `app/services/picture_understanding.py` 的 MODE_* 一致。
 * 不勾选任何一项时，文档配图只保留图上可直接提取的文字（那一步恒开，不需要配置）。
 */
export type ImageParseStrategy = "visual_semantic" | "chart_data";
export type AsrModel = "standard" | "advanced";
/**
 * 视频导入模式：
 * - fast 极速模式（纯文案）：只提取语音转文字
 * - deep 深度模式（文案 + 画面）：在此之上按 videoSampleRate 抽帧，
 *   交给多模态大模型描述画面，描述与文案一起向量化
 * 取值需与后端 `app/services/video_processor.py` 的 VIDEO_MODE_* 一致。
 */
export type VideoImportMode = "fast" | "deep";
/**
 * 画面理解用哪家厂商的在线多模态 API，值是后端 `vlm_client.VENDORS` 的键。
 *
 * 不写成联合类型：候选由 `/models/vendors` 里「视觉模型」那一类的厂商下发，
 * 后端加一家前端抄的那份就对不上——之前就是这么少了五家的。
 */
export type VlmVendor = string;
export type ChunkStrategy = "semantic" | "timeline" | "fixed";
export type SemanticSensitivity = "high" | "medium" | "low";
export type SyncFrequency = "manual" | "daily" | "weekly" | "monthly";
export type AttachmentFormat = "pdf" | "ppt" | "word" | "excel" | "image";

export type ImportModality = "document" | "image" | "audio" | "video" | "url";

export interface ImportCapability {
  key: string;
  status: "implemented" | "partial" | "unimplemented" | "unsupported";
  value_type: string;
  default: unknown;
  applies_to: ImportModality[];
  description: string;
  limitations?: string | null;
}

export interface AdvancedConfig {
  // 视觉
  /**
   * 文档配图的深度理解方式，可多选；空数组表示不做深度理解（只保留图上可直接
   * 提取的文字）。勾选后会调多模态厂商 API（厂商取 vlmVendor、模型取 vlmModel），
   * 有调用成本。
   */
  imageParse: ImageParseStrategy[];
  // 媒体处理
  asrModel: AsrModel;
  speakerId: boolean;
  /** 视频导入模式，仅在上传了视频时生效。深度模式即「文案 + 画面理解」 */
  videoMode: VideoImportMode;
  /** 深度模式的抽帧间隔（秒） */
  videoSampleRate: number;
  /** 画面理解调哪家厂商的在线 API，仅在深度模式下生效 */
  vlmVendor: VlmVendor;
  /**
   * 画面理解用该厂商下的哪个模型，值是调接口时传的模型名（模型中心的 model_name）。
   *
   * 不写成联合类型：候选取自模型中心里该厂商登记过的视觉模型，用户还能手填
   * 接入点 ID 这类厂商自定义标识符，前端拿不到权威清单。
   * 空串表示「服务端默认」：由后端为该厂商配置的模型决定。
   */
  vlmModel: string;
}

export type PanelId = "vision" | "media";

export interface StrategyPreset {
  id: IntentType;
  label: string;
  description: string;
  tags: string[];
  visiblePanels: PanelId[];
  config: Partial<AdvancedConfig>;
}

export interface WizardFormData {
  files: WizardFile[];
  url: string;
  crawlDepth: number;
  includeAttachments: boolean;
  syncFrequency: SyncFrequency;
  maxPages: number;
  includePaths: string;
  excludePaths: string;
  attachmentFormats: AttachmentFormat[];
  fileSizeMin: number;
  fileSizeMax: number;
  etagCheck: boolean;
  requestInterval: number;
  intent: IntentType;
  advanced: AdvancedConfig;
  chunkStrategy: ChunkStrategy;
  semanticSensitivity: SemanticSensitivity;
  maxChunkSize: number;
  timeInterval: number;
  overlapTime: number;
  segmentLength: number;
  overlapChars: number;
  /**
   * 构建知识图谱：向量化完成后用大模型抽取产教融合实体与关系。
   * 默认关闭；开启后提交的 config 带上 enable_kg: true（键名与后端能力清单一致）。
   */
  enableKg: boolean;
  /**
   * 知识概览配置：开启后导入时用大模型生成知识概览（默认就走这条路），
   * 并允许指定一个「深度思考」模型来做，不指定则用服务端默认记录。
   * 提交时映射成 config 的 overview_model_id（键名与后端能力清单一致）。
   */
  enableOverview: boolean;
  /** 知识概览用哪个深度思考模型（模型中心记录 id）；null 表示用服务端默认 */
  overviewModelId: number | null;
  /** 知识图谱抽取用哪个深度思考模型；null 表示用服务端默认 */
  kgModelId: number | null;
  /** 本次上传的可见范围：PUBLIC_TENANT / SCOPE / PRIVATE，默认全校公开（旧行为） */
  visibility: string;
  /** visibility=SCOPE 时的范围组织 id */
  visibilityScopeId: number | null;
  /** visibility=SCOPE 时的范围组织类型（college/department/class/team） */
  visibilityScopeType: string | null;
}

