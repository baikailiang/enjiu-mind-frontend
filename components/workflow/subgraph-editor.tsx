"use client";

/**
 * 迭代节点的子图可视化编辑器（步骤卡模式）。
 *
 * 子图在绝大多数场景里就是一条**线性流水线**：拿到 item/index → 逐步转换 →
 * 输出。这里按「步骤卡」呈现这条流水线，取代原先只能整段贴 JSON 的文本框：
 * 每张卡是一种节点（模板 / 代码 / LLM），可增删、上移下移；首尾的 start/end
 * 固定并自动接线，用户完全不接触 DSL。
 *
 * 与后端契约完全一致（buildSubgraph 产出的就是可被 parse_graph 校验的图）：
 * - start 节点声明 item（元素）/ index（序号）两个输入变量；
 * - end 节点的输出自动引用最后一个步骤的主输出；
 * - 步骤节点 id 为 sub_step_N，引用写作 {{#sub_step_N.output#}} 等。
 *
 * 兼容策略：读取已有子图时按线性链解析；遇到本编辑器表达不了的结构
 * （分支连线、其它节点类型、非链状）自动切到「JSON 模式」并说明原因，
 * 原数据不丢——高级用户仍可直接编辑 JSON。
 */
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowDown, ArrowUp, Braces, LayoutTemplate, Plus, Sparkles, Terminal, X } from "lucide-react";

import {
  HINT_FONT,
  HINT_TONE,
  IconButton,
  Label,
  Section,
  Select,
  TextArea,
  TextInput,
  VarRefInput,
} from "@/components/workflow/controls";
import { LlmModelPicker } from "@/components/workflow/llm-model-picker";

/**
 * 代码步骤的编辑器与「代码执行」节点面板完全一致（同一个 CodeMirror 组件）。
 * 同样按需加载、不走 SSR：CodeMirror 只在客户端初始化。
 */
const CodeEditor = dynamic(() => import("@/components/workflow/code-editor"), {
  ssr: false,
  loading: () => (
    <div className={`flex h-[160px] items-center justify-center rounded-xl border border-slate-700 bg-[#1e1e1e] text-slate-400 ${HINT_FONT}`}>
      加载代码编辑器…
    </div>
  ),
});

/** 步骤卡支持的节点类型（迭代转换的常用三件套，覆盖绝大多数流水线） */
type StepKind = "template" | "code" | "llm";

interface Step {
  kind: StepKind;
  // template：Jinja 模板 + 绑定变量
  template?: string;
  bindings?: { name: string; value: string }[];
  // code：语言 + 源码 + 输出名
  language?: string;
  code?: string;
  outputs?: { name: string }[];
  // llm：模型中心选择 + 提示词（模型字段直接挂在 step 上，喂给 LlmModelPicker）
  prompt?: string;
  systemPrompt?: string;
  // 模型中心字段（llm 用；provider/model/model_type/api_key/api_base 平铺）
  model?: string;
  provider?: string;
  model_type?: string;
}

/** 编辑器内部的可编辑模型：步骤列表 + end 输出名 */
interface Editable {
  steps: Step[];
  outputName: string;
}

type SubgraphNode = {
  id: string;
  type: string;
  data: Record<string, unknown>;
};
type Subgraph = {
  version?: string;
  nodes: SubgraphNode[];
  edges: { id: string; source: string; target: string; sourceHandle?: string | null }[];
  features?: Record<string, unknown>;
};

/** 各步骤类型的主输出变量名（end 的引用与「可用变量」提示都用它） */
function primaryOutput(step: Step): string {
  if (step.kind === "template") return "output";
  if (step.kind === "code") return step.outputs?.find((o) => o.name)?.name || "output";
  return "text";
}

const STEP_KIND_OPTIONS = [
  { value: "template", label: "模板转换" },
  { value: "code", label: "代码执行" },
  { value: "llm", label: "LLM" },
] as const;

const STEP_ICON: Record<StepKind, typeof LayoutTemplate> = {
  template: LayoutTemplate,
  code: Terminal,
  llm: Sparkles,
};

/** step_n 的主输出引用，如 {{#sub_step_1.output#}} */
function stepRef(index: number, step: Step): string {
  return `{{#sub_step_${index + 1}.${primaryOutput(step)}#}}`;
}

