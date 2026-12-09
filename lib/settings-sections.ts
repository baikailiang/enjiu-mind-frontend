/**
 * 系统设置的分区 —— **侧边栏菜单与设置页路由共用的唯一出处**。
 *
 * 为什么单独抽一个模块：分区名要同时出现在两处 ——
 * 左侧导航（进入设置模式后）和路由路径（`/settings/<key>`）。
 * 两边各写一份必然漂移（改一个忘一个），所以一处定义：
 * - `components/layout/sidebar.tsx` 拿它渲染设置菜单；
 * - `app/(dashboard)/settings/[section]/page.tsx` 拿它校验路由段。
 *
 * 术语口径（SaaS 标准）：
 * - 「组织」= 以前界面上的「租户」（一所学校 / 一家企业）；
 * - 「组织架构」= 以前的「组织管理」（组织内的院系 / 部门树）；
 * - 「平台运营」= 只属于平台超级管理员的动作（建组织、看全平台组织）。
 */
import {
  Brain,
  Building2,
  Gauge,
  Globe2,
  History,
  Network,
  Palette,
  Puzzle,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface SettingsSection {
  /** 同时是路由段：`/settings/<key>` */
  key: string;
  label: string;
  icon: LucideIcon;
  /**
   * - `everyone`：所有登录用户可见（外观）；
   * - `orgAdmin`：组织管理员（owner/admin）**或**平台超管可见 ——
   *   本组织内的管理动作（成员 / 组织架构 / 角色 / 审计）；
   * - `platform`：仅平台超管可见（平台运营）。
   */
  visibility: "everyone" | "orgAdmin" | "platform";
  /** 个人功能仍保留路由（弹框/旧链接会进入），但不再出现在设置侧栏。 */
  hiddenInNav?: boolean;
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { key: "appearance", label: "外观", icon: Palette, visibility: "everyone", hiddenInNav: true },
  { key: "browser", label: "浏览器插件", icon: Puzzle, visibility: "everyone", hiddenInNav: true },
  { key: "memory", label: "记忆中心", icon: Brain, visibility: "everyone", hiddenInNav: true },
  { key: "users", label: "成员", icon: Users, visibility: "orgAdmin" },
  { key: "orgs", label: "组织架构", icon: Building2, visibility: "orgAdmin" },
  { key: "roles", label: "角色", icon: ShieldCheck, visibility: "orgAdmin" },
  { key: "audit", label: "审计", icon: History, visibility: "orgAdmin" },
  { key: "task-governance", label: "任务治理", icon: Gauge, visibility: "orgAdmin" },
  { key: "ontology", label: "知识图谱本体", icon: Network, visibility: "orgAdmin" },
  { key: "platform", label: "平台运营", icon: Globe2, visibility: "platform" },
];

/** `/settings` 本身不放内容，统一落到第一个管理分区 */
export const SETTINGS_DEFAULT_KEY = "users";

export const SETTINGS_SECTION_KEYS: string[] = SETTINGS_SECTIONS.map((s) => s.key);

export function settingsHref(key: string): string {
  return `/settings/${key}`;
}

export function findSettingsSection(key: string | undefined): SettingsSection | undefined {
  return SETTINGS_SECTIONS.find((s) => s.key === key);
}

export interface OrgRoleContext {
  is_superuser: boolean;
  tenant_role: string | null;
}

/**
 * 组织管理员判定 —— 设置分区、客户端侧栏的管理入口、学校管理端守卫共用。
 * 与后端 `require_org_admin` 同一条判定：
 * 组织管理员 = 平台超管 或 本组织成员表里角色为 owner/admin。
 */
export function isOrgAdmin(ctx: OrgRoleContext | null | undefined): boolean {
  if (!ctx) return false;
  return Boolean(ctx.is_superuser) || ctx.tenant_role === "owner" || ctx.tenant_role === "admin";
}

/**
 * 某分区对当前用户是否可见。与后端 `require_org_admin` 同一条判定：
 * 组织管理员 = 平台超管 或 本组织成员表里角色为 owner/admin。
 */
export function sectionVisibleFor(
  section: SettingsSection,
  ctx: OrgRoleContext | null | undefined,
): boolean {
  if (!ctx) return false;
  if (section.visibility === "everyone") return true;
  if (section.visibility === "platform") return Boolean(ctx.is_superuser);
  return isOrgAdmin(ctx);
}
