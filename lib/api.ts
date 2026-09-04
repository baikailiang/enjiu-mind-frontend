import type {
  ImportTask,
  ImportTaskListResponse,
  KnowledgeBase,
  KnowledgeBaseCreate,
  KnowledgeBaseDocStats,
  KnowledgeBaseListResponse,
  KnowledgeBaseStats,
  KnowledgeBaseUpdate,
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

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";
const API_PREFIX = process.env.NEXT_PUBLIC_API_PREFIX || "/api/v1";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface RequestOptions extends RequestInit {
  auth?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = false, headers, ...rest } = options;
  const finalHeaders: Record<string, string> = {
    Accept: "application/json",
    ...(headers as Record<string, string> | undefined),
  };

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

export interface ImportKnowledgeResponse {
  message: string;
  batch_id: string;
  tasks: ImportTask[];
}

export function importKnowledge(
  kbId: number,
  formData: FormData
): Promise<ImportKnowledgeResponse> {
  return request<ImportKnowledgeResponse>(`/knowledge/${kbId}/documents`, {
    method: "POST",
    auth: true,
    body: formData,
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

// ── 模型管理 ────────────────────────────────────────────────────────────────

/**
 * 厂商目录：三类用途各自可选的云厂商、接口地址与推荐模型。
 * 前端的厂商下拉与「选完厂商自动填地址」全部依赖它，不在前端另抄一份。
 */
export function getModelCatalog(): Promise<ModelCatalog> {
  return request<ModelCatalog>("/models/vendors", { auth: true });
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
