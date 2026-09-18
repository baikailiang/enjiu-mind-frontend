/**
 * 工作流节点注册表：类型元数据（图标 / 颜色 / 中文名 / 描述 / 默认 data）。
 * 与后端 app/core/workflow_engine/dsl.py 的 NODE_TYPES 严格对齐。
 */
import {
  Braces,
  CircleStop,
  Code2,
  Combine,
  FileText,
  GitBranch,
  Globe,
  Layers,
  LayoutTemplate,
  Library,
  ListTree,
  Play,
  Reply,
  Replace,
  ScanSearch,
  Sparkles,
  Tag,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { WorkflowNodeType } from "@/types/workflow";

export interface NodeTypeMeta {
  type: WorkflowNodeType;
  label: string;
  description: string;
  icon: LucideIcon;
  /** tailwind 类：节点头部底色（品牌暖色系） */
  headerClass: string;
  /** tailwind 类：图标底色 */
  iconClass: string;
  /** 建节点时的默认 data */
  defaultData: () => Record<string, unknown>;
}

export const NODE_TYPE_LIST: NodeTypeMeta[] = [
  {
    type: "start",
    label: "开始",
    description: "定义工作流的输入参数 Schema",
    icon: Play,
    headerClass: "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30",
    iconClass: "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    defaultData: () => ({ variables: [{ name: "query", type: "string", required: true, description: "用户输入" }] }),
  },
  {
    type: "llm",
    label: "LLM",
    description: "调用大模型，支持提示词与上下文变量",
    icon: Sparkles,
    headerClass: "bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-400 border-violet-200 dark:border-violet-500/30",
    iconClass: "bg-violet-100 dark:bg-violet-500/15 text-violet-600 dark:text-violet-400",
    defaultData: () => ({
      provider: "qwen",
      model: "qwen-plus",
      system_prompt: "你是一个乐于助人的助手。",
      prompt: "",
      temperature: 0.7,
      max_tokens: 1024,
      stream: true,
      timeout: 120,
    }),
  },
  {
    type: "code",
    label: "代码执行",
    description: "运行 Python / JavaScript 脚本（子进程沙箱）",
    icon: Code2,
    headerClass: "bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-200 dark:border-sky-500/30",
    iconClass: "bg-sky-100 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400",
    defaultData: () => ({
      language: "python3",
      code: "def main(variables):\n    return {\"result\": \"hello\"}\n",
      variables: [],
      outputs: [{ name: "result", type: "string", description: "输出" }],
      timeout: 60,
    }),
  },
  {
    type: "http_request",
    label: "HTTP 请求",
    description: "调用外部 API，支持变量插值",
    icon: Globe,
    headerClass: "bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30",
    iconClass: "bg-amber-100 dark:bg-amber-500/15 text-amber-600 dark:text-amber-300",
    defaultData: () => ({
      method: "GET",
      url: "https://",
      headers: [],
      params: [],
      body_type: "none",
      body: null,
      timeout: 30,
      follow_redirects: true,
    }),
  },
  {
    type: "if_else",
    label: "条件分支",
    description: "多条件路由，按序命中执行",
    icon: GitBranch,
    headerClass: "bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30",
    iconClass: "bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300",
    defaultData: () => ({
      cases: [{ id: "case_1", title: "条件 1", logical: "and", conditions: [{ left: "", operator: "contains", right: "" }] }],
    }),
  },
  {
    type: "variable_aggregator",
    label: "变量聚合",
    description: "多分支变量按优先级汇聚",
    icon: Combine,
    headerClass: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30",
    iconClass: "bg-teal-100 text-teal-600 dark:bg-teal-500/20 dark:text-teal-300",
    defaultData: () => ({ variables: [] }),
  },
  {
    type: "template",
    label: "模板转换",
    description: "Jinja2 模板渲染文本",
    icon: LayoutTemplate,
    headerClass: "bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-500/30",
    iconClass: "bg-indigo-100 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400",
    defaultData: () => ({ template: "你好，{{ name }}", variables: [{ name: "name", value: "" }] }),
  },
  {
    type: "knowledge_retrieval",
    label: "知识库检索",
    description: "在知识库中做向量检索，输出引用上下文",
    icon: Library,
    headerClass: "bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/30",
    iconClass: "bg-orange-100 dark:bg-orange-500/15 text-orange-600 dark:text-orange-300",
    defaultData: () => ({ kb_id: null, query: "", top_k: 5, score_threshold: 0, max_chars: 10000 }),
  },
  {
    type: "iteration",
    label: "迭代",
    description: "对数组循环执行内嵌子图，支持并发与失败策略",
    icon: Layers,
    headerClass: "bg-cyan-50 dark:bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-200 dark:border-cyan-500/30",
    iconClass: "bg-cyan-100 dark:bg-cyan-500/15 text-cyan-600 dark:text-cyan-400",
    defaultData: () => ({ items: "", subgraph: { nodes: [], edges: [] }, concurrency: 1, timeout: 120, error_policy: "terminate" }),
  },
  {
    type: "variable_assigner",
    label: "变量赋值",
    description: "对工作流全局变量执行覆盖/追加/清空",
    icon: Replace,
    headerClass: "bg-lime-50 dark:bg-lime-500/15 text-lime-700 dark:text-lime-400 border-lime-200 dark:border-lime-500/30",
    iconClass: "bg-lime-100 dark:bg-lime-500/15 text-lime-600 dark:text-lime-400",
    defaultData: () => ({ target: "", action: "overwrite", value: "" }),
  },
  {
    type: "question_classifier",
    label: "问题分类",
    description: "LLM 意图分类，按类别路由到不同分支",
    icon: Tag,
    headerClass: "bg-fuchsia-50 dark:bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-400 border-fuchsia-200 dark:border-fuchsia-500/30",
    iconClass: "bg-fuchsia-100 dark:bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400",
    defaultData: () => ({
      query: "",
      classes: [{ id: "case_1", name: "类别 1", description: "" }],
      provider: "qwen", model: "qwen-plus", temperature: 0,
    }),
  },
  {
    type: "parameter_extractor",
    label: "参数提取",
    description: "按字段 Schema 用 LLM 从文本提取结构化参数",
    icon: ScanSearch,
    headerClass: "bg-purple-50 dark:bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-500/30",
    iconClass: "bg-purple-100 dark:bg-purple-500/15 text-purple-600 dark:text-purple-400",
    defaultData: () => ({
      input: "",
      fields: [{ name: "keyword", type: "string", description: "要提取的内容", required: true }],
      provider: "qwen", model: "qwen-plus",
    }),
  },
  {
    type: "document_extractor",
    label: "文档提取",
    description: "下载并解析文档为纯文本（txt/md/csv/json/pdf/docx）",
    icon: FileText,
    headerClass: "bg-stone-100 text-stone-700 border-stone-300 dark:bg-white/5 dark:text-stone-300 dark:border-white/15",
    iconClass: "bg-stone-200 text-stone-600 dark:bg-white/10 dark:text-stone-300",
    defaultData: () => ({ url: "", timeout: 30, max_chars: 100000 }),
  },
  {
    type: "list_operator",
    label: "列表操作",
    description: "对数组做过滤/排序/切片/字段提取",
    icon: ListTree,
    headerClass: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30",
    iconClass: "bg-teal-100 text-teal-600 dark:bg-teal-500/20 dark:text-teal-300",
    defaultData: () => ({ input: "" }),
  },
  {
    type: "tool_call",
    label: "工具调用",
    description: "调用外部 REST 工具，支持鉴权与响应提取",
    icon: Wrench,
    headerClass: "bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30",
    iconClass: "bg-red-100 dark:bg-red-500/15 text-red-600 dark:text-red-300",
    defaultData: () => ({
      name: "", method: "GET", url: "https://", auth: { type: "none" },
      headers: [], params: [], body_type: "none", body: null, timeout: 30,
    }),
  },
  {
    type: "answer",
    label: "直接回复",
    description: "在执行中途向用户流式推送回答文本",
    icon: Reply,
    headerClass: "bg-brand-50 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-500/30",
    iconClass: "bg-brand-100 dark:bg-brand-500/15 text-brand-600 dark:text-brand-300",
    defaultData: () => ({ answer: "", stream: true }),
  },
  {
    type: "end",
    label: "结束",
    description: "定义工作流的输出变量",
    icon: CircleStop,
    headerClass: "bg-slate-100 text-slate-700 border-slate-300 dark:bg-white/5 dark:text-stone-200 dark:border-white/15",
    iconClass: "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-stone-300",
    defaultData: () => ({ outputs: [{ name: "result", value: "" }] }),
  },
];

/** 节点是否已完成最小配置（未配置时画布卡片显示琥珀警示，参考 MaxKB） */
export function isNodeConfigured(type: string, data: Record<string, unknown>): boolean {
  switch (type) {
    case "start":
      return Array.isArray(data.variables) && (data.variables as unknown[]).length > 0;
    case "end":
      return Array.isArray(data.outputs) && (data.outputs as unknown[]).length > 0;
    case "llm":
      return Boolean(String(data.model || "").trim()) && Boolean(String(data.prompt || "").trim());
    case "code":
      return Boolean(String(data.code || "").trim());
    case "http_request": {
      const url = String(data.url || "").trim();
      return url.startsWith("http") && url.length > 12;
    }
    case "if_else": {
      const cases = (data.cases as { conditions?: unknown[] }[]) || [];
      return cases.some((c) => Array.isArray(c.conditions) && c.conditions.length > 0);
    }
    case "variable_aggregator":
      return Array.isArray(data.variables) && (data.variables as unknown[]).length > 0;
    case "template":
      return Boolean(String(data.template || "").trim());
    case "knowledge_retrieval":
      return Boolean(data.kb_id) && Boolean(String(data.query || "").trim());
    case "iteration": {
      const sub = data.subgraph as { nodes?: unknown[] } | undefined;
      return Boolean(String(data.items || "").trim()) && Array.isArray(sub?.nodes) && sub!.nodes!.length > 0;
    }
    case "variable_assigner":
      return Boolean(String(data.target || "").trim());
    case "question_classifier": {
      const classes = (data.classes as { name?: string }[]) || [];
      return Boolean(String(data.query || "").trim()) && classes.some((c) => String(c.name || "").trim());
    }
    case "parameter_extractor": {
      const fields = (data.fields as { name?: string }[]) || [];
      return Boolean(String(data.input || "").trim()) && fields.some((f) => String(f.name || "").trim());
    }
    case "document_extractor":
      return String(data.url || "").startsWith("http");
    case "list_operator":
      return Boolean(String(data.input || "").trim());
    case "tool_call":
      return String(data.url || "").startsWith("http");
    case "answer":
      return Boolean(String(data.answer || "").trim());
    default:
      return true;
  }
}

export const NODE_TYPE_MAP: Record<string, NodeTypeMeta> = Object.fromEntries(
  NODE_TYPE_LIST.map((m) => [m.type, m]),
);

export function nodeMeta(type: string): NodeTypeMeta {
  return (
    NODE_TYPE_MAP[type] || {
      type: "code",
      label: type,
      description: "",
      icon: Braces,
      headerClass: "bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-stone-200 border-slate-300 dark:border-white/15",
      iconClass: "bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-stone-300",
      defaultData: () => ({}),
    }
  );
}

/** LLM 支持的 provider（与后端 llm.py 的 VENDOR_DEFAULT_BASES 一致） */
export const LLM_PROVIDERS: { value: string; label: string }[] = [
  { value: "qwen", label: "通义千问 Qwen" },
  { value: "zhipu", label: "智谱 GLM" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "moonshot", label: "Moonshot Kimi" },
  { value: "doubao", label: "字节 豆包" },
  { value: "siliconflow", label: "SiliconFlow" },
  { value: "openai", label: "OpenAI" },
  { value: "custom", label: "自定义（OpenAI 兼容）" },
];

export const CONDITION_OPERATORS: { value: string; label: string }[] = [
  { value: "contains", label: "包含" },
  { value: "not_contains", label: "不包含" },
  { value: "eq", label: "等于" },
  { value: "ne", label: "不等于" },
  { value: "gt", label: "大于" },
  { value: "gte", label: "大于等于" },
  { value: "lt", label: "小于" },
  { value: "lte", label: "小于等于" },
  { value: "startswith", label: "前缀是" },
  { value: "endswith", label: "后缀是" },
  { value: "empty", label: "为空" },
  { value: "not_empty", label: "不为空" },
  { value: "true", label: "为真" },
  { value: "false", label: "为假" },
  { value: "in", label: "属于（逗号分隔）" },
  { value: "not_in", label: "不属于" },
];

/** 节点运行态徽标配色 */
export const RUN_STATUS_STYLE: Record<string, { label: string; className: string; ring: string }> = {
  pending: { label: "等待", className: "text-slate-400 bg-slate-100 dark:bg-white/10 dark:text-stone-400", ring: "" },
  running: { label: "运行中", className: "text-amber-700 bg-amber-100 animate-pulse dark:bg-amber-500/15 dark:text-amber-300", ring: "ring-2 ring-amber-400" },
  succeeded: { label: "成功", className: "text-emerald-700 bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300", ring: "ring-2 ring-emerald-400" },
  failed: { label: "失败", className: "text-red-700 bg-red-100 dark:bg-red-500/15 dark:text-red-300", ring: "ring-2 ring-red-400" },
  skipped: { label: "跳过", className: "text-slate-500 bg-slate-100 opacity-70 dark:bg-white/10 dark:text-stone-400", ring: "" },
};
