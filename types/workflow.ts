/**
 * 工作流模块类型定义（与后端 app/schemas/workflow.py、DSL 约定保持一致）。
 */

export type WorkflowNodeType =
  | "start"
  | "end"
  | "llm"
  | "code"
  | "http_request"
  | "if_else"
  | "variable_aggregator"
  | "template"
  | "knowledge_retrieval"
  | "iteration"
  | "variable_assigner"
  | "question_classifier"
  | "parameter_extractor"
  | "document_extractor"
  | "list_operator"
  | "tool_call"
  | "answer";

export type VarType = "string" | "number" | "object" | "document" | "image";

export interface VarDecl {
  name: string;
  type: VarType;
  required?: boolean;
  default?: string | number | object | null;
  description?: string;
}

/**
 * 运行输入的上传资产（文档 / 图片）。
 *
 * 运行请求里传这个对象本身，或只传 `ref`（`asset://123`）即可；后端按
 * 租户 + 工作流复核后从对象存储读取。资产默认保留 24 小时。
 */
export interface WorkflowInputAsset {
  asset_id: number;
  kind: "document" | "image";
  name: string;
  content_type: string;
  size: number;
  ref: string;
  content_url: string;
  expires_at: string;
}

/** 工作流 AI 编排会话（创建时同时生成一份草稿工作流）。 */
export interface CopilotSession {
  id: number;
  workflow_id: number;
  status: "pending" | "running" | "preview" | "active" | "committed" | "failed" | "cancelled";
  mode?: "create" | "edit";
  scope_node_id?: string | null;
  prompt: string;
  node_count: number;
  edge_count: number;
  turn_no?: number;
  last_seq?: number;
  model_name?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  created_at: string;
  finished_at?: string | null;
  /** P1/P2 预览中的完整图 */
  working_graph?: GraphDSL | null;
  messages?: CopilotMessage[];
  /** P2 已应用/已撤销的轮次，用于分轮撤销 */
  turns?: CopilotTurn[];
  /** 本轮暂停等待用户补充的问题与选项 */
  clarification?: { question: string; options: string[] } | null;
}

export interface CopilotMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  turn_no: number;
  created_at: string;
}

export interface CopilotTurn {
  id: number;
  turn_no: number;
  prompt: string;
  after_revision?: number | null;
  status: "applied" | "reverted" | "rejected" | "failed" | string;
  created_at: string;
}

export type CopilotStatus =
  | "idle"
  | "preparing"
  | "planning"
  | "applying"
  | "preview"
  | "done"
  | "error"
  | "cancelled";

export interface CopilotGraphNode {
  id: string;
  type: WorkflowNodeType;
  title: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

export interface CopilotGraphEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
}

/**
 * 开始节点的触发方式。
 *
 * 目前**只有 `user_input` 一种可用** —— 另外两种（定时触发器 / Webhook 触发器）
 * 需要后端有调度器与对外入口，现在都没有实现，所以在选择面板里只作展示、不可选。
 */
export type StartTrigger = "user_input";

export interface StartData {
  variables: VarDecl[];
  continue_on_error?: boolean;
  /**
   * 触发方式。三种取值语义不同，别混：
   *   - 缺省（undefined）：字段还不存在的老工作流，按「用户输入」处理；
   *   - `null`：明确是「还没选」，新建工作流时的初始态 —— 要弹选择面板；
   *   - `"user_input"`：已经选好了。
   */
  trigger?: StartTrigger | null;
}

export interface EndOutputItem {
  name: string;
  value: string;
}

export interface EndData {
  outputs: EndOutputItem[];
}

export interface NamedValueItem {
  name: string;
  value: string;
}