/** 解析已有子图。返回 null 表示「本编辑器表达不了」，调用方回落 JSON 模式 */
function parseSubgraph(sub: Subgraph | null | undefined): Editable | null {
  if (!sub || !Array.isArray(sub.nodes) || sub.nodes.length === 0) {
    return { steps: [], outputName: "out" };
  }
  const start = sub.nodes.find((n) => n.type === "start");
  const ends = sub.nodes.filter((n) => n.type === "end");
  if (!start || ends.length !== 1) return null;
  if (sub.edges.some((e) => e.sourceHandle)) return null; // 带分支的子图

  // 沿链走：从 start 出发每步恰好一条出边，直到 end
  const outEdges = new Map<string, Subgraph["edges"]>();
  for (const e of sub.edges) {
    const list = outEdges.get(e.source) ?? [];
    list.push(e);
    outEdges.set(e.source, list);
  }
  const steps: Step[] = [];
  let cur: string | undefined = start.id;
  while (cur) {
    const outs: Subgraph["edges"] | undefined = outEdges.get(cur);
    if (!outs || outs.length > 1) return null; // 分叉或断链
    const next: string | undefined = outs[0]?.target;
    if (!next) return null; // 链断了（比如中间节点没有出边）
    const node = sub.nodes.find((n) => n.id === next);
    if (!node) return null;
    if (node.type === "end") {
      const output = (node.data.outputs as { name?: string; value?: string }[]) || [];
      const name = output[0]?.name || "out";
      return { steps, outputName: name };
    }
    if (node.type === "template") {
      steps.push({
        kind: "template",
        template: String(node.data.template || ""),
        bindings: ((node.data.variables as { name?: string; value?: string }[]) || []).map((v) => ({
          name: String(v.name || ""),
          value: String(v.value ?? ""),
        })),
      });
    } else if (node.type === "code") {
      steps.push({
        kind: "code",
        language: String(node.data.language || "python3"),
        code: String(node.data.code || ""),
        outputs: ((node.data.outputs as { name?: string }[]) || []).map((o) => ({ name: String(o.name || "") })),
      });
    } else if (node.type === "llm") {
      steps.push({
        kind: "llm",
        prompt: String(node.data.prompt || ""),
        systemPrompt: String(node.data.system_prompt || ""),
        model: String(node.data.model || ""),
        provider: String(node.data.provider || ""),
        model_type: String(node.data.model_type || ""),
      });
    } else {
      return null; // 其它节点类型：JSON 模式
    }
    cur = next;
    if (steps.length > 20) return null; // 防御：环链
  }
  return null;
}

/** 把步骤模型编回完整子图 DSL（与后端 parse_graph 的校验规则对齐） */
function buildSubgraph(edit: Editable): Subgraph {
  const nodes: SubgraphNode[] = [
    {
      id: "sub_start",
      type: "start",
      data: {
        variables: [
          { name: "item", type: "string", required: true },
          { name: "index", type: "number", required: true },
        ],
      },
    },
  ];
  const edges: Subgraph["edges"] = [];
  let prev = "sub_start";
  edit.steps.forEach((step, i) => {
    const id = `sub_step_${i + 1}`;
    if (step.kind === "template") {
      nodes.push({
        id,
        type: "template",
        data: {
          template: step.template || "",
          // 不能按 name 过滤：刚点「添加绑定」的新行名字还是空的，过滤掉就等于
          // 这次点击被丢弃 —— 父组件重新 parse 后行会消失，表现为「点了没反应」。
          variables: step.bindings || [],
        },
      });
    } else if (step.kind === "code") {
      nodes.push({
        id,
        type: "code",
        data: {
          language: step.language || "python3",
          code: step.code || "",
          // 同上：空名字的新行必须留在 DSL 里，否则「添加」按钮点了立刻被丢掉
          outputs: step.outputs || [],
        },
      });
    } else {
      nodes.push({
        id,
        type: "llm",
        data: {
          provider: step.provider || "",
          model: step.model || "",
          model_type: step.model_type || "",
          api_key: "",
          api_base: "",
          system_prompt: step.systemPrompt || "",
          prompt: step.prompt || "",
          temperature: 0.3,
          stream: false,
        },
      });
    }
    edges.push({ id: `sub_e_${i + 1}`, source: prev, target: id, sourceHandle: null });
    prev = id;
  });
  const last = edit.steps[edit.steps.length - 1];
  nodes.push({
    id: "sub_end",
    type: "end",
    data: {
      outputs: [
        { name: edit.outputName || "out", value: last ? stepRef(edit.steps.length - 1, last) : "" },
      ],
    },
  });
  edges.push({ id: "sub_e_end", source: prev, target: "sub_end", sourceHandle: null });
  return { version: "1.0", nodes, edges, features: {} };
}

