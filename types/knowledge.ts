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
  /** 知识库分类名称；旧数据可能为空 */
  category?: string | null;
  /** 分类目录节点 id */
  category_id?: number | null;
  scene?: "customer_service" | "legal" | "hr" | "finance" | "tech" | "general";
  icon?: KnowledgeBaseIcon;
  /** 本库使用的向量模型（模型中心 id）；null 表示跟随模型中心的默认 */
  embedding_model_id: number | null;
  doc_count: number;
  updated_at: string;
  created_at: string;
  /** 多租户权限元数据（旧数据由后端回填；can_manage 控制编辑/删除按钮） */
  tenant_id?: number | null;
  scope_type?: string | null;
  scope_id?: number | null;
  owner_id?: number | null;
  visibility?: string | null;
  /** 知识广场发布状态：published / hidden；空表示未发布 */
  plaza_status?: string | null;
  can_manage?: boolean;
  /**
   * 能否往库里写内容（上传文档 / 触发 URL 抓取）：owner / editor 成员 / 超管。
   * **与 can_manage 不是一回事** —— editor 能写内容但不能管库。
   * 详情页的「导入知识」入口看这个字段：只看 can_manage 会把 editor 的入口藏掉，
   * 完全不看则会把没有写权限的成员的入口放出来（点进去到提交才 403）。
   */
  can_write?: boolean;
  /**
   * 编辑知识库时由后端回填：改了向量模型且库内已有文档 → true。
   * 前端据此提示「需要重建索引」—— 不重建的话新旧向量不在同一空间，
   * 检索会失效（同维度换模型时是**静默**失效，最难发现）。
   * 其它读取场景恒为 false：它是「本次操作的提示」，不是知识库的固有属性。
   */
  needs_reindex?: boolean;
}

/** 按知识库重建索引的受理结果（202） */
export interface ReindexResponse {
  /** 本次重建批次标识，用于轮询进度 */
  batch_id: string;
  /** 纳入重建的文档数（不含被跳过的音视频） */
  total: number;
  dispatched: number;
  /**
   * 因音视频需重新解析而跳过的数量。一期不支持音视频重建，
   * 前端必须据此明示「音视频资料需重新上传或等待二期支持」，
   * 否则用户会以为连音视频也重建过了。
   */
  skipped_media: number;
}

/** 重建批次进度（只声明前端用到的字段，口径与导入批次完全一致） */
export interface ReindexStatus {
  batch_id: string;
  /** pending / processing / success / failed */
  status: string;
  progress: number;
  total_tasks: number;
  pending_tasks: number;
  processing_tasks: number;
  success_tasks: number;
  failed_tasks: number;
  error_message?: string | null;
}

export interface KnowledgeBaseCreate {
  name: string;
  description: string;
  category?: string | null;
  category_id?: number | null;
  icon?: KnowledgeBaseIcon;
  embedding_model_id?: number | null;
  /** 可见范围（可选，不传 = 全校公开）。SCOPE 必须同时给 scope_type / scope_id */
  visibility?: string | null;
  scope_type?: string | null;
  scope_id?: number | null;
}

/** 编辑知识库：名称与其它知识库重复时后端返回 409，message 里带具体提示 */
export interface KnowledgeBaseUpdate {
  name: string;
  description: string;
  category?: string | null;
  category_id?: number | null;
  icon: KnowledgeBaseIcon | null;
  /** 不传表示不改动；传 null 表示回退到模型中心的默认向量模型 */
  embedding_model_id?: number | null;
  /**
   * 可见范围：**不传 = 不改动**（旧客户端兼容）。
   * 传了就整组生效 —— 切回「全校公开」要显式传 visibility=PUBLIC_TENANT，
   * 后端会把 scope 一起清掉（否则会残留旧的 scope_id）。
   */
  visibility?: string | null;
  scope_type?: string | null;
  scope_id?: number | null;
}

export interface KnowledgeBaseListResponse {
  items: KnowledgeBase[];
  total: number;
}

