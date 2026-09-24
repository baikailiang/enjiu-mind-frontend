import type {
  ImportTask,
  ImportTaskListResponse,
  ImportTaskArtifact,
  ImportTaskArtifactKind,
  ImportTaskResultDetail,
  KnowledgeBase,
  KnowledgeBaseCreate,
  KnowledgeBaseDocStats,
  KnowledgeBaseListResponse,
  KnowledgeBaseStats,
  KnowledgeBaseUpdate,
  UrlPageListResponse,
  UrlSource,
} from "@/types/knowledge";
import type {
  AiModel,
  AiModelCreate,
  AiModelListResponse,
  AiModelUpdate,
  ModelCatalog,
  ModelType,
} from "@/types/model";
import { clearAuth } from "@/lib/auth";
import { applyCatalogSupplements } from "@/lib/model-catalog-supplement";
import { streamSSE } from "@/components/workflow/sse";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";
const API_PREFIX = process.env.NEXT_PUBLIC_API_PREFIX || "/api/v1";

/**
 * 拼一个完整的 API 地址。
 * SSE 是手写 fetch + ReadableStream 解析（见 components/workflow/sse.ts），
 * 拿不到 request() 的封装，所以需要它来对齐 base 与 prefix。
 */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${API_PREFIX}${path}`;
}

/** 当前登录态 token；SSE 与下载同样取不到 request() 的自动注入，要自己带上 */
export function authToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("enjiu_token");
}

export class ApiError extends Error {  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface RequestOptions extends RequestInit {
  auth?: boolean;
  /** true 时返回 Blob（快照这类二进制/文件响应），跳过 JSON 解析 */
  raw?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = false, raw = false, headers, ...rest } = options;
  const finalHeaders: Record<string, string> = {
    Accept: "application/json",
    ...(headers as Record<string, string> | undefined),
  };

  // 租户上下文提示头：服务端只把它当 hint（权威值以用户 DB 记录为准）。
  // 直接读 org-context 写的 localStorage 键，避免 api <-> org-context 循环依赖
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem("enjiu_org_context_v1");
      const tenant = raw ? (JSON.parse(raw) as { tenant_id?: number }).tenant_id : null;
      if (tenant) finalHeaders["X-Tenant-Id"] = String(tenant);
    } catch {
      // 上下文缓存损坏：不带提示头，服务端按默认租户兜底
    }
  }

  if (auth && typeof window !== "undefined") {
    const token = window.localStorage.getItem("enjiu_token");
    if (token) finalHeaders["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${API_PREFIX}${path}`, {
    ...rest,
    headers: finalHeaders,
  });

  if (!res.ok) {
    if (auth && res.status === 401 && typeof window !== "undefined") {
      clearAuth();
      window.location.href = "/login";
    }
    let message = `请求失败 (${res.status})`;
    try {
      const data = (await res.json()) as { detail?: string | { msg?: string }[] };
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
        message = data.detail[0].msg;
      }
    } catch {
      // ignore parse error
    }
    throw new ApiError(message, res.status);
  }

  if (raw) return (await res.blob()) as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
}

export function login(username: string, password: string): Promise<LoginResponse> {
  const body = new URLSearchParams({ username, password });
  return request<LoginResponse>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
}

// ── 知识库 ────────────────────────────────────────────────────────────────────

export function listKnowledgeBases(params?: {
  keyword?: string;
  page?: number;
  page_size?: number;
}): Promise<KnowledgeBaseListResponse> {
  const q = new URLSearchParams();
  if (params?.keyword) q.set("keyword", params.keyword);
  if (params?.page) q.set("page", String(params.page));
  if (params?.page_size) q.set("page_size", String(params.page_size));
  const qs = q.toString();
  return request<KnowledgeBaseListResponse>(`/knowledge${qs ? `?${qs}` : ""}`, {
    auth: true,
  });
}

/** 概览统计，覆盖全量数据；列表分页后不能再由前端按当前页汇总 */
export function getKnowledgeBaseStats(): Promise<KnowledgeBaseStats> {
  return request<KnowledgeBaseStats>("/knowledge/stats", { auth: true });
}

export function createKnowledgeBase(data: KnowledgeBaseCreate): Promise<KnowledgeBase> {  return request<KnowledgeBase>("/knowledge", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, scene: "general" }),
  });
}