/** 某步骤可引用的上游变量（item/index + 前序步骤主输出） */
function availableRefs(steps: Step[], upto: number): { label: string; ref: string }[] {
  const refs = [
    { label: "item（当前元素）", ref: "{{#sub_start.item#}}" },
    { label: "index（序号）", ref: "{{#sub_start.index#}}" },
  ];
  for (let i = 0; i < upto; i += 1) {
    refs.push({ label: `步骤${i + 1} · ${primaryOutput(steps[i])}`, ref: stepRef(i, steps[i]) });
  }
  return refs;
}

function StepCard({
  step,
  index,
  total,
  refs,
  onChange,
  onMove,
  onRemove,
}: {
  step: Step;
  index: number;
  total: number;
  refs: { label: string; ref: string }[];
  onChange: (next: Step) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const Icon = STEP_ICON[step.kind];
  const refHint = refs.map((r) => r.ref).join("  ");
  return (
    <div className="rounded-xl border border-cyan-100 bg-cyan-50/40 p-3 dark:border-cyan-500/25 dark:bg-cyan-500/10">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300">
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="text-xs font-semibold text-cyan-800 dark:text-cyan-300">步骤 {index + 1}</span>
        <div className="w-32">
          <Select
            value={step.kind}
            onChange={(kind) => onChange({ kind: kind as StepKind })}
            options={STEP_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          />
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          <IconButton onClick={() => onMove(-1)} title="上移" disabled={index === 0}>
            <ArrowUp className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton onClick={() => onMove(1)} title="下移" disabled={index === total - 1}>
            <ArrowDown className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton onClick={onRemove} title="删除步骤">
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      </div>

      <div className="mt-2.5 space-y-2">
        {step.kind === "template" && (
          <>
            <div>
              <Label hint="Jinja 语法，用绑定的变量名占位">模板</Label>
              <TextArea
                rows={2}
                mono
                value={step.template || ""}
                onChange={(template) => onChange({ ...step, template })}
                placeholder="第 {{ i }} 项：{{ it }}"
              />
            </div>
            <div className="space-y-1.5">
              <Label hint="把上面的 {{ 名字 }} 绑定到子图变量">变量绑定</Label>
              {(step.bindings || []).map((b, bi) => (
                <div key={bi} className="flex items-center gap-1.5">
                  <div className="w-24 shrink-0">
                    <TextInput
                      mono
                      value={b.name}
                      placeholder="名字"
                      onChange={(name) => {
                        const bindings = [...(step.bindings || [])];
                        bindings[bi] = { ...b, name };
                        onChange({ ...step, bindings });
                      }}
                    />
                  </div>
                  <div className="flex-1">
                    <TextInput
                      mono
                      value={b.value}
                      placeholder="{{#sub_start.item#}}"
                      onChange={(value) => {
                        const bindings = [...(step.bindings || [])];
                        bindings[bi] = { ...b, value };
                        onChange({ ...step, bindings });
                      }}
                    />
                  </div>
                  <IconButton
                    title="删除绑定"
                    onClick={() => onChange({ ...step, bindings: (step.bindings || []).filter((_, j) => j !== bi) })}
                  >
                    <X className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
              ))}
              <button
                type="button"
                onClick={() => onChange({ ...step, bindings: [...(step.bindings || []), { name: "", value: "" }] })}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-cyan-300/70 px-2 py-1 text-[11px] text-cyan-700 hover:bg-cyan-50 dark:border-cyan-500/30 dark:text-cyan-300 dark:hover:bg-cyan-500/10"
              >
                <Plus className="h-3 w-3" /> 添加绑定
              </button>
            </div>
          </>
        )}

        {step.kind === "code" && (
          <>
            <div className="w-32">
              <Label>语言</Label>
              <Select
                value={step.language || "python3"}
                onChange={(language) => onChange({ ...step, language })}
                options={[
                  { value: "python3", label: "Python" },
                  { value: "javascript", label: "JavaScript" },
                ]}
              />
            </div>
            <div>
              <Label hint="定义 main(variables) 并返回 dict">代码</Label>
              <CodeEditor
                value={step.code || ""}
                onChange={(code) => onChange({ ...step, code })}
                language={step.language === "javascript" ? "javascript" : "python3"}
              />
            </div>
            <div>
              <Label hint="main 返回的键，供后续步骤与输出引用">输出变量</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {(step.outputs || [{ name: "output" }]).map((o, oi) => (
                  <div key={oi} className="flex items-center gap-1">
                    <div className="w-28">
                      <TextInput
                        mono
                        value={o.name}
                        placeholder="output"
                        onChange={(name) => {
                          const outputs = [...(step.outputs || [{ name: "output" }])];
                          outputs[oi] = { name };
                          onChange({ ...step, outputs });
                        }}
                      />
                    </div>
                    {(step.outputs || []).length > 1 && (
                      <IconButton
                        title="删除"
                        onClick={() => onChange({ ...step, outputs: (step.outputs || []).filter((_, j) => j !== oi) })}
                      >
                        <X className="h-3.5 w-3.5" />
                      </IconButton>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => onChange({ ...step, outputs: [...(step.outputs || [{ name: "output" }]), { name: "" }] })}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-cyan-300/70 px-2 py-1 text-[11px] text-cyan-700 hover:bg-cyan-50 dark:border-cyan-500/30 dark:text-cyan-300 dark:hover:bg-cyan-500/10"
                >
                  <Plus className="h-3 w-3" /> 添加
                </button>
              </div>
            </div>
          </>
        )}

        {step.kind === "llm" && (
          <>
            <LlmModelPicker
              data={step as unknown as Record<string, unknown>}
              onChange={(patch) => onChange({ ...step, ...patch })}
            />
            <div>
              <Label hint="对每个元素执行的提示词">提示词</Label>
              <TextArea
                rows={3}
                value={step.prompt || ""}
                onChange={(prompt) => onChange({ ...step, prompt })}
                placeholder="把下面这条内容翻译成英文：{{#sub_start.item#}}"
              />
            </div>
            <div>
              <Label>系统提示词</Label>
              <TextArea
                rows={2}
                value={step.systemPrompt || ""}
                onChange={(systemPrompt) => onChange({ ...step, systemPrompt })}
                placeholder="可选"
              />
            </div>
          </>
        )}

        <p className="rounded-lg bg-cyan-100/50 px-2 py-1.5 font-mono text-[10px] leading-4 text-cyan-800/80 dark:bg-cyan-500/10 dark:text-cyan-300/80">
          可引用：{refHint}
        </p>
      </div>
    </div>
  );
}

export function SubgraphEditor({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (subgraph: unknown) => void;
}) {
  const sub = value as Subgraph | undefined;
  const parsed = useMemo(() => parseSubgraph(sub), [sub]);
  /** null = 现有结构编辑器表达不了（或用户主动切换），走 JSON 模式 */
  const [jsonMode, setJsonMode] = useState(false);

  const editable: Editable = parsed ?? { steps: [], outputName: "out" };

  function commit(next: Editable) {
    onChange(buildSubgraph(next));
  }

  // 编辑器表达不了的结构：默认进 JSON 模式并说明原因（数据原样保留）
  if (parsed === null && !jsonMode) {
    return (
      <div className="space-y-2">
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          当前子图包含可视化编辑器表达不了的结构（分支连线或其它节点类型），已切换到 JSON 模式；内容原样保留。
        </p>
        <TextArea
          rows={12}
          mono
          value={JSON.stringify(sub ?? {}, null, 2)}
          onChange={(text) => {
            try {
              onChange(JSON.parse(text));
            } catch {
              // 解析失败保留旧值（与原 JSON 编辑行为一致）
            }
          }}
        />
      </div>
    );
  }

  if (jsonMode) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setJsonMode(false)}
          className="text-xs text-brand-600 hover:underline dark:text-brand-300"
        >
          ← 返回可视化编辑
        </button>
        <TextArea
          rows={12}
          mono
          value={JSON.stringify(sub ?? {}, null, 2)}
          onChange={(text) => {
            try {
              onChange(JSON.parse(text));
            } catch {
              // 解析失败保留旧值
            }
          }}
        />
      </div>
    );
  }

  const last = editable.steps[editable.steps.length - 1];

  return (
    <div className="space-y-2.5">
      {/* 固定的开始说明 */}
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
        <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          开始
        </span>
        <span className={`font-mono ${HINT_FONT} ${HINT_TONE.hint}`}>
          item（当前元素） · index（序号）
        </span>
      </div>

      {/* 步骤卡 */}
      {editable.steps.map((step, i) => (
        <StepCard
          key={i}
          step={step}
          index={i}
          total={editable.steps.length}
          refs={availableRefs(editable.steps, i)}
          onChange={(next) => {
            const steps = [...editable.steps];
            steps[i] = next;
            commit({ ...editable, steps });
          }}
          onMove={(dir) => {
            const steps = [...editable.steps];
            const j = i + dir;
            if (j < 0 || j >= steps.length) return;
            [steps[i], steps[j]] = [steps[j], steps[i]];
            commit({ ...editable, steps });
          }}
          onRemove={() => commit({ ...editable, steps: editable.steps.filter((_, j) => j !== i) })}
        />
      ))}

      {/* 添加步骤 */}
      <div className="flex flex-wrap gap-1.5">
        {STEP_KIND_OPTIONS.map((o) => {
          const Icon = STEP_ICON[o.value];
          return (
            <button
              key={o.value}
              type="button"
              onClick={() => {
                const steps = [...editable.steps];
                if (o.value === "template") steps.push({ kind: "template", template: "", bindings: [{ name: "it", value: "{{#sub_start.item#}}" }] });
                else if (o.value === "code") steps.push({ kind: "code", language: "python3", code: "", outputs: [{ name: "output" }] });
                else steps.push({ kind: "llm", prompt: "", systemPrompt: "" });
                commit({ ...editable, steps });
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-cyan-300/70 px-2.5 py-1.5 text-xs text-cyan-700 transition-colors hover:border-cyan-400 hover:bg-cyan-50 dark:border-cyan-500/30 dark:text-cyan-300 dark:hover:bg-cyan-500/10"
            >
              <Icon className="h-3.5 w-3.5" />
              添加{o.label}
            </button>
          );
        })}
      </div>

      {/* 固定的结束说明 + 输出名。
          引用串单独占一行并允许换行：原先塞在输入框右边，剩余宽度不够时被
          truncate 成省略号，用户看不到完整的 = {{#...}} 到底是什么。 */}
      <div className="rounded-xl border border-slate-200 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-white/10 dark:text-stone-400">
            结束
          </span>
          {last ? (
            <>
              <span className="text-[11px] text-slate-500 dark:text-stone-400">输出名</span>
              <div className="w-24">
                <TextInput
                  mono
                  value={editable.outputName}
                  placeholder="out"
                  onChange={(outputName) => commit({ ...editable, outputName })}
                />
              </div>
            </>
          ) : (
            <span className={`${HINT_FONT} ${HINT_TONE.hint}`}>
              添加至少一个步骤后，每项的输出会聚合为 results 数组
            </span>
          )}
        </div>
        {last && (
          <p
            title={`= ${stepRef(editable.steps.length - 1, last)}（每项结果聚合为 results 数组）`}
            className={`mt-1.5 break-all font-mono leading-4 ${HINT_FONT} ${HINT_TONE.meta}`}
          >
            = {stepRef(editable.steps.length - 1, last)}（每项结果聚合为 results 数组）
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => setJsonMode(true)}
        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-brand-600 dark:text-stone-500 dark:hover:text-brand-300"
      >
        <Braces className="h-3 w-3" />
        JSON 模式
      </button>
    </div>
  );
}
