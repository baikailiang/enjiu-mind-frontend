/**
 * 工作流节点注册表：类型元数据（图标 / 颜色 / 中文名 / 描述 / 默认 data）。
 * 与后端 app/core/workflow_engine/dsl.py 的 NODE_TYPES 严格对齐。
 */
import {
  Braces,
  CircleStop,
  Clock,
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
  UserRound,
  Webhook,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { StartTrigger, WorkflowNodeType } from "@/types/workflow";

export interface NodeTypeMeta {
  type: WorkflowNodeType;
  label: string;
  description: string;
  icon: LucideIcon;
  /** tailwind 类：节点头部底色（按节点类型区分色相） */
  headerClass: string;
  /** tailwind 类：图标底色 */
  iconClass: string;
  /** 建节点时的默认 data */
  defaultData: () => Record<string, unknown>;
}

/**
 * 「用户输入」触发方式下的默认输入参数。
 *
 * 两条路径共用这一份默认值：左侧面板拖入新开始节点（defaultData）、
 * 以及在右侧面板的「选择开始节点」里选定「用户输入」后补齐参数。
 * 用函数返回新数组，避免两处共享同一个可变引用。
 */
export function startDefaultVariables(): { name: string; type: "string"; required: boolean; description: string }[] {
  return [{ name: "query", type: "string", required: true, description: "用户输入" }];
}

export const NODE_TYPE_LIST: NodeTypeMeta[] = [
  {
    type: "start",
    label: "开始",
    description: "定义工作流的输入参数 Schema",
    icon: Play,
    headerClass: "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30",
    iconClass: "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    defaultData: () => ({ variables: startDefaultVariables() }),
  },
  {
    type: "llm",
    label: "LLM",
    description: "调用大模型，支持提示词与上下文变量",
    icon: Sparkles,
    headerClass: "bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-400 border-violet-200 dark:border-violet-500/30",
    iconClass: "bg-violet-100 dark:bg-violet-500/15 text-violet-600 dark:text-violet-400",
    defaultData: () => ({
      // 模型不再预填占位值（qwen/qwen-plus）：预填值不在模型中心会让配置面板
      // 一打开就显示「不在模型中心」的警告。留空 → 面板显示引导文案，
      // 由用户从下拉框显式选择模型中心的模型
      provider: "",
      model: "",
      // 不预填系统提示词：默认值会被当成用户自己的配置（曾经是「你是一个乐于助人的
      // 助手。」），而且会让「未配置」判定一建节点就通过
      system_prompt: "",
      prompt: "",
      temperature: 0.7,
      max_tokens: 1024,
      stream: true,
      // 默认开：这个开关就是把模型生成内容推给「最终用户」的通道（answer / 流式）。
      // 工作流基本都是给人用的，默认打开更符合预期；不需要的（纯内部处理链）手动关掉即可。
      reply_to_user: true,
      // 会话上下文默认关闭：同一工作流可能有多 LLM 节点，自动注入会干扰
      // 分类/抽取类节点；需要多轮记忆的节点由用户显式开启。
      use_conversation_history: false,
      history_turns: 6,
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
    description: "下载并解析文档为纯文本（txt/md/csv/json/pdf/docx/pptx/xlsx）",
    icon: FileText,
    headerClass: "bg-stone-100 text-stone-700 border-stone-300 dark:bg-white/5 dark:text-stone-300 dark:border-white/15",
    iconClass: "bg-stone-200 text-stone-600 dark:bg-white/10 dark:text-stone-300",
    defaultData: () => ({ url: "", download_timeout: 30, parse_timeout: 300, max_chars: 100000 }),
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
    label: "能力调用",
    description: "调用 MCP 工具，或用模型/隔离沙箱执行技能包",
    icon: Wrench,
    headerClass: "bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30",
    iconClass: "bg-red-100 dark:bg-red-500/15 text-red-600 dark:text-red-300",
    defaultData: () => ({
      source: "mcp", server_id: undefined, tool_id: undefined, arguments: {}, timeout: 30,
    }),
  },
  {
    type: "answer",
    label: "直接回复",
    description: "把回复内容渲染进 answer 输出，供结束节点引用",
    icon: Reply,
    headerClass: "bg-brand-50 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-500/30",
    iconClass: "bg-brand-100 dark:bg-brand-500/15 text-brand-600 dark:text-brand-300",
    defaultData: () => ({ answer: "" }),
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
/**
 * 读开始节点的触发方式。
 *
 * `undefined` 与 `null` 的语义**不同**，别合并处理：
 *   - `undefined`：字段还不存在（这个功能上线前建的老工作流）→ 按「用户输入」处理，保证向后兼容；
 *   - `null`：明确是「还没选」（新建工作流时的初始态）→ 要弹选择面板；
 *   - 认不出的值也一律当「没选」，宁可让用户重选一次，也不要猜错触发方式。
 */
export function startTriggerOf(data: Record<string, unknown>): StartTrigger | null {
  const raw = data.trigger;
  if (raw === null) return null;
  if (raw === undefined) return "user_input";
  return raw === "user_input" ? "user_input" : null;
}

/**
 * 「选择开始节点」面板里的候选触发方式。
 *
 * 只有 `user_input` 是 `available: true`。另外两种在 Dify 里是真实能力，
 * 但我们要能跑起来还需要后端补两样东西：**定时调度器**和**对外 Webhook 入口**，
 * 现在都没有。所以这里如实标成不可选、并说明原因 ——
 * 放一个选了却跑不起来的选项，比不放更糟。
 */
export const START_TRIGGER_OPTIONS: {
  id: string;
  label: string;
  desc: string;
  icon: LucideIcon;
  available: boolean;
  /** 不可用时展示的原因 */
  reason?: string;
}[] = [
  {
    id: "user_input",
    label: "用户输入",
    desc: "运行时由调用方传入参数，最常用",
    icon: UserRound,
    available: true,
  },
  {
    id: "schedule",
    label: "定时触发器",
    desc: "按 Cron 表达式定时自动运行",
    icon: Clock,
    available: false,
    reason: "后端暂不支持定时调度",
  },
  {
    id: "webhook",
    label: "Webhook 触发器",
    desc: "由外部 HTTP 请求触发运行",
    icon: Webhook,
    available: false,
    reason: "后端暂不支持对外 Webhook 入口",
  },
];

export function isNodeConfigured(type: string, data: Record<string, unknown>): boolean {
  switch (type) {
    case "start":
      // 还没选触发方式（新建工作流的初始态）＝ 未配置，卡片上要提示。
      // 选完触发方式就算配置好了——零输入参数的工作流后端完全合法，不该被标「未配置」（审计 C4）
      return startTriggerOf(data) !== null;
    case "end": {
      // 有输出项还不够：value 空着时后端会照实输出空字符串，卡片却显示「已配置」，
      // 用户会以为变量链路没通。至少要有一项真的选了上游变量（或写了字面量）。
      const outs = (data.outputs as { value?: unknown }[]) || [];
      return outs.some((o) => o && String(o.value ?? "").trim().length > 0);
    }
    case "llm": {
      // 与后端同一口径（executors/llm.py）：模型 + 至少一个输入来源。
      // **只用图片也必须算已配置** —— 纯图片请求是合法的，早先只认 prompt，
      // 选完「视觉理解」模型、加好图片却仍显示「待配置」。
      const hasInput =
        Boolean(String(data.system_prompt || "").trim()) ||
        Boolean(String(data.prompt || "").trim()) ||
        (Array.isArray(data.images) && data.images.length > 0);
      return Boolean(String(data.model || "").trim()) && hasInput;
    }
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
    case "tool_call": {
      const source = String(data.source || "");
      if (source === "mcp") return Boolean(data.server_id && data.tool_id);
      if (source === "skill") {
        if (String(data.execution_mode || "llm") === "script") {
          return Boolean(data.skill_id && String(data.script_path || "").trim());
        }
        // 模型执行与 Agent 执行都要有模型：面板上已标必填，这里同步判据，
        // 免得「没选模型」的节点在画布上显示已配置
        return Boolean(
          data.skill_id && String(data.input || "").trim() && String(data.model || "").trim()
        );
      }
      // 旧版 REST 工具节点
      return String(data.url || "").startsWith("http");
    }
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
  // 腾讯混元走 TokenHub 的 OpenAI 兼容端点（https://tokenhub.tencentmaas.com/v1），
  // 「API Base 留空用厂商默认」时由后端 VENDOR_DEFAULT_BASES["hunyuan"] 提供
  { value: "hunyuan", label: "腾讯混元" },
  // MiniMax 走官方 OpenAI 兼容端点（https://api.minimaxi.com/v1），同样由后端兜底
  { value: "minimax", label: "MiniMax" },
  // 千帆 v2 走 OpenAI 兼容端点（https://qianfan.baidubce.com/v2），
  // 「API Base 留空用厂商默认」时由后端 VENDOR_DEFAULT_BASES["baidu"] 提供
  { value: "baidu", label: "百度千帆" },
  { value: "custom", label: "自定义（OpenAI 兼容）" },
];

export const CONDITION_OPERATORS: { value: string; label: string }[] = [
  { value: "contains", label: "包含" },
  { value: "not_contains", label: "不包含" },
  { value: "eq", label: "等于" },
  { value: "ne", label: "不等于" },
  { value: "num_eq", label: "数值等于" },
  { value: "num_ne", label: "数值不等于" },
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
