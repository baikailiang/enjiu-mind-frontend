/** 工作流发布应用（不是工作流本身）。 */
export type WorkflowAppInputType = "string" | "number" | "object" | "document" | "image";

export interface WorkflowAppInputField {
  name: string;
  type: WorkflowAppInputType;
  required?: boolean;
  default?: unknown;
  description?: string | null;
}

export interface WorkflowAppFloatPosition {
  side: "left" | "right";
  offsetX: number;
  vside: "top" | "bottom";
  offsetY: number;
}

export interface WorkflowApp {
  id: number;
  name: string;
  /** 来源工作流名（列表卡片上显示「这个应用跑的是哪条流程」） */
  workflow_name?: string | null;
  description: string;
  icon: string;
  slug: string;
  version: number;
  is_enabled: boolean;
  access_mode: string;
  inputs: WorkflowAppInputField[];
  /** 可做真流式输出的最终节点 */
  stream_nodes?: { id: string; title: string }[];
  created_at: string;
  workflow_id?: number;
  version_id?: number;
  created_by?: number;
  updated_at?: string;
  /** 公开访问令牌的前缀；明文只在生成时返回一次 */
  access_token_prefix?: string | null;
  /** 明文令牌：仅管理员可见，用于再次查看分享链接 / 嵌入代码 */
  access_token?: string | null;
  /** 公开运行使用的执行身份；知识库/文件权限按这个用户判断 */
  run_as_user_id?: number | null;
  /** 每日运行上限；0 = 不限制 */
  daily_run_limit?: number;
  /** 分享页/嵌入页展示设置 */
  prologue?: string;
  theme_color?: string;
  logo_url?: string;
  background_url?: string;
  user_avatar_url?: string;
  assistant_avatar_url?: string;
  disclaimer_text?: string;
  show_source?: boolean;
  show_history?: boolean;
  show_reasoning?: boolean;
  /** 头部标题字体颜色，空 = 跟随主题 */
  header_text_color?: string;
  /** 分享页固定文案语言 */
  locale?: "zh-CN" | "en-US";
  show_user_avatar?: boolean;
  show_assistant_avatar?: boolean;
  float_icon_url?: string;
  float_position?: WorkflowAppFloatPosition;
  float_draggable?: boolean;
  show_execution_detail?: boolean;
  guide_image_url?: string;
  show_guide_image?: boolean;
  allow_share_conversation?: boolean;
  requires_access_code?: boolean;
  client_daily_limit?: number;
  /** 管理员可见 */
  access_code?: string | null;
  whitelist_enabled?: boolean;
  whitelist?: string[];
}

export interface WorkflowAppToken {
  token: string;
  token_prefix: string;
  access_mode: string;
}

export interface WorkflowAppRunSummary {
  id: number;
  workflow_id: number;
  workflow_version_id?: number | null;
  status: string;
  trigger: string;
  source: string;
  elapsed_time: number;
  total_tokens: number;
  error_message?: string | null;
  error_node_id?: string | null;
  error_code?: string | null;
  created_by: number;
  created_at: string;
}

export interface WorkflowAppKnowledgeSource {
  node_id?: string;
  title?: string;
  kb_id?: number | null;
  filename?: string;
  score?: number | null;
  content: string;
}

export interface WorkflowAppExecutionStep {
  title: string;
  node_type: string;
  status: string;
  elapsed_ms: number;
}

export interface WorkflowAppRunResult {
  run_id: number;
  status: string;
  outputs: Record<string, unknown>;
  elapsed_time: number;
  total_tokens: number;
  error_code?: string | null;
  error_message?: string | null;
  error_node_id?: string | null;
  created_at: string;
  /** 公开会话的稳定记录 ID（重新生成时回传） */
  record_id?: string | null;
  /** 知识来源与思考过程 */
  knowledge_sources?: WorkflowAppKnowledgeSource[];
  reasoning_content?: string;
  /** 执行详情（应用开启后返回） */
  execution_steps?: WorkflowAppExecutionStep[];
}

export interface WorkflowAppInputAsset {
  asset_id: number;
  kind: "document" | "image";
  name: string;
  content_type: string;
  size: number;
  ref: string;
  expires_at: string;
}

