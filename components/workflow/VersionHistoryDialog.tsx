"use client";

/**
 * 版本历史对话框。
 *
 * 之前这里只列「版本号 + 说明 + 时间 + 回滚」，说明还是发布时写死的常量 ——
 * 每个版本长得一模一样，用户根本不知道各版里有什么，回滚等于盲选。
 *
 * 现在分三层把「这一版有什么」摊开：
 *   ① 行内摘要：版本说明 + 节点链路（不点开也能分辨）
 *   ② 展开详情：节点清单 + 每个节点的关键配置
 *   ③ 与上一版对比：新增 / 修改 / 删除
 *
 * 数据来源：列表走 `GET /workflows/{id}/versions`（后端只回轻量摘要），
 * 展开时才按需拉 `GET /workflows/{id}/versions/{version}`（含完整图快照）——
 * 图快照可能几十 KB，列表接口一次性全吐会很慢。
 *
 * 回滚动作本身留在 WorkflowEditor（要改画布 + 弹提示），这里只回调版本号。
 */
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, ChevronDown, ChevronRight, RotateCcw, X } from "lucide-react";
import { nodeMeta } from "@/components/workflow/constants";
import { useWorkflowStore } from "@/components/workflow/store";
import { getWorkflowVersion, listWorkflowVersions } from "@/lib/api";
import type { GraphDSL, VersionNodeBrief, WorkflowVersion, WorkflowVersionDetail } from "@/types/workflow";

// ---------------- 纯展示辅助 ----------------

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** 节点的显示名：用户改过名就用改过的，否则回退到节点类型的中文名（如「代码执行」） */
const nodeLabel = (node: VersionNodeBrief) => node.title || nodeMeta(node.type).label;

/** 节点链路，如「开始 → 代码执行 → 结束」；太长时只留前几个 */
function chainOf(nodes: VersionNodeBrief[]): string {
  if (!nodes.length) return "（空图）";
  const head = nodes.slice(0, 6).map(nodeLabel);
  return nodes.length > 6 ? `${head.join(" → ")} → …（共 ${nodes.length} 个）` : head.join(" → ");
}

/** data 里字段名 → 中文，用于「改了哪些字段」那一行 */
const FIELD_LABEL: Record<string, string> = {
  title: "节点名",
  language: "语言",
  code: "代码",
  model: "模型",
  prompt: "提示词",
  system_prompt: "系统提示词",
  temperature: "温度",
  max_tokens: "最大长度",
  url: "地址",
  method: "方法",
  headers: "请求头",
  params: "查询参数",
  body: "请求体",
  body_type: "请求体类型",
  response_key: "取值路径",
  auth: "鉴权",
  source: "调用来源",
  server_id: "MCP 服务器",
  server_name: "MCP 服务器",
  tool_id: "MCP 工具",
  tool_name: "MCP 工具",
  arguments: "工具参数",
  skill_id: "技能包",
  skill_name: "技能包",
  execution_mode: "执行方式",
  script_path: "技能脚本",
  script_args: "脚本参数",
  variables: "变量",
  outputs: "输出变量",
  cases: "条件分支",
  template: "模板",
  kb_id: "知识库",
  query: "查询语句",
  top_k: "返回条数",
  score_threshold: "相似度阈值",
  max_chars: "最大字数",
  items: "数组输入",
  subgraph: "子图",
  concurrency: "并发",
  error_policy: "失败策略",
  target: "目标变量",
  action: "操作",
  value: "值",
  classes: "分类",
  fields: "抽取字段",
  input: "输入",
  filter: "过滤",
  sort: "排序",
  limit: "条数",
  offset: "偏移",
  map_field: "提取字段",
  answer: "回复内容",
  stream: "流式推送",
  timeout: "超时",
  download_timeout: "下载超时",
  parse_timeout: "解析超时",
  continue_on_error: "失败继续",
};

/** 只把短标量原样展示（`语言 javascript → python3`）；对象/长文本只报字段名 */
function primitiveText(value: unknown): string | null {
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (value === "") return "（空）";
    return value.length <= 24 ? value : null;
  }
  return null;
}

function fieldDelta(before: Record<string, unknown>, after: Record<string, unknown>, key: string): string {
  const label = FIELD_LABEL[key] ?? key;
  const a = primitiveText(before[key]);
  const b = primitiveText(after[key]);
  return a !== null && b !== null ? `${label} ${a} → ${b}` : label;
}

interface GraphDiff {
  added: VersionNodeBrief[];
  removed: VersionNodeBrief[];
  /** `deltas` 已经格式化好（如「语言 javascript → python3」），渲染时直接用 */
  changed: { node: VersionNodeBrief; deltas: string[] }[];
  edgeDelta: number;
}

