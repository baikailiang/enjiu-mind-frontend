/** 模型用途。取值需与后端 `app/models/ai_model.py` 的 MODEL_TYPE_* 一致 */
export type ModelType = "embedding" | "llm" | "vlm";

/** 部署方式。只有向量模型允许 local，大语言模型与视觉模型必须 cloud */
export type DeployType = "local" | "cloud";

/**
 * 向量模型吃什么内容：text 只吃文本，multimodal 还能直接把图片转成向量。
 * 空串表示未知——手填的模型名在厂商目录里查不到，界面上就不标。
 *
 * 两者建出来的集合互不通用，所以「默认」也按它分组：把一个文本向量设为默认
 * 不会把多模态那个顶掉（后端 `_clear_other_defaults`）。
 */
export type Modality = "" | "text" | "multimodal";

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
  /** 仅向量模型有值；空串表示未知 */
  modality: Modality;
  is_default: boolean;
  enabled: boolean;
  remark: string;
  created_at: string;
  updated_at: string;
}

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
  dimension?: number | null;
  /** 仅向量模型：来自目录里选中的那个模型；手填时给空串 */
  modality?: Modality;
  enabled?: boolean;
  is_default?: boolean;
  remark?: string;
}

/** 更新：只传要改的字段。api_key 不传表示保留原密钥 */
export interface AiModelUpdate {
  name?: string;
  model_name?: string;
  api_base?: string;
  api_key?: string;
  dimension?: number | null;
  modality?: Modality;
  enabled?: boolean;
  is_default?: boolean;
  remark?: string;
}

/** 厂商目录里的一个推荐模型 */
export interface ModelChoice {
  value: string;
  label: string;
  /** 向量模型才有：该模型的输出维度 */
  dimension?: number;
  /** 向量模型才有；其它用途的候选不下发这个字段 */
  modality?: Modality;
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
