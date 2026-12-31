/** 学校技能管理（/skills-admin）。 */
export interface SkillAdminRecord {
  id: number;
  name: string;
  category?: string;
  version: string;
  import_label: string;
  status: string;
  enabled: boolean;
  file_count: number;
  roles: string[];
}

export interface SkillVersionRecord {
  id: number;
  version: string;
  imported_at: string | null;
  file_count: number;
  is_active: boolean;
}

export interface SkillRoleGrantEntry {
  ref: string;
  name: string;
  granted: boolean;
  missing: boolean;
}