/** 知识广场卡片 */
export interface KnowledgePlazaItem {
  id: number;
  name: string;
  description: string;
  summary: string;
  category?: string | null;
  category_id?: number | null;
  icon?: KnowledgeBaseIcon | null;
  doc_count: number;
  visibility?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  published_at?: string | null;
  tags: string[];
  featured: boolean;
  featured_weight: number;
  view_count: number;
  follow_count: number;
  like_count: number;
  favorite_count: number;
  comment_count: number;
  liked: boolean;
  favorited: boolean;
  is_following: boolean;
  can_manage: boolean;
  can_moderate?: boolean;
  cover_url?: string | null;
  owner_id?: number | null;
}

export interface KnowledgePlazaListResponse {
  items: KnowledgePlazaItem[];
  total: number;
  featured: KnowledgePlazaItem[];
  page: number;
  page_size: number;
  can_moderate?: boolean;
}

export interface KnowledgePlazaPublishPayload {
  summary?: string;
  tags?: string[];
  featured_weight?: number;
}

export interface KnowledgePlazaEntryInfo {
  kb_id: number;
  status: string;
  summary: string;
  tags: string[];
  featured_weight: number;
  cover_url?: string | null;
  published_at?: string | null;
}

export interface KnowledgePlazaTopic {
  id: number;
  name: string;
  description: string;
  doc_count: number;
  kb_id: number;
  kb_name: string;
}

export interface KnowledgePlazaAggregatedTopic {
  name: string;
  description: string;
  doc_count: number;
  kb_count: number;
  kbs: { id: number; name: string }[];
}

export interface KnowledgePlazaDocument {
  task_id: string;
  filename: string;
  kb_id: number;
  kb_name: string;
  file_size: number;
  summary: string;
  view_count: number;
  created_at?: string | null;
}

export interface KnowledgePlazaDocSearchItem {
  task_id: string;
  filename: string;
  kb_id: number;
  kb_name: string;
  snippet: string;
  match_count: number;
  updated_at?: string | null;
}

export interface KnowledgePlazaComment {
  id: number;
  kb_id: number;
  user_id: number;
  username: string;
  content: string;
  created_at?: string | null;
}

