/** 学校专家（/experts）。 */
export interface ExpertSkillRef {
  id: number;
  name: string;
  enabled: boolean;
  missing: boolean;
}

export interface ExpertKbRef {
  id: number;
  name: string;
  visibility: string;
  visibility_label: string;
  missing: boolean;
}

export interface ExpertRecord {
  id: number;
  name: string;
  /** local=本校自建；preset=企业预置 */
  source: string;
  description: string;
  instructions: string;
  enabled: boolean;
  reference_count: number;
  skill: ExpertSkillRef | null;
  knowledge_base: ExpertKbRef | null;
  roles: string[];
}

/** 可引用的技能 / 知识库候选 */
export interface ExpertReferenceOption {
  id: number;
  name: string;
  enabled?: boolean;
  visibility_label?: string;
  version?: string;
  import_label?: string;
  status_label?: string;
  org_label?: string;
  doc_count?: number;
  referenced: boolean;
}
