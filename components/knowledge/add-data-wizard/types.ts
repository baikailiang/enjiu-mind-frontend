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
 * 不勾选任何一项时，文档配图只做 OCR 取字（那一步恒开，不需要配置）。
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
export type TableFormat = "markdown" | "json";
export type ChunkStrategy = "semantic" | "timeline" | "fixed" | "qa";
export type SemanticSensitivity = "high" | "medium" | "low";
export type QaMode = "auto" | "marker" | "dialogue";
export type CrawlPreset = "academic_site" | "dynamic_news" | "general_snapshot";
export type SyncFrequency = "manual" | "daily" | "weekly" | "monthly";
export type AttachmentFormat = "pdf" | "ppt" | "word" | "excel" | "image";

export interface AdvancedConfig {
  // 视觉/OCR
  /**
   * 文档配图的深度理解方式，可多选；空数组表示只做 OCR 取字。
   * 勾选后会调多模态厂商 API（厂商取 vlmVendor），有调用成本。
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
  // 表格/结构
  tableFormat: TableFormat;
  layoutAnalysis: boolean;
  // 内容清洗
  stripHeaderFooter: boolean;
  stripPageNumbers: boolean;
  stripWatermark: boolean;
  filterReferences: boolean;
  stripFillerWords: boolean;
  protectTocStructure: boolean;
  // 元数据提取
  smartMetadataExtract: boolean;
}

export type PanelId = "vision" | "ocr" | "media" | "table" | "cleaning" | "metadata";

export interface StrategyPreset {
  id: IntentType;
  label: string;
  description: string;
  tags: string[];
  visiblePanels: PanelId[];
  metadataDescription: string;
  config: Partial<AdvancedConfig> & {
    dualColumn?: boolean;
    stripCitations?: boolean;
    trendData?: boolean;
    chartOcr?: boolean;
    headingLevels?: boolean;
    skillNer?: boolean;
    asr?: boolean;
    keyFrame?: boolean;
    vlmDesc?: boolean;
    axisData?: boolean;
    extractPublisher?: boolean;
    tagSkills?: boolean;
    detectTimeliness?: boolean;
  };
}

export interface WizardFormData {
  files: WizardFile[];
  url: string;
  crawlDepth: number;
  crawlFilter: string;
  crawlPreset: CrawlPreset;
  includeAttachments: boolean;
  syncFrequency: SyncFrequency;
  maxPages: number;
  includePaths: string;
  excludePaths: string;
  attachmentFormats: AttachmentFormat[];
  fileSizeMin: number;
  fileSizeMax: number;
  archivedSnapshot: boolean;
  waitDuration: number;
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
  qaMode: QaMode;
  embeddingModel: string;
  extractPublisher: boolean;
  tagSkills: boolean;
  detectTimeliness: boolean;
}

