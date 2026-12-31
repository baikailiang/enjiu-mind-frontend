import { schoolAuditRequest as request } from "@/lib/api";
export { ApiError } from "@/lib/api";

export type AuditCategory = "role_permission" | "resource_config" | "open_scope";

export const AUDIT_CATEGORY_LABEL: Record<AuditCategory, string> = {
  role_permission: "角色权限",
  resource_config: "资源配置",
  open_scope: "开放范围",
};

export interface AuditActor {
  id: number;
  name: string;
}

export interface AuditLog {
  id: number;
  category: AuditCategory;
  category_label: string;
  action: string;
  target_type: string;
  target_name: string;
  related_name: string;
  result: string;
  actor_id: number;
  actor_name: string;
  created_at: string;
}

export interface AuditList {
  items: AuditLog[];
  total: number;
  page: number;
  page_size: number;
  actors: AuditActor[];
}

export interface AuditQuery {
  category?: AuditCategory;
  actorId?: number;
  startDate?: string;
  endDate?: string;
  page?: number;
  pageSize?: number;
}

export function listSchoolAuditLogs(query: AuditQuery = {}) {
  const params = new URLSearchParams();
  if (query.category) params.set("category", query.category);
  if (query.actorId) params.set("actor_id", String(query.actorId));
  if (query.startDate) params.set("start_date", query.startDate);
  if (query.endDate) params.set("end_date", query.endDate);
  params.set("page", String(query.page ?? 1));
  params.set("page_size", String(query.pageSize ?? 20));
  return request<AuditList>(`/school-logs?${params.toString()}`);
}