export interface LlmData {
  provider: string;
  model: string;
  /** 从模型中心选模型时写入的用途（llm/vlm）；后端按它去模型中心解析凭据 */
  model_type?: string;
  api_key?: string;
  api_base?: string;
  system_prompt?: string;
  prompt: string;
  temperature?: number;
  max_tokens?: number;
  timeout?: number;
  stream?: boolean;
  /** 分支的最终结果节点。条件分支里每个分支标记一个；公开 API 会在运行时
   *  自动选择实际执行到的那个，调用方无需传 stream_node_id。 */
  is_result?: boolean;
  /** 图片输入：每项是图片地址，支持 `{{#节点.变量#}}` 引用。
   *  后端统一取字节后以 base64 内联发送（最多 4 张，单张 ≤10MB），
   *  并把 /api/v1 的百炼端点自动改写成 compatible-mode（原生端点不吃 content 数组）。 */
  images?: string[];
  /** 图片细节档位：auto（默认，不显式传）/ low / high */
  image_detail?: "auto" | "low" | "high";
  continue_on_error?: boolean;
}

export interface CodeData {
  language: "python3" | "javascript";
  code: string;
  variables: NamedValueItem[];
  outputs?: VarDecl[];
  timeout?: number;
  continue_on_error?: boolean;
}

export interface KeyValueItem {
  key: string;
  value: string;
}

export type HttpBodyType = "none" | "json" | "form" | "raw";

export interface HttpData {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  url: string;
  headers: KeyValueItem[];
  params: KeyValueItem[];
  body_type: HttpBodyType;
  body?: string | Record<string, string> | null;
  timeout?: number;
  follow_redirects?: boolean;
  continue_on_error?: boolean;
}

export interface ConditionItem {
  left: string;
  operator: string;
  right?: string;
}

export interface CaseItem {
  id: string;
  title?: string;
  logical: "and" | "or";
  conditions: ConditionItem[];
}

export interface IfElseData {
  cases: CaseItem[];
}

export interface AggregatorData {
  variables: string[];
}

export interface TemplateData {
  template: string;
  variables: NamedValueItem[];
}

// ---------- Milestone 2 节点（与后端 executors 的 data 契约对齐）----------

export interface KnowledgeRetrievalData {
  /** 知识库 ID（知识中心创建）；未选择时为 null */
  kb_id: number | null;
  query: string;
  /** 返回条数，后端夹在 1-20 */
  top_k?: number;
  /** 相似度阈值，低于该分数的命中被过滤 */
  score_threshold?: number;
  /** 单条命中文本最大长度 */
  max_chars?: number;
  continue_on_error?: boolean;
}

export interface IterationData {
  /** 数组输入（变量引用） */
  items: string;
  /** 内嵌子图（含自己的 start / end） */
  subgraph: { nodes: WfNode[]; edges: WfEdge[]; features?: Record<string, unknown> };
  /** 并发上限，后端夹在 1-10 */
  concurrency?: number;
  /** 单项子图超时（秒），后端夹在 1-600 */
  timeout?: number;
  /** terminate=任一项失败即失败；skip=失败项记错误继续 */
  error_policy?: "terminate" | "skip";
  continue_on_error?: boolean;
}

export interface VariableAssignerData {
  /** 目标全局变量名（须先在 features.global_variables 声明） */
  target: string;
  action: "overwrite" | "append" | "clear";
  /** overwrite / append 使用的值（变量引用或字面量） */
  value?: string;
  continue_on_error?: boolean;
}

export interface ClassifierClass {
  id: string;
  name: string;
  description?: string;
}

export interface QuestionClassifierData {
  query: string;
  classes: ClassifierClass[];
  provider?: string;
  model?: string;
  api_key?: string;
  api_base?: string;
  temperature?: number;
  max_tokens?: number;
  timeout?: number;
  continue_on_error?: boolean;
}

export type ExtractorFieldType = "string" | "number" | "boolean" | "array";

export interface ExtractorField {
  name: string;
  type: ExtractorFieldType;
  description?: string;
  required?: boolean;
}

export interface ParameterExtractorData {
  input: string;
  fields: ExtractorField[];
  provider?: string;
  model?: string;
  api_key?: string;
  api_base?: string;
  max_tokens?: number;
  timeout?: number;
  continue_on_error?: boolean;
}

export interface DocumentExtractorData {
  url: string;
  download_timeout?: number;
  parse_timeout?: number;
  /** 旧版字段：仅作为下载超时兼容读取 */
  timeout?: number;
  max_chars?: number;
  continue_on_error?: boolean;
}

