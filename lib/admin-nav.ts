/**
 * 学校管理端的导航配置 —— 侧栏、顶栏面包屑、页面标题共用的唯一出处。
 *
 * 顺序与原型 `教育OS.html` 的学校管理端 `MENU` 保持一致：
 * 组织机构 → 成员管理 → 模型 → 连接器 → 专家管理 → 技能管理 → 资料库 → 用量与审计。
 *
 * `selfTitled` 表示被复用的页面自己已经渲染了页头（标题 + 说明），
 * 管理端外壳不再重复渲染一遍；组织机构 / 成员管理 / 审计这类纯面板页，
 * 由外壳补上原型里的 28px 页面标题。
 */
import {
  Building2,
  Cpu,
  Library,
  Monitor,
  Plug,
  Sparkles,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export interface AdminNavItem {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
  /** 页面自身已有页头时置 true，避免管理端外壳重复标题 */
  selfTitled?: boolean;
}

export const ADMIN_NAV: AdminNavItem[] = [
  {
    key: "orgs",
    label: "组织机构",
    href: "/admin/orgs",
    icon: Building2,
    description: "维护学校组织架构、部门归属与上级继承关系",
  },
  {
    key: "members",
    label: "成员管理",
    href: "/admin/members",
    icon: Users,
    description: "管理学校成员、角色与后台权限",
  },
  {
    key: "models",
    label: "模型",
    href: "/admin/models",
    icon: Cpu,
    description: "管理学校可用模型、默认模型与授权",
    selfTitled: true,
  },
  {
    key: "connectors",
    label: "连接器",
    href: "/admin/connectors",
    icon: Plug,
    description: "登记与授权学校外部系统连接",
  },
  {
    key: "experts",
    label: "专家管理",
    href: "/admin/experts",
    icon: Sparkles,
    description: "审核、授权与推荐学校可用专家",
    selfTitled: true,
  },
  {
    key: "skills",
    label: "技能管理",
    href: "/admin/skills",
    icon: Wrench,
    description: "发布与维护学校可用技能包",
    selfTitled: true,
  },
  {
    key: "library",
    label: "资料库",
    href: "/admin/library",
    icon: Library,
    description: "管理学校知识库与资料开放范围",
    selfTitled: true,
  },
  {
    key: "audit",
    label: "用量与审计",
    href: "/admin/audit",
    icon: Monitor,
    description: "查看成员模型用量与管理操作审计",
  },
];

export const ADMIN_DEFAULT_HREF = "/admin/orgs";

/** 按路径找当前管理端菜单项；优先最长匹配，供面包屑和页头使用 */
export function findAdminNavItem(pathname: string): AdminNavItem | undefined {
  return [...ADMIN_NAV]
    .sort((a, b) => b.href.length - a.href.length)
    .find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}