/** 我在某个应用里的长期记忆（只包含注入提示词时用到的字段）。 */
export interface WorkflowAppMemory {
  id: string;
  content: string;
  type: string;
  type_label: string;
  scope: string;
  task_id: string;
  entity: string;
  confidence: number | null;
  /** 置信度偏低：下一轮对话里会以「待确认」使用 */
  uncertain: boolean;
  /** 生命周期状态；管理页只返回生效中的记忆 */
  status: string;
  /** 同槽位知识类记忆并存且尚未确认采用哪条 */
  conflict: boolean;
  revision: number;
  source: string;
  created_at: string | null;
}

export interface WorkflowAppDingTalkChannel {
  configured: boolean;
  is_enabled: boolean;
  client_id: string | null;
  /** 只返回脱敏值，明文永不回显 */
  client_secret_masked: string | null;
  input_field: string | null;
  image_field: string | null;
  document_field: string | null;
  reply_format: "text" | "markdown" | "card";
  /** not_configured / pending / connecting / connected / error / disabled / offline */
  status: string;
  last_error: string | null;
  last_connected_at: string | null;
  last_message_at: string | null;
  worker_heartbeat_at: string | null;
}

export interface WorkflowAppDingTalkUpdate {
  client_id: string;
  /** 留空表示沿用已保存的密钥 */
  client_secret?: string;
  input_field?: string;
  image_field?: string;
  document_field?: string;
  reply_format: "text" | "markdown" | "card";
  is_enabled: boolean;
}

export interface WorkflowAppDingTalkTestResult {
  ok: boolean;
  message: string;
}

export interface WorkflowAppFeishuChannel {
  configured: boolean;
  is_enabled: boolean;
  feishu_app_id: string | null;
  /** 只返回脱敏值，明文永不回显 */
  feishu_app_secret_masked: string | null;
  input_field: string | null;
  image_field: string | null;
  document_field: string | null;
  reply_format: "text" | "markdown" | "card";
  /** not_configured / pending / connecting / connected / error / disabled / offline */
  status: string;
  last_error: string | null;
  last_connected_at: string | null;
  last_message_at: string | null;
  worker_heartbeat_at: string | null;
}

export interface WorkflowAppFeishuUpdate {
  feishu_app_id: string;
  /** 留空表示沿用已保存的密钥 */
  feishu_app_secret?: string;
  input_field?: string;
  image_field?: string;
  document_field?: string;
  reply_format: "text" | "markdown" | "card";
  is_enabled: boolean;
}

export interface WorkflowAppFeishuTestResult {
  ok: boolean;
  message: string;
}

export type WorkflowAppCredentialPlatform = "dingtalk" | "feishu" | "wecom_bot";

export interface WorkflowAppCredentialSession {
  session_id: string;
  qr_url: string;
  expire_at: number;
}

export interface WorkflowAppCredentialStatus {
  status: string;
  qr_url?: string | null;
  client_id?: string | null;
  client_secret?: string | null;
  error?: string | null;
  /** 平台建议的轮询间隔（秒）；前端据此调整节奏 */
  interval?: number | null;
}

export interface WorkflowAppChannel {
  key: string;
  name: string;
  enabled: boolean;
  status: string;
  detail: string;
}

export interface WorkflowAppAsset {
  purpose: string;
  url: string;
  content_type: string;
  size: number;
}

export interface WorkflowAppShare {
  share_url: string;
  share_token: string;
  expires_at?: string | null;
}

/** 只读分享页读取到的会话内容（分享链接本身就是凭据）。 */
export interface SharedConversation {
  app: {
    name: string;
    description: string;
    icon: string;
    logo_url: string;
    theme_color: string;
    header_text_color: string;
    background_url: string;
    user_avatar_url: string;
    assistant_avatar_url: string;
    disclaimer_text: string;
    locale: string;
  };
  messages: {
    role: "user" | "assistant";
    content: string;
    record_id?: string;
    status?: string;
    created_at?: string;
    reasoning_content?: string;
    knowledge_sources?: WorkflowAppKnowledgeSource[];
    execution_steps?: WorkflowAppExecutionStep[];
  }[];
  expires_at?: string | null;
}
