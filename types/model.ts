/** 模型用途。取值需与后端 `app/models/ai_model.py` 的 MODEL_TYPE_* 一致 */
export type ModelType = "embedding" | "llm" | "vlm";

/** 部署方式。只有向量模型允许 local，大语言模型与视觉模型必须 cloud */
export type DeployType = "local" | "cloud";

/** 一条模型配置。注意没有 api_key——后端只回脱敏值 */
export interface AiModel {
  id: number;
  name: string;
  model_type: ModelType;
  deploy_type: DeployType;
  /** 云厂商标识，本地部署为空串 */
  vendor: string;
  /** 调用接口时传的模型名 */
  model_name: string;
  api_base: string;
  /** 脱敏后的密钥，形如 ********abcd；没配过则为空串 */
  api_key_masked: string;
  has_api_key: boolean;
  /** 向量维度，仅向量模型有值 */
  dimension: number | null;
  is_default: boolean;
  enabled: boolean;
  remark: string;
  /**
   * 归属：0 = 平台级（全平台共享）、其余 = 所属组织 ID。
   *
   * 平台级只有超管能维护，组织管理员看得到但改不了。
   */
  tenant_id: number;
  /**
   * 归属的语义化标签。
   *
   * - `"platform"` —— 平台级，全平台所有组织都能用
   * - `"tenant"` —— 本组织私有
   *
   * 由后端算好，前端不要用 `tenant_id === 0` 自己再判一遍。
   */
  scope: "platform" | "tenant";
  owner_id: number | null;
  /** 组织内的可见性三档，取值与知识库一致 */
  visibility: ModelVisibility | null;
  scope_id: number | null;
  /**
   * 当前登录者能不能改 / 删这一条 —— **归属与权限码都算过**的结果。
   *
   * 前端据此渲染按钮即可，不必自己把「平台级只有超管能改」这条规则再实现一遍。
   */
  can_manage: boolean;
  /**
   * 思考深度能力（只有 llm 类有）。
   *
   * - `adjustable: false` —— 任何档位都不会生效，界面应禁用整个选择器
   * - `levels` —— 真正互不相同的档位；只有两个说明「该模型只支持开关」
   * - `note` —— 给人看的说明，没有特殊情况时是空串
   */
  thinking?: {
    adjustable: boolean;
    levels: string[];
    note: string;
  };
  created_at: string;
  updated_at: string;
}

/** 组织内的可见性三档。取值需与后端 `app/schemas/ai_model.py` 的 Visibility 一致 */
export type ModelVisibility = "PUBLIC_TENANT" | "SCOPE" | "PRIVATE";

export const MODEL_VISIBILITY_OPTIONS: ReadonlyArray<{
  value: ModelVisibility;
  label: string;
  hint: string;
}> = [
  {
    value: "PUBLIC_TENANT",
    label: "本组织公开",
    hint: "本组织的成员都能看到并使用",
  },
  { value: "SCOPE", label: "指定范围", hint: "只在指定的组织范围内可用" },
  { value: "PRIVATE", label: "仅自己", hint: "只有你自己（和超管）能看到" },
];

export interface AiModelListResponse {
  items: AiModel[];
  total: number;
}

export interface AiModelCreate {
  name: string;
  model_type: ModelType;
  deploy_type: DeployType;
  vendor?: string;
  model_name: string;
  api_base: string;
  api_key?: string;
  enabled?: boolean;
  is_default?: boolean;
  remark?: string;
  visibility?: ModelVisibility;
  scope_id?: number;
  /**
   * 仅平台超管有效：`true` = 建成平台级（全平台所有组织共享），
   * `false`（默认）= 本组织私有。普通组织管理员传了会被后端拒绝。
   */
  share_platform?: boolean;
}

/** 更新：只传要改的字段。api_key 不传表示保留原密钥 */
export interface AiModelUpdate {
  name?: string;
  model_name?: string;
  api_base?: string;
  api_key?: string;
  enabled?: boolean;
  is_default?: boolean;
  remark?: string;
  visibility?: ModelVisibility;
  scope_id?: number;
}

/** 厂商目录里的一个推荐模型 */
export interface ModelChoice {
  value: string;
  label: string;
  /** 向量模型才有：该模型的输出维度 */
  dimension?: number;
}

/**
 * 接口地址模板里要用户自己填的那一段。
 *
 * 地址里以 `{name}` 出现（如百炼向量地址里的 `{WorkspaceId}`），前端给一个输入框，
 * 填完替换掉占位符再提交。为空数组时地址是完整的，照旧只读展示。
 */
export interface ApiBaseVar {
  name: string;
  label: string;
  /** 填写说明，当 placeholder 用 */
  hint: string;
  /** 去哪儿查这个值；为空则不显示链接 */
  doc_url: string;
}

/** 厂商目录里的一家云厂商 */
export interface VendorOption {
  value: string;
  label: string;
  /** 选完厂商后自动填进「接口地址」的值，可能含 `{占位符}` */
  api_base: string;
  /** 地址模板里的占位符，需要用户逐个填写 */
  api_base_vars: ApiBaseVar[];
  models: ModelChoice[];
  /** 没有通用模型名时的填写提示（如豆包要填推理接入点 ID） */
  model_hint: string;
}

/** 某一类用途的完整可选项，由后端 /models/vendors 下发 */
export interface ModelTypeCatalog {
  value: ModelType;
  label: string;
  description: string;
  /** 是否允许本地部署 */
  allow_local: boolean;
  vendors: VendorOption[];
  local_models: ModelChoice[];
  local_api_base_placeholder: string;
}

export interface ModelCatalog {
  model_types: ModelTypeCatalog[];
}
