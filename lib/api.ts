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
  KnowledgeChunk,
  KnowledgeChunkCreate,
  KnowledgeChunkList,
  KnowledgeChunkUpdate,
  KnowledgeCategory,
  KnowledgeFolder,
  KnowledgeTopic,
  KnowledgeTopicJob,
  KnowledgeTopicListResponse,
  ReindexResponse,
  ReindexStatus,
  UrlPageListResponse,
  UrlSource,
} from "@/types/knowledge";
import type {
  AiModel,
  AiModelCreate,
  AiModelDetail,
  AiModelListResponse,
  AiModelUpdate,
  ModelCatalog,
  ModelListFilters,
  ModelRoleGrantEntry,
  ModelTenantAccessItem,
  ModelTestRecord,
  ModelType,
} from "@/types/model";
import type {
  ConnectorRecord,
  ConnectorRoleGrantEntry,
  ConnectorTestResult,
} from "@/types/connector";
import type {
  ExpertRecord,
  ExpertReferenceOption,
} from "@/types/expert";
import type {
  SkillAdminRecord,
  SkillRoleGrantEntry,
  SkillVersionRecord,
} from "@/types/skill-admin";
import { clearAuth, type AuthUser } from "@/lib/auth";
import { streamSSE } from "@/lib/sse";
import type {
  ExpertEntitlement,
  ExpertMarketItem,
  ExpertMarketList,
  ExpertRecommendation,
  ExpertReviewList,
} from "@/types/expert-market";
import type {
  SkillMarketConfig,
  SkillMarketDetail,
  SkillMarketInstallReportPayload,
  SkillMarketInstallResult,
  SkillMarketList,
  SkillMarketPublishPayload,
  SkillMarketPublishResult,
} from "@/types/skill-market";

// 默认走同源转发（见 next.config.mjs 的 rewrites）：浏览器只看到面板自己的域名，
// 不产生跨域请求，也就不依赖后端 CORS 名单，分享出去的页面在别人机器上也能用。
// （后端地址由服务端代理持有，改它要改 API_PROXY_ORIGIN 并重新打包，见该文件注释。）
// 这里取 window.location.origin 而不是留空，是因为这些地址不只用于 fetch：
// 还会被当成绝对 URL 展示（分享弹窗里的 curl 示例）并赋给 <img>/<video>/下载链接，
// 绝对形式在这几种用法下都成立。显式设置 NEXT_PUBLIC_API_BASE_URL 时仍然直连后端，
// 那条路径回到原来的跨域 + CORS 语义。
const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  (typeof window === "undefined" ? "" : window.location.origin);
const API_PREFIX = process.env.NEXT_PUBLIC_API_PREFIX || "/api/v1";

/**
 * 错误文案会被原样渲染到页面上，而公开分享的访问令牌就长在 /public/apps/<token>
 * 这段路径里。拼消息前先把它替换掉，免得报错时把凭据留在屏幕、截图或复制内容中。
 */
