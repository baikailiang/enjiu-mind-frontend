/**
 * 技能包（Skill Packs）类型。取值域与后端 `app/models/skill_pack.py`
 * / `app/schemas/skill_pack.py` 对齐。
 *
 * 技能包 = 一个符合 **Agent Skills 开放标准**的目录（`SKILL.md` + 可选
 * `scripts/ references/ assets/`）。本体存对象存储（MinIO），后端只做索引。
 */

export type SkillSourceType = "builtin" | "zip" | "git" | "market" | "authored";
export type SkillPackStatus = "pending" | "enabled" | "disabled";
export type SkillRiskLevel = "low" | "medium" | "high";
export type SkillFileKind = "skill_md" | "script" | "reference" | "asset" | "other";

export interface SkillPack {
  id: number;
  /** = SKILL.md 的 name = 包目录名（同租户唯一） */
  name: string;
  display_name: string;
  description: string;
  version: string;
  source_type: SkillSourceType;
  source_url: string | null;
  license: string | null;
  compatibility: string | null;
  metadata: Record<string, string>;
  allowed_tools: string;
  /** 脚本开关：默认关，管理员逐技能开 */
  scripts_enabled: boolean;
  status: SkillPackStatus;
  script_count: number;
  file_count: number;
  risk_level: SkillRiskLevel;
  /**
   * 是否需要授权才能使用（SkillHub 的付费 / 按次计费 / 服务化技能）。
   * 只做标注、不拦截安装与启用 —— 能不能跑取决于是否已在来源平台拿到授权。
   */
  requires_authorization: boolean;
  owner_id: number | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface SkillPackDetail extends SkillPack {
  /** SKILL.md 正文（Markdown） */
  body: string;
}

export interface SkillPackListResponse {
  items: SkillPack[];
  total: number;
}

export interface SkillPackFile {
  path: string;
  size: number;
  kind: SkillFileKind;
  risk_flags: string[];
}

export interface SkillPackFileListResponse {
  items: SkillPackFile[];
  total: number;
}

/** 自建 / 编辑技能包（保存时由后端生成标准 SKILL.md） */
export interface SkillPackAuthoredPayload {
  name: string;
  description: string;
  body: string;
  display_name?: string | null;
  license?: string | null;
  compatibility?: string | null;
  allowed_tools?: string | null;
}

export interface SkillPackGitImportPayload {
  url: string;
  ref?: string | null;
  skill_name?: string | null;
  display_name?: string | null;
}

export interface SkillPackMarketItem {
  name: string;
  installs: number;
  /** owner/repo */
  source: string;
  install_url: string;
}

export interface SkillPackMarketSearchResponse {
  items: SkillPackMarketItem[];
  total: number;
  query: string;
}

/** SkillHub（skillhub.cn）搜索结果：比 skills.sh 多描述、下载量、认证与付费标记 */
export interface SkillHubMarketItem {
  name: string;
  slug: string;
  /** 发布者 handle，与 slug 一起唯一确定技能 */
  namespace: string;
  description: string;
  version: string;
  downloads: number;
  category: string;
  /** 平台认证（多为企业官方技能） */
  verified: boolean;
  /** 付费 / 按次计费 → 装进来也要先在 SkillHub 授权 */
  requires_authorization: boolean;
  pricing_type: string;
  install_url: string;
}

export interface SkillHubMarketSearchResponse {
  items: SkillHubMarketItem[];
  total: number;
  page: number;
  page_size: number;
  query: string;
}

/** 市场来源：两个市场入参完全不同（owner/repo vs namespace/slug），前端按来源分流 */
export type SkillMarketSource = "skills.sh" | "skillhub";

/** 从「示例 / 过程说明 / 录音」反推出来的草稿（未落库） */
export interface SkillPackDraftResult {
  name: string;
  description: string;
  body: string;
  skill_md: string;
  source_text: string;
}

export const SKILL_SOURCE_LABELS: Record<SkillSourceType, string> = {
  builtin: "内置",
  zip: "上传 zip",
  git: "git 仓库",
  market: "技能市场",
  authored: "自建",
};

export const SKILL_STATUS_LABELS: Record<SkillPackStatus, string> = {
  pending: "待启用",
  enabled: "已启用",
  disabled: "已停用",
};

export const SKILL_FILE_KIND_LABELS: Record<SkillFileKind, string> = {
  skill_md: "SKILL.md",
  script: "脚本",
  reference: "参考文档",
  asset: "素材",
  other: "其它",
};

export const SKILL_RISK_LABELS: Record<SkillRiskLevel, string> = {
  low: "低",
  medium: "中",
  high: "高",
};

/** 风险标记的中文说明（扫描结果展示用） */
export const SKILL_RISK_FLAG_LABELS: Record<string, string> = {
  network: "会联网",
  shell_exec: "会执行命令",
  file_write: "会写文件",
  absolute_path: "绝对路径",
  env_access: "读环境变量",
};