/** 按节点 id 对齐两份快照：新增 / 删除 / 改了配置。边只报数量增减。 */
function diffGraphs(current: GraphDSL | undefined, previous: GraphDSL | undefined): GraphDiff {
  const curNodes = current?.nodes ?? [];
  const prevNodes = previous?.nodes ?? [];
  const prevById = new Map(prevNodes.map((n) => [n.id, n]));
  const curById = new Map(curNodes.map((n) => [n.id, n]));
  const toBrief = (n: (typeof curNodes)[number]): VersionNodeBrief => ({
    id: n.id,
    type: n.type,
    title: String((n.data as Record<string, unknown> | undefined)?.title || ""),
  });
  const changed: GraphDiff["changed"] = [];
  for (const node of curNodes) {
    const before = prevById.get(node.id);
    if (!before) continue;
    const a = (before.data ?? {}) as Record<string, unknown>;
    const b = (node.data ?? {}) as Record<string, unknown>;
    const deltas = [...new Set([...Object.keys(a), ...Object.keys(b)])]
      // JSON 串比一次就够，省得手写深比较漏字段
      .filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]))
      .map((key) => fieldDelta(a, b, key));
    if (deltas.length) changed.push({ node: toBrief(node), deltas });
  }
  return {
    added: curNodes.filter((n) => !prevById.has(n.id)).map(toBrief),
    removed: prevNodes.filter((n) => !curById.has(n.id)).map(toBrief),
    changed,
    edgeDelta: (current?.edges?.length ?? 0) - (previous?.edges?.length ?? 0),
  };
}

/** 一个节点的关键配置摘要，如「语言 python3 · 输出 n」 */
function nodeConfigSummary(type: string, data: Record<string, unknown>): string {
  const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const names = (value: unknown) =>
    list(value)
      .map((item) => text((item as Record<string, unknown> | undefined)?.name))
      .filter(Boolean);
  const join = (parts: string[]) => parts.filter(Boolean).join(" · ") || "无额外配置";

  switch (type) {
    case "start": {
      const vars = names(data.variables);
      return vars.length ? `输入变量 ${vars.join("、")}` : "无输入变量";
    }
    case "end": {
      const outs = names(data.outputs);
      return outs.length ? `输出 ${outs.join("、")}` : "无输出";
    }
    case "llm":
      return join([
        `模型 ${text(data.model) || "未选"}`,
        text(data.prompt) ? `提示词 ${truncate(text(data.prompt), 28)}` : "",
      ]);
    case "code":
      return join([
        `语言 ${text(data.language) || "python3"}`,
        names(data.outputs).length ? `输出 ${names(data.outputs).join("、")}` : "",
      ]);
    case "http_request":
      return `${text(data.method) || "GET"} ${text(data.url) || "未填地址"}`;
    case "tool_call": {
      const source = text(data.source);
      if (source === "mcp") {
        return join([`MCP ${text(data.server_name) || "未选服务器"}`, text(data.tool_name) || "未选工具"]);
      }
      if (source === "skill") {
        if (text(data.execution_mode) === "script") {
          return join([`技能 ${text(data.skill_name) || "未选技能"}`, `脚本 ${text(data.script_path) || "未选脚本"}`]);
        }
        return join([`技能 ${text(data.skill_name) || "未选技能"}`, text(data.model) || "未选模型"]);
      }
      return join([text(data.name) || "工具", `${text(data.method) || "GET"} ${text(data.url) || "未填地址"}`]);
    }
    case "knowledge_retrieval":
      return join([
        data.kb_id ? `知识库 #${text(data.kb_id)}` : "未选知识库",
        data.top_k ? `返回 ${text(data.top_k)} 条` : "",
      ]);
    case "if_else":
      return `${list(data.cases).length} 个条件分支`;
    case "variable_aggregator":
      return `${list(data.variables).length} 个待聚合变量`;
    case "template":
      return `模板 ${text(data.template).length} 字`;
    case "iteration":
      return join([
        `${list((data.subgraph as Record<string, unknown> | undefined)?.nodes).length} 个步骤`,
        `并发 ${text(data.concurrency) || "默认"}`,
      ]);
    case "variable_assigner":
      return join([`目标 ${text(data.target) || "未选"}`, text(data.action) || "overwrite"]);
    case "question_classifier":
      return `${list(data.classes).length} 个分类`;
    case "parameter_extractor":
      return `${list(data.fields).length} 个抽取字段`;
    case "document_extractor":
      return text(data.url) || "未填文档地址";
    case "list_operator":
      return join([
        data.filter ? "有过滤" : "",
        data.sort ? "有排序" : "",
        data.limit ? `取前 ${text(data.limit)} 条` : "",
      ]);
    case "answer":
      return text(data.answer) ? `回复「${truncate(text(data.answer), 28)}」` : "回复内容为空";
    default: {
      const keys = Object.keys(data).filter((key) => key !== "title" && key !== "continue_on_error");
      return keys.length ? `${keys.length} 项配置` : "无额外配置";
    }
  }
}