export interface ListFilter {
  field?: string;
  operator: string;
  value?: unknown;
}

export interface ListSort {
  field: string;
  order?: "asc" | "desc";
}

export interface ListOperatorData {
  input: string;
  filter?: ListFilter;
  sort?: ListSort;
  limit?: number;
  offset?: number;
  /** 提取字段成新列表 */
  map_field?: string;
  /** 字段缺失或值为 null 时的处理：保留空值（默认）/ 跳过该条 / 报错中断 */
  map_missing?: "keep" | "skip" | "error";
  continue_on_error?: boolean;
}

export type ToolAuthType = "none" | "bearer" | "api_key_header" | "api_key_query";

export interface ToolAuth {
  type: ToolAuthType;
  /** 令牌，支持变量引用 */
  token?: string;
  header_name?: string;
  query_name?: string;
}

export interface ToolCallData {
  /**
   * 能力来源：mcp = 调用项目里接入的 MCP 工具；skill = 用技能包的 SKILL.md
   * 作为系统指令交给模型执行。空 / 缺省表示旧版 REST 工具节点（仅兼容存量）。
   */
  source?: "mcp" | "skill" | "";
  /** MCP：服务器与工具（tool_name 仅用于画布摘要展示） */
  server_id?: number;
  server_name?: string;
  tool_id?: number;
  tool_name?: string;
  /** MCP：按工具 inputSchema 填写的参数，值支持 {{#node.var#}} 引用 */
  arguments?: Record<string, unknown>;
  /** 技能包（Skill Pack） */
  skill_id?: number;
  skill_name?: string;
  /**
   * 技能执行方式：
   * - `llm`（默认）：只把 SKILL.md 交给模型，不执行脚本、不读其他文件；
   * - `script`：执行节点里指定的那个脚本，stdin 收输入；
   * - `agent`：模型读完 SKILL.md 后自己决定读哪个文件、跑哪个脚本（沙箱执行）。
   */
  execution_mode?: "llm" | "script" | "agent";
  /** 技能包内的脚本相对路径（如 scripts/main.py），`script` 模式使用 */
  script_path?: string;
  script_name?: string;
  /** 脚本参数（空格/引号分隔，作为 argv 传入，不经过 shell 插值） */
  script_args?: string;
  /**
   * 脚本执行的文件输入：name -> 上游文件变量引用。
   * 文件复制到沙箱 /workspace/inputs/，清单写入 manifest.json。
   */
  file_inputs?: NamedValueItem[];
  input?: string;
  /** agent 模式：模型最多执行多少轮（含工具调用轮），默认 6 */
  max_steps?: number;
  /** 技能执行所用模型（与 LLM 节点同口径，从模型中心选择） */
  provider?: string;
  model?: string;
  model_type?: string;
  api_base?: string;
  api_key?: string;
  temperature?: number;
  max_tokens?: number;
  /** 共用超时（秒） */
  timeout?: number;
  // ---- 旧版 REST 工具字段（无 source 时生效，保留以兼容存量工作流）----
  name?: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  url?: string;
  auth?: ToolAuth;
  headers?: KeyValueItem[];
  params?: KeyValueItem[];
  body_type?: HttpBodyType;
  body?: string | Record<string, string> | null;
  /** 点路径提取响应字段作为 data */
  response_key?: string;
  ignore_errors?: boolean;
  continue_on_error?: boolean;
}

export interface AnswerData {
  /** 回复模板（支持变量引用） */
  answer: string;
  continue_on_error?: boolean;
}

export type WorkflowNodeData =
  | StartData
  | EndData
  | LlmData
  | CodeData
  | HttpData
  | IfElseData
  | AggregatorData
  | TemplateData
  | KnowledgeRetrievalData
  | IterationData
  | VariableAssignerData
  | QuestionClassifierData
  | ParameterExtractorData
  | DocumentExtractorData
  | ListOperatorData
  | ToolCallData
  | AnswerData;

// ---------- 图级配置（DSL 的 features 段）----------

