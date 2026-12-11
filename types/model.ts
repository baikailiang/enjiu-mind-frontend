/** 模型用途。取值需与后端 `app/models/ai_model.py` 的 MODEL_TYPE_* 一致 */
export type ModelType = "embedding" | "llm" | "vlm" | "rerank";

/** 部署方式。只有向量模型允许 local，其余用途必须 cloud */
export type DeployType = "local" | "cloud";

/**
 * 模型来源（管理端列表的筛选维度）。
 *
 * - `enterprise` —— 企业模型（平台级，tenant_id=0），由企业端同步并按学校授权；
 * - `local` —— 本地模型（本组织自有），含本校登记的云端配置与本地部署。
 *
 * 管理端只区分「企业同步」与「本校自有」两类，不再把本校云端配置单列成
 * 「学校模型」。后端已算好，前端不要自己推。
 */
export type ModelSource = "enterprise" | "local";

/**
 * 本组织视角下的授权状态。
 *
 * - `own` —— 本组织自有，不涉及企业授权；
 * - `authorized` —— 企业模型已授权给本组织且在有效期内；
 * - `revoked` / `expired` / `none` —— 未生效的三种原因（撤回 / 到期 / 从未授权）。
 */
export type ModelAuthorizationStatus =
  | "own"
  | "authorized"
  | "revoked"
  | "none"
  | "expired";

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
  /**
   * 当前登录者能不能改 / 删这一条 —— **归属与权限码都算过**的结果。
   *
   * 前端据此渲染按钮即可，不必自己把「平台级只有超管能改」这条规则再实现一遍。
   */
  can_manage: boolean;
  /** 来源：企业模型 / 本地模型（本组织自有） */
  source: ModelSource;
  /** 本组织视角的授权状态（自有模型恒为 own） */
  authorization_status: ModelAuthorizationStatus;
  /** 企业模型授权的到期时间；自有模型为 null */
  authorization_expires_at: string | null;
  /** 企业模型授权备注；自有模型为空串 */
  authorization_remark: string;
  /**
   * 实际可用 = 记录启用 + 授权有效（平台模型）。列表与详情用**它**判断
   * 「当前能不能用」，不要只看 `enabled`。
   */
  effective_enabled: boolean;
  /** 能否做全局启停（平台模型仅超管；本组织模型需 model.update） */
  can_govern: boolean;
  /** 能否发起接入测试（平台模型仅超管；本组织模型需 model.test） */
  can_test: boolean;
  /** 最近一次接入测试是否成功；null = 还没测过（只对本地模型有意义） */
  last_test_success?: boolean | null;
  /** 学校侧启用（企业模型）：与平台全局启停、企业授权互相独立；本地模型为 null */
  school_enabled?: boolean | null;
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
  /** 向量维度：仅本地部署的向量模型有效（云厂商以目录为准） */
  dimension?: number;
  enabled?: boolean;
  is_default?: boolean;
  remark?: string;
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
  /** 向量维度：仅本地部署的向量模型有效 */
  dimension?: number;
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

/** 管理端列表筛选。全部可选，不传即不过滤 */
export interface ModelListFilters {
  modelType?: ModelType;
  source?: ModelSource;
  authorization?: ModelAuthorizationStatus;
  /** 按**实际可用**筛（启用 + 企业授权有效） */
  enabled?: boolean;
  q?: string;
}

/** 模型详情：列表字段 + 平台模型的授权学校数 */
export interface AiModelDetail extends AiModel {
  authorized_tenant_count: number | null;
}

/** 平台模型对某学校的授权状态（平台侧同步数据，学校端只读） */
export interface ModelTenantAccessItem {
  tenant_id: number;
  tenant_name: string;
  status: "authorized" | "revoked" | "expired" | "none";
  expires_at: string | null;
  remark: string;
  updated_at: string | null;
}

/** 一次接入测试记录（错误已脱敏） */
export interface ModelTestRecord {
  id: number;
  model_id: number;
  success: boolean;
  http_status: number | null;
  latency_ms: number;
  error: string;
  tested_by: number;
  created_at: string;
}

/**
 * 模型 × 角色 的一条使用授权。
 *
 * `ref` 是外部学校系统的稳定角色标识；`name` 展示优先用角色目录的当前名称，
 * 目录里找不到时用授权时保存的名称快照（`missing=true`）。
 */
export interface ModelRoleGrantEntry {
  ref: string;
  name: string;
  granted: boolean;
  missing: boolean;
}
