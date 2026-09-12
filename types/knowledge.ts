export type KnowledgeBaseIcon =
  | "Book"
  | "GraduationCap"
  | "Factory"
  | "TrendingUp"
  | "Link"
  | "FileText"
  | "Globe";

export interface KnowledgeBase {
  id: number;
  name: string;
  description: string;
  scene?: "customer_service" | "legal" | "hr" | "finance" | "tech" | "general";
  icon?: KnowledgeBaseIcon;
  /** 本库使用的向量模型（模型中心 id）；null 表示跟随模型中心的默认 */
  embedding_model_id: number | null;
  doc_count: number;
  updated_at: string;
  created_at: string;
}

export interface KnowledgeBaseCreate {
  name: string;
  description: string;
  icon?: KnowledgeBaseIcon;
  embedding_model_id?: number | null;
}

/** 编辑知识库：名称与其它知识库重复时后端返回 409，message 里带具体提示 */
export interface KnowledgeBaseUpdate {
  name: string;
  description: string;
  icon: KnowledgeBaseIcon | null;
  /** 不传表示不改动；传 null 表示回退到模型中心的默认向量模型 */
  embedding_model_id?: number | null;
}

export interface KnowledgeBaseListResponse {
  items: KnowledgeBase[];
  total: number;
}

export interface DocTrendPoint {
  /** YYYY-MM-DD */
  date: string;
  count: number;
}

/**
 * 知识库概览统计。列表是分页的，这些数字来自独立的聚合接口，
 * 覆盖全量数据而不是当前页。
 */
export interface KnowledgeBaseStats {
  kb_total: number;
  doc_total: number;
  doc_today: number;
  last_updated_at: string | null;
  /** 最近 14 天每天新增的文档数，按日期升序 */
  doc_trend: DocTrendPoint[];
}

/** 单个知识库的文档统计汇总（GET /knowledge/{id}/stats） */
export interface KnowledgeBaseDocStats {
  kb_id: number;
  /** 已成功入库的文档数 */
  doc_total: number;
  doc_today: number;
  /** 正在导入（pending/processing） */
  importing: number;
  failed: number;
  /** 已入库文档的字节总大小 */
  total_size: number;
  last_imported_at: string | null;
  /** 最近一次变化：编辑知识库本身，或任意导入任务的状态变动 */
  last_activity_at: string | null;
  created_at: string;
  doc_trend: DocTrendPoint[];
}

/** 导入任务状态：pending/processing 前端统一展示为「导入中」 */
export type ImportTaskStatus = "pending" | "processing" | "success" | "failed";

export type ImportTaskStage =
  | "queued"
  | "parsing"
  | "ocr"
  | "transcribing"
  | "extracting_frames"
  | "understanding_images"
  | "chunking"
  | "embedding"
  | "indexing"
  | "success"
  | "failed";

export interface ImportTask {
  id: number;
  task_id: string;
  batch_id: string;
  kb_id: number;
  filename: string;
  file_size: number;
  status: ImportTaskStatus;
  current_stage: ImportTaskStage;
  progress: number;
  stage_message: string | null;
  error_message: string | null;
  /** 被投递执行的次数（worker 异常退出后由队列重投） */
  attempt_count: number;
  markdown_path: string | null;
  image_paths: string[];
  /** URL 导入任务关联的来源 ID，普通文件导入时为空 */
  url_source_id: number | null;
  /** 任务类型：document / url_page / url_attachment / url_source */
  task_type: string;
  /** 页面原始 URL，仅 URL 导入的子任务有 */
  source_url: string | null;
  /** 任务结果详情（分块/向量数量、使用的模型）；未跑完或旧数据为 null */
  result: ImportTaskResultSummary | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

/** 任务结果详情的结构化部分（GET .../result 详情接口会带更完整的内容） */
export interface ImportTaskResultSummary {
  chunk_count?: number | null;
  vector_count?: number | null;
  models?: { purpose: string; model: string }[];
}

/** 结果详情接口（GET /knowledge/{kb}/import-tasks/{taskId}/result） */
export interface ImportTaskResultDetail {
  task_id: string;
  task_type: string;
  chunk_count: number | null;
  vector_count: number | null;
  models: { purpose: string; model: string }[];
  images: string[];
  has_markdown: boolean;
  /** 原始文件还在盘上，展示下载入口 */
  has_source: boolean;
  /** 音视频任务的 Markdown 就是转写文本，展示时用对应标题 */
  is_transcript: boolean;
  ocr_items: { image: string | null; label: string; text: string }[];
}

export interface ImportTaskListResponse {
  items: ImportTask[];
  total: number;
  page: number;
  page_size: number;
}

export function isImportTaskRunning(status: ImportTaskStatus): boolean {
  return status === "pending" || status === "processing";
}

/** 网页抓取来源（GET /knowledge/{id}/url-sources） */
export interface UrlSource {
  id: number;
  kb_id: number;
  root_url: string;
  /** 抓取配置 JSON 字符串；快照开关（archivedSnapshot）解析自它 */
  config: string;
  sync_frequency: "manual" | "daily" | "weekly" | "monthly";
  enabled: boolean;
  /** idle / queued / running / failed */
  sync_status: string;
  last_sync_status: string | null;
  last_sync_pages: number;
  last_sync_imported: number;
  last_sync_failed: number;
  last_sync_at: string | null;
  next_sync_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

/** 来源发现的页面（GET /knowledge/{id}/url-sources/{sourceId}/pages） */
export interface UrlPage {
  id: number;
  source_id: number;
  canonical_url: string;
  depth: number;
  title: string | null;
  /** pending / queued / success / failed / skipped / unchanged / redirected */
  status: string;
  last_error: string | null;
  /** 服务端是否还存有该页面当前内容的原始 HTML 快照 */
  has_snapshot: boolean;
  updated_at: string;
}

export interface UrlPageListResponse {
  items: UrlPage[];
  total: number;
  page: number;
  page_size: number;
}
