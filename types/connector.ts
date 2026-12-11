/** 学校只读连接器（后端 /connectors）。 */
export interface ConnectorRecord {
  id: number;
  name: string;
  /** 当前只有 readonly */
  type: string;
  url: string;
  enabled: boolean;
  has_credential: boolean;
  /** null = 未测试 */
  last_test_success: boolean | null;
  last_test_message: string;
  last_tested_at: string | null;
  /** 已开放的角色名（仅 granted=true） */
  roles: string[];
}

export interface ConnectorTestResult {
  success: boolean;
  http_status: number | null;
  latency_ms: number;
  message: string;
  tested_at: string | null;
}

/** 连接器 × 角色的开放矩阵项 */
export interface ConnectorRoleGrantEntry {
  ref: string;
  name: string;
  granted: boolean;
  missing: boolean;
}
