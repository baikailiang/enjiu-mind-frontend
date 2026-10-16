/**
 * MCP 相关类型。取值域与后端 `app/models/mcp.py` / `app/schemas/mcp.py` 对齐。
 */

export type McpTransport = "streamable_http" | "sse" | "stdio";
export type McpAuthType = "none" | "bearer" | "api_key_header";
export type McpServerStatus = "unknown" | "connected" | "error";

export interface McpServer {
  id: number;
  name: string;
  transport: McpTransport;
  url: string | null;
  command: string | null;
  args: string[];
  /** 掩码后的请求头；令牌不回显明文 */
  headers: Record<string, string>;
  auth_type: McpAuthType;
  is_enabled: boolean;
  status: McpServerStatus;
  last_error: string | null;
  last_sync_at: string | null;
  /** 已同步且生效的工具数 */
  tool_count: number;
  created_at: string;
  updated_at: string;
}

export interface McpServerCreate {
  name: string;
  transport: McpTransport;
  url?: string | null;
  command?: string | null;
  args?: string[] | null;
  headers?: Record<string, string> | null;
  auth_type?: McpAuthType;
  /** 便捷字段：bearer / api_key_header 的令牌，后端并进 headers */
  token?: string | null;
  header_name?: string | null;
  is_enabled?: boolean;
}

export type McpServerUpdate = Partial<McpServerCreate>;

export interface McpServerListResponse {
  items: McpServer[];
  total: number;
}

export interface McpTool {
  id: number;
  server_id: number | null;
  /** 注册表内唯一名：`server_name__tool_name` */
  name: string;
  /** 远端原始工具名 */
  original_name: string | null;
  description: string;
  /** JSON Schema：前端表单自动生成与 LLM function calling 的依据 */
  input_schema: Record<string, unknown>;
  is_active: boolean;
  synced_at: string | null;
}

export interface McpToolListResponse {
  items: McpTool[];
  total: number;
}

export interface McpTestResult {
  ok: boolean;
  message: string;
  server_info: Record<string, unknown>;
  tool_count: number;
  tool_names: string[];
}

export interface McpRefreshResult {
  added: number;
  updated: number;
  deactivated: number;
  total: number;
  message: string;
}

/** 传输方式的中文标签（单一出处，列表与弹窗共用） */
export const MCP_TRANSPORT_LABELS: Record<McpTransport, string> = {
  streamable_http: "Streamable HTTP",
  sse: "SSE",
  stdio: "stdio（本机命令）",
};

/** 鉴权方式的中文标签 */
export const MCP_AUTH_LABELS: Record<McpAuthType, string> = {
  none: "无鉴权",
  bearer: "Bearer Token",
  api_key_header: "API Key（自定义 Header）",
};