// ---------------- 组件 ----------------

export default function VersionHistoryDialog({ onRollback }: { onRollback: (version: number) => Promise<void> }) {
  const open = useWorkflowStore((s) => s.historyOpen);
  const setOpen = useWorkflowStore((s) => s.setHistoryOpen);
  const workflowId = useWorkflowStore((s) => s.workflowId);

  const [versions, setVersions] = useState<WorkflowVersion[] | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, WorkflowVersionDetail>>({});
  const [loadingDetail, setLoadingDetail] = useState<number | null>(null);
  const [rollingBack, setRollingBack] = useState<number | null>(null);

  // 每次打开都重新拉一遍列表（别的工作流 / 新发布的版本都可能在这次之前变化）
  useEffect(() => {
    if (!open || !workflowId) return;
    let alive = true;
    setVersions(null);
    setError("");
    setExpanded(null);
    setDetails({});
    listWorkflowVersions(workflowId)
      .then((list) => {
        if (alive) setVersions(list);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setVersions([]);
        setError(err instanceof Error ? err.message : "加载版本历史失败");
      });
    return () => {
      alive = false;
    };
  }, [open, workflowId]);

  const toggle = async (target: WorkflowVersion, previous: WorkflowVersion | undefined) => {
    if (expanded === target.version) {
      setExpanded(null);
      return;
    }
    setExpanded(target.version);
    if (!workflowId) return;
    // 展开要拿两份：本版（看配置）+ 上一版（做对比）。都已缓存就直接用。
    const missing = [target, previous].filter(
      (v): v is WorkflowVersion => Boolean(v) && !details[v!.version],
    );
    if (!missing.length) return;
    setLoadingDetail(target.version);
    setError("");
    try {
      const fetched = await Promise.all(missing.map((v) => getWorkflowVersion(workflowId, v.version)));
      setDetails((prev) => {
        const next = { ...prev };
        missing.forEach((v, i) => {
          next[v.version] = fetched[i];
        });
        return next;
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "加载版本详情失败");
    } finally {
      setLoadingDetail(null);
    }
  };

  const doRollback = async (version: number) => {
    setRollingBack(version);
    try {
      await onRollback(version);
    } finally {
      setRollingBack(null);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
        <Dialog.Content
          // 标题下面不再放说明文字，显式声明「没有描述」以免 Radix 在控制台告警
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[80vh] w-[min(680px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none dark:bg-[#131c28]"
        >
          {/* 标题独占头部：说明文案已去掉，底部留 2px 让标题和第一条版本行之间不贴太紧 */}
          <div className="shrink-0 px-6 pb-0.5 pt-5">
            <Dialog.Title className="text-lg font-semibold text-slate-800 dark:text-stone-100">版本历史</Dialog.Title>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            {versions === null && (
              <p className="py-8 text-center text-[13px] text-slate-400 dark:text-stone-500">加载中…</p>
            )}
            {versions?.length === 0 && !error && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-white/10">
                <p className="text-sm font-medium text-slate-500 dark:text-stone-400">还没有发布过版本</p>
                <p className="text-[13px] leading-5 text-slate-400 dark:text-stone-500">
                  点顶栏「发布」会把当前草稿存成一个版本，之后就能在这里回滚。
                </p>
              </div>
            )}

            <div className="space-y-2.5">
              {versions?.map((v, i) => {
                const previous = versions[i + 1];
                const isOpen = expanded === v.version;
                const detail = details[v.version];
                const prevDetail = previous ? details[previous.version] : undefined;
                const diff = detail && previous ? diffGraphs(detail.graph_dsl, prevDetail?.graph_dsl) : null;
                return (
                  <div
                    key={v.id}
                    className={`rounded-xl border bg-slate-50/50 dark:bg-white/[0.03] ${
                      isOpen
                        ? "border-slate-300 dark:border-white/20"
                        : "border-slate-200/70 dark:border-white/10"
                    }`}
                  >
                    <div className="flex items-start gap-3 p-3">
                      <span className="mt-0.5 shrink-0 rounded-lg bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                        v{v.version}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
                          {v.note || `${v.node_count} 个节点 · ${v.edge_count} 条连线`}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-400 dark:text-stone-500">
                          {new Date(v.created_at).toLocaleString("zh-CN")}
                        </p>
                        <p className="mt-1 truncate font-mono text-xs text-slate-500 dark:text-stone-400">
                          {chainOf(v.nodes)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void toggle(v, previous)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                        >
                          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          {isOpen ? "收起" : "展开"}
                        </button>
                        <button
                          type="button"
                          disabled={rollingBack !== null}
                          onClick={() => void doRollback(v.version)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {rollingBack === v.version ? "回滚中…" : "回滚"}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="border-t border-slate-200/70 px-3 pb-3 pt-2.5 dark:border-white/10">
                        {loadingDetail === v.version && (
                          <p className="py-3 text-center text-xs text-slate-400 dark:text-stone-500">加载详情…</p>
                        )}
                        {loadingDetail !== v.version && !detail && (
                          <p className="py-3 text-center text-xs text-slate-400 dark:text-stone-500">详情不可用</p>
                        )}

                        {detail && (
                          <div className="space-y-3">
                            {diff && <DiffBlock diff={diff} previousVersion={previous?.version} />}

                            <div>
                              <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-stone-400">
                                节点清单（{detail.node_count} 个）
                              </p>
                              <ul className="space-y-1">
                                {(detail.graph_dsl?.nodes ?? []).map((node) => {
                                  const brief: VersionNodeBrief = {
                                    id: node.id,
                                    type: node.type,
                                    title: String((node.data as Record<string, unknown> | undefined)?.title || ""),
                                  };
                                  return (
                                    <li key={node.id} className="flex items-baseline gap-2 text-[13px] leading-5">
                                      <span className="shrink-0 font-medium text-slate-700 dark:text-stone-200">
                                        {nodeLabel(brief)}
                                      </span>
                                      <span className="min-w-0 flex-1 truncate text-slate-500 dark:text-stone-400">
                                        {nodeConfigSummary(node.type, (node.data ?? {}) as Record<string, unknown>)}
                                      </span>
                                      <span className="shrink-0 font-mono text-[11px] text-slate-300 dark:text-stone-600">
                                        {node.id}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>

                            {detail.global_variables.length > 0 && (
                              <div>
                                <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-stone-400">
                                  全局变量（{detail.global_variables.length} 个）
                                </p>
                                <p className="font-mono text-[13px] leading-5 text-slate-600 dark:text-stone-300">
                                  {detail.global_variables.join("、")}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {error && (
              <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-[13px] leading-5 text-red-600 dark:bg-red-500/10 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end border-t border-slate-100 px-6 py-4 dark:border-white/10">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13px] font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 active:scale-[0.97] dark:border-white/10 dark:bg-white/[0.06] dark:text-stone-300 dark:shadow-none dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" /> 关闭
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** 「与上一版相比」区块：新增 / 删除 / 改了配置 / 连线增减 */
function DiffBlock({ diff, previousVersion }: { diff: GraphDiff; previousVersion?: number }) {
  const { added, removed, changed, edgeDelta } = diff;
  const nothing = !added.length && !removed.length && !changed.length && edgeDelta === 0;

  return (
    <div className="rounded-xl border border-slate-200/70 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.02]">
      <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-stone-400">
        与 v{previousVersion} 相比
      </p>
      {nothing ? (
        <p className="text-[13px] leading-5 text-slate-500 dark:text-stone-400">图结构与配置完全一致</p>
      ) : (
        <ul className="space-y-1 text-[13px] leading-5">
          {added.map((node) => (
            <li key={`a-${node.id}`} className="text-emerald-600 dark:text-emerald-400">
              + 新增节点 {nodeLabel(node)}
            </li>
          ))}
          {removed.map((node) => (
            <li key={`r-${node.id}`} className="text-red-600 dark:text-red-400">
              − 删除节点 {nodeLabel(node)}
            </li>
          ))}
          {changed.map(({ node, deltas }) => (
            <li key={`c-${node.id}`} className="text-amber-600 dark:text-amber-400">
              ~ 修改配置 {nodeLabel(node)}（{deltas.slice(0, 3).join("、")}
              {deltas.length > 3 ? ` 等 ${deltas.length} 项` : ""}）
            </li>
          ))}
          {edgeDelta !== 0 && (
            <li className="text-slate-500 dark:text-stone-400">
              {edgeDelta > 0 ? `+ 连线增加 ${edgeDelta} 条` : `− 连线减少 ${-edgeDelta} 条`}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
