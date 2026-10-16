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

export type VarType = "string" | "number" | "object";

export interface VarDecl {
  name: string;
  type: VarType;
  required?: boolean;
  default?: string | number | object | null;
  description?: string;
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
  /** 把生成内容实时推送给最终用户（answer 通道）。只有 LLM 节点做得到真流式：
   *  answer / end 节点都在上游跑完之后才执行，只能切块「假装」逐字。
   *  新建节点默认 **true**（见 constants.tsx 的 llm defaultData）；历史节点没这个字段时按 false 处理。 */
  reply_to_user?: boolean;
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
  name?: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  url: string;
  auth?: ToolAuth;
  headers: KeyValueItem[];
  params: KeyValueItem[];
  body_type: HttpBodyType;
  body?: string | Record<string, string> | null;
  /** 点路径提取响应字段作为 data */
  response_key?: string;
  timeout?: number;
  ignore_errors?: boolean;
  continue_on_error?: boolean;
}

export interface AnswerData {
  /** 回复模板（支持变量引用） */
  answer: string;
  /** 逐块推送到 SSE answer 事件 */
  stream?: boolean;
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

export interface WorkflowSummary {
  id: number;
  name: string;
  description: string;
  icon: string;
  version: number;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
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
  status: "running" | "succeeded" | "failed" | "stopped";
  trigger: string;
  source: string;
  elapsed_time: number;
  total_tokens: number;
  error_message: string | null;
  error_node_id?: string | null;
  error_code?: string | null;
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
  variables: { name: string; type: string; description?: string }[];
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