export function getKnowledgeBase(id: number): Promise<KnowledgeBase> {
  return request<KnowledgeBase>(`/knowledge/${id}`, {
    auth: true,
  });
}

/** 编辑知识库。名称与其它知识库重复时后端返回 409，message 里带具体提示 */
export function updateKnowledgeBase(
  id: number,
  data: KnowledgeBaseUpdate
): Promise<KnowledgeBase> {
  return request<KnowledgeBase>(`/knowledge/${id}`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/** 单个知识库的文档统计汇总；随导入进度变化，不做缓存 */
export function getKnowledgeBaseDocStats(id: number): Promise<KnowledgeBaseDocStats> {
  return request<KnowledgeBaseDocStats>(`/knowledge/${id}/stats`, { auth: true });
}

export function deleteKnowledgeBase(id: number): Promise<void> {  return request<void>(`/knowledge/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

export interface SkippedImportFile {
  filename: string;
  reason: string;
}

export type ImportCapabilityStatus =
  | "implemented"
  | "partial"
  | "unimplemented"
  | "unsupported";

export interface ImportCapability {
  key: string;
  status: ImportCapabilityStatus;
  value_type: string;
  default: unknown;
  applies_to: string[];
  description: string;
  limitations?: string | null;
}

export interface ImportCapabilitiesResponse {
  items: ImportCapability[];
}

export interface ImportKnowledgeResponse {
  message: string;
  batch_id: string;
  tasks: ImportTask[];
  skipped: SkippedImportFile[];
  url_source_id?: number | null;
  parent_task_id?: string | null;
  progress_url?: string | null;
}

export function getImportCapabilities(kbId: number): Promise<ImportCapabilitiesResponse> {
  return request<ImportCapabilitiesResponse>(`/knowledge/${kbId}/import-capabilities`, {
    auth: true,
  });
}

export function importKnowledge(
  kbId: number,
  formData: FormData,
  /** 上传进度回调（0-100）：fetch 拿不到上传字节进度，这里用 XHR 实现，
   *  让「提交后等待」变成看得见的上传百分比 */
  onProgress?: (percent: number) => void,
): Promise<ImportKnowledgeResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST", `${API_BASE_URL}${API_PREFIX}/knowledge/${kbId}/documents`);
    xhr.setRequestHeader("Accept", "application/json");
    if (typeof window !== "undefined") {
      const token = window.localStorage.getItem("enjiu_token");
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      // 与 request() 同一套租户提示头逻辑（直接读缓存键，避免循环依赖）
      try {
        const raw = window.localStorage.getItem("enjiu_org_context_v1");
        const tenant = raw
          ? (JSON.parse(raw) as { tenant_id?: number }).tenant_id
          : null;
        if (tenant) xhr.setRequestHeader("X-Tenant-Id", String(tenant));
      } catch {
        // 上下文缓存损坏：不带提示头，服务端按默认租户兜底
      }
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status === 401 && typeof window !== "undefined") {
        clearAuth();
        window.location.href = "/login";
        reject(new ApiError("登录已过期，请重新登录", 401));
        return;
      }
      let message = `请求失败 (${xhr.status})`;
      try {
        const data = JSON.parse(xhr.responseText) as {
          detail?: string | { msg?: string }[];
        };
        if (typeof data.detail === "string") message = data.detail;
        else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
          message = data.detail[0].msg;
        }
      } catch {
        // 非 JSON 响应：保留通用文案
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as ImportKnowledgeResponse);
        } catch (exc) {
          reject(new ApiError("响应解析失败", xhr.status));
        }
      } else {
        reject(new ApiError(message, xhr.status));
      }
    };
    xhr.onerror = () => reject(new ApiError("网络错误，文件上传失败", 0));
    xhr.send(formData);
  });
}

/**
 * 删除一条导入记录。后端会连带清掉上传的原文件和解析产物，不可恢复。
 * 正在解析中（processing）的任务会返回 409。
 */
export function deleteImportTask(kbId: number, taskId: string): Promise<void> {
  return request<void>(`/knowledge/${kbId}/import-tasks/${taskId}`, {
    method: "DELETE",
    auth: true,
  });
}

// ── 知识图谱 ──────────────────────────────────────────────────────────────────

/** 图谱节点（可视化预览用） */
export interface GraphNodeData {
  uid: string;
  label: string;
  name: string;
  properties: Record<string, unknown>;
}

/** 图谱关系：source / target 是节点 uid */
export interface GraphEdgeData {
  source: string;
  target: string;
  type: string;
  properties: Record<string, unknown>;
}

/** 某个导入任务抽取出的知识图谱 */
export interface TaskGraphResponse {
  task_id: string;
  kb_id: number;
  filename: string;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  /** 任务结果里的图谱摘要（状态/数量/模型）；未开启或旧任务为 null */
  kg: {
    status: string;
    node_count?: number;
    edge_count?: number;
    model?: string;
    store?: string;
    warning?: string | null;
    error?: string | null;
  } | null;
}

/** 获取一份文档抽取出的知识图谱（GET /knowledge/{kb}/import-tasks/{taskId}/graph） */
export function getImportTaskGraph(
  kbId: number,
  taskId: string
): Promise<TaskGraphResponse> {
  return request<TaskGraphResponse>(
    `/knowledge/${kbId}/import-tasks/${taskId}/graph`,
    { auth: true }
  );
}

// ── 智能问答（多模态 RAG）────────────────────────────────────────────────────

/** 一条引用源的标准元数据（角标、溯源面板、播放器共用） */
export interface RagSource {
  chunk_id: string;
  doc_id: string;
  doc_name: string;
  doc_type: "text" | "pdf" | "audio" | "video";
  score: number;
  snippet: string;
  /** 现有分块没有页码，恒为 null（前端降级展示章节/段落） */
  page_number?: number | null;
  paragraph_index?: number | null;
  section?: string;
  /** 音视频可播放地址（相对路径，需拼站点地址与短时效 token） */
  media_url?: string | null;
  start_time?: number | null;
  end_time?: number | null;
  /** 如 `02:05 - 02:40` */
  formatted_time?: string | null;
  content_kind?: string;
  speakers?: string;
  kb_id?: number | null;
}

export interface RagChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface RagChatStreamBody {
  query: string;
  kb_id?: number | null;
  doc_ids?: string[];
  history?: RagChatHistoryItem[];
  top_k?: number;
}

/** done 事件的统计载荷 */
export interface RagChatDoneStats {
  elapsed_ms?: number;
  answer_chars?: number;
  empty?: boolean;
  error?: boolean;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** SSE 流式问答的回调集合：sources 先行 -> message 增量 -> done / error */
export interface RagChatStreamHandlers {
  onSources: (sources: RagSource[], elapsedMs: number) => void;
  onDelta: (delta: string) => void;
  onDone: (stats: RagChatDoneStats) => void;
  onError: (message: string, detail?: string) => void;
}

/**
 * 发起一次流式问答（POST /chat/rag/stream）。
 * 复用工作流的 fetch-SSE 客户端：POST 携带 Bearer、支持 AbortSignal 中断、
 * 容忍服务端心跳注释行。连接断开（用户停止）由 signal 触发、走 onDone 收尾。
 */
export function streamRagChat(
  body: RagChatStreamBody,
  handlers: RagChatStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const token =
    typeof window !== "undefined" ? window.localStorage.getItem("enjiu_token") : null;
  return streamSSE(
    `${API_BASE_URL}${API_PREFIX}/chat/rag/stream`,
    { method: "POST", body, token, signal },
    {
      onEvent: (event, data) => {
        if (event === "sources") {
          handlers.onSources(
            Array.isArray(data.sources) ? (data.sources as RagSource[]) : [],
            Number(data.elapsed_ms) || 0
          );
        } else if (event === "message") {
          if (typeof data.delta === "string" && data.delta) handlers.onDelta(data.delta);
        } else if (event === "done") {
          handlers.onDone(data as RagChatDoneStats);
        } else if (event === "error") {
          handlers.onError(
            typeof data.message === "string" ? data.message : "回答生成失败",
            typeof data.detail === "string" ? data.detail : undefined
          );
        }
      },
      onError: (error) => handlers.onError(error.message),
    }
  );
}

/** 换发音视频播放用的短时效 token（scope=media，默认 30 分钟） */
export function fetchMediaToken(): Promise<{ token: string; expires_in: number }> {
  return request<{ token: string; expires_in: number }>("/chat/media-token", {
    method: "POST",
    auth: true,
  });
}

/** 相对媒体地址 -> 带鉴权的完整播放地址（<video> 标签的 src） */
export function buildMediaUrl(
  mediaUrl: string,
  mediaToken: string
): string {
  return `${API_BASE_URL}${mediaUrl}?token=${encodeURIComponent(mediaToken)}`;
}

/** 换发媒体 token：距上次成功换发不足 20 分钟时直接复用（避免每次播放都请求） */
let mediaTokenCache: { token: string; fetchedAt: number } | null = null;
const MEDIA_TOKEN_REUSE_MS = 20 * 60 * 1000;

export async function getMediaTokenWithCache(): Promise<string> {
  if (mediaTokenCache && Date.now() - mediaTokenCache.fetchedAt < MEDIA_TOKEN_REUSE_MS) {
    return mediaTokenCache.token;
  }
  const { token } = await fetchMediaToken();
  mediaTokenCache = { token, fetchedAt: Date.now() };
  return token;
}

export function listImportTasks(
  kbId: number,
  params?: { page?: number; page_size?: number }
): Promise<ImportTaskListResponse> {
  const q = new URLSearchParams();
  if (params?.page) q.set("page", String(params.page));
  if (params?.page_size) q.set("page_size", String(params.page_size));
  const qs = q.toString();
  return request<ImportTaskListResponse>(
    `/knowledge/${kbId}/import-tasks${qs ? `?${qs}` : ""}`,
    { auth: true }
  );
}

// ── 导入任务结果详情 ──────────────────────────────────────────────────────────

export function getImportTaskResult(
  kbId: number,
  taskId: string
): Promise<ImportTaskResultDetail> {
  return request<ImportTaskResultDetail>(
    `/knowledge/${kbId}/import-tasks/${taskId}/result`,
    { auth: true }
  );
}

/**
 * 按需生成一种后置产物（知识总结 / 知识图解 / 思维导图）。
 *
 * 服务端「只生成一次」：已有成功缓存会直接返回，不会重复调模型。同步执行，
 * 一次调用可能几十秒，调用方要给加载态。
 */
export function generateImportTaskArtifact(
  kbId: number,
  taskId: string,
  kind: ImportTaskArtifactKind
): Promise<ImportTaskArtifact> {
  return request<ImportTaskArtifact>(
    `/knowledge/${kbId}/import-tasks/${taskId}/artifacts/${kind}`,
    { method: "POST", auth: true }
  );
}

/** 解析后的 Markdown 正文（音视频任务即转写文本）。Blob 交给调用方转文本或下载 */
export function fetchImportTaskMarkdown(
  kbId: number,
  taskId: string
): Promise<Blob> {
  return request<Blob>(
    `/knowledge/${kbId}/import-tasks/${taskId}/result/markdown`,
    { auth: true, raw: true }
  );
}

/** 按序号取解析产出的图片 */
export function fetchImportTaskImage(
  kbId: number,
  taskId: string,
  index: number
): Promise<Blob> {
  return request<Blob>(
    `/knowledge/${kbId}/import-tasks/${taskId}/result/images/${index}`,
    { auth: true, raw: true }
  );
}

/** 原始文件（上传件或 URL 页面/附件落盘文件），按附件下载、保留原文件名 */
export function fetchImportTaskSource(
  kbId: number,
  taskId: string
): Promise<Blob> {
  return request<Blob>(
    `/knowledge/${kbId}/import-tasks/${taskId}/result/source`,
    { auth: true, raw: true }
  );
}

// ── URL 来源（网页抓取与溯源） ────────────────────────────────────────────────

export function listUrlSources(kbId: number): Promise<UrlSource[]> {
  return request<UrlSource[]>(`/knowledge/${kbId}/url-sources`, { auth: true });
}

export function listUrlPages(
  kbId: number,
  sourceId: number,
  params?: { page?: number; page_size?: number }
): Promise<UrlPageListResponse> {
  const q = new URLSearchParams();
  if (params?.page) q.set("page", String(params.page));
  if (params?.page_size) q.set("page_size", String(params.page_size));
  const qs = q.toString();
  return request<UrlPageListResponse>(
    `/knowledge/${kbId}/url-sources/${sourceId}/pages${qs ? `?${qs}` : ""}`,
    { auth: true }
  );
}

/** 更新来源配置。config 传完整 JSON 字符串；后端会校验并整体替换 */
export function updateUrlSource(
  kbId: number,
  sourceId: number,
  payload: { config?: string }
): Promise<UrlSource> {
  return request<UrlSource>(`/knowledge/${kbId}/url-sources/${sourceId}`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/**
 * 拉取页面原始 HTML 快照（Blob，带鉴权）。
 * 内容来自第三方网站，调用方必须放进 sandbox 环境预览或走下载，
 * 不能直接写进本站的 document。
 */
export function fetchUrlPageSnapshot(
  kbId: number,
  sourceId: number,
  pageId: number
): Promise<Blob> {
  return request<Blob>(
    `/knowledge/${kbId}/url-sources/${sourceId}/pages/${pageId}/snapshot`,
    { auth: true, raw: true }
  );
}

// ── 模型管理 ────────────────────────────────────────────────────────────────

/**
 * 厂商目录：三类用途各自可选的云厂商、接口地址与推荐模型。
 * 前端的厂商下拉与「选完厂商自动填地址」全部依赖它，不在前端另抄一份。
 *
 * applyCatalogSupplements 是后端目录补齐前的临时兜底（只追加目录里没有的模型名，
 * 撞名以目录为准；另把用途名换成产品口径「深度思考」「视觉理解」），挂在这里而不是
 * 各页面里，是为了让所有取目录的地方看到同一份清单和同一套叫法。
 * 后端补齐后把它和 lib/model-catalog-supplement.ts 一起删掉。
 */
export function getModelCatalog(): Promise<ModelCatalog> {
  return request<ModelCatalog>("/models/vendors", { auth: true }).then(
    applyCatalogSupplements,
  );
}

export function listModels(modelType?: ModelType): Promise<AiModelListResponse> {
  const qs = modelType ? `?model_type=${modelType}` : "";
  return request<AiModelListResponse>(`/models${qs}`, { auth: true });
}

export function createModel(payload: AiModelCreate): Promise<AiModel> {
  return request<AiModel>("/models", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** 更新。payload 里不带 api_key 就表示不改密钥（编辑时前端拿不到明文） */
export function updateModel(id: number, payload: AiModelUpdate): Promise<AiModel> {
  return request<AiModel>(`/models/${id}`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function setDefaultModel(id: number): Promise<AiModel> {
  return request<AiModel>(`/models/${id}/default`, { method: "POST", auth: true });
}

export function deleteModel(id: number): Promise<void> {
  return request<void>(`/models/${id}`, { method: "DELETE", auth: true });
}

// =====================================================================
// 工作流模块（完全隔离的新增区块，不改动上方任何既有逻辑）
// =====================================================================
import type {
  GraphDSL,
  NodeTestResult,
  RunListResponse,
  UpstreamVarSource,
  WorkflowDetail,
  WorkflowListResponse,
  WorkflowRun,
  WorkflowVersion,
} from "@/types/workflow";

export interface WorkflowCreatePayload {
  name: string;
  description?: string;
  icon?: string;
  graph_dsl?: GraphDSL | null;
}

export interface WorkflowUpdatePayload {
  name?: string;
  description?: string;
  icon?: string;
  graph_dsl?: GraphDSL | null;
}

export function listWorkflows(params?: { keyword?: string; page?: number; page_size?: number }): Promise<WorkflowListResponse> {
  const q = new URLSearchParams();
  if (params?.keyword) q.set("keyword", params.keyword);
  if (params?.page) q.set("page", String(params.page));
  if (params?.page_size) q.set("page_size", String(params.page_size));
  const qs = q.toString();
  return request<WorkflowListResponse>(`/workflows${qs ? `?${qs}` : ""}`, { auth: true });
}

export function createWorkflow(payload: WorkflowCreatePayload): Promise<WorkflowDetail> {
  return request<WorkflowDetail>("/workflows", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getWorkflow(id: number | string): Promise<WorkflowDetail> {
  return request<WorkflowDetail>(`/workflows/${id}`, { auth: true });
}

export function updateWorkflow(id: number | string, payload: WorkflowUpdatePayload): Promise<WorkflowDetail> {
  return request<WorkflowDetail>(`/workflows/${id}`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteWorkflow(id: number): Promise<{ msg: string }> {
  return request<{ msg: string }>(`/workflows/${id}`, { method: "DELETE", auth: true });
}

export function publishWorkflow(id: number | string, note = ""): Promise<{ version: number }> {
  return request<{ version: number }>(`/workflows/${id}/publish`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note }),
  });
}

export function listWorkflowVersions(id: number | string): Promise<WorkflowVersion[]> {
  return request<WorkflowVersion[]>(`/workflows/${id}/versions`, { auth: true });
}

export function rollbackWorkflow(id: number | string, version: number): Promise<WorkflowDetail> {
  return request<WorkflowDetail>(`/workflows/${id}/versions/${version}/rollback`, { method: "POST", auth: true });
}

export function importWorkflowDSL(dsl: string, name?: string): Promise<WorkflowDetail> {
  return request<WorkflowDetail>("/workflows/import", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dsl, name: name || undefined }),
  });
}

export function runWorkflow(
  id: number | string,
  payload: { inputs: Record<string, unknown>; source?: "draft" | "published" },
): Promise<WorkflowRun> {
  return request<WorkflowRun>(`/workflows/${id}/run`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function listWorkflowRuns(id: number | string, page = 1, page_size = 20): Promise<RunListResponse> {
  return request<RunListResponse>(`/workflows/${id}/runs?page=${page}&page_size=${page_size}`, { auth: true });
}

export function getWorkflowRun(id: number | string, runId: number): Promise<WorkflowRun> {
  return request<WorkflowRun>(`/workflows/${id}/runs/${runId}`, { auth: true });
}

export function testWorkflowNode(payload: {
  node_type: string;
  data: Record<string, unknown>;
  inputs?: Record<string, unknown>;
}): Promise<NodeTestResult> {
  return request<NodeTestResult>("/workflows/nodes/test", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getUpstreamVars(id: number | string, nodeId: string): Promise<UpstreamVarSource[]> {
  return request<UpstreamVarSource[]>(`/workflows/${id}/nodes/${nodeId}/upstream-vars`, { auth: true });
}

/** 导出的 DSL 文本（YAML/JSON）。文本响应不能走 request()（它固定 res.json()），单独 fetch */
export async function exportWorkflowDSLText(id: number | string, format: "yaml" | "json"): Promise<string> {
  const token = typeof window !== "undefined" ? window.localStorage.getItem("enjiu_token") : null;
  const res = await fetch(`${API_BASE_URL}${API_PREFIX}/workflows/${id}/export?format=${format}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    throw new ApiError(`导出失败 (${res.status})`, res.status);
  }
  return await res.text();
}

/** SSE 流地址（fetch 流式读取用，EventSource 也可直接用 GET 版本） */
export function workflowRunStreamUrl(id: number | string): string {
  return `${API_BASE_URL}${API_PREFIX}/workflows/${id}/run/stream`;
}

/** 运行级节点排错日志（可观测性） */
export function getRunLogs(workflowId: number | string, runId: number): Promise<import("@/types/workflow").NodeExecutionLog[]> {
  return request<import("@/types/workflow").NodeExecutionLog[]>(`/workflows/${workflowId}/runs/${runId}/logs`, { auth: true });
}

// ── 组织与租户上下文 ──────────────────────────────────────────────────────────

export interface OrgContextInfo {
  user_id: number;
  tenant_id: number;
  is_superuser: boolean;
  org_scopes: number[];
  visibility_choices: { value: string; label: string }[];
}

export interface OrgUnitInfo {
  id: number;
  tenant_id: number;
  unit_type: string;
  name: string;
  parent_id: number | null;
}

/** 当前用户的钥匙包（租户 / 组织 / 可见范围候选） */
export function getOrgContext(): Promise<OrgContextInfo> {
  return request<OrgContextInfo>("/org/context", { auth: true });
}

/** 本租户的组织列表（可见范围选择器候选） */
export function listOrgUnits(): Promise<OrgUnitInfo[]> {
  return request<OrgUnitInfo[]>("/org/units", { auth: true });
}
