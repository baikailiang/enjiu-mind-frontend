/** 插件市场（DSH bundle）——与后端 /api/v1/plugins 对齐。 */

export interface PluginVersionSource {
  type?: string;
  registry?: string;
  url?: string;
  commit?: string;
  path?: string;
}

export interface PluginVersion {
  version: string;
  publish_timestamp?: number | null;
  source?: PluginVersionSource;
  engines?: { dsh?: string };
}

export interface PluginCard {
  name: string;
  title: string;
  description: string;
  icon: string;
  author: string;
  homepage: string;
  repository?: { url?: string; directory?: string };
  category: string;
  category_title: string;
  latest_version: string;
  versions: PluginVersion[];
  risk: "high" | "medium" | "low";
  risk_reasons: string[];
  source_types: string[];
  pinned: boolean;
}

export interface PluginCatalogResponse {
  title: string;
  categories: { id: string; title: string }[];
  plugins: PluginCard[];
}

export interface PluginEngine {
  instance_id: number | null;
  tenant_id: number | null;
  name: string;
  base_url: string;
  enabled: boolean;
  scope: "tenant" | "shared" | "global";
  can_install: boolean;
  deny_reason: string;
}

export type PluginInstallStatus =
  | "pending"
  | "installing"
  | "active"
  | "removing"
  | "removed"
  | "failed";

export interface PluginInstallation {
  id: number;
  tenant_id: number;
  engine_instance_id: number | null;
  engine_base_url: string;
  plugin_name: string;
  version: string;
  kind: "install" | "uninstall";
  source_type: string;
  source_ref: string;
  install_scope: string;
  status: PluginInstallStatus;
  stage: string;
  message: string;
  rollback_version: string | null;
  requested_by: number;
  created_at: string | null;
  finished_at: string | null;
}

export const PLUGIN_DENY_LABELS: Record<string, string> = {
  shared_engine: "该引擎被多个租户共用，仅平台超管可安装",
  global_engine: "全局任务引擎仅平台超管可安装",
  other_tenant: "无权操作其他租户的引擎",
  not_admin: "仅组织管理员可安装",
  engine_disabled: "任务引擎已停用",
};
