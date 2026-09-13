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

export interface StartData {
  variables: VarDecl[];
  continue_on_error?: boolean;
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
  api_key?: string;
  api_base?: string;
  system_prompt?: string;
  prompt: string;
  temperature?: number;
  max_tokens?: number;
  timeout?: number;
  stream?: boolean;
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

export type WorkflowNodeData =
  | StartData
  | EndData
  | LlmData
  | CodeData
  | HttpData
  | IfElseData
  | AggregatorData
  | TemplateData;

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
  features: Record<string, unknown>;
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
}

export interface WorkflowListResponse {
  items: WorkflowSummary[];
  total: number;
  page: number;
  size: number;
}

export interface WorkflowVersion {
  id: number;
  version: number;
  note: string;
  created_at: string;
  created_by: number;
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
}

export interface UpstreamVarSource {
  node_id: string;
  title: string;
  type: WorkflowNodeType;
  variables: { name: string; type: string; description?: string }[];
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
