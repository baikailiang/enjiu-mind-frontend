/**
 * MCP 工具的 JSON Schema 小工具。
 *
 * 从 panels.tsx 抽出来是为了让「参数类型的中文名」能被单独测到：
 * 工具/参数的说明文字来自 MCP 服务器原文（基本都是英文），类型徽标是界面上
 * 唯一能保证是中文的信息，不能让它跟着面板一起漂。
 */

export type JsonSchemaProperty = {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  default?: unknown;
  format?: string;
};

export function schemaProperties(
  schema: Record<string, unknown> | undefined
): { name: string; prop: JsonSchemaProperty }[] {
  const raw = schema && typeof schema.properties === "object" && schema.properties ? schema.properties : {};
  return Object.entries(raw as Record<string, unknown>).map(([name, prop]) => ({
    name,
    prop: (prop && typeof prop === "object" ? prop : {}) as JsonSchemaProperty,
  }));
}

export function schemaRequired(schema: Record<string, unknown> | undefined): Set<string> {
  const raw = schema && Array.isArray(schema.required) ? schema.required : [];
  return new Set(raw.filter((item): item is string => typeof item === "string"));
}

export function propertyType(prop: JsonSchemaProperty): string {
  if (Array.isArray(prop.type)) return prop.type.find((t) => t !== "null") || "";
  return prop.type || "";
}

/** JSON Schema 类型的中文名：说明由服务器给（多为英文），类型至少要让人一眼看懂 */
export const PROPERTY_TYPE_LABELS: Record<string, string> = {
  string: "文本",
  integer: "整数",
  number: "数字",
  boolean: "布尔",
  object: "对象",
  array: "数组",
};

export function propertyTypeLabel(prop: JsonSchemaProperty): string {
  const type = propertyType(prop);
  return PROPERTY_TYPE_LABELS[type] || type;
}

export function argumentDefaults(
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { name, prop } of schemaProperties(schema)) {
    if (prop.default !== undefined) out[name] = prop.default;
  }
  return out;
}

export type ToolOptionSource = {
  id: number;
  name: string;
  original_name?: string | null;
};

/**
 * 工具下拉的显示项：默认用**裸工具名**（`original_name`）。
 *
 * 为什么不默认用完整 `name`（`服务器名__工具名`）：这个下拉本来就只列**当前选中
 * 服务器**的工具，服务器前缀在这一层是纯噪音 —— Everything 那种 13 个工具的
 * 服务器会把同一个前缀重复 13 遍，真正要看的信息被挤到后面去了。
 *
 * 只有**同一台服务器里真的出现同名工具行**时才需要消歧。那种行只可能来自手工
 * 脏数据或服务器改名后的残留（正常同步按 `(tenant, name)` upsert，不会产生），
 * 此时改用完整 `name` —— 它自带能区分的部分（如残留行的 `【R2】…__` 前缀）。
 */
export function toolOptions<T extends ToolOptionSource>(
  tools: T[]
): { value: string; label: string }[] {
  const dup = new Map<string, number>();
  for (const t of tools) {
    const key = t.original_name || t.name;
    dup.set(key, (dup.get(key) ?? 0) + 1);
  }
  return tools.map((t) => {
    const base = t.original_name || t.name;
    return {
      value: String(t.id),
      label: (dup.get(base) ?? 0) > 1 ? t.name : base,
    };
  });
}