export interface KnowledgePlazaReviewItem {
  kb_id: number;
  name: string;
  summary: string;
  tags: string[];
  featured_weight: number;
  submitted_by?: number | null;
  submitted_by_name?: string | null;
  submitted_at?: string | null;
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
  /** 已入库文档占用的总字节数 */
  total_size: number;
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
  | "summarizing"
  | "graph_building"
  | "success"
  | "failed";

/** 知识图谱构建状态（任务 result.kg.status）：disabled 仅服务端关闭时出现 */
export type KgBuildStatus = "disabled" | "extracting" | "built" | "failed";

/** 任务 result 里的知识图谱摘要 */
export interface KgResultSummary {
  status: KgBuildStatus;
  node_count?: number;
  edge_count?: number;
  model?: string;
  store?: string;
  warning?: string | null;
  error?: string | null;
  /**
   * 抽取过程中逐批失败的原因（部分批次失败以前是静默的）。
   * 后端不再吞掉 LLM 报错，会原样带回来给用户看 —— 图谱照样建出来，
   * 但用户要知道它缺了几批内容。
   */
  errors?: string[] | null;
  /** 非失败的提示（结果被服务端上限截断等），应与 errors 分开展示 */
  warnings?: string[] | null;
  /** 本次图谱实际覆盖的正文范围；truncated 表示尾部未参与抽取 */
  coverage?: {
    total_chars: number;
    covered_chars: number;
    batches_total: number;
    batches_used: number;
    truncated: boolean;
  } | null;
  /** 没对齐上、已进「待人工复核」队列的知识点数（含没有候选的） */
  pending_review?: number | null;
  /** 对齐命中数 */
  aligned?: number | null;
  /**
   * 对齐链路摘要：status=degraded 表示向量服务不可用 / 静态概念库为空，
   * 这次对齐是降级跑完的（任务仍是 built，但 aligned 会异常低）。
   */
  alignment?: {
    status: "ok" | "degraded";
    reason: string;
    total: number;
    aligned: number;
    pending_review: number | null;
  } | null;
}

/**
 * 任务 result 里的全局宏观图谱摘要。
 *
 * 与微观图谱**同一次触发**（同一趟 enable_kg）构建：首次导入做冷启动，
 * 之后每次导入增量并进去。status=skipped 表示这次的课程切片不够（不足 2 条）。
 */
export interface KgGlobalResultSummary {
  status: "built" | "skipped" | "failed";
  /** built 时的构建方式：冷启动 / 增量分流 */
  mode?: "cold_start" | "incremental";
  texts?: number;
  /** skipped 时全局聚类至少需要的课程数 */
  min_texts?: number;
  clusters?: number;
  summarized?: number | null;
  llm_calls?: number | null;
  hierarchy_levels?: number;
  assigned?: number;
  new_clusters?: number;
  alerts?: number;
  reason?: string;
  error?: string;
  errors?: string[];
}

export interface KnowledgeCategory {
  id: number;
  parent_id: number | null;
  name: string;
  sort_order: number;
  kb_count: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeFolder {
  id: number;
  kb_id: number;
  parent_id: number | null;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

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
  /** 目录文件夹；空表示根目录 */
  folder_id?: number | null;
  sort_order?: number;
  /** 任务类型：document / url_page / url_attachment / url_source */
  task_type: string;
  /** 页面原始 URL，仅 URL 导入的子任务有 */
  source_url: string | null;
  /** 任务结果详情（分块/向量数量、使用的模型）；未跑完或旧数据为 null */
  result: ImportTaskResultSummary | null;
  /** LLM 生成的知识概览；未生成 / 失败 / 旧任务为 null */
  summary: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

/** 切分前的文档画像（用于解释自动策略为什么这样选） */
export interface ChunkDocumentProfile {
  total_chars: number;
  prose_chars: number;
  table_chars: number;
  noise_chars: number;
  block_count: number;
  heading_count: number;
  table_count: number;
  text_unit_count: number;
  table_ratio: number;
  prose_ratio: number;
  max_table_row_chars?: number;
  max_table_columns?: number;
  avg_text_unit_chars?: number;
}

/** 一次切分的质量摘要（写入任务 result.chunk_quality） */
export interface ChunkQuality {
  requested_strategy: string;
  resolved_strategy: string;
  semantic_used: boolean;
  semantic_fallback_reason: string | null;
  /** auto 是否按文档画像调整过块大小 / 灵敏度 */
  auto_tuned?: boolean;
  auto_reason?: string | null;
  effective_max_chars?: number;
  effective_table_max_chars?: number;
  effective_sensitivity?: string;
  chunk_count: number;
  total_chars: number;
  table_chunks: number;
  table_chunks_with_header: number;
  header_complete_ratio: number;
  oversize_chunks: number;
  empty_chunks: number;
  profile: ChunkDocumentProfile;
  warnings: string[];
}

/** 任务结果详情的结构化部分（GET .../result 详情接口会带更完整的内容） */
export interface ImportTaskResultSummary {
  chunk_count?: number | null;
  vector_count?: number | null;
  models?: { purpose: string; model: string }[];
  /** 正文是否真的写进了向量库；解析成功但未向量化时为 false */
  indexed?: boolean;
  /** 未向量化时后端给的提示语（正常进库为 null） */
  warning?: string | null;
  /** 切分质量摘要（音频/视频与未切分的任务没有这个键） */
  chunk_quality?: ChunkQuality | null;
  /** 知识图谱构建摘要；未开启图谱构建或旧任务为空 */
  kg?: KgResultSummary | null;
  /** 全局宏观图谱摘要（与微观图谱同一次触发里构建）；未开启或旧任务为空 */
  kg_global?: KgGlobalResultSummary | null;
}

/** 一条结构化知识点：主题 + 核心概念 + 论据（知识概览的组成块） */
export interface KnowledgePointItem {
  topic: string;
  core_concept: string;
  details: string[];
}

/** 结果详情接口（GET /knowledge/{kb}/import-tasks/{taskId}/result） */
export interface ImportTaskResultDetail {  task_id: string;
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
  /** 解析成功但没能写进向量库时的提示语（正常进库为 null） */
  warning: string | null;
  /** 知识概览（弹窗打开时实时取）。旧任务 / 未生成为空 */
  summary: string | null;
  /** 结构化核心知识点：[{topic, core_concept, details}]；旧任务 / 未生成为空数组 */
  key_points_structured: KnowledgePointItem[];
  /** built / failed / skipped；null 表示没跑过概览逻辑的旧任务 */
  summary_status: string | null;
  summary_error: string | null;
  /** 切分质量摘要；音频/视频或未切分任务为 null */
  chunk_quality?: ChunkQuality | null;
  /** 文档地图状态：building / ready / failed；null 表示还没有地图记录 */
  map_status: string | null;
  /** 根据当前文档地图生成的推荐问题 */
  suggested_questions: string[];
  /**
   * 按需生成的三种产物，键为 summary / diagram / mindmap。
   * 键不存在 = 还没生成过（前端显示生成入口）；有键且 status=built 才有 content。
   */
  artifacts: Partial<Record<ImportTaskArtifactKind, ImportTaskArtifact>>;
}

/** 按需生成的后置产物类型 */
export type ImportTaskArtifactKind = "summary" | "diagram" | "mindmap";

/** 解析结果里的单个知识分块 */
export interface KnowledgeChunk {
  id: number;
  chunk_index: number;
  media_type: string;
  content_kind: string;
  section: string | null;
  content: string;
  start_ms: number;
  end_ms: number;
  speakers: string;
  enabled: boolean;
  source: "auto" | "manual" | string;
  version: number;
  updated_at: string;
  /** 后端按正文推断：text / table */
  chunk_type?: "text" | "table";
  /** 按字符数近似的块大小 */
  token_count?: number;
  /** 表格块是否带完整表头；自描述行按 true 处理 */
  header_complete?: boolean;
}

export interface KnowledgeChunkList {
  items: KnowledgeChunk[];
  total: number;
  page: number;
  page_size: number;
  editable: boolean;
  read_only_reason: string | null;
}

export interface KnowledgeChunkCreate {
  content: string;
  section?: string | null;
}

export interface KnowledgeChunkUpdate {
  content?: string;
  enabled?: boolean;
  version?: number;
}

/** 单种按需产物的状态。content 为 Markdown（知识总结）或 Mermaid 源码（图解/导图） */
export interface ImportTaskArtifact {
  status: "built" | "failed" | "skipped" | string;
  content?: string | null;
  model?: string | null;
  generated_at?: string | null;
  error?: string | null;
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

/**
 * 文档级「问 AI」是否就绪：解析成功，且没有被明确标记为未向量化。
 *
 * 旧任务的 result 里没有 indexed 字段，只有明确为 false 才拦截；否则导入失败 /
 * 解析中 / 未进向量库的文档也能提问，最后只会得到「没有检索到」这种误导性回答。
 */
export function isChatReady(
  task: ImportTask | null | undefined,
  mapStatus?: string | null,
): boolean {
  return (
    task?.status === "success" &&
    task?.result?.indexed !== false &&
    mapStatus === "ready"
  );
}

/** 问 AI 不可用时的原因；可用于页签 title 和聊天区提示 */
export function chatUnavailableReason(
  task: ImportTask | null | undefined,
  mapStatus?: string | null,
): string {
  if (!task) return "";
  if (task.status === "failed") return "文档导入失败，暂时无法提问。";
  if (task.status !== "success") {
    return `文档还在处理中${
      task.progress > 0 ? `（${task.progress}%）` : ""
    }，完成后即可提问。`;
  }
  if (task.result?.indexed === false) {
    return "文档解析成功，但尚未完成向量化（未写入检索索引），暂时无法提问。";
  }
  // 智能体依赖文档地图：地图没就绪前不放行，避免静默降级到普通 RAG
  if (mapStatus === "failed") {
    return "文档知识地图生成失败，暂时无法提问。";
  }
  if (mapStatus === "building") {
    return "文档知识地图生成中，完成后即可提问。";
  }
  if (mapStatus !== "ready") {
    return "文档知识地图尚未就绪，暂时无法提问。";
  }
  return "";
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

/** 智能专题：由文档内容自动归纳的分组（与手动目录正交） */
export interface KnowledgeTopic {
  id: number;
  name: string;
  description: string;
  keywords: string[];
  doc_count: number;
  source: "auto" | "manual";
  name_locked: boolean;
  cover_task_id: string | null;
  updated_at: string;
}

export interface KnowledgeTopicJob {
  id: number;
  batch_id: string | null;
  mode: "incremental" | "rebuild";
  status: "queued" | "running" | "success" | "failed";
  progress: number;
  total: number;
  processed: number;
  error_message: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface KnowledgeTopicListResponse {
  kb_id: number;
  items: KnowledgeTopic[];
  total: number;
  document_total: number;
  uncategorized: number;
  job: KnowledgeTopicJob | null;
  can_write?: boolean;
}
