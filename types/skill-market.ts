/**
 * 技能市场类型（独立 `/skill-market` API）。
 *
 * 与 `types/skill-pack.ts` 的**业务技能包**是两套东西：技能市场面向桌面端分发，
 * 包本体为 ZIP、根目录必须含 `SKILL.md`，独立表 / 独立存储前缀 / 独立接口。
 * 字段与后端 `app/schemas/skill_market.py` 对齐。
 */

export type SkillMarketSort = "updated" | "installs" | "name";

export type SkillMarketVisibility = "tenant" | "public";

export interface SkillMarketItem {
  id: number;
  /** 技能标识（= SKILL.md frontmatter 的 name，小写字母/数字/连字符） */
  slug: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  latest_version: string;
  install_count: number;
  publisher_name: string;
  status: string;
  /** 列表接口未在契约中列出，后端实际会返回 */
  visibility?: string;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface SkillMarketVersion {
  id?: number | null;
  semver: string;
  status?: string;
  sha256: string;
  fingerprint: string;
  size: number;
  file_count: number;
  prompt_chars: number;
  changelog: string;
  published_at?: string | null;
  /** SKILL.md frontmatter 的 allowed-tools */
  allowed_tools: string[];
}

export interface SkillMarketDetail extends SkillMarketItem {
  versions: SkillMarketVersion[];
}

export interface SkillMarketList {
  items: SkillMarketItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface SkillMarketPublishPayload {
  /** ZIP 文件（根目录含 SKILL.md） */
  file: File;
  changelog?: string;
  visibility?: SkillMarketVisibility;
  category?: string;
  /** 稳定标识；留空时用 SKILL.md 的 slug/name */
  slug?: string;
  /** 发布版本；留空时用 SKILL.md 的 version */
  version?: string;
}

export interface SkillMarketPublishResult {
  item: SkillMarketItem;
  version: SkillMarketVersion;
  /** 本次是否新建了技能条目 */
  created: boolean;
  /** 同版本号且内容一致：未重复入库 */
  repeated: boolean;
}

export interface SkillMarketInstallReportPayload {
  version?: string;
  device_id?: string;
  uninstall?: boolean;
}

export interface SkillMarketInstallResult {
  slug: string;
  status: string;
  version: string;
}

export interface SkillMarketConfig {
  catalog: {
    max_description: number;
    max_total: number;
  };
  /** 被下架/停用的技能标识 */
  disabled: string[];
  approval_rules: Record<string, unknown>;
}

export const SKILL_VISIBILITY_LABELS: Record<string, string> = {
  tenant: "本组织",
  public: "平台公共",
};

export const SKILL_MARKET_STATUS_LABELS: Record<string, string> = {
  published: "已上架",
  disabled: "已下架",
};