/** 全局变量声明。变量赋值节点的 target 必须是这里声明过的名字 */
export interface GlobalVariableDecl {
  name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  value?: unknown;
  description?: string;
}

export interface GraphFeatures {
  global_variables?: GlobalVariableDecl[];
  [key: string]: unknown;
}

export interface WfNode {
  id: string;
  type: WorkflowNodeType;
  title: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

export interface WfEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
}

export interface GraphDSL {
  version: string;
  nodes: WfNode[];
  edges: WfEdge[];
  features: GraphFeatures;
}

/** 节点打点日志条目（node.log 事件 / step_logs 快照） */
export interface NodeStepLog {
  ts: number;
  level: "info" | "warn" | "error";
  message: string;
  data?: Record<string, unknown>;
}

/** 运行期节点状态（SSE 事件驱动） */
export interface RunNodeState {
  status: "pending" | "running" | "succeeded" | "failed" | "skipped";
  sequence?: number;
  elapsed_time?: number;
  error?: string | null;
  inputs?: Record<string, unknown> | null;
  outputs?: Record<string, unknown> | null;
  execution_metadata?: Record<string, unknown> | null;
  total_tokens?: number;
  stream_text?: string;
  // ---- 深度诊断（node.completed 载荷）----
  attempt?: number;
  retry_count?: number;
  error_code?: string | null;
  error_suggestion?: string | null;
  error_detail?: Record<string, unknown> | null;
  stack_trace?: string | null;
  step_logs?: NodeStepLog[];
}

/** 工作流的「发布部署」摘要：发布即上线，1:1 对应一条应用记录。 */
export interface WorkflowAppBrief {
  id: number;
  slug: string;
  version: number;
  is_enabled: boolean;
  has_token: boolean;
}

export interface WorkflowSummary {
  id: number;
  name: string;
  description: string;
  icon: string;
  version: number;
  is_published: boolean;
  /** 曾发布过，但当前草稿在发布后又保存过（外部 API 默认仍运行旧发布图） */
  has_unpublished_changes?: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  /** 未发布时为空；发布后由后端补齐 */
  app?: WorkflowAppBrief | null;
}

export interface WorkflowDetail extends WorkflowSummary {
  graph_dsl: GraphDSL | null;
  published_graph_dsl: GraphDSL | null;
  created_by: number;
  /**
   * 草稿修订号：草稿每被保存一次 +1。
   *
   * 保存时原样回传（`expected_revision`），后端发现对不上就返回 409 ——
   * 用来拦住「另一个标签页/旧页面拿着过期快照，一保存就把别人的改动整份覆盖」。
   */
  revision?: number;
}

export interface WorkflowListResponse {
  items: WorkflowSummary[];
  total: number;
  page: number;
  size: number;
}

export interface MaxKBMigrationIssue {
  level: "error" | "warning" | "info";
  code: string;
  message: string;
  node_id?: string;
}

export interface MaxKBMigrationSummary {
  source_app_id?: string;
  source_name?: string;
  node_count?: number;
  edge_count?: number;
  node_types?: Record<string, number>;
  final_node_count?: number;
  needs_model?: number;
  needs_kb?: number;
}

export interface MaxKBMigrationPreview {
  name: string;
  description: string;
  icon: string;
  graph_dsl: GraphDSL;
  issues: MaxKBMigrationIssue[];
  summary: MaxKBMigrationSummary;
}

/** 版本快照里的一个节点（列表展示用，不含完整配置） */
export interface VersionNodeBrief {
  id: string;
  type: string;
  /** 用户在画布上改过的节点名；为空时前端按 type 兜底成「代码执行」这类中文名 */
  title: string;
}

export interface WorkflowVersion {
  id: number;
  version: number;
  note: string;
  created_at: string;
  created_by: number;
  // ---- 内容摘要：不用点开就能看出「这一版有什么」 ----
  node_count: number;
  edge_count: number;
  global_variables: string[];
  nodes: VersionNodeBrief[];
}

/** 版本详情：在列表字段之外多带一份完整图快照，供「看节点配置 + 与上一版对比」 */
export interface WorkflowVersionDetail extends WorkflowVersion {
  graph_dsl: GraphDSL;
}

