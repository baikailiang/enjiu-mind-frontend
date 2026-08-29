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
  doc_count: number;
  updated_at: string;
  created_at: string;
}

export interface KnowledgeBaseCreate {
  name: string;
  description: string;
  icon?: KnowledgeBaseIcon;
}

/** 编辑知识库：名称、描述必填；icon 传 null 表示回退到首字母图标 */
export interface KnowledgeBaseUpdate {
  name: string;
  description: string;
  icon: KnowledgeBaseIcon | null;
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

export interface ImportTask {
  id: number;
  task_id: string;
  batch_id: string;
  kb_id: number;
  filename: string;
  file_size: number;
  status: ImportTaskStatus;
  error_message: string | null;
  /** 被投递执行的次数（worker 异常退出后由队列重投） */
  attempt_count: number;
  markdown_path: string | null;
  image_paths: string[];
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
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