function redactShareToken(url: string): string {
  return url.replace(/\/public\/apps\/[^/?#]+/g, "/public/apps/{token}");
}

/**
 * 拼一个完整的 API 地址。
 * SSE 是手写 fetch + ReadableStream 解析（见 lib/sse.ts），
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

  const url = `${API_BASE_URL}${API_PREFIX}${path}`;
  const method = (rest.method || "GET").toUpperCase();

  let res: Response;
  try {
    res = await fetch(url, { ...rest, headers: finalHeaders });
  } catch (err) {
    // fetch 只在**一个响应都没拿到**时抛 TypeError，而 message 恒为
    // "Failed to fetch" —— 它不区分「服务没启动」「端口不对」「断网」
    // 「被跨域策略拦下」这几种情况，等于什么都没说。
    // 这里至少补上「方法 + 完整地址」，用户和排查者才知道是哪个请求、连的哪台机器。
    if ((err as Error)?.name === "AbortError") throw err; // 主动取消不是错误
    throw new ApiError(
      `网络连接失败：${method} ${redactShareToken(url)} 没有拿到任何响应` +
        `（浏览器原始报错：${(err as Error)?.message || "Failed to fetch"}）`,
      0,
    );
  }

  if (!res.ok) {
    if (auth && res.status === 401 && typeof window !== "undefined") {
      clearAuth();
      window.location.href = "/login";
      // 返回永远 pending 的 Promise 而不是 reject：页面马上要跳到 /login，
      // 这时把错误抛给调用方只会变成「登录已过期」的 toast 在登录页上闪一下
      // —— 换账号登录是正常操作，不该被当作错误提示
      return new Promise<T>(() => {});
    }
    let message = `请求失败 (${res.status})`;
    try {
      const data = (await res.json()) as {
        detail?: string | { msg?: string }[] | { message?: string };
      };
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
        message = data.detail[0].msg;
      } else if (
        data.detail &&
        typeof data.detail === "object" &&
        typeof (data.detail as { message?: string }).message === "string"
      ) {
        message = (data.detail as { message?: string }).message as string;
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

/**
 * 当前登录用户信息（GET /auth/me）。
 *
 * 登录接口只回 token、不回用户信息，而侧边栏要展示「当前登录的是哪个账号」，
 * 所以登录态之外单独取一次；对已经登录的用户也立即生效，不必重新登录。
 */
export function getCurrentUser(): Promise<AuthUser> {
  return request<AuthUser>("/auth/me", { auth: true });
}

// ── 知识库 ────────────────────────────────────────────────────────────────────

export function listKnowledgeBases(params?: {
  keyword?: string;
  category?: string;
  category_id?: number;
  page?: number;
  page_size?: number;
  /** updated 最近更新 / name 名称 / docs 文档数倒序 */
  sort?: "updated" | "name" | "docs";
}): Promise<KnowledgeBaseListResponse> {
  const q = new URLSearchParams();
  if (params?.keyword) q.set("keyword", params.keyword);
  if (params?.category) q.set("category", params.category);
  if (params?.category_id != null) q.set("category_id", String(params.category_id));
  if (params?.page) q.set("page", String(params.page));
  if (params?.page_size) q.set("page_size", String(params.page_size));
  if (params?.sort) q.set("sort", params.sort);
  const qs = q.toString();
  return request<KnowledgeBaseListResponse>(`/knowledge${qs ? `?${qs}` : ""}`, {
    auth: true,
  });
}

export function listKnowledgeCategories(): Promise<KnowledgeCategory[]> {
  return request<KnowledgeCategory[]>("/knowledge/categories", { auth: true });
}

export function createKnowledgeCategory(payload: {
  name: string;
  parent_id?: number | null;
}): Promise<KnowledgeCategory> {
  return request<KnowledgeCategory>("/knowledge/categories", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function updateKnowledgeCategory(
  categoryId: number,
  payload: { name?: string; parent_id?: number | null; sort_order?: number }
): Promise<KnowledgeCategory> {
  return request<KnowledgeCategory>(`/knowledge/categories/${categoryId}`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteKnowledgeCategory(categoryId: number): Promise<void> {
  return request<void>(`/knowledge/categories/${categoryId}`, {
    method: "DELETE",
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

/**
 * 解析结果的分块列表。文档/图片可编辑，音视频只读。
 */
export function listKnowledgeChunks(
  kbId: number,
  taskId: string,
  params: {
    page?: number;
    page_size?: number;
    keyword?: string;
    enabled?: boolean;
    source?: "auto" | "manual";
  } = {},
): Promise<KnowledgeChunkList> {
  const qs = new URLSearchParams();
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  if (params.keyword) qs.set("keyword", params.keyword);
  if (params.enabled !== undefined) qs.set("enabled", String(params.enabled));
  if (params.source) qs.set("source", params.source);
  const query = qs.toString();
  return request<KnowledgeChunkList>(
    `/knowledge/${kbId}/import-tasks/${taskId}/chunks${query ? `?${query}` : ""}`,
    { auth: true },
  );
}

/** 按切片序号读取完整分块：引用溯源「查看完整切片」用 */
export function getKnowledgeChunkByIndex(
  kbId: number,
  taskId: string,
  chunkIndex: number,
): Promise<KnowledgeChunk> {
  return request<KnowledgeChunk>(
    `/knowledge/${kbId}/import-tasks/${taskId}/chunks/by-index/${chunkIndex}`,
    { auth: true },
  );
}

export function createKnowledgeChunk(
  kbId: number,
  taskId: string,
  body: KnowledgeChunkCreate,
): Promise<KnowledgeChunk> {
  return request<KnowledgeChunk>(
    `/knowledge/${kbId}/import-tasks/${taskId}/chunks`,
    {
      method: "POST",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

export function updateKnowledgeChunk(
  kbId: number,
  taskId: string,
  chunkId: number,
  body: KnowledgeChunkUpdate,
): Promise<KnowledgeChunk> {
  return request<KnowledgeChunk>(
    `/knowledge/${kbId}/import-tasks/${taskId}/chunks/${chunkId}`,
    {
      method: "PATCH",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

export function deleteKnowledgeChunk(
  kbId: number,
  taskId: string,
  chunkId: number,
): Promise<void> {
  return request<void>(
    `/knowledge/${kbId}/import-tasks/${taskId}/chunks/${chunkId}`,
    { method: "DELETE", auth: true },
  );
}

/**
 * 按知识库重建索引：用当前向量模型把该库的存量文档重新向量化一遍。
 *
 * 为什么需要：知识库可以随时改绑向量模型，而向量库里不记录向量出自哪个模型 ——
 * 换模型后存量向量与新查询不在同一向量空间，检索会失效
 * （同维度换模型时还是**静默**失效，最难发现）。
 *
 * ⚠️ 后端**整库一次性受理**（重建期间检索结果不完整，不能逐个文档慢慢来），
 * 返回 202 与 batch_id，用 getReindexStatus 轮询进度。
 * ⚠️ 音视频一期不支持：响应里的 skipped_media 必须在界面上明示，
 * 否则用户会以为音视频也重建了。
 */
export function reindexKnowledgeBase(id: number): Promise<ReindexResponse> {
  return request<ReindexResponse>(`/knowledge/${id}/reindex`, {
    method: "POST",
    auth: true,
  });
}

/** 重建批次进度；与导入批次共用同一套汇总口径 */
export function getReindexStatus(
  id: number,
  batchId: string
): Promise<ReindexStatus> {
  return request<ReindexStatus>(
    `/knowledge/${id}/reindex/status?batch_id=${encodeURIComponent(batchId)}`,
    { auth: true }
  );
}

// ── 知识库成员管理 ────────────────────────────────────────────────────────
//
// 后端这三条接口早就有了（endpoints/knowledge.py），但前端一直没接 ——
// 等于「能力存在、界面没有」。这里先把调用层补齐。

/**
 * 知识库成员。role 是角色码字符串，可选值由后端 /org/roles 决定 —— 前端不再
 * 枚举（只读的 viewer 已下线，读权限改由「可见范围」表达）。
 */
export interface KbMember {
  user_id: number;
  username: string;
  role: string;
}

/** 与后端 models/tenant.py 的 KB_ROLE_EDITOR 一致，用作添加成员的默认值 */
export const KB_ROLE_EDITOR = "editor";

export function listKbMembers(kbId: number): Promise<KbMember[]> {
  return request<KbMember[]>(`/knowledge/${kbId}/members`, { auth: true });
}

/** 添加或更新成员角色（同一个用户重复提交就是改角色，后端是 upsert） */
export function addKbMember(
  kbId: number,
  data: { user_id: number; role: string }
): Promise<KbMember> {
  return request<KbMember>(`/knowledge/${kbId}/members`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function removeKbMember(kbId: number, userId: number): Promise<void> {
  return request<void>(`/knowledge/${kbId}/members/${userId}`, {
    method: "DELETE",
    auth: true,
  });
}

/**
 * 租户成员列表 —— 给「添加知识库成员」时的选人下拉用。
 *
 * 注意：候选范围是**本租户成员**，不是全体用户。跨租户的人后端也会拒
 * （add_kb_member 里有 tenant_id 校验），所以前端只列同租户的即可。
 */
export interface TenantMember {
  id: number;
  user_id: number;
  username: string;
  role: string;
}

export function listTenantMembers(): Promise<TenantMember[]> {
  // 数据源是组织体系(tenant_members,成员管理建人时写入),不是工作流模块的
  // 工作空间表 —— 选人候选(组织架构/知识库成员)读错表会漏掉新建的成员
  return request<TenantMember[]>("/org/tenant-members", { auth: true });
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
        // 同 request()：不 reject，让调用方的 catch 不会触发
        // 「登录已过期」toast —— 换账号登录是正常操作不是错误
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
    /** 逐批抽取失败的原因（后端不再吞掉 LLM 报错） */
    errors?: string[] | null;
    /** 已进「待人工复核」队列的知识点数 */
    pending_review?: number | null;
    /** 对齐命中数（task level） */
    aligned?: number | null;
    /**
     * 对齐链路摘要。status=degraded 表示向量服务不可用 / 概念库为空，
     * 这次对齐是降级跑完的（aligned 会异常低）—— 任务本身仍是 built。
     */
    alignment?: {
      status: "ok" | "degraded";
      reason: string;
      total: number;
      aligned: number;
      pending_review: number | null;
    } | null;
  } | null;
}

/** 一个知识库的整库图谱（GET /knowledge/{kb}/graph） */
export interface KbGraphResponse {
  kb_id: number;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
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

/** 获取整个知识库抽取出的图谱子图（GET /knowledge/{kb}/graph，按关系数截断） */
export function getKbGraph(
  kbId: number,
  limit = 500
): Promise<KbGraphResponse> {
  return request<KbGraphResponse>(`/knowledge/${kbId}/graph?limit=${limit}`, {
    auth: true,
  });
}

// ── 对齐待复核队列 ───────────────────────────────────────────────────────────

/** 一条「没对齐上、等人工复核」的知识点 */
export interface PendingAlignmentCandidate {
  id: number;
  tenant_id: number;
  kb_id: number;
  task_id: string;
  /** 没能对齐上的知识点原文 */
  text: string;
  /** 该知识点在图里的节点 id（复核通过/晋升时补 RESOLVED_TO） */
  kp_node_id: string;
  /** 相似度最高的几个概念，供复核时直接挑；可能为空（标准里没有近似概念） */
  candidates: {
    concept_id: string;
    concept_name: string;
    similarity: number;
  }[];
  /** 为什么没对齐上：向量服务不可用 / 最高相似度未达阈值 / 概念库为空 */
  degrade_reason: string;
  status: "pending" | "approved" | "rejected";
  remark: string;
  /** 复核关联到的概念 id（晋升时是新概念 id） */
  resolved_concept_id: string | null;
  /** 是否由「晋升」新建概念（否则是通过已有候选） */
  promoted: boolean;
  reviewer_id: number | null;
  reviewed_at: string | null;
  created_at: string | null;
}

export interface PendingAlignmentPage {
  items: PendingAlignmentCandidate[];
  total: number;
  status: string;
  limit: number;
  offset: number;
}

/**
 * 查对齐待复核队列（GET /kgraph/alignment/pending）。
 *
 * 知识点与标准概念做向量对齐时，低于阈值的候选以前直接丢弃；现在它们落库成
 * 有状态的队列，这个接口按租户（可选再按知识库）分页读出来。
 */
export function getPendingAlignments(params: {
  kbId?: number;
  status?: "pending" | "approved" | "rejected";
  limit?: number;
  offset?: number;
} = {}): Promise<PendingAlignmentPage> {
  const query = new URLSearchParams();
  if (params.kbId != null) query.set("kb_id", String(params.kbId));
  if (params.status) query.set("status", params.status);
  if (params.limit != null) query.set("limit", String(params.limit));
  if (params.offset != null) query.set("offset", String(params.offset));
  const suffix = query.toString();
  return request<PendingAlignmentPage>(
    `/kgraph/alignment/pending${suffix ? `?${suffix}` : ""}`,
    { auth: true }
  );
}

/**
 * 复核通过：把知识点关联到选中的标准概念（POST .../approve）。
 *
 * 只补当前租户自己的 `RESOLVED_TO`，不改全平台共享的静态概念层；
 * 知识点节点已被重新导入/删除时后端返回 409。
 */
export function approveAlignment(
  candidateId: number,
  data: { conceptId: string; remark?: string }
): Promise<PendingAlignmentCandidate> {
  return request<PendingAlignmentCandidate>(
    `/kgraph/alignment/${candidateId}/approve`,
    {
      method: "POST",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        concept_id: data.conceptId,
        remark: data.remark ?? "",
      }),
    }
  );
}

/** 驳回：只改队列状态，不动图谱（POST .../reject） */
export function rejectAlignment(
  candidateId: number,
  remark = ""
): Promise<PendingAlignmentCandidate> {
  return request<PendingAlignmentCandidate>(
    `/kgraph/alignment/${candidateId}/reject`,
    {
      method: "POST",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remark }),
    }
  );
}


/**
 * 晋升：新建（或同名复用）全局标准概念并关联到知识点（POST .../promote）。
 *
 * 静态概念层全平台共享，后端限定**平台超级管理员**；向量服务不可用时返回 503，
 * 不会落一个没有 embedding 的概念。
 */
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
  /** 兼容旧字段：历史上存的是 chunk_index，不应当作真实段落号使用 */
  paragraph_index?: number | null;
  /** 切片序号：按需读取完整切片时使用 */
  chunk_index?: number | null;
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
  /** 预览是否被截断（表格按行边界，普通文本按段落/句子边界） */
  snippet_truncated?: boolean;
  /** 完整切片字符数；用于「内容已截断」提示 */
  total_chars?: number;
  /** 表格数据行数；非表格为 null */
  table_rows?: number | null;
}

export interface RagConversationOut {
  id: number;
  title: string;
  kb_id: number | null;
  kb_name: string;
  turn_count: number;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RagConversationPage {
  items: RagConversationOut[];
  total: number;
  page: number;
  size: number;
}

export interface RagMessageOut {
  id: number;
  role: "user" | "assistant";
  content: string;
  status: "streaming" | "completed" | "empty" | "failed" | "stopped";
  sources: RagSource[];
  error: string | null;
  elapsed_ms: number | null;
  created_at: string;
}

export interface RagMessagePage {
  items: RagMessageOut[];
  has_more: boolean;
  next_before_id: number | null;
}

export interface RagStreamBody {
  conversation_id?: number;
  client_conversation_id?: string;
  kb_id?: number | null;
  doc_ids?: string[];
  query: string;
  client_message_id: string;
  top_k?: number;
  model_id?: number;
}

export interface RagStreamMeta {
  conversation_id: number;
  user_message_id: number;
  assistant_message_id: number;
  title: string;
}

/** done 事件的统计载荷 */
export interface RagChatDoneStats {
  assistant_message_id?: number;
  status?: string;
  elapsed_ms?: number;
  answer_chars?: number;
  empty?: boolean;
  error?: boolean;
  finish_reason?: string | null;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** SSE 流式问答的回调集合：meta -> sources -> message -> done / error */
export interface RagChatStreamHandlers {
  onMeta?: (meta: RagStreamMeta) => void;
  onSources: (sources: RagSource[], elapsedMs: number) => void;
  onDelta: (delta: string) => void;
  onDone: (stats: RagChatDoneStats) => void;
  onError: (message: string, detail?: string) => void;
}

export interface AgentStatus {
  phase?: string;
  tool?: string;
  message?: string;
}

export interface AgentPlanStep {
  id: string;
  title: string;
  detail?: string;
  status: string;
}

export interface AgentChatStreamHandlers extends RagChatStreamHandlers {
  onStatus?: (status: AgentStatus) => void;
  /** 结构化执行计划 */
  onPlan?: (steps: AgentPlanStep[]) => void;
  /** 时间线：过程/回答文本块 */
  onBlockStart?: (block: { id: string; kind: string }) => void;
  onBlockDelta?: (id: string, text: string) => void;
  onBlockEnd?: (id: string, kind?: string) => void;
  onBlockAnswer?: (id: string, text: string) => void;
  /** 时间线：工具卡片 */
  onToolStart?: (block: {
    id: string;
    name: string;
    action?: string;
    args?: unknown;
    plan_step_id?: string;
  }) => void;
  onToolEnd?: (block: {
    id: string;
    status: string;
    duration_ms?: number;
    summary?: string;
    plan_step_id?: string;
  }) => void;
  onTimelineReset?: () => void;
  /** 返回 true 表示调用方接管（例如 409 时降级到普通 RAG） */
  onHttpError?: (status: number, detail: string) => boolean;
}

export function listRagConversations(params: {
  page?: number;
  pageSize?: number;
} = {}): Promise<RagConversationPage> {
  const query = new URLSearchParams();
  if (params.page != null) query.set("page", String(params.page));
  if (params.pageSize != null) query.set("page_size", String(params.pageSize));
  const suffix = query.toString();
  return request<RagConversationPage>(`/chat/conversations${suffix ? `?${suffix}` : ""}`, {
    auth: true,
  });
}

export function getRagConversation(conversationId: number): Promise<RagConversationOut> {
  return request<RagConversationOut>(`/chat/conversations/${conversationId}`, { auth: true });
}

export function renameRagConversation(
  conversationId: number,
  title: string
): Promise<RagConversationOut> {
  return request<RagConversationOut>(`/chat/conversations/${conversationId}`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
}

/** 用户主动停止生成：让后端收尾 streaming 消息并解绑旧引擎会话。 */
export function stopRagConversation(
  conversationId: number,
): Promise<{ conversation_id: number; stopped: number }> {
  return request<{ conversation_id: number; stopped: number }>(
    `/chat/conversations/${conversationId}/stop`,
    { method: "POST", auth: true },
  );
}

export function deleteRagConversation(conversationId: number): Promise<void> {
  return request<void>(`/chat/conversations/${conversationId}`, {
    method: "DELETE",
    auth: true,
  });
}

export function listRagMessages(
  conversationId: number,
  params: { beforeId?: number; limit?: number } = {}
): Promise<RagMessagePage> {
  const query = new URLSearchParams();
  if (params.beforeId != null) query.set("before_id", String(params.beforeId));
  if (params.limit != null) query.set("limit", String(params.limit));
  const suffix = query.toString();
  return request<RagMessagePage>(
    `/chat/conversations/${conversationId}/messages${suffix ? `?${suffix}` : ""}`,
    { auth: true }
  );
}

function _streamRagEvents(
  path: string,
  body: unknown,
  handlers: RagChatStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const token =
    typeof window !== "undefined" ? window.localStorage.getItem("enjiu_token") : null;
  return streamSSE(
    `${API_BASE_URL}${API_PREFIX}${path}`,
    { method: "POST", body, token, signal, terminal: ["done"] },
    {
      onEvent: (event, data) => {
        if (event === "meta") {
          handlers.onMeta?.(data as unknown as RagStreamMeta);
        } else if (event === "sources") {
          handlers.onSources(
            Array.isArray(data.sources) ? (data.sources as RagSource[]) : [],
            Number(data.elapsed_ms) || 0
          );
        } else if (event === "message") {
          if (typeof data.delta === "string" && data.delta) handlers.onDelta(data.delta);
        } else if (event === "done") {
          handlers.onDone(data as unknown as RagChatDoneStats);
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

/** 发送一条消息；没有 conversation_id 时服务端按 client_conversation_id 创建会话。 */
export function streamRagMessage(
  body: RagStreamBody,
  handlers: RagChatStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  return _streamRagEvents("/chat/conversations/stream", body, handlers, signal);
}

export interface AgentStreamBody {
  conversation_id?: number;
  client_conversation_id?: string;
  query: string;
  client_message_id: string;
  model_id?: number;
}

/**
 * 文档智能体问答。409 时由调用方通过 onHttpError 决定是否降级到普通 RAG。
 * 事件协议在普通 RAG 基础上多一个 status（正在看目录/读章节/核对表格）。
 */
export function streamDocumentAgent(
  taskId: string,
  body: AgentStreamBody,
  handlers: AgentChatStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const token = authToken();
  let finished = false;
  const finish = (stats: RagChatDoneStats = {}) => {
    if (finished) return;
    finished = true;
    handlers.onDone(stats);
  };
  return streamSSE(
    apiUrl(`/chat/documents/${encodeURIComponent(taskId)}/agent/stream`),
    { method: "POST", body, token, signal, terminal: ["done"] },
    {
      onEvent: (event, data) => {
        if (event === "meta") {
          handlers.onMeta?.(data as unknown as RagStreamMeta);
        } else if (event === "status") {
          handlers.onStatus?.(data as unknown as AgentStatus);
        } else if (event === "sources") {
          handlers.onSources(
            Array.isArray(data.sources) ? (data.sources as RagSource[]) : [],
            Number(data.elapsed_ms) || 0,
          );
        } else if (event === "message") {
          if (typeof data.delta === "string" && data.delta) {
            handlers.onDelta(data.delta);
          }
        } else if (event === "plan") {
          handlers.onPlan?.(
            Array.isArray(data.steps) ? (data.steps as AgentPlanStep[]) : [],
          );
        } else if (event === "block.start") {
          handlers.onBlockStart?.({
            id: String(data.id ?? ""),
            kind: String(data.kind ?? "process"),
          });
        } else if (event === "block.delta") {
          if (typeof data.text === "string" && data.text) {
            handlers.onBlockDelta?.(String(data.id ?? ""), data.text);
          }
        } else if (event === "block.end") {
          handlers.onBlockEnd?.(
            String(data.id ?? ""),
            typeof data.kind === "string" ? data.kind : undefined,
          );
        } else if (event === "block.answer") {
          handlers.onBlockAnswer?.(
            String(data.id ?? ""),
            typeof data.text === "string" ? data.text : "",
          );
        } else if (event === "tool.start") {
          handlers.onToolStart?.({
            id: String(data.id ?? ""),
            name: String(data.name ?? ""),
            action: typeof data.action === "string" ? data.action : undefined,
            args: data.args,
            plan_step_id:
              typeof data.plan_step_id === "string"
                ? data.plan_step_id
                : undefined,
          });
        } else if (event === "tool.end") {
          handlers.onToolEnd?.({
            id: String(data.id ?? ""),
            status: String(data.status ?? "ok"),
            duration_ms:
              typeof data.duration_ms === "number" ? data.duration_ms : undefined,
            summary: typeof data.summary === "string" ? data.summary : undefined,
            plan_step_id:
              typeof data.plan_step_id === "string"
                ? data.plan_step_id
                : undefined,
          });
        } else if (event === "timeline.reset") {
          handlers.onTimelineReset?.();
        } else if (event === "done") {
          finish(data as unknown as RagChatDoneStats);
        } else if (event === "error") {
          handlers.onError(
            typeof data.message === "string" ? data.message : "回答生成失败",
            typeof data.detail === "string" ? data.detail : undefined,
          );
        }
      },
      onHttpError: (status, detail) => handlers.onHttpError?.(status, detail) ?? false,
      onError: (error) => handlers.onError(error.message),
      onDone: () => finish({}),
    },
  );
}

// ── 通用智能体任务 ──────────────────────────────────────────────────────────

export type AgentTaskStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "stopped";

export interface AgentTaskPlanStep {
  id: string;
  title: string;
  detail?: string;
  status: "pending" | "running" | "done" | "failed";
}

export interface AgentTaskTool {
  id: string;
  name: string;
  action?: string;
  status: "running" | "ok" | "error" | "stopped";
  args?: Record<string, unknown>;
  summary?: string;
  duration_ms?: number;
  plan_step_id?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
}

export interface AgentTaskTimelineTool {
  id: string;
  name: string;
  action?: string;
  status: "running" | "ok" | "error" | "stopped";
  summary?: string;
  duration_ms?: number;
  plan_step_id?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
}

export type AgentTaskTimelineBlock =
  | {
      kind: "lifecycle";
      id: string;
      phase: string;
      started_at?: string | null;
      ended_at?: string | null;
    }
  | {
      kind: "narration";
      id: string;
      text: string;
      source: "model" | "system";
      step_id?: string | null;
      at?: string | null;
    }
  | {
      kind: "context_read";
      id: string;
      source: string;
      target: string;
      count: number;
      status: "running" | "done" | "failed" | "stopped";
      duration_ms?: number;
      at?: string | null;
    }
  | {
      kind: "file_change";
      id: string;
      files: {
        path: string;
        additions: number;
        deletions: number;
        generated?: boolean;
      }[];
      additions: number;
      deletions: number;
      status: "running" | "done" | "failed" | "stopped";
      at?: string | null;
    }
  | {
      kind: "agent_message";
      id: string;
      from: string;
      message_kind: "incoming" | "status";
      text: string;
      at?: string | null;
    }
  | {
      kind: "error";
      id: string;
      message: string;
      tool?: string;
      at?: string | null;
    }
  | {
      kind: "tool_group";
      id: string;
      tools: AgentTaskTimelineTool[];
      started_at?: string | null;
      ended_at?: string | null;
    };

export type AgentTaskArtifactKind =
  | "md"
  | "txt"
  | "docx"
  | "pptx"
  | "xlsx"
  | "pdf"
  | "image"
  | "other";

export interface AgentTaskArtifactOut {
  id: number;
  name: string;
  kind: AgentTaskArtifactKind;
  mime: string;
  size: number;
  created_at: string | null;
  download_url?: string;
  content_url?: string;
}

export interface AgentTaskAttachmentOut {
  id: number;
  name: string;
  kind: AgentTaskArtifactKind;
  mime: string;
  size: number;
  sha256?: string;
  thread_id?: number | null;
  uploaded_task_id?: number | null;
  created_at: string | null;
  download_url?: string;
  content_url?: string;
}

export interface AgentTaskPendingInput {
  kind: "ask" | "approval";
  title?: string;
  question?: string;
  options?: string;
  default_option?: string;
  allow_free_text?: boolean;
  summary?: string;
  action?: string;
  justification?: string;
  risk?: string;
  scope?: string;
  command?: string;
  rollback?: string;
  timeout_s?: number;
}

export interface AgentTaskTeamMember {
  id: string;
  name: string;
  description: string;
  status?: string;
  session_id?: string;
  tools?: string[];
  write_scopes?: string[];
  read_only?: boolean;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  tool_calls?: number;
  last_tool?: string;
  last_error?: string;
  activity?: {
    kind: string;
    tool?: string;
    is_error?: boolean;
    preview?: string;
  }[];
}

export interface AgentTaskTeamConfig {
  enabled: boolean;
  lead_id?: string;
  members?: AgentTaskTeamMember[];
  auto?: boolean;
  reason?: string;
}

export interface AgentTaskTeamTask {
  id: string;
  revision: number;
  subject: string;
  description: string;
  status: "pending" | "in_progress" | "completed" | "deleted";
  owner?: string;
  blockedBy: string[];
  writeScopes: string[];
}

export interface AgentTaskTeamState {
  enabled: boolean;
  members?: AgentTaskTeamMember[];
  tasks?: AgentTaskTeamTask[];
}

export interface AgentTaskOut {
  id: number;
  title: string;
  input: string;
  status: AgentTaskStatus;
  permission_mode: string;
  model_id: number | null;
  model_name: string | null;
  result: string;
  error: string;
  /** 执行过程中落库的模型消息；详情接口返回，列表接口可能为空 */
  process_messages?: string[];
  /** 与 process_messages 一一对应的计划步骤 id */
  process_message_steps?: (string | null)[];
  /** 按时间顺序投影的旁白 / 工具组 / 生命周期块 */
  timeline_blocks?: AgentTaskTimelineBlock[];
  plan: AgentTaskPlanStep[];
  team?: AgentTaskTeamConfig;
  team_state?: AgentTaskTeamState;
  tools: AgentTaskTool[];
  attachments?: AgentTaskAttachmentOut[];
  thread_attachments?: AgentTaskAttachmentOut[];
  usage: Record<string, unknown>;
  pending_input?: AgentTaskPendingInput | null;
  engine_run_id: string | null;
  engine_session_id: string | null;
  thread_id: number | null;
  parent_task_id: number | null;
  turn_index: number;
  created_at: string | null;
  updated_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface AgentTaskListResponse {
  items: AgentTaskOut[];
  total: number;
}

export interface AgentTaskStreamHandlers {
  onMeta?: (meta: {
    task_id: number;
    run_id: string | null;
    session_id: string | null;
  }) => void;
  /** 最近一条事件的 DB id；断线重连时作为 after 传回 */
  onEventId?: (id: number) => void;
  onStatus?: (status: { phase?: string; message?: string }) => void;
  onLifecycle?: (phase: string, at?: string | null) => void;
  onNarration?: (narration: {
    text: string;
    source: "model" | "system";
    plan_step_id?: string | null;
    at?: string | null;
  }) => void;
  onPlan?: (steps: AgentTaskPlanStep[]) => void;
  onToolStart?: (tool: {
    id: string;
    name: string;
    action?: string;
    args?: Record<string, unknown>;
    plan_step_id?: string | null;
  }) => void;
  onToolEnd?: (tool: {
    id: string;
    status: "ok" | "error";
    summary?: string;
    duration_ms?: number;
  }) => void;
  onDelta?: (text: string) => void;
  onAssistantMessage?: (message: {
    text: string;
    index: number;
    plan_step_id?: string | null;
  }) => void;
  onArtifacts?: (items: AgentTaskArtifactOut[]) => void;
  onMemoryRecalled?: (data: {
    count: number;
    memories: { id?: string; memory?: string; score?: number }[];
  }) => void;
  onTeamState?: (state: AgentTaskTeamState) => void;
  onTeamTask?: (task: AgentTaskTeamTask) => void;
  onTeamMember?: (member: AgentTaskTeamMember) => void;
  onInputRequested?: (input: AgentTaskPendingInput) => void;
  onInputAnswered?: (data: {
    kind?: "ask" | "approval";
    status?: string;
    default_option?: string;
    default_label?: string;
    strategy?: string;
  }) => void;
  onDone?: (data: {
    status?: string;
    output?: string;
    error?: string;
  }) => void;
  onError?: (message: string) => void;
}

export interface AgentDefinitionRecord {
  id: number;
  slug: string;
  name: string;
  role: string;
  description: string;
  category: string;
  tools: string[];
  write_scopes: string[];
  read_only: boolean;
  output_contract: Record<string, unknown>;
  model_id?: number | null;
  max_tokens?: number | null;
  reasoning_effort?: string;
  team_enabled: boolean;
  status: "draft" | "published" | "disabled";
  version: number;
  updated_at?: string;
  system_prompt?: string;
}

export function listAgentDefinitions(params?: {
  team_only?: boolean;
  include_drafts?: boolean;
  include_prompt?: boolean;
}): Promise<{ items: AgentDefinitionRecord[] }> {
  const query = new URLSearchParams();
  if (params?.team_only) query.set("team_only", "true");
  if (params?.include_drafts) query.set("include_drafts", "true");
  if (params?.include_prompt) query.set("include_prompt", "true");
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return request<{ items: AgentDefinitionRecord[] }>(
    `/agent-definitions${suffix}`,
    { auth: true },
  );
}

export interface AgentDefinitionInput {
  slug?: string;
  name?: string;
  role?: string;
  description?: string;
  category?: string;
  system_prompt?: string;
  tools?: string[];
  write_scopes?: string[];
  read_only?: boolean;
  output_contract?: Record<string, unknown>;
  model_id?: number | null;
  max_tokens?: number | null;
  reasoning_effort?: string;
  team_enabled?: boolean;
}

export function createAgentDefinition(
  payload: AgentDefinitionInput,
): Promise<AgentDefinitionRecord> {
  return request<AgentDefinitionRecord>("/agent-definitions", {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function updateAgentDefinition(
  agentId: number,
  payload: AgentDefinitionInput,
): Promise<AgentDefinitionRecord> {
  return request<AgentDefinitionRecord>(`/agent-definitions/${agentId}`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(payload),
  });
}

export function publishAgentDefinition(
  agentId: number,
): Promise<AgentDefinitionRecord> {
  return request<AgentDefinitionRecord>(
    `/agent-definitions/${agentId}/publish`,
    { method: "POST", auth: true },
  );
}

export function disableAgentDefinition(
  agentId: number,
): Promise<AgentDefinitionRecord> {
  return request<AgentDefinitionRecord>(
    `/agent-definitions/${agentId}/disable`,
    { method: "POST", auth: true },
  );
}

export function createAgentTask(payload: {
  input: string;
  client_request_id?: string;
  permission_mode?: string;
  model_id?: number;
  attachments?: { name: string; content_base64: string; size: number }[];
  attachment_ids?: number[];
}): Promise<AgentTaskOut> {
  return request<AgentTaskOut>("/agent-tasks", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function continueAgentTask(
  taskId: number,
  payload: {
    input: string;
    client_request_id?: string;
    model_id?: number;
    attachments?: { name: string; content_base64: string; size: number }[];
    attachment_ids?: number[];
  },
): Promise<AgentTaskOut> {
  return request<AgentTaskOut>(`/agent-tasks/${taskId}/continue`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function listAgentTasks(
  params: { limit?: number; offset?: number } = {},
): Promise<AgentTaskListResponse> {
  const query = new URLSearchParams();
  if (params.limit != null) query.set("limit", String(params.limit));
  if (params.offset != null) query.set("offset", String(params.offset));
  const suffix = query.toString();
  return request<AgentTaskListResponse>(
    `/agent-tasks${suffix ? `?${suffix}` : ""}`,
    { auth: true },
  );
}

export function getAgentTask(taskId: number): Promise<AgentTaskOut> {
  return request<AgentTaskOut>(`/agent-tasks/${taskId}`, { auth: true });
}

export function listAgentTaskArtifacts(
  taskId: number,
): Promise<{ items: AgentTaskArtifactOut[] }> {
  return request<{ items: AgentTaskArtifactOut[] }>(
    `/agent-tasks/${taskId}/artifacts`,
    { auth: true },
  );
}

export async function fetchAgentTaskArtifactContent(
  taskId: number,
  artifactId: number,
): Promise<string> {
  const response = await fetch(
    apiUrl(`/agent-tasks/${taskId}/artifacts/${artifactId}/content`),
    {
      headers: authToken()
        ? { Authorization: `Bearer ${authToken()}` }
        : undefined,
    },
  );
  if (!response.ok) throw new Error(`产物读取失败 (${response.status})`);
  return response.text();
}

export async function fetchAgentTaskArtifactBlob(
  taskId: number,
  artifactId: number,
): Promise<Blob> {
  const response = await fetch(
    apiUrl(`/agent-tasks/${taskId}/artifacts/${artifactId}/download`),
    {
      headers: authToken()
        ? { Authorization: `Bearer ${authToken()}` }
        : undefined,
    },
  );
  if (!response.ok) throw new Error(`产物下载失败 (${response.status})`);
  return response.blob();
}

export async function uploadAgentTaskAttachment(
  file: File,
): Promise<AgentTaskAttachmentOut> {
  const form = new FormData();
  form.append("file", file, file.name);
  const response = await fetch(apiUrl("/agent-tasks/attachments"), {
    method: "POST",
    headers: authToken()
      ? { Authorization: `Bearer ${authToken()}` }
      : undefined,
    body: form,
  });
  if (!response.ok) {
    let detail = "";
    try {
      const data = (await response.json()) as { detail?: unknown };
      detail = typeof data.detail === "string" ? data.detail : "";
    } catch {
      // 非 JSON 错误体沿用状态码
    }
    throw new Error(detail || `附件上传失败 (${response.status})`);
  }
  return (await response.json()) as AgentTaskAttachmentOut;
}

export function listAgentTaskAttachments(
  taskId: number,
): Promise<{ items: AgentTaskAttachmentOut[] }> {
  return request<{ items: AgentTaskAttachmentOut[] }>(
    `/agent-tasks/${taskId}/attachments`,
    { auth: true },
  );
}

export function listAgentThreadAttachments(
  threadId: number,
): Promise<{ items: AgentTaskAttachmentOut[] }> {
  return request<{ items: AgentTaskAttachmentOut[] }>(
    `/agent-tasks/threads/${threadId}/attachments`,
    { auth: true },
  );
}

export async function fetchAgentTaskAttachmentBlob(
  attachmentId: number,
): Promise<Blob> {
  const response = await fetch(
    apiUrl(`/agent-tasks/attachments/${attachmentId}/download`),
    {
      headers: authToken()
        ? { Authorization: `Bearer ${authToken()}` }
        : undefined,
    },
  );
  if (!response.ok) throw new Error(`附件下载失败 (${response.status})`);
  return response.blob();
}

export async function fetchAgentTaskAttachmentContent(
  attachmentId: number,
): Promise<string> {
  const response = await fetch(
    apiUrl(`/agent-tasks/attachments/${attachmentId}/content`),
    {
      headers: authToken()
        ? { Authorization: `Bearer ${authToken()}` }
        : undefined,
    },
  );
  if (!response.ok) throw new Error(`附件读取失败 (${response.status})`);
  return response.text();
}

export function stopAgentTask(taskId: number): Promise<AgentTaskOut> {
  return request<AgentTaskOut>(`/agent-tasks/${taskId}/stop`, {
    method: "POST",
    auth: true,
  });
}

export function retryAgentTask(taskId: number): Promise<AgentTaskOut> {
  return request<AgentTaskOut>(`/agent-tasks/${taskId}/retry`, {
    method: "POST",
    auth: true,
  });
}

export function submitAgentTaskInput(
  taskId: number,
  payload: { answer?: string; approved?: boolean; comment?: string },
): Promise<AgentTaskOut> {
  return request<AgentTaskOut>(`/agent-tasks/${taskId}/input`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** 订阅任务事件；SSE 断线后可用 after 续传（引擎事件 seq）。 */
export function streamAgentTask(
  taskId: number,
  handlers: AgentTaskStreamHandlers,
  signal?: AbortSignal,
  after = 0,
): Promise<void> {
  const suffix = after > 0 ? `?after=${after}` : "";
  let finished = false;
  const finish = (data: {
    status?: string;
    output?: string;
    error?: string;
  } = {}) => {
    if (finished) return;
    finished = true;
    handlers.onDone?.(data);
  };
  return streamSSE(
    apiUrl(`/agent-tasks/${taskId}/events${suffix}`),
    { method: "GET", token: authToken(), signal, terminal: ["done"] },
    {
      onId: (id) => {
        const value = Number(id);
        if (Number.isFinite(value) && value > 0) handlers.onEventId?.(value);
      },
      onEvent: (event, data) => {
        if (event === "meta") {
          handlers.onMeta?.({
            task_id: Number(data.task_id) || taskId,
            run_id: typeof data.run_id === "string" ? data.run_id : null,
            session_id:
              typeof data.session_id === "string" ? data.session_id : null,
          });
        } else if (event === "status") {
          handlers.onStatus?.({
            phase: typeof data.phase === "string" ? data.phase : undefined,
            message: typeof data.message === "string" ? data.message : undefined,
          });
        } else if (event === "lifecycle") {
          if (typeof data.phase === "string" && data.phase) {
            handlers.onLifecycle?.(
              data.phase,
              typeof data.at === "string" ? data.at : null,
            );
          }
        } else if (event === "narration") {
          if (typeof data.text === "string" && data.text.trim()) {
            handlers.onNarration?.({
              text: data.text,
              source: data.source === "system" ? "system" : "model",
              plan_step_id:
                typeof data.plan_step_id === "string"
                  ? data.plan_step_id
                  : null,
              at: typeof data.at === "string" ? data.at : null,
            });
          }
        } else if (event === "plan") {
          handlers.onPlan?.(
            Array.isArray(data.steps)
              ? (data.steps as AgentTaskPlanStep[])
              : [],
          );
        } else if (event === "tool.start") {
          handlers.onToolStart?.({
            id: String(data.id ?? ""),
            name: String(data.name ?? ""),
            action: typeof data.action === "string" ? data.action : undefined,
            args:
              data.args && typeof data.args === "object"
                ? (data.args as Record<string, unknown>)
                : undefined,
            plan_step_id:
              typeof data.plan_step_id === "string"
                ? data.plan_step_id
                : null,
          });
        } else if (event === "tool.end") {
          handlers.onToolEnd?.({
            id: String(data.id ?? ""),
            status: data.status === "error" ? "error" : "ok",
            summary:
              typeof data.summary === "string" ? data.summary : undefined,
            duration_ms:
              typeof data.duration_ms === "number"
                ? data.duration_ms
                : undefined,
          });
        } else if (event === "message.delta") {
          if (typeof data.text === "string" && data.text) {
            handlers.onDelta?.(data.text);
          }
        } else if (event === "assistant.message") {
          if (typeof data.text === "string" && data.text.trim()) {
            handlers.onAssistantMessage?.({
              text: data.text,
              index: typeof data.index === "number" ? data.index : 0,
              plan_step_id:
                typeof data.plan_step_id === "string"
                  ? data.plan_step_id
                  : null,
            });
          }
        } else if (event === "artifacts") {
          if (Array.isArray(data.items)) {
            handlers.onArtifacts?.(data.items as AgentTaskArtifactOut[]);
          }
        } else if (event === "memory") {
          handlers.onMemoryRecalled?.({
            count: typeof data.count === "number" ? data.count : 0,
            memories: Array.isArray(data.memories)
              ? (data.memories as { id?: string; memory?: string; score?: number }[])
              : [],
          });
        } else if (event === "team.task") {
          handlers.onTeamTask?.(data as unknown as AgentTaskTeamTask);
        } else if (event === "team.member") {
          handlers.onTeamMember?.(data as unknown as AgentTaskTeamMember);
        } else if (event === "team.member.activity") {
          handlers.onTeamMember?.(data as unknown as AgentTaskTeamMember);
        } else if (event === "input.requested") {
          if (data.kind === "ask" || data.kind === "approval") {
            handlers.onInputRequested?.(data as unknown as AgentTaskPendingInput);
          }
        } else if (event === "input.answered") {
          handlers.onInputAnswered?.({
            kind:
              data.kind === "ask" || data.kind === "approval"
                ? data.kind
                : undefined,
            status:
              typeof data.status === "string" ? data.status : undefined,
            default_option:
              typeof data.default_option === "string"
                ? data.default_option
                : undefined,
            default_label:
              typeof data.default_label === "string"
                ? data.default_label
                : undefined,
            strategy:
              typeof data.strategy === "string" ? data.strategy : undefined,
          });
        } else if (event === "done") {
          finish({
            status: typeof data.status === "string" ? data.status : undefined,
            output: typeof data.output === "string" ? data.output : undefined,
            error: typeof data.error === "string" ? data.error : undefined,
          });
        } else if (event === "error") {
          handlers.onError?.(
            typeof data.message === "string" ? data.message : "任务执行失败",
          );
        }
      },
      onError: (error) => handlers.onError?.(error.message),
      onDone: () => finish({}),
    },
  );
}

// ── 任务治理：配额 / 用量 / 审计 ─────────────────────────────────────────────

export interface AgentTaskQuotaPolicy {
  max_concurrent_runs: number;
  runs_per_day: number;
  tokens_per_day: number;
  max_creates_per_minute: number;
  enabled: boolean;
  source: "user" | "tenant" | "env";
}

export interface AgentTaskUsage {
  usage_date: string;
  runs_started: number;
  tokens_used: number;
  minute_epoch: number;
  minute_count: number;
}

export interface AgentTaskQuotaResponse {
  tenant_id: number;
  user_id: number;
  policy: AgentTaskQuotaPolicy;
  usage: AgentTaskUsage | null;
}

export interface AgentTaskAuditEntry {
  id: number;
  tenant_id: number;
  user_id: number;
  task_id: number | null;
  run_id: string | null;
  event_type: string;
  tool_name: string;
  action: string;
  args: Record<string, unknown>;
  result_status: string;
  detail: Record<string, unknown>;
  client_ip: string;
  created_at: string | null;
}

export interface AgentTaskAuditPage {
  items: AgentTaskAuditEntry[];
  total: number;
  limit: number;
  offset: number;
}

export function getAgentTaskQuota(userId?: number): Promise<AgentTaskQuotaResponse> {
  const qs = userId != null ? `?user_id=${encodeURIComponent(String(userId))}` : "";
  return request<AgentTaskQuotaResponse>(`/agent-task-admin/quota${qs}`, {
    auth: true,
  });
}

export function updateAgentTaskQuota(payload: {
  user_id?: number | null;
  max_concurrent_runs?: number;
  runs_per_day?: number;
  tokens_per_day?: number;
  max_creates_per_minute?: number;
  enabled?: boolean;
}): Promise<{
  tenant_id: number;
  user_id: number;
  max_concurrent_runs: number;
  runs_per_day: number;
  tokens_per_day: number;
  max_creates_per_minute: number;
  enabled: boolean;
}> {
  return request<{
    tenant_id: number;
    user_id: number;
    max_concurrent_runs: number;
    runs_per_day: number;
    tokens_per_day: number;
    max_creates_per_minute: number;
    enabled: boolean;
  }>("/agent-task-admin/quota", {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getAgentTaskUsage(
  userId: number,
  usageDate?: string,
): Promise<{
  tenant_id: number;
  user_id: number;
  usage: AgentTaskUsage | null;
}> {
  const qs = new URLSearchParams({ user_id: String(userId) });
  if (usageDate) qs.set("usage_date", usageDate);
  return request<{
    tenant_id: number;
    user_id: number;
    usage: AgentTaskUsage | null;
  }>(`/agent-task-admin/usage?${qs}`, { auth: true });
}

export function listAgentTaskAudit(params: {
  task_id?: number;
  user_id?: number;
  event_type?: string;
  tool_name?: string;
  start?: string;
  end?: string;
  limit?: number;
  offset?: number;
}): Promise<AgentTaskAuditPage> {
  const qs = new URLSearchParams();
  if (params.task_id != null) qs.set("task_id", String(params.task_id));
  if (params.user_id != null) qs.set("user_id", String(params.user_id));
  if (params.event_type) qs.set("event_type", params.event_type);
  if (params.tool_name) qs.set("tool_name", params.tool_name);
  if (params.start) qs.set("start", params.start);
  if (params.end) qs.set("end", params.end);
  qs.set("limit", String(params.limit ?? 30));
  qs.set("offset", String(params.offset ?? 0));
  return request<AgentTaskAuditPage>(`/agent-task-admin/audit?${qs}`, {
    auth: true,
  });
}

/** 重新生成最后一条回答（原地覆盖，不新增 user 消息）。 */
export function regenerateRagMessage(
  conversationId: number,
  assistantMessageId: number,
  handlers: RagChatStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  return _streamRagEvents(
    `/chat/conversations/${conversationId}/messages/${assistantMessageId}/regenerate`,
    {},
    handlers,
    signal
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

/**
 * 清掉缓存的媒体 token（`clearAuth` 登出时调用）。
 *
 * **必须清**：这个 token 里带着**用户身份**（后端 `_require_media_token` 拿它解析出
 * user_id，再按那个用户的钥匙包判可见性）。而缓存是模块级的、SPA 换账号不会自己消失 ——
 * 留着它，换账号后同一标签页里打开媒体会带上**上一个账号的 token**，等于借别人的令牌读文件。
 * 与 kb-cache 不同，这里没有"按用户比对"这种第二道防线，所以清理是唯一防线。
 */
export function resetMediaTokenCache(): void {
  mediaTokenCache = null;
}

// ── 目录文件夹 ──────────────────────────────────────────────────────────────

export function listKnowledgeFolders(kbId: number): Promise<KnowledgeFolder[]> {
  return request<KnowledgeFolder[]>(`/knowledge/${kbId}/folders`, { auth: true });
}

export function createKnowledgeFolder(
  kbId: number,
  payload: { name: string; parent_id?: number | null }
): Promise<KnowledgeFolder> {
  return request<KnowledgeFolder>(`/knowledge/${kbId}/folders`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function updateKnowledgeFolder(
  kbId: number,
  folderId: number,
  payload: { name?: string; parent_id?: number | null; sort_order?: number }
): Promise<KnowledgeFolder> {
  return request<KnowledgeFolder>(`/knowledge/${kbId}/folders/${folderId}`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteKnowledgeFolder(kbId: number, folderId: number): Promise<void> {
  return request<void>(`/knowledge/${kbId}/folders/${folderId}`, {
    method: "DELETE",
    auth: true,
  });
}

export function moveImportTask(
  kbId: number,
  taskId: string,
  folderId: number | null
): Promise<ImportTask> {
  return request<ImportTask>(`/knowledge/${kbId}/import-tasks/${taskId}/move`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder_id: folderId }),
  });
}

// ── 智能专题 ────────────────────────────────────────────────────────────────

export function listKnowledgeTopics(
  kbId: number,
): Promise<KnowledgeTopicListResponse> {
  return request<KnowledgeTopicListResponse>(`/knowledge/${kbId}/topics`, {
    auth: true,
  });
}

export function getKnowledgeTopicJob(
  kbId: number,
): Promise<{ job: KnowledgeTopicJob | null }> {
  return request<{ job: KnowledgeTopicJob | null }>(
    `/knowledge/${kbId}/topics/job`,
    { auth: true },
  );
}

export function listTopicDocuments(
  kbId: number,
  topicId: number | "uncategorized",
  params?: { page?: number; page_size?: number },
): Promise<ImportTaskListResponse> {
  const q = new URLSearchParams();
  if (params?.page) q.set("page", String(params.page));
  if (params?.page_size) q.set("page_size", String(params.page_size));
  const qs = q.toString();
  const path =
    topicId === "uncategorized"
      ? `/knowledge/${kbId}/topics/uncategorized/documents`
      : `/knowledge/${kbId}/topics/${topicId}/documents`;
  return request<ImportTaskListResponse>(`${path}${qs ? `?${qs}` : ""}`, {
    auth: true,
  });
}

export function renameKnowledgeTopic(
  kbId: number,
  topicId: number,
  payload: { name?: string; description?: string },
): Promise<{ topic: KnowledgeTopic }> {
  return request<{ topic: KnowledgeTopic }>(
    `/knowledge/${kbId}/topics/${topicId}`,
    {
      method: "PATCH",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

export function mergeKnowledgeTopics(
  kbId: number,
  topicIds: number[],
  name?: string,
): Promise<{ topic: KnowledgeTopic }> {
  return request<{ topic: KnowledgeTopic }>(
    `/knowledge/${kbId}/topics/merge`,
    {
      method: "POST",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic_ids: topicIds, ...(name ? { name } : {}) }),
    },
  );
}

export function assignTaskTopic(
  kbId: number,
  taskId: string,
  topicId: number | null,
): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/knowledge/${kbId}/topics/assign`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task_id: taskId, topic_id: topicId }),
  });
}

export function rebuildKnowledgeTopics(
  kbId: number,
): Promise<{ job: KnowledgeTopicJob }> {
  return request<{ job: KnowledgeTopicJob }>(
    `/knowledge/${kbId}/topics/rebuild`,
    { method: "POST", auth: true },
  );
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

/** 单个导入任务本体：结果页按路由里的 task_id 直接取，不依赖列表页缓存 */
export function getImportTask(kbId: number, taskId: string): Promise<ImportTask> {
  return request<ImportTask>(`/knowledge/${kbId}/import-tasks/${taskId}`, {
    auth: true,
  });
}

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
 * 厂商目录：各类用途可选的云厂商、接口地址与推荐模型。
 *
 * **完全以后端为唯一来源**：厂商、模型候选、接口地址模板、用途显示名
 * （「深度思考」「视觉理解」）、厂商显示名（「火山引擎」）全部由后端下发，
 * 前端不再有任何补充或覆盖清单。
 *
 * 曾经有过一层 `lib/model-catalog-supplement.ts` 做兜底（补后端还没有的模型、
 * 覆盖换代的模型名、改显示名），现在那些都已经落到后端 `model_catalog.py`，
 * 那一层已删除。以后要加模型 / 改显示名，改后端目录即可。
 */
export function getModelCatalog(): Promise<ModelCatalog> {
  return request<ModelCatalog>("/models/vendors", { auth: true });
}

export function listModels(modelType?: ModelType): Promise<AiModelListResponse> {
  const qs = modelType ? `?model_type=${modelType}` : "";
  return request<AiModelListResponse>(`/models${qs}`, { auth: true });
}

/**
 * 管理端列表：按来源 / 授权 / 实际可用 / 关键词过滤。
 *
 * 与 `listModels(modelType?)` 并存而不是改签名 —— 后者被工作台、知识库向导等
 * 多处按位置参数调用，保持原样最稳。
 */
export function listModelsFiltered(
  filters: ModelListFilters = {},
): Promise<AiModelListResponse> {
  const params = new URLSearchParams();
  if (filters.modelType) params.set("model_type", filters.modelType);
  if (filters.source) params.set("source", filters.source);
  if (filters.authorization) params.set("authorization", filters.authorization);
  if (filters.enabled !== undefined) params.set("enabled", String(filters.enabled));
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  const qs = params.toString();
  return request<AiModelListResponse>(`/models${qs ? `?${qs}` : ""}`, { auth: true });
}

export function getModelDetail(id: number): Promise<AiModelDetail> {
  return request<AiModelDetail>(`/models/${id}`, { auth: true });
}

/** 学校侧启停本组织模型（平台模型对学校侧只读，调用会 403） */
export function setSchoolModelStatus(id: number, enabled: boolean): Promise<AiModel> {
  return request<AiModel>(`/models/${id}/school-status`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

export function listModelTenantAccess(id: number): Promise<ModelTenantAccessItem[]> {
  return request<ModelTenantAccessItem[]>(`/models/${id}/tenants`, { auth: true });
}

// ── 学校技能管理（/skills-admin） ─────────────────────────────────────────────

export function listAdminSkills(params?: {
  q?: string;
  status?: "enabled" | "disabled";
}): Promise<SkillAdminRecord[]> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set("q", params.q.trim());
  if (params?.status) qs.set("status", params.status);
  const suffix = qs.toString() ? `?${qs}` : "";
  return request<SkillAdminRecord[]>(`/skills-admin${suffix}`, { auth: true });
}

export function importAdminSkill(file: File): Promise<SkillAdminRecord> {
  const form = new FormData();
  form.append("file", file);
  return request<SkillAdminRecord>("/skills-admin/import", {
    method: "POST",
    auth: true,
    body: form,
  });
}

export function getAdminSkill(id: number): Promise<SkillAdminRecord> {
  return request<SkillAdminRecord>(`/skills-admin/${id}`, { auth: true });
}

export function listSkillVersions(
  id: number,
  q?: string,
): Promise<SkillVersionRecord[]> {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return request<SkillVersionRecord[]>(`/skills-admin/${id}/versions${qs}`, {
    auth: true,
  });
}

export function activateSkillVersion(
  id: number,
  versionId: number,
): Promise<SkillAdminRecord> {
  return request<SkillAdminRecord>(
    `/skills-admin/${id}/versions/${versionId}/activate`,
    { method: "POST", auth: true },
  );
}

export function setAdminSkillStatus(
  id: number,
  enabled: boolean,
): Promise<SkillAdminRecord> {
  return request<SkillAdminRecord>(`/skills-admin/${id}/status`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

export function getSkillRoleGrants(id: number): Promise<SkillRoleGrantEntry[]> {
  return request<SkillRoleGrantEntry[]>(`/skills-admin/${id}/role-grants`, {
    auth: true,
  });
}

export function grantSkillRole(
  id: number,
  roleRef: string,
): Promise<SkillRoleGrantEntry> {
  return request<SkillRoleGrantEntry>(`/skills-admin/${id}/role-grants`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role_ref: roleRef }),
  });
}

export function revokeSkillRole(id: number, roleRef: string): Promise<void> {
  return request<void>(
    `/skills-admin/${id}/role-grants?role_ref=${encodeURIComponent(roleRef)}`,
    { method: "DELETE", auth: true },
  );
}

// ── 学校专家（/experts） ──────────────────────────────────────────────────────

export function listExperts(q?: string): Promise<ExpertRecord[]> {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return request<ExpertRecord[]>(`/experts${qs}`, { auth: true });
}

export function createExpert(name: string): Promise<ExpertRecord> {
  return request<ExpertRecord>("/experts", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function getExpert(id: number): Promise<ExpertRecord> {
  return request<ExpertRecord>(`/experts/${id}`, { auth: true });
}

export function updateExpert(
  id: number,
  data: {
    name?: string;
    description?: string;
    instructions?: string;
    skill_pack_id?: number | null;
    knowledge_base_id?: number | null;
    update_refs?: boolean;
  },
): Promise<ExpertRecord> {
  return request<ExpertRecord>(`/experts/${id}`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function setExpertStatus(
  id: number,
  enabled: boolean,
): Promise<ExpertRecord> {
  return request<ExpertRecord>(`/experts/${id}/status`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

export function listExpertSkillOptions(
  expertId?: number,
  q?: string,
): Promise<ExpertReferenceOption[]> {
  const params = new URLSearchParams();
  if (q?.trim()) params.set("q", q.trim());
  if (expertId) params.set("expert_id", String(expertId));
  const qs = params.toString();
  return request<ExpertReferenceOption[]>(
    `/experts/references/skills${qs ? `?${qs}` : ""}`,
    { auth: true },
  );
}

export function listExpertKbOptions(
  expertId?: number,
  q?: string,
): Promise<ExpertReferenceOption[]> {
  const params = new URLSearchParams();
  if (q?.trim()) params.set("q", q.trim());
  if (expertId) params.set("expert_id", String(expertId));
  const qs = params.toString();
  return request<ExpertReferenceOption[]>(
    `/experts/references/knowledge${qs ? `?${qs}` : ""}`,
    { auth: true },
  );
}

// ── 学校只读连接器（/connectors） ───────────────────────────────────────────

export function listConnectors(q?: string): Promise<ConnectorRecord[]> {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return request<ConnectorRecord[]>(`/connectors${qs}`, { auth: true });
}

export function getConnector(id: number): Promise<ConnectorRecord> {
  return request<ConnectorRecord>(`/connectors/${id}`, { auth: true });
}

export function createConnector(data: {
  name: string;
  url: string;
  credential?: string;
}): Promise<ConnectorRecord> {
  return request<ConnectorRecord>("/connectors", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function updateConnector(
  id: number,
  data: { name: string; url: string; credential?: string },
): Promise<ConnectorRecord> {
  return request<ConnectorRecord>(`/connectors/${id}`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function setConnectorStatus(
  id: number,
  enabled: boolean,
): Promise<ConnectorRecord> {
  return request<ConnectorRecord>(`/connectors/${id}/status`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

export function testConnector(id: number): Promise<ConnectorTestResult> {
  return request<ConnectorTestResult>(`/connectors/${id}/test`, {
    method: "POST",
    auth: true,
  });
}

export function getConnectorRoleGrants(
  id: number,
): Promise<ConnectorRoleGrantEntry[]> {
  return request<ConnectorRoleGrantEntry[]>(`/connectors/${id}/role-grants`, {
    auth: true,
  });
}

export function grantConnectorRole(
  id: number,
  roleRef: string,
): Promise<ConnectorRoleGrantEntry> {
  return request<ConnectorRoleGrantEntry>(`/connectors/${id}/role-grants`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role_ref: roleRef }),
  });
}

export function revokeConnectorRole(id: number, roleRef: string): Promise<void> {
  return request<void>(
    `/connectors/${id}/role-grants?role_ref=${encodeURIComponent(roleRef)}`,
    { method: "DELETE", auth: true },
  );
}

/** 模型角色授权矩阵（角色目录 + 已授权状态） */
export function getModelRoleGrants(id: number): Promise<ModelRoleGrantEntry[]> {
  return request<ModelRoleGrantEntry[]>(`/models/${id}/role-grants`, { auth: true });
}

/** 开放模型给角色（幂等） */
export function grantModelRole(
  id: number,
  roleRef: string,
): Promise<ModelRoleGrantEntry> {
  return request<ModelRoleGrantEntry>(`/models/${id}/role-grants`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role_ref: roleRef }),
  });
}

/** 撤回角色授权（幂等）。role_ref 走查询参数，避免特殊字符被路径截断 */
export function revokeModelRole(id: number, roleRef: string): Promise<void> {
  return request<void>(
    `/models/${id}/role-grants?role_ref=${encodeURIComponent(roleRef)}`,
    { method: "DELETE", auth: true },
  );
}

/** 平台超管：授权 / 撤回某学校对企业模型的使用 */
export function updateModelTenantAccess(
  id: number,
  tenantId: number,
  authorized: boolean,
): Promise<ModelTenantAccessItem> {
  return request<ModelTenantAccessItem>(`/models/${id}/tenants/${tenantId}`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ authorized }),
  });
}

/** 发起接入测试（同步等待被测服务响应） */
export function testModel(id: number): Promise<ModelTestRecord> {
  return request<ModelTestRecord>(`/models/${id}/test`, {
    method: "POST",
    auth: true,
  });
}

export function listModelTestRecords(id: number): Promise<ModelTestRecord[]> {
  return request<ModelTestRecord[]>(`/models/${id}/test-records`, { auth: true });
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

/** 平台级长期记忆（管理页列表项） */
export interface PlatformMemory {
  id: string;
  content: string;
  type: string;
  type_label: string;
  scope: string;
  task_id: string;
  entity: string;
  confidence: number | null;
  /** 置信度偏低：下一轮对话里会以「待确认」使用 */
  uncertain: boolean;
  /** 生命周期状态；管理页只返回生效中的记忆 */
  status: string;
  /** 同槽位知识类记忆并存且尚未确认采用哪条 */
  conflict: boolean;
  revision: number;
  source: string;
  created_at: string | null;
  source_type: string;
  source_id: string;
}

export function listPlatformMemories(params?: {
  source_type?: string;
  scope?: string;
  type?: string;
  keyword?: string;
  limit?: number;
}): Promise<{ items: PlatformMemory[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.source_type) query.set("source_type", params.source_type);
  if (params?.scope) query.set("scope", params.scope);
  if (params?.type) query.set("type", params.type);
  if (params?.keyword) query.set("keyword", params.keyword);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString();
  return request<{ items: PlatformMemory[]; total: number }>(
    `/memory/memories${suffix ? `?${suffix}` : ""}`,
    { auth: true },
  );
}

export function updatePlatformMemory(
  memoryId: string,
  content: string,
): Promise<{ id: string; updated: boolean }> {
  return request<{ id: string; updated: boolean }>(
    `/memory/memories/${encodeURIComponent(memoryId)}`,
    {
      method: "PATCH",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    },
  );
}

export function deletePlatformMemory(
  memoryId: string,
): Promise<{ id: string; deleted: boolean }> {
  return request<{ id: string; deleted: boolean }>(
    `/memory/memories/${encodeURIComponent(memoryId)}`,
    { method: "DELETE", auth: true },
  );
}

export function resolvePlatformMemory(
  memoryId: string,
): Promise<{ id: string; resolved: boolean }> {
  return request<{ id: string; resolved: boolean }>(
    `/memory/memories/${encodeURIComponent(memoryId)}/resolve`,
    { method: "POST", auth: true },
  );
}

// ── 组织与租户上下文 ──────────────────────────────────────────────────────────

export interface OrgContextInfo {
  user_id: number;
  tenant_id: number;
  /** 本组织名称，管理端面包屑首段展示用；旧缓存里可能没有 */
  tenant_name?: string | null;
  /** 用户在本组织成员表里的角色（owner/admin/member）；null=未加入成员表。
   *  设置页据此决定「组织管理」分区是否对组织管理员开放 */
  tenant_role: string | null;
  org_scopes: number[];
  visibility_choices: { value: string; label: string }[];
}

export interface OrgUnitInfo {
  id: number;
  tenant_id: number;
  unit_type: string;
  name: string;
  parent_id: number | null;
  /** 直接归属的成员数（不含下级组织）。组织树上的徽标用它 */
  member_count: number;
}

/** 当前用户的钥匙包（租户 / 组织 / 可见范围候选） */
export function getOrgContext(): Promise<OrgContextInfo> {
  return request<OrgContextInfo>("/org/context", { auth: true });
}

/** 本租户的组织列表（可见范围选择器候选） */
export function listOrgUnits(): Promise<OrgUnitInfo[]> {
  return request<OrgUnitInfo[]>("/org/units", { auth: true });
}

// ── 组织管理 ──────────────────────────────────────────────────────────────
//
// 后端这批接口都是**管理员专用**（get_current_superuser），
// 非超管调用会拿到 403。界面侧据此决定要不要渲染入口。

export interface OrgUnitMember {
  user_id: number;
  username: string;
}

export function createOrgUnit(data: {
  unit_type: string;
  name: string;
  parent_id?: number | null;
}): Promise<OrgUnitInfo> {
  return request<OrgUnitInfo>("/org/units", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/** 删除一个部门。后端会拒绝有子部门或有直接成员的删除（409）。 */
export function deleteOrgUnit(unitId: number): Promise<void> {
  return request<void>(`/org/units/${unitId}`, { method: "DELETE", auth: true });
}

/** 某组织下**直接归属**的成员（不含下级组织） */
export function listOrgUnitMembers(unitId: number): Promise<OrgUnitMember[]> {
  return request<OrgUnitMember[]>(`/org/units/${unitId}/members`, { auth: true });
}

export function assignOrgMember(data: {
  user_id: number;
  org_unit_id: number;
}): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>("/org/members", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function removeOrgMember(userId: number, orgUnitId: number): Promise<void> {
  return request<void>(`/org/members?user_id=${userId}&org_unit_id=${orgUnitId}`, {
    method: "DELETE",
    auth: true,
  });
}

/** 一条权限变更记录 */
export interface PermissionAuditEntry {
  id: number;
  actor_id: number;
  /** 操作者用户名（后端已 join，用户被删时回落成「用户 <id>」） */
  actor_name: string;
  /** grant / revoke / create_role / delete_role */
  action: string;
  /** 被操作对象，如 "kb:7:user:3" */
  target: string;
  detail: Record<string, unknown>;
  created_at: string | null;
}

export interface PermissionAuditPage {
  items: PermissionAuditEntry[];
  total: number;
}

/** 权限变更记录（管理员）。最新的在前 */
export function listPermissionAudit(params?: {
  action?: string;
  actorId?: number;
  /** 按对象模糊匹配，如 "user:3" */
  target?: string;
  /** 起始时间，YYYY-MM-DD 或 ISO8601 */
  since?: string;
  limit?: number;
  offset?: number;
}): Promise<PermissionAuditPage> {
  const qs = new URLSearchParams();
  if (params?.action) qs.set("action", params.action);
  if (params?.actorId != null) qs.set("actor_id", String(params.actorId));
  if (params?.target) qs.set("target", params.target);
  if (params?.since) qs.set("since", params.since);
  qs.set("limit", String(params?.limit ?? 50));
  qs.set("offset", String(params?.offset ?? 0));
  return request<PermissionAuditPage>(`/org/permission-audit?${qs}`, { auth: true });
}

/** 角色（内置 + 本租户自定义）。权限变更/成员管理共用一份候选 */
export interface OrgRole {
  id: number;
  code: string;
  name: string;
  description: string;
  is_builtin: boolean;
  /** 作用域：当前只剩 kb=知识库角色 */
  scope: "kb";
  permissions: string[];
  /** 有多少条授权在用这个角色。>0 时删不掉 */
  usage_count: number;
}

/** 角色列表。scope=kb 只取知识库角色。 */
export function listRoles(scope?: "kb"): Promise<OrgRole[]> {
  const qs = new URLSearchParams();
  if (scope) qs.set("scope", scope);
  const suffix = qs.toString() ? `?${qs}` : "";
  return request<OrgRole[]>(`/org/roles${suffix}`, { auth: true });
}

/** 权限目录里的一条 */
export interface PermissionDef {
  code: string;
  /** 资源类型：kb / document */
  resource: string;
  /** 动作：read / write / manage / delete */
  action: string;
  description: string;
}

/** 权限目录 —— 角色管理界面做「权限勾选矩阵」的数据源。 */
export function listPermissions(scope?: "kb"): Promise<PermissionDef[]> {
  const qs = new URLSearchParams();
  if (scope) qs.set("scope", scope);
  const suffix = qs.toString() ? `?${qs}` : "";
  return request<PermissionDef[]>(`/org/permissions${suffix}`, { auth: true });
}

/** 创建自定义角色（管理员）。 */
export function createRole(data: {
  code: string;
  name: string;
  description?: string;
  scope: "kb";
  permissions: string[];
}): Promise<OrgRole> {
  return request<OrgRole>("/org/roles", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/** 删除自定义角色（管理员）。还有授权在用时会返回 409 */
export function deleteRole(roleId: number): Promise<void> {
  return request<void>(`/org/roles/${roleId}`, { method: "DELETE", auth: true });
}

/**
 * 编辑自定义角色（管理员）。
 *
 * `permissions` 是**整份覆盖**而不是增量 —— 勾选矩阵提交的就是完整集合，
 * 增量语义反而容易和「取消勾选」混淆。内置角色会被后端拒绝（400）。
 *
 * 编辑**不允许改 `scope`**（域由角色创建时确定），所以这里不带该字段。
 */
export function updateRole(
  roleId: number,
  data: { name?: string; description?: string; permissions?: string[] }
): Promise<OrgRole> {
  return request<OrgRole>(`/org/roles/${roleId}`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

// ── 用户管理（管理员） ────────────────────────────────────────────────────────
//
// 这是「成员从哪来」这条链路的起点。项目里没有自注册入口，`users` 表最初
// 只有初始化脚本建的 admin 一个人 —— 不先在这里建人，组织和知识库的选人
// 下拉就永远是空的。

/**
 * 平台用户（管理员视角）。
 *
 * `tenant_name` / `tenant_role` 是后端 join 出来的，不是 users 表的列。
 * `tenant_role` 为 null 表示这人**不在 `wf_tenant_members` 里** ——
 * 也就是组织和知识库的选人下拉里看不到他。界面必须把这件事显式标出来，
 * 否则用户只会觉得「下拉框坏了」。
 */
export interface AdminUser {
  id: number;
  username: string;
  is_active: boolean;
  /** 归属租户。null = 未分配（后端读取侧会兜底成默认租户） */
  tenant_id: number | null;
  tenant_name: string | null;
  /** 在 tenant_members 里的角色；null = 不在租户成员表里 */
  tenant_role: string | null;
  created_at: string;
  updated_at: string;
}

export function listUsers(params?: {
  q?: string;
  skip?: number;
  limit?: number;
}): Promise<AdminUser[]> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set("q", params.q);
  qs.set("skip", String(params?.skip ?? 0));
  qs.set("limit", String(params?.limit ?? 100));
  return request<AdminUser[]>(`/users?${qs}`, { auth: true });
}

/**
 * 新建用户（管理员）。
 *
 * 给了 `tenantId` 就会同时写 `users.tenant_id` 和 `wf_tenant_members` ——
 * 后端保证的，前端不用管两套记录的事。
 */
export function createUser(data: {
  username: string;
  password: string;
  is_active?: boolean;
}): Promise<AdminUser> {
  return request<AdminUser>("/users", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/**
 * 修改用户（管理员）：启用/停用、设为/取消超管、改归属租户、重置密码。
 *
 * 后端只把**真正变化的字段**写审计，所以重复提交相同值不会污染记录。
 * 另外后端会拒绝「停用自己」和「取消自己的超管」—— 防自锁。
 */
export function updateUser(
  userId: number,
  data: {
    password?: string;
    is_active?: boolean;
    }
): Promise<AdminUser> {
  return request<AdminUser>(`/users/${userId}`, {
    method: "PATCH",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

/** 从系统物理移除一个成员（不是停用）。后端会清掉该成员的所有归属。 */
export function deleteUser(userId: number): Promise<void> {
  return request<void>(`/users/${userId}`, { method: "DELETE", auth: true });
}

/**
 * 某个用户的组织归属与知识库授权（管理员）。
 *
 * 给「用户详情抽屉」用：这三块信息原本散在组织管理、知识库成员、审计三个页面，
 * 合成一个请求既省往返，也避免抽屉出现「一半加载好了、一半还在转」。
 */
export interface UserAccess {
  orgs: { id: number; name: string; unit_type: string }[];
  kb_grants: { kb_id: number; name: string; role: string }[];
  /** 自己建的库。owner 不在 kb_members 里登记，所以单独列 */
  owned_kbs: { kb_id: number; name: string }[];
  recent_audit: {
    id: number;
    action: string;
    detail: Record<string, unknown>;
    created_at: string | null;
  }[];
}

export function getUserAccess(userId: number): Promise<UserAccess> {
  return request<UserAccess>(`/users/${userId}/access`, { auth: true });
}


// ── 知识图谱健康（平台运营）─────────────────────────────────────────────────

/**
 * 静态本体概念向量自检的四种结论（静态知识图谱 · 本地对齐）。
 *
 * `stale` 是唯一需要人动手的那种：换了本地向量模型 / 改了本地向量服务地址但没重算
 * 概念向量 —— 静态本体里的存量向量与现算的查询向量不再同源，**维度都是 1024 所以
 * 任何接口都不会报错**，只是相似度变成噪声、本地对齐命中率暴跌、`RESOLVED_TO` 大面积缺失。
 * 看到它就去跑 `POST /kgraph/ontology/seed` 带 `{"force": true}`。
 */
export type VectorCheckStatus = "ok" | "stale" | "empty" | "unavailable";

export interface KgraphVectorCheck {
  status: VectorCheckStatus;
  /** 抽样条数 */
  checked?: number;
  /** 抽样中最低的余弦；< 0.95 即判 stale */
  min_cosine?: number;
  avg_cosine?: number;
  /** 当前对齐用的向量模型（本地 bge-m3） */
  model?: string;
  /** 得分最低的那个概念名，便于定位 */
  worst_concept?: string;
  /** 服务端给出的人话结论（stale 时含该跑的命令） */
  detail?: string;
}

/** 把选定范围的词表投影到图库静态层 */
export type OntologyEntityKind =
  | "standards"
  | "job-roles"
  | "skills"
  | "concepts"
  | "major-categories";

export type OntologyLinkKind = "skill-role" | "concept-standard" | "skill-concept";

export interface OntologyStandard {
  id: string;
  code: string;
  name: string;
  version: string;
  issuer: string;
  source_url: string;
  effective_date: string;
  status: string;
  tenant_id: number;
  major_categories: string[];
}

export interface OntologyJobRole {
  id: string;
  code: string;
  name: string;
  level: string;
  description: string;
  tenant_id: number;
  major_categories: string[];
  market_source: string;
  review_due_date: string;
}

export interface OntologySkill {
  id: string;
  code: string;
  name: string;
  competency_level: string;
  standard: string;
  tenant_id: number;
}

export interface OntologyConcept {
  id: string;
  code: string;
  name: string;
  category: string;
  tenant_id: number;
  origin: string;
  embedding_state: string;
}

export interface OntologyMajorCategory {
  code: string;
  name: string;
  parent_code: string;
  tenant_id: number;
}

export interface OntologySkillRoleLink {
  skill_code: string;
  role_code: string;
  tenant_id: number;
}

export interface OntologyConceptStandardLink {
  concept_code: string;
  standard_code: string;
  tenant_id: number;
}

export interface OntologySkillConceptLink {
  skill_code: string;
  concept_code: string;
  tenant_id: number;
}

export interface OntologyRelease {
  release_id: number;
  tenant_id: number;
  status: string;
  node_counts: Record<string, number>;
  rel_counts: Record<string, number>;
  vector_model: string;
  fingerprint: string;
  has_snapshot: boolean;
  operator_id: number | null;
  error: string;
  created_at: string | null;
}

export interface OntologyBrowse {
  standards: OntologyStandard[];
  job_roles: OntologyJobRole[];
  required_skills: OntologySkill[];
  concepts: OntologyConcept[];
  major_categories: OntologyMajorCategory[];
  skill_role_links: OntologySkillRoleLink[];
  concept_standard_links: OntologyConceptStandardLink[];
  skill_concept_links: OntologySkillConceptLink[];
  release: OntologyRelease | null;
}

export interface OntologyChangeItem {
  kind: string;
  table: string;
  tenant_id: number;
  key: string;
  name: string;
}

export interface OntologyChangeBucket {
  total: number;
  items: OntologyChangeItem[];
}

export interface OntologyChanges {
  added: OntologyChangeBucket;
  updated: OntologyChangeBucket;
  removed: OntologyChangeBucket;
}

export interface OntologyStatus {
  tenant_id: number;
  /** 词表是否落后于最近一次发布 */
  dirty: boolean;
  /** 历史发布没有快照时为 false：只能判断 dirty，没有增删改明细 */
  diff_available: boolean;
  current_fingerprint: string;
  counts: Record<string, number>;
  changes: OntologyChanges | null;
  release: OntologyRelease | null;
  platform_release: OntologyRelease | null;
  tenant_release: OntologyRelease | null;
  pieces: { tenant_id: number; dirty: boolean; diff_available: boolean }[];
}

/** 发布结果 = 发布记录 + 向量状态 / 剪枝条数 */
export interface OntologyPublishResult extends OntologyRelease {
  vector_status?: string;
  warning?: string;
  pruned?: Record<string, number>;
}

function ontologyQuery(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    q.set(key, String(value));
  }
  const qs = q.toString();
  return qs ? `?${qs}` : "";
}

export function browseOntology(tenantId?: number | null): Promise<OntologyBrowse> {
  return request<OntologyBrowse>(
    `/kgraph/ontology${ontologyQuery({ tenant_id: tenantId })}`,
    { auth: true },
  );
}

/** 精确查询是否有未发布修改，并给出 added/updated/removed 明细 */
export function getOntologyStatus(tenantId?: number | null): Promise<OntologyStatus> {
  return request<OntologyStatus>(
    `/kgraph/ontology/status${ontologyQuery({ tenant_id: tenantId })}`,
    { auth: true },
  );
}

/** 发布历史；`exact` 只返回该范围自己的发布（不混入平台发布） */
export function listOntologyReleases(params?: {
  tenantId?: number | null;
  limit?: number;
  exact?: boolean;
}): Promise<{ items: OntologyRelease[] }> {
  return request<{ items: OntologyRelease[] }>(
    `/kgraph/ontology/releases${ontologyQuery({
      tenant_id: params?.tenantId,
      limit: params?.limit,
      exact: params?.exact,
    })}`,
    { auth: true },
  );
}

/** 导入种子词表并发布（平台级，仅超管） */

export function publishOntology(params: {
  tenantId: number;
  force?: boolean;
  strictVectors?: boolean;
}): Promise<OntologyPublishResult> {
  return request<OntologyPublishResult>("/kgraph/ontology/publish", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tenant_id: params.tenantId,
      force: params.force ?? false,
      strict_vectors: params.strictVectors ?? true,
    }),
  });
}

export function createOntologyEntry(
  kind: OntologyEntityKind,
  data: Record<string, unknown>,
  tenantId?: number | null,
): Promise<{ item: Record<string, unknown>; needs_publish: boolean }> {
  return request(`/kgraph/ontology/${kind}${ontologyQuery({ tenant_id: tenantId })}`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function updateOntologyEntry(
  kind: OntologyEntityKind,
  code: string,
  data: Record<string, unknown>,
  tenantId?: number | null,
): Promise<{ item: Record<string, unknown>; needs_publish: boolean }> {
  return request(
    `/kgraph/ontology/${kind}/${encodeURIComponent(code)}${ontologyQuery({ tenant_id: tenantId })}`,
    {
      method: "PATCH",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
  );
}

export function deleteOntologyEntry(
  kind: OntologyEntityKind,
  code: string,
  tenantId?: number | null,
): Promise<Record<string, unknown>> {
  return request(
    `/kgraph/ontology/${kind}/${encodeURIComponent(code)}${ontologyQuery({ tenant_id: tenantId })}`,
    { method: "DELETE", auth: true },
  );
}

export function createOntologyLink(
  kind: OntologyLinkKind,
  left: string,
  right: string,
  tenantId?: number | null,
): Promise<Record<string, unknown>> {
  return request(
    `/kgraph/ontology/links/${kind}${ontologyQuery({ tenant_id: tenantId })}`,
    {
      method: "POST",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ left, right }),
    },
  );
}

export function deleteOntologyLink(
  kind: OntologyLinkKind,
  left: string,
  right: string,
  tenantId?: number | null,
): Promise<Record<string, unknown>> {
  return request(
    `/kgraph/ontology/links/${kind}/${encodeURIComponent(left)}/${encodeURIComponent(right)}` +
      ontologyQuery({ tenant_id: tenantId }),
    { method: "DELETE", auth: true },
  );
}

// =====================================================================
// MCP 模块（完全隔离的新增区块，不改动上方任何既有逻辑）
// =====================================================================
import type {
  McpRefreshResult,
  McpServer,
  McpServerCreate,
  McpServerListResponse,
  McpServerUpdate,
  McpTestResult,
  McpToolListResponse,
} from "@/types/mcp";

/** MCP 服务器列表（组织管理员） */
export function listMcpServers(): Promise<McpServerListResponse> {
  return request<McpServerListResponse>("/mcp/servers", { auth: true });
}

export function createMcpServer(payload: McpServerCreate): Promise<McpServer> {
  return request<McpServer>("/mcp/servers", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** 编辑服务器。请求里不回传明文令牌：`token` 不传即表示不改动鉴权。 */
export function updateMcpServer(id: number, payload: McpServerUpdate): Promise<McpServer> {
  return request<McpServer>(`/mcp/servers/${id}`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteMcpServer(id: number): Promise<void> {
  return request<void>(`/mcp/servers/${id}`, { method: "DELETE", auth: true });
}

/** 测试连接：探活并返回远端工具数量（不写库） */
export function testMcpServer(id: number): Promise<McpTestResult> {
  return request<McpTestResult>(`/mcp/servers/${id}/test`, { method: "POST", auth: true });
}

/** 同步工具清单到注册表 */
export function refreshMcpServer(id: number): Promise<McpRefreshResult> {
  return request<McpRefreshResult>(`/mcp/servers/${id}/refresh`, { method: "POST", auth: true });
}

export function listMcpTools(id: number, includeInactive = true): Promise<McpToolListResponse> {
  const qs = includeInactive ? "" : "?include_inactive=false";
  return request<McpToolListResponse>(`/mcp/servers/${id}/tools${qs}`, { auth: true });
}

// =====================================================================
// 技能包（Skill Packs）模块（完全隔离的新增区块，不改动上方任何既有逻辑）
// =====================================================================
import type {
  SkillPack,
  SkillPackAuthoredPayload,
  SkillPackDetail,
  SkillPackDraftResult,
  SkillPackFileListResponse,
  SkillPackGitImportPayload,
  SkillPackListResponse,
  SkillPackMarketSearchResponse,
  SkillHubMarketSearchResponse,
} from "@/types/skill-pack";

/** 技能包列表（登录用户可读） */
export function listSkillPacks(params?: {
  keyword?: string;
  source_type?: string;
  status?: string;
}): Promise<SkillPackListResponse> {
  const q = new URLSearchParams();
  if (params?.keyword) q.set("keyword", params.keyword);
  if (params?.source_type) q.set("source_type", params.source_type);
  if (params?.status) q.set("status", params.status);
  const qs = q.toString();
  return request<SkillPackListResponse>(`/skill-packs${qs ? `?${qs}` : ""}`, { auth: true });
}

export function getSkillPack(id: number): Promise<SkillPackDetail> {
  return request<SkillPackDetail>(`/skill-packs/${id}`, { auth: true });
}

export function listSkillPackFiles(id: number): Promise<SkillPackFileListResponse> {
  return request<SkillPackFileListResponse>(`/skill-packs/${id}/files`, { auth: true });
}

/** 自建技能包（后端据此生成标准 SKILL.md 包） */
export function createSkillPack(payload: SkillPackAuthoredPayload): Promise<SkillPackDetail> {
  return request<SkillPackDetail>("/skill-packs", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** 编辑技能包。注意 name 不可改（是包目录名与唯一标识） */
export function updateSkillPack(id: number, payload: SkillPackAuthoredPayload): Promise<SkillPackDetail> {
  return request<SkillPackDetail>(`/skill-packs/${id}`, {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteSkillPack(id: number): Promise<void> {
  return request<void>(`/skill-packs/${id}`, { method: "DELETE", auth: true });
}

/** 上传 zip 导入（multipart：不设 Content-Type，交给浏览器带 boundary） */
export function importSkillPackZip(file: File): Promise<SkillPack> {
  const form = new FormData();
  form.append("file", file);
  return request<SkillPack>("/skill-packs/import", { method: "POST", auth: true, body: form });
}

/** 从 git 仓库导入 */
export function importSkillPackFromGit(payload: SkillPackGitImportPayload): Promise<SkillPack> {
  return request<SkillPack>("/skill-packs/import/git", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** 搜 skills.sh 市场（服务端代理） */
export function searchSkillMarket(q: string, limit = 20): Promise<SkillPackMarketSearchResponse> {
  const qs = new URLSearchParams({ q, limit: String(limit) });
  return request<SkillPackMarketSearchResponse>(`/skill-packs/market/search?${qs}`, { auth: true });
}

/** 从市场安装（source 为 owner/repo） */
export function installSkillPackFromMarket(payload: {
  source: string;
  skill_name?: string;
}): Promise<SkillPack> {
  return request<SkillPack>("/skill-packs/market/install", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** 搜 SkillHub 市场（skillhub.cn，服务端代理；q 留空取热门） */
export function searchSkillHubMarket(params: {
  q?: string;
  page?: number;
  page_size?: number;
}): Promise<SkillHubMarketSearchResponse> {
  const qs = new URLSearchParams({
    q: params.q ?? "",
    page: String(params.page ?? 1),
    page_size: String(params.page_size ?? 20),
  });
  return request<SkillHubMarketSearchResponse>(`/skill-packs/market/skillhub/search?${qs}`, { auth: true });
}

/** 从 SkillHub 安装（直下 zip，不走 git；付费技能会带 requires_authorization 标记） */
export function installSkillPackFromSkillHub(payload: {
  namespace: string;
  slug: string;
  display_name?: string | null;
}): Promise<SkillPack> {
  return request<SkillPack>("/skill-packs/market/skillhub/install", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function enableSkillPack(id: number): Promise<SkillPack> {
  return request<SkillPack>(`/skill-packs/${id}/enable`, { method: "POST", auth: true });
}

export function disableSkillPack(id: number): Promise<SkillPack> {
  return request<SkillPack>(`/skill-packs/${id}/disable`, { method: "POST", auth: true });
}

/** 脚本开关（决策②：默认关，管理员逐技能开） */
export function setSkillPackScriptPolicy(id: number, enabled: boolean): Promise<SkillPack> {
  return request<SkillPack>(`/skill-packs/${id}/script-policy`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

/** 上传单个附件到技能包（path 为包内相对路径，如 references/ref.md） */
export function uploadSkillPackAttachment(id: number, path: string, file: File): Promise<SkillPackDetail> {
  const form = new FormData();
  form.append("path", path);
  form.append("file", file);
  return request<SkillPackDetail>(`/skill-packs/${id}/attachments`, {
    method: "POST",
    auth: true,
    body: form,
  });
}

/** 从「示例 / 过程说明」反推技能包草稿（不落库，用户确认后再保存） */
export function draftSkillPack(payload: {
  source_text: string;
  hints?: string;
}): Promise<SkillPackDraftResult> {
  return request<SkillPackDraftResult>("/skill-packs/draft", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** 从录音 / 视频反推技能包草稿（后端转写后交给大模型） */
export function draftSkillPackFromAudio(file: File, hints = ""): Promise<SkillPackDraftResult> {
  const form = new FormData();
  form.append("file", file);
  form.append("hints", hints);
  return request<SkillPackDraftResult>("/skill-packs/draft/audio", {
    method: "POST",
    auth: true,
    body: form,
  });
}

/** 导出技能包 zip 并触发浏览器下载 */
export async function downloadSkillPackZip(id: number, filename: string): Promise<void> {
  const blob = await request<Blob>(`/skill-packs/${id}/download`, { auth: true, raw: true });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${filename}.zip`;
  anchor.click();
  URL.revokeObjectURL(url);
}


// ── 浏览器插件安装与连接 ────────────────────────────────────────────────────

export interface BrowserExtensionConfig {
  extension_id: string;
  chrome_store_url: string;
  edge_store_url: string;
  api_base: string;
}

export function getBrowserExtensionConfig(): Promise<BrowserExtensionConfig> {
  return request<BrowserExtensionConfig>("/capture/extension/config", {
    auth: true,
  });
}

export function createCaptureConnectCode(): Promise<{
  code: string;
  expires_in: number;
  api_base: string;
}> {
  return request<{ code: string; expires_in: number; api_base: string }>(
    "/capture/connect-code",
    { method: "POST", auth: true },
  );
}

// ── 插件市场（DSH bundle）────────────────────────────────────────────────
import type {
  PluginCard,
  PluginCatalogResponse,
  PluginEngine,
  PluginInstallation,
} from "@/types/plugin-market";

export function listPluginCatalog(params?: {
  q?: string;
  category?: string;
}): Promise<PluginCatalogResponse> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set("q", params.q.trim());
  if (params?.category) qs.set("category", params.category);
  return request<PluginCatalogResponse>(`/plugins/catalog${qs.size ? `?${qs}` : ""}`, {
    auth: true,
  });
}

export function getPluginDetail(name: string): Promise<PluginCard> {
  return request<PluginCard>(`/plugins/catalog/${encodeURIComponent(name)}`, { auth: true });
}

export function listPluginEngines(): Promise<{ engines: PluginEngine[] }> {
  return request<{ engines: PluginEngine[] }>("/plugins/engines", { auth: true });
}

export function listInstalledPlugins(
  engineInstanceId?: number | null,
): Promise<{ installed: PluginInstallation[] }> {
  const qs = new URLSearchParams();
  if (engineInstanceId !== undefined && engineInstanceId !== null) {
    qs.set("engine_instance_id", String(engineInstanceId));
  }
  return request<{ installed: PluginInstallation[] }>(
    `/plugins/installed${qs.size ? `?${qs}` : ""}`,
    { auth: true },
  );
}

export function installPlugin(
  name: string,
  payload: { version: string; engine_instance_id: number | null },
): Promise<PluginInstallation> {
  return request<PluginInstallation>(`/plugins/${encodeURIComponent(name)}/install`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function uninstallPlugin(
  name: string,
  payload: { engine_instance_id: number | null },
): Promise<PluginInstallation> {
  return request<PluginInstallation>(`/plugins/${encodeURIComponent(name)}/uninstall`, {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getPluginInstallation(id: number): Promise<PluginInstallation> {
  return request<PluginInstallation>(`/plugins/installations/${id}`, { auth: true });
}

export function pluginInstallEventsUrl(id: number): string {
  return apiUrl(`/plugins/installations/${id}/events`);
}

// ── 安全中心（P0：只读聚合）────────────────────────────────────────────────
export type SecurityRisk = "high" | "medium" | "low";

export interface SecurityEngine {
  label: string;
  base_url: string;
  ready: boolean;
  runtime: string;
  sandbox: {
    enabled?: boolean;
    available?: boolean;
    image?: string;
    sessions?: number;
    error?: string | null;
  } | null;
  sandbox_backend: string;
  sandbox_mode: string;
  network: string;
  maintenance: boolean;
  runs_running: number;
  error: string;
}

export interface SecurityOverview {
  engines: SecurityEngine[];
  agents: {
    total: number;
    protected: number;
    coverage: number;
    average_score: number;
    high: number;
    medium: number;
    low: number;
  };
  approvals: { pending: number };
  sandbox: { active: boolean; networks: string[]; network_blocked: boolean };
  recent_events: AgentTaskAuditEntry[];
  notes: string[];
}

export interface SecurityAgentRisk {
  id: number;
  slug: string;
  name: string;
  role: string;
  tools: string[];
  write_scopes: string[];
  read_only: boolean;
  team_enabled: boolean;
  risk: SecurityRisk;
  score: number;
  reasons: string[];
  protected: boolean;
}

export interface SecurityApproval {
  task_id: number;
  task_title: string;
  task_status: string;
  user_id: number;
  can_respond: boolean;
  is_team: boolean;
  kind: "approval" | "ask";
  title: string;
  summary: string;
  action: string;
  justification: string;
  risk: string;
  scope: string;
  command: string;
  rollback: string;
  timeout_s: number | null;
  updated_at: string | null;
}

export function getSecurityOverview(): Promise<SecurityOverview> {
  return request<SecurityOverview>("/security/overview", { auth: true });
}

export function getSecurityEngines(): Promise<{ engines: SecurityEngine[] }> {
  return request<{ engines: SecurityEngine[] }>("/security/engines", { auth: true });
}

export function listSecurityAgents(): Promise<{ agents: SecurityAgentRisk[] }> {
  return request<{ agents: SecurityAgentRisk[] }>("/security/agents", { auth: true });
}

export function listSecurityApprovals(limit = 50): Promise<{ items: SecurityApproval[] }> {
  return request<{ items: SecurityApproval[] }>(
    `/security/approvals?limit=${encodeURIComponent(String(limit))}`,
    { auth: true },
  );
}

// ── 安全策略（P1）────────────────────────────────────────────────────────
export interface SecurityPolicySettings {
  tools: { allow: string[]; deny: string[] };
  mcp_servers: { allow: string[]; deny: string[] };
  execution: { shell: boolean; editor: boolean; subagent: boolean };
  read_only: boolean;
  write_scopes: string[];
  network: { mode: "server-default" | "whitelist" | "deny"; allow_hosts: string[] };
  approval: { required_for: string[]; timeout_s: number };
  limits: {
    timeout_s: number | null;
    max_turns: number | null;
    max_tokens_budget: number | null;
  };
  memory: { recall: boolean; capture: boolean };
}

export interface SecurityPolicySnapshot {
  baseline: SecurityPolicySettings;
  tenant: SecurityPolicySettings;
  tenant_version: number;
  enforce: boolean;
  agent?: SecurityPolicySettings;
  agent_version?: number;
  agent_target?: string;
  engine_agent?: SecurityPolicySettings;
  engine_agent_version?: number;
  engine_agent_target?: string;
}

export interface SecurityPolicyAuditItem {
  id: number;
  scope: string;
  target_id: string;
  actor_id: number | null;
  version: number;
  changes: string[];
  created_at: string | null;
}

export function getSecurityPolicy(): Promise<SecurityPolicySnapshot> {
  return request<SecurityPolicySnapshot>("/security/policy", { auth: true });
}

export function putSecurityPolicy(
  settings: SecurityPolicySettings,
): Promise<SecurityPolicySnapshot & { version: number }> {
  return request<SecurityPolicySnapshot & { version: number }>("/security/policy", {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ settings }),
  });
}

export function getAgentSecurityPolicy(slug: string): Promise<SecurityPolicySnapshot> {
  return request<SecurityPolicySnapshot>(
    `/security/agent-policy/${encodeURIComponent(slug)}`,
    { auth: true },
  );
}

export function putAgentSecurityPolicy(
  slug: string,
  settings: SecurityPolicySettings,
): Promise<SecurityPolicySnapshot & { version: number }> {
  return request<SecurityPolicySnapshot & { version: number }>(
    `/security/agent-policy/${encodeURIComponent(slug)}`,
    {
      method: "PUT",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
    },
  );
}

export function listSecurityPolicyAudit(params?: {
  limit?: number;
  offset?: number;
}): Promise<{
  items: SecurityPolicyAuditItem[];
  total: number;
  limit: number;
  offset: number;
}> {
  const qs = new URLSearchParams();
  qs.set("limit", String(params?.limit ?? 30));
  qs.set("offset", String(params?.offset ?? 0));
  return request(`/security/policy-audit?${qs}`, { auth: true });
}

export interface SecurityEngineAgent {
  agent_id: string;
  label: string;
}

export interface SecurityPolicyPreview {
  valid: boolean;
  loosened: boolean;
  changes: string[];
  effective: SecurityPolicySettings;
  scope: string;
  target_id: string;
}

export function listSecurityEngineAgents(): Promise<{ agents: SecurityEngineAgent[] }> {
  return request<{ agents: SecurityEngineAgent[] }>("/security/engine-agents", {
    auth: true,
  });
}

export function getEngineAgentSecurityPolicy(
  agentId: string,
): Promise<SecurityPolicySnapshot> {
  return request<SecurityPolicySnapshot>(
    `/security/engine-agent-policy/${encodeURIComponent(agentId)}`,
    { auth: true },
  );
}

export function putEngineAgentSecurityPolicy(
  agentId: string,
  settings: SecurityPolicySettings,
): Promise<SecurityPolicySnapshot & { version: number }> {
  return request<SecurityPolicySnapshot & { version: number }>(
    `/security/engine-agent-policy/${encodeURIComponent(agentId)}`,
    {
      method: "PUT",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
    },
  );
}

export function previewSecurityPolicy(payload: {
  scope: string;
  target_id?: string;
  settings: SecurityPolicySettings;
}): Promise<SecurityPolicyPreview> {
  return request<SecurityPolicyPreview>("/security/policy/preview", {
    method: "POST",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function syncSkillPacksToEngines(): Promise<{
  scheduled: boolean;
  tenant_id: number;
}> {
  return request<{ scheduled: boolean; tenant_id: number }>(
    "/skill-packs/delivery/sync",
    { method: "POST", auth: true },
  );
}

export interface MemoryPrivacySettings {
  recall: boolean;
  capture: boolean;
}

export function getMyMemoryPrivacy(): Promise<MemoryPrivacySettings> {
  return request<MemoryPrivacySettings>("/security/me", { auth: true });
}

export function updateMyMemoryPrivacy(
  payload: MemoryPrivacySettings,
): Promise<MemoryPrivacySettings> {
  return request<MemoryPrivacySettings>("/security/me", {
    method: "PUT",
    auth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function listPluginInstallations(limit = 20): Promise<{
  installations: PluginInstallation[];
}> {
  return request<{ installations: PluginInstallation[] }>(
    `/plugins/installations?limit=${encodeURIComponent(String(limit))}`,
    { auth: true },
  );
}

export interface SkillDeliveryEngine {
  engine: string;
  reachable: boolean;
  delivered: string[];
  missing: string[];
  extra: string[];
  error?: string;
}

export interface SkillDeliveryStatus {
  tenant_id: number;
  enabled: string[];
  engines: SkillDeliveryEngine[];
}

export function getSkillDeliveryStatus(): Promise<SkillDeliveryStatus> {
  return request<SkillDeliveryStatus>("/skill-packs/delivery/status", {
    auth: true,
  });
}

export function securityApprovalEventsUrl(): string {
  return apiUrl("/security/approvals/events");
}

// ── 专家市场（P2 管理面） ─────────────────────────────────────────────

export function listExpertMarket(params: {
  q?: string;
  category?: string;
  sort?: string;
  page?: number;
  page_size?: number;
} = {}): Promise<ExpertMarketList> {
  const search = new URLSearchParams();
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.category?.trim()) search.set("category", params.category.trim());
  search.set("sort", params.sort || "updated");
  search.set("page", String(params.page || 1));
  search.set("page_size", String(params.page_size || 50));
  const qs = search.toString();
  return request<ExpertMarketList>(`/expert-market${qs ? `?${qs}` : ""}`, { auth: true });
}

export function listExpertReviews(
  status = "pending",
  page = 1,
  pageSize = 20,
): Promise<ExpertReviewList> {
  const search = new URLSearchParams({
    status,
    page: String(page),
    page_size: String(pageSize),
  });
  return request<ExpertReviewList>(`/expert-market/reviews?${search.toString()}`, { auth: true });
}

export function approveExpertVersion(versionId: number, note = ""): Promise<unknown> {
  return request<unknown>(`/expert-market/versions/${versionId}/approve`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ note }),
  });
}

export function rejectExpertVersion(versionId: number, note = ""): Promise<unknown> {
  return request<unknown>(`/expert-market/versions/${versionId}/reject`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ note }),
  });
}

export function disableExpertItem(bundle: string): Promise<ExpertMarketItem> {
  return request<ExpertMarketItem>(`/expert-market/items/${encodeURIComponent(bundle)}/disable`, {
    method: "POST",
    auth: true,
  });
}

export function listExpertEntitlements(bundle: string): Promise<{ items: ExpertEntitlement[] }> {
  return request<{ items: ExpertEntitlement[] }>(
    `/expert-market/items/${encodeURIComponent(bundle)}/entitlements`,
    { auth: true },
  );
}

export function grantExpertEntitlement(
  bundle: string,
  body: { kind: string; user_id?: number; expires_at?: string; source?: string },
): Promise<{ id: number; bundle: string; kind: string; user_id: number | null }> {
  return request(`/expert-market/items/${encodeURIComponent(bundle)}/entitlements`, {
    method: "POST",
    auth: true,
    body: JSON.stringify(body),
  });
}

export function revokeExpertEntitlement(id: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/expert-market/entitlements/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

export function listExpertRecommendations(scenario = ""): Promise<{
  items: ExpertRecommendation[];
  scenario: string;
}> {
  const search = new URLSearchParams({ scenario, limit: "20" });
  return request<{ items: ExpertRecommendation[]; scenario: string }>(
    `/expert-market/recommendations?${search.toString()}`,
    { auth: true },
  );
}

export function upsertExpertRecommendation(body: {
  bundle: string;
  scenario?: string;
  priority?: number;
  note?: string;
}): Promise<{ id: number; bundle: string; scenario: string; priority: number; note: string }> {
  return request("/expert-market/recommendations", {
    method: "POST",
    auth: true,
    body: JSON.stringify(body),
  });
}

export function deleteExpertRecommendation(id: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/expert-market/recommendations/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

// ── 技能市场（独立 /skill-market：ZIP 技能包，根目录 SKILL.md） ──────────────
//
// 与上面的 `/skill-packs` 业务技能包是两套接口：这里是独立表、独立存储前缀，
// 面向桌面端分发。写接口（publish）后端只放行组织管理员；
// 平台公共技能（visibility=public）只有平台超管可发布。

export function listSkillMarket(params: {
  q?: string;
  category?: string;
  sort?: string;
  page?: number;
  page_size?: number;
} = {}): Promise<SkillMarketList> {
  const search = new URLSearchParams();
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.category?.trim()) search.set("category", params.category.trim());
  search.set("sort", params.sort || "updated");
  search.set("page", String(params.page || 1));
  // 后端上限 50，超出会被 422 拒掉
  search.set("page_size", String(params.page_size || 20));
  return request<SkillMarketList>(`/skill-market?${search.toString()}`, { auth: true });
}

export function getSkillMarketItem(slug: string): Promise<SkillMarketDetail> {
  return request<SkillMarketDetail>(`/skill-market/items/${encodeURIComponent(slug)}`, {
    auth: true,
  });
}

/**
 * 发布技能包（multipart）。
 *
 * 表单字段名与后端 `UploadFile` 参数一致：`package`（而非 file）。
 * 不手动设置 Content-Type —— 交给浏览器带上 boundary。
 */
export function publishSkillMarketPackage(
  payload: SkillMarketPublishPayload,
): Promise<SkillMarketPublishResult> {
  const form = new FormData();
  form.append("package", payload.file);
  form.append("changelog", payload.changelog ?? "");
  form.append("visibility", payload.visibility ?? "tenant");
  form.append("category", payload.category ?? "");
  form.append("slug", payload.slug ?? "");
  form.append("version", payload.version ?? "");
  return request<SkillMarketPublishResult>("/skill-market/publish", {
    method: "POST",
    auth: true,
    body: form,
  });
}

/** 下载技能包 ZIP（不传 version 时取最新版本）。 */
export async function downloadSkillMarketBundle(slug: string, version = ""): Promise<void> {
  const target = version.trim();
  const qs = target ? `?version=${encodeURIComponent(target)}` : "";
  const blob = await request<Blob>(
    `/skill-market/bundles/${encodeURIComponent(slug)}/download${qs}`,
    { auth: true, raw: true },
  );
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = target ? `${slug}-${target}.zip` : `${slug}.zip`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** 上报安装/卸载（桌面端调用；Web 管理面不使用）。 */
export function reportSkillMarketInstall(
  slug: string,
  payload: SkillMarketInstallReportPayload = {},
): Promise<SkillMarketInstallResult> {
  return request<SkillMarketInstallResult>(
    `/skill-market/items/${encodeURIComponent(slug)}/install-report`,
    {
      method: "POST",
      auth: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

/** 技能市场运行配置（目录容量上限、停用清单、审批规则）。 */
export function getSkillMarketConfig(): Promise<SkillMarketConfig> {
  return request<SkillMarketConfig>("/skill-market/config", { auth: true });
}