export interface NodeExecution {
  id: number;
  run_id: number;
  node_id: string;
  node_type: WorkflowNodeType;
  title: string;
  sequence: number;
  status: string;
  inputs: Record<string, unknown> | null;
  outputs: Record<string, unknown> | null;
  error_message: string | null;
  /**
   * 下面三项由后端从节点诊断日志里合并进 node_executions，
   * 前端拿运行详情就能直接展示「错误码 / 怎么修 / 结构化细节」，
   * 不必再为每个节点额外请求一次 /runs/{id}/logs。
   */
  error_code?: string | null;
  error_suggestion?: string | null;
  error_detail?: Record<string, unknown> | null;
  elapsed_time: number;
  total_tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  execution_metadata: Record<string, unknown> | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface WorkflowRun {
  id: number;
  workflow_id: number;
  /** published 运行时绑定的版本快照行 ID；draft 运行为空 */
  workflow_version_id?: number | null;
  status: "running" | "succeeded" | "failed" | "stopped";
  trigger: string;
  source: string;
  elapsed_time: number;
  total_tokens: number;
  error_message: string | null;
  error_node_id?: string | null;
  error_code?: string | null;
  /** 触发人用户 ID */
  created_by?: number;
  /** 当前账号能否查看运行正文（inputs/outputs/节点正文/日志） */
  payload_visible?: boolean;
  created_at: string;
  inputs?: Record<string, unknown> | null;
  outputs?: Record<string, unknown> | null;
  node_executions?: NodeExecution[];
}

/** 节点级排错日志（GET /runs/{id}/logs，与后端 WfNodeExecutionLog 对齐） */
export interface NodeExecutionLog {
  id: number;
  run_id: number;
  node_id: string;
  node_name: string;
  node_type: WorkflowNodeType;
  sequence: number;
  status: string;
  inputs: Record<string, unknown> | null;
  outputs: Record<string, unknown> | null;
  error_type: string | null;
  error_message: string | null;
  stack_trace: string | null;
  error_suggestion: string | null;
  error_detail: Record<string, unknown> | null;
  execution_time_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  retry_count: number;
  execution_metadata: Record<string, unknown> | null;
  step_logs: NodeStepLog[] | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface RunListResponse {
  items: WorkflowRun[];
  total: number;
  page: number;
  size: number;
}

export interface NodeTestResult {
  status: "succeeded" | "failed";
  outputs: Record<string, unknown>;
  metadata: Record<string, unknown>;
  elapsed_time: number;
  total_tokens: number;
  error: string | null;
  /** 失败时的稳定错误码（后端 NodeTestResult.error_code） */
  error_code?: string | null;
  /** 针对性排错建议（后端 NodeTestResult.error_suggestion） */
  error_suggestion?: string | null;
}

export interface UpstreamVarSource {
  /** 变量池里的命名空间：普通节点就是节点 id；全局变量这一组固定是 `_global` */
  node_id: string;
  title: string;
  /** 画布节点类型。全局变量不是画布上的节点，所以没有这个字段 */
  type?: WorkflowNodeType;
  variables: {
    name: string;
    type: string;
    description?: string;
    /**
     * 该变量在运行时**可能不存在**（目前用于参数提取节点的可选字段：
     * 原文没提到时不会输出这个键，引用它会得到 VARIABLE_NOT_FOUND）。
     * 后端下发的是字符串 "true"，与 VariableSource.variables 的 str 值约定一致。
     */
    may_be_missing?: string;
  }[];
  /**
   * 这一组是「全局变量」而不是画布节点。
   *
   * 变量选择器里要区别展示（它不是靠连线推导出来的，任何节点都能读），
   * 插入的引用形如 `{{#_global.变量名#}}`。
   */
  is_global?: boolean;
}

export interface TenantInfo {
  id: number;
  name: string;
  code: string;
  role: "owner" | "admin" | "member";
}

/** SSE 事件（与后端 events.py 对齐） */
export interface WfRunEvent {
  event: string;
  data: Record<string, any>;
  ts: number;
}
