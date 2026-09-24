"use client";

/**
 * 各节点类型的配置面板（在右侧 Drawer 中展示）。
 */
import { useEffect, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import type { UpstreamVarSource } from "@/types/workflow";
import type { AiModel } from "@/types/model";
import type { PanelProps } from "@/components/workflow/controls";
import {
  IconButton,
  KeyValueRow,
  Label,
  NamedValueRow,
  SecretInput,
  Section,
  Select,
  Switch,
  TextArea,
  TextInput,
  VarRefInput,
  useListHelper,
} from "@/components/workflow/controls";
import { CONDITION_OPERATORS, LLM_PROVIDERS, START_TRIGGER_OPTIONS, startDefaultVariables, startTriggerOf } from "@/components/workflow/constants";
import { globalVariablesOf, useWorkflowStore } from "@/components/workflow/store";
import type {
  AggregatorData,
  CaseItem,
  CodeData,
  ConditionItem,
  EndData,
  HttpData,
  IfElseData,
  LlmData,
  NamedValueItem,
  StartData,
  TemplateData,
  VarDecl,
} from "@/types/workflow";

const VAR_TYPE_OPTIONS = [
  { value: "string", label: "字符串" },
  { value: "number", label: "数字" },
  { value: "object", label: "对象 (JSON)" },
];

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => ({ value: m, label: m }));
const HTTP_BODY_TYPES = [
  { value: "none", label: "无" },
  { value: "json", label: "JSON" },
  { value: "form", label: "表单" },
  { value: "raw", label: "原始文本" },
];

function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 py-2 text-[13px] text-slate-500 transition hover:border-brand-400 hover:bg-brand-50 hover:text-brand-600 dark:border-white/15 dark:text-stone-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
    >
      <Plus className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

function ContinueOnError({ data, onChange }: { data: Record<string, unknown>; onChange: (patch: Record<string, unknown>) => void }) {
  return (
    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-white/10">
      <Switch
        checked={data.continue_on_error === true}
        onChange={(v) => onChange({ continue_on_error: v })}
        label="失败时继续执行下游节点"
      />
    </div>
  );
}

/** LLM 连接配置共享块（LLM/分类器/提取器复用） */
function LlmConfigFields({ data, onChange, withTemperature }: {
  data: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  withTemperature?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <Label>模型提供商</Label>
        <Select value={String(data.provider || "qwen")} onChange={(provider) => onChange({ provider })} options={LLM_PROVIDERS} />
      </div>
      <div>
        <Label>模型</Label>
        <TextInput value={String(data.model || "")} onChange={(model) => onChange({ model })} placeholder="qwen-plus" mono />
      </div>
      <div>
        <Label hint="留空用服务端环境变量">API Key</Label>
        <SecretInput value={String(data.api_key || "")} onChange={(api_key) => onChange({ api_key })} />
      </div>
      <div>
        <Label hint="留空用厂商默认">API Base</Label>
        <TextInput value={String(data.api_base || "")} onChange={(api_base) => onChange({ api_base })} mono />
      </div>
      {withTemperature && (
        <div>
          <Label>温度 {String(data.temperature ?? 0)}</Label>
          <input
            type="range" min={0} max={2} step={0.1}
            value={Number(data.temperature ?? 0)}
            onChange={(e) => onChange({ temperature: Number(e.target.value) })}
            className="w-full accent-brand-600 dark:accent-brand-500"
          />
        </div>
      )}
    </div>
  );
}

/** 模型中心目录缺失时的兜底标签（正常时用后端 /models/vendors 下发的 label） */
const LLM_MODEL_TYPE_FALLBACK_LABELS: Record<string, string> = {
  llm: "大语言模型",
  vlm: "视觉模型",
};

/**
 * LLM 节点的「模型」选择：提供商与模型都从模型中心选，不再手填 API Key / API Base。
 *
 * 只列出模型中心里启用的深度理解模型（llm）与视觉模型（vlm）。选中后写入
 * provider（厂商）+ model（模型名）+ model_type（后端按它去模型中心解析凭据），
 * 并清空节点上可能残留的 api_key / api_base。
 */
function LlmModelPicker({ data, onChange }: {
  data: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const [models, setModels] = useState<AiModel[]>([]);
  const [typeLabels, setTypeLabels] = useState<Record<string, string>>({});
  const [vendorLabels, setVendorLabels] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    let cancelled = false;
    import("@/lib/api").then(async (api) => {
      try {
        const [list, catalog] = await Promise.all([api.listModels(), api.getModelCatalog()]);
        if (cancelled) return;
        setModels(list.items || []);
        const types: Record<string, string> = {};
        const vendors: Record<string, string> = {};
        for (const t of catalog.model_types || []) {
          types[t.value] = t.label;
          for (const v of t.vendors || []) vendors[v.value] = v.label;
        }
        setTypeLabels(types);
        setVendorLabels(vendors);
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof api.ApiError ? err.message : "模型中心加载失败，请刷新重试");
      } finally {
        if (!cancelled) setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const usable = models.filter((m) => m.enabled && (m.model_type === "llm" || m.model_type === "vlm"));
  const groups = (["llm", "vlm"] as const)
    .map((type) => ({ type, items: usable.filter((m) => m.model_type === type) }))
    .filter((g) => g.items.length > 0);

  const provider = String(data.provider || "");
  const model = String(data.model || "");
  // 现有配置能在模型中心对上号才算已选；对不上（老工作流手填的配置）时提示重选
  const current = usable.find(
    (m) =>
      m.vendor === provider &&
      m.model_name === model &&
      (!data.model_type || data.model_type === m.model_type),
  );
  const typeLabel = (t: string) => typeLabels[t] || LLM_MODEL_TYPE_FALLBACK_LABELS[t] || t;

  if (loading) {
    return <p className="text-xs text-slate-400 dark:text-stone-500">正在从模型中心加载可选模型…</p>;
  }
  if (loadError) {
    return (
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
        {loadError}
      </p>
    );
  }
  if (groups.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 px-3 py-3 text-xs leading-5 text-slate-500 dark:border-white/15 dark:text-stone-400">
        模型中心还没有可用的模型：请先在「模型中心」添加大语言模型或视觉模型，再回到这里选择。
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {!current && (provider || model) && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
          当前配置的模型（{provider || "未设置厂商"} · {model || "未设置模型"}）不在模型中心，请从下面重新选择。
        </p>
      )}
      {groups.map((g) => (
        <div key={g.type}>
          <div className="mb-1.5 text-xs font-semibold text-slate-500 dark:text-stone-400">{typeLabel(g.type)}</div>
          <div className="space-y-1.5">
            {g.items.map((m) => {
              const active = current?.id === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  title={`使用「${m.name}」`}
                  onClick={() =>
                    onChange({ provider: m.vendor, model: m.model_name, model_type: m.model_type, api_key: "", api_base: "" })
                  }
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-brand-500 bg-brand-50 dark:border-brand-400/60 dark:bg-brand-500/15"
                      : "border-slate-200 bg-white hover:border-brand-300 hover:bg-brand-50 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15"
                  }`}
                >
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${active ? "border-brand-600 dark:border-brand-400" : "border-slate-300 dark:border-white/20"}`}>
                    {active && <span className="h-2 w-2 rounded-full bg-brand-600 dark:bg-brand-400" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-stone-200">{m.name}</span>
                  <span className="shrink-0 font-mono text-xs text-slate-400 dark:text-stone-500">{m.model_name}</span>
                  {m.is_default && (
                    <span className="shrink-0 rounded-full bg-brand-100 px-1.5 py-0.5 text-[11px] text-brand-700 dark:bg-brand-500/20 dark:text-brand-300">
                      默认
                    </span>
                  )}
                  <span className="shrink-0 text-xs text-slate-400 dark:text-stone-500">
                    {vendorLabels[m.vendor] || m.vendor}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------- 开始 ----------------
/**
 * 「选择开始节点」的候选列表（新建工作流的初始态，对应交互图 1）。
 *
 * 只展示 `START_TRIGGER_OPTIONS`：可用的（目前仅「用户输入」）点击即选定，
 * 节点随之变成正常配置（图 2/3）；不可用的如实置灰并说明原因，
 * 面板里同时保留图 1 要求的「选择开始节点」文案提示。
 */
function StartTriggerPicker({ vars, onPick }: {
  vars: VarDecl[];
  onPick: (patch: Record<string, unknown>) => void;
}) {
  return (
    <div>
      <Label hint="选定后可在这里配置它的输入参数">选择开始节点</Label>
      <div className="space-y-2">
        {START_TRIGGER_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={!opt.available}
              onClick={() =>
                onPick({
                  trigger: "user_input",
                  // 变量为空才补默认参数；已有人工配置时原样保留
                  variables: vars.length ? vars : startDefaultVariables(),
                })
              }
              title={opt.available ? `使用「${opt.label}」` : opt.reason}
              className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                opt.available
                  ? "border-slate-200 bg-white hover:border-brand-300 hover:bg-brand-50 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15"
                  : "cursor-not-allowed border-slate-100 bg-slate-50 opacity-60 dark:border-white/5 dark:bg-white/5"
              }`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${opt.available ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400" : "bg-slate-100 text-slate-400 dark:bg-white/10 dark:text-stone-500"}`}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-700 dark:text-stone-200">{opt.label}</span>
                <span className="block truncate text-xs text-slate-400 dark:text-stone-500">{opt.desc}</span>
                {!opt.available && opt.reason && (
                  <span className="mt-0.5 block text-[11px] text-amber-600 dark:text-amber-400">{opt.reason}</span>
                )}
              </span>
              {opt.available && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-stone-500" />}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-400 dark:text-stone-500">
        开始节点决定工作流如何被触发；选定后随时可以在画布上继续连线与配置下游节点。
      </p>
    </div>
  );
}

export function StartPanel({ data, onChange }: PanelProps) {
  const trigger = startTriggerOf(data);
  const vars = (data.variables as VarDecl[]) || [];
  const h = useListHelper<VarDecl>(vars, (next) => onChange({ variables: next }));

  // 还没选触发方式（新建工作流的初始态）：先给「选择开始节点」候选列表，
  // 选定后才进入下面的输入参数编辑 —— 两步构成完整的开始节点配置。
  if (trigger === null) {
    return <StartTriggerPicker vars={vars} onPick={onChange} />;
  }

  return (
    <div>
      <Label hint="运行工作流时由调用方传入">输入参数 Schema</Label>
      <div className="space-y-2">
        {vars.map((v, i) => (
          <div key={i} className="space-y-1.5 rounded-xl border border-slate-200 p-2 dark:border-white/10">
            <div className="flex items-center gap-1.5">
              <div className="flex-1">
                <TextInput
                  value={v.name}
                  placeholder="参数名（英文）"
                  onChange={(name) => h.update(i, { ...v, name })}
                />
              </div>
              <div className="w-24">
                <Select value={v.type || "string"} onChange={(t) => h.update(i, { ...v, type: t as VarDecl["type"] })} options={VAR_TYPE_OPTIONS} />
              </div>
              <IconButton onClick={() => h.remove(i)} title="删除">
                ×
              </IconButton>
            </div>
            {/* 必填 / 默认值 各自带标签、按两栏对齐。
                原先用 justify-between 把开关和输入框拉到两端：开关里的「必填」被挤成两行，
                而「默认值」只有 placeholder —— 一输入文字就再也看不出那一格是什么。 */}
            <div className="grid grid-cols-[auto_1fr] gap-x-4 border-t border-slate-100 pt-2.5 dark:border-white/10">
              <div>
                <Label>必填</Label>
                <Switch
                  checked={v.required === true}
                  onChange={(req) => h.update(i, { ...v, required: req })}
                  ariaLabel="必填"
                />
              </div>
              <div>
                <Label>默认值</Label>
                <TextInput
                  value={String(v.default ?? "")}
                  placeholder="留空表示没有默认值"
                  onChange={(d) => h.update(i, { ...v, default: d })}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
      <AddButton label="添加输入参数" onClick={() => h.add({ name: "", type: "string", required: false })} />
    </div>
  );
}

// ---------------- 结束 ----------------
export function EndPanel({ data, onChange, sources }: PanelProps) {
  const outs = (data.outputs as { name: string; value: string }[]) || [];
  const h = useListHelper<{ name: string; value: string }>(outs, (next) => onChange({ outputs: next }));
  return (
    <div>
      <Label hint="作为工作流的最终输出">输出变量映射</Label>
      <div className="space-y-2">
        {outs.map((o, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-2 dark:border-white/10">
            <div className="mb-1.5">
              <TextInput value={o.name} placeholder="输出名" onChange={(name) => h.update(i, { ...o, name })} />
            </div>
            <VarRefInput value={o.value} onChange={(value) => h.update(i, { ...o, value })} sources={sources} placeholder="引用上游变量或填字面量" />
            <div className="mt-1 flex justify-end">
              <IconButton onClick={() => h.remove(i)} title="删除">
                ×
              </IconButton>
            </div>
          </div>
        ))}
      </div>
      <AddButton label="添加输出" onClick={() => h.add({ name: "", value: "" })} />
    </div>
  );
}

// ---------------- LLM ----------------
export function LlmPanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<LlmData>;
  return (
    <div className="space-y-5">
      <Section title="模型" hint="从模型中心选择">
        <LlmModelPicker data={data} onChange={onChange} />
      </Section>
      <Section title="提示词">
        <div>
          <Label>System Prompt</Label>
          <VarRefInput multiline value={String(d.system_prompt || "")} onChange={(system_prompt) => onChange({ system_prompt })} sources={sources} rows={3} />
        </div>
        <div>
          <Label hint="点 {x} 插入上游变量，或按 / 唤起">User Prompt</Label>
          <VarRefInput multiline value={String(d.prompt || "")} onChange={(prompt) => onChange({ prompt })} sources={sources} rows={4} />
        </div>
      </Section>
      <Section title="生成参数">
      <div className="grid grid-cols-3 gap-2">
        <div>
          <Label>温度 {String(d.temperature ?? 0.7)}</Label>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={Number(d.temperature ?? 0.7)}
            onChange={(e) => onChange({ temperature: Number(e.target.value) })}
            className="w-full accent-brand-600 dark:accent-brand-500"
          />
        </div>
        <div>
          <Label>Max Tokens</Label>
          <TextInput type="number" value={String(d.max_tokens ?? "")} onChange={(v) => onChange({ max_tokens: Number(v) || undefined })} />
        </div>
        <div>
          <Label>超时(秒)</Label>
          <TextInput type="number" value={String(d.timeout ?? 120)} onChange={(v) => onChange({ timeout: Number(v) || 120 })} />
        </div>
      </div>
      <Switch checked={d.stream !== false} onChange={(stream) => onChange({ stream })} label="流式输出（调试时逐字显示）" />
      </Section>
      <ContinueOnError data={data} onChange={onChange} />
    </div>
  );
}

// ---------------- 代码 ----------------
export function CodePanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<CodeData>;
  const vars = d.variables || [];
  const vh = useListHelper<NamedValueItem>(vars, (next) => onChange({ variables: next }));
  const outs = d.outputs || [];
  const oh = useListHelper<VarDecl>(outs, (next) => onChange({ outputs: next }));
  return (
    <div className="space-y-5">
      <Section title="代码">
      <div>
        <Label>语言</Label>
        <Select
          value={d.language || "python3"}
          onChange={(language) => onChange({ language })}
          options={[
            { value: "python3", label: "Python 3" },
            { value: "javascript", label: "JavaScript (Node.js)" },
          ]}
        />
      </div>
      <div>
        <Label hint="定义 main(variables) 并返回对象">代码</Label>
        <TextArea
          mono
          rows={10}
          value={String(d.code || "")}
          onChange={(code) => onChange({ code })}
          placeholder={
            d.language === "javascript"
              ? "function main(variables) {\n  return { result: 1 };\n}"
              : "def main(variables):\n    return {\"result\": 1}"
          }
        />
      </div>
      </Section>
      <Section title="输入变量" hint="映射为 main 的 variables 参数">
        <div className="space-y-1.5">
          {vars.map((item, i) => (
            <NamedValueRow
              key={i}
              item={item}
              onChange={(next) => vh.update(i, next)}
              onRemove={() => vh.remove(i)}
              sources={sources}
              valuePlaceholder="{{#start_1.query#}}"
            />
          ))}
        </div>
        <AddButton label="添加输入变量" onClick={() => vh.add({ name: "", value: "" })} />
      </Section>
      <Section title="输出变量" hint="声明后可被下游节点引用">
        <div className="space-y-1.5">
          {outs.map((item, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <div className="flex-1">
                <TextInput value={item.name} onChange={(name) => oh.update(i, { ...item, name })} placeholder="输出名" mono />
              </div>
              <div className="w-24">
                <Select value={item.type || "string"} onChange={(t) => oh.update(i, { ...item, type: t as VarDecl["type"] })} options={VAR_TYPE_OPTIONS} />
              </div>
              <IconButton onClick={() => oh.remove(i)} title="删除">
                ×
              </IconButton>
            </div>
          ))}
        </div>
        <AddButton label="添加输出变量" onClick={() => oh.add({ name: "", type: "string" })} />
      </Section>
      <div className="w-1/2">
        <Label>超时(秒)</Label>
        <TextInput type="number" value={String(d.timeout ?? 60)} onChange={(v) => onChange({ timeout: Number(v) || 60 })} />
      </div>
      <ContinueOnError data={data} onChange={onChange} />
    </div>
  );
}

// ---------------- HTTP ----------------
export function HttpPanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<HttpData>;
  const headers = d.headers || [];
  const params = d.params || [];
  const hh = useListHelper<{ key: string; value: string }>(headers, (next) => onChange({ headers: next }));
  const ph = useListHelper<{ key: string; value: string }>(params, (next) => onChange({ params: next }));
  const bodyType = d.body_type || "none";
  return (
    <div className="space-y-5">
      <Section title="请求">
        <div className="flex gap-2">
          <div className="w-28">
            <Label>Method</Label>
            <Select value={d.method || "GET"} onChange={(method) => onChange({ method: method as HttpData["method"] })} options={HTTP_METHODS} />
          </div>
          <div className="flex-1">
            <Label>URL</Label>
            <VarRefInput value={String(d.url || "")} onChange={(url) => onChange({ url })} sources={sources} placeholder="https://api.example.com/v1?q={{#start_1.query#}}" mono />
          </div>
        </div>
        <div className="w-32">
          <Label>超时(秒)</Label>
          <TextInput type="number" value={String(d.timeout ?? 30)} onChange={(v) => onChange({ timeout: Number(v) || 30 })} />
        </div>
      </Section>
      <Section title="请求头与参数">
        <div>
          <Label>Headers</Label>
          <div className="space-y-1.5">
            {headers.map((item, i) => (
              <KeyValueRow key={i} item={item} onChange={(next) => hh.update(i, next)} onRemove={() => hh.remove(i)} sources={sources} />
            ))}
          </div>
          <AddButton label="添加 Header" onClick={() => hh.add({ key: "", value: "" })} />
        </div>
        <div>
          <Label>Query Params</Label>
          <div className="space-y-1.5">
            {params.map((item, i) => (
              <KeyValueRow key={i} item={item} onChange={(next) => ph.update(i, next)} onRemove={() => ph.remove(i)} sources={sources} keyPlaceholder="参数名" />
            ))}
          </div>
          <AddButton label="添加参数" onClick={() => ph.add({ key: "", value: "" })} />
        </div>
      </Section>
      <Section title="请求体">
        <div>
          <Label>Body 类型</Label>
          <Select value={bodyType} onChange={(body_type) => onChange({ body_type })} options={HTTP_BODY_TYPES} />
        </div>
      {bodyType === "json" && (
        <div>
          <Label hint="支持变量插值">JSON Body</Label>
          <VarRefInput multiline rows={6} value={String(d.body ?? "{}")} onChange={(body) => onChange({ body })} sources={sources} mono />
        </div>
      )}
      {bodyType === "form" && (
        <div>
          <Label>表单字段</Label>
          <TextArea
            rows={4}
            mono
            value={
              typeof d.body === "object" && d.body !== null
                ? JSON.stringify(d.body, null, 2)
                : String(d.body ?? "")
            }
            onChange={(text) => {
              try {
                onChange({ body: JSON.parse(text) as Record<string, string> });
              } catch {
                onChange({ body: text });
              }
            }}
            placeholder='{"q": "{{#start_1.query#}}"}'
          />
        </div>
      )}
      {bodyType === "raw" && (
        <div>
          <Label>Body 文本</Label>
          <VarRefInput multiline rows={4} value={String(d.body ?? "")} onChange={(body) => onChange({ body })} sources={sources} mono />
        </div>
      )}
      <Switch checked={d.follow_redirects !== false} onChange={(v) => onChange({ follow_redirects: v })} label="跟随重定向" />
      </Section>
      <ContinueOnError data={data} onChange={onChange} />
    </div>
  );
}

// ---------------- 条件分支 ----------------
function CaseEditor({
  caseItem,
  onCaseChange,
  onCaseRemove,
  sources,
}: {
  caseItem: CaseItem;
  onCaseChange: (next: CaseItem) => void;
  onCaseRemove: () => void;
  sources: UpstreamVarSource[];
}) {
  const conds = caseItem.conditions || [];
  const conh = useListHelper<ConditionItem>(conds, (next) => onCaseChange({ ...caseItem, conditions: next }));
  return (
    <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-2 dark:border-rose-500/30 dark:bg-rose-500/15">
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">IF</span>
        <div className="flex-1">
          <TextInput value={caseItem.title || ""} placeholder="分支名" onChange={(title) => onCaseChange({ ...caseItem, title })} />
        </div>
        <div className="w-20">
          <Select
            value={caseItem.logical || "and"}
            onChange={(logical) => onCaseChange({ ...caseItem, logical: logical as "and" | "or" })}
            options={[{ value: "and", label: "且" }, { value: "or", label: "或" }]}
          />
        </div>
        <IconButton onClick={onCaseRemove} title="删除分支">
          ×
        </IconButton>
      </div>
      <div className="space-y-1.5">
        {conds.map((cond, ki) => (
          <div key={ki} className="space-y-1 rounded-lg bg-white p-1.5 dark:bg-white/5">
            <div className="flex items-center gap-1.5">
              <div className="flex-1">
                <VarRefInput value={cond.left} onChange={(left) => conh.update(ki, { ...cond, left })} sources={sources} placeholder="左值" />
              </div>
              <div className="w-28 shrink-0">
                <Select
                  value={cond.operator || "contains"}
                  onChange={(operator) => conh.update(ki, { ...cond, operator })}
                  options={CONDITION_OPERATORS}
                />
              </div>
              <IconButton onClick={() => conh.remove(ki)} title="删除条件">
                ×
              </IconButton>
            </div>
            {!["empty", "not_empty", "null", "not_null", "true", "false"].includes(cond.operator || "contains") && (
              <VarRefInput value={cond.right || ""} onChange={(right) => conh.update(ki, { ...cond, right })} sources={sources} placeholder="右值" />
            )}
          </div>
        ))}
      </div>
      <AddButton label="添加条件" onClick={() => conh.add({ left: "", operator: "contains", right: "" })} />
      <p className="mt-1 text-[11px] text-slate-400 dark:text-stone-500">分支标识：case-{caseItem.id}</p>
    </div>
  );
}

export function IfElsePanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<IfElseData>;
  const cases = d.cases || [];
  const ch = useListHelper<CaseItem>(cases, (next) => onChange({ cases: next }));
  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs leading-5 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
        条件按顺序求值，命中即进入对应分支；都不命中走「否则」。画布上每个分支是独立的输出连线。
      </p>
      {cases.map((c, ci) => (
        <CaseEditor
          key={c.id}
          caseItem={c}
          onCaseChange={(next) => ch.update(ci, next)}
          onCaseRemove={() => ch.remove(ci)}
          sources={sources}
        />
      ))}
      <AddButton
        label="添加分支"
        onClick={() =>
          ch.add({
            id: `case_${Date.now().toString(36)}`,
            title: `条件 ${cases.length + 1}`,
            logical: "and",
            conditions: [{ left: "", operator: "contains", right: "" }],
          })
        }
      />
    </div>
  );
}

// ---------------- 变量聚合 ----------------
export function AggregatorPanel({ data, onChange, sources }: PanelProps) {
  const refs = (data.variables as string[]) || [];
  const h = useListHelper<string>(refs, (next) => onChange({ variables: next }));
  return (
    <div>
      <Label hint="从上到下取第一个非空值">候选变量（按优先级）</Label>
      <div className="space-y-1.5">
        {refs.map((r, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span className="w-5 text-center text-[11px] text-slate-400 dark:text-stone-500">{i + 1}</span>
            <div className="flex-1">
              <VarRefInput value={r} onChange={(v) => h.update(i, v)} sources={sources} placeholder="{{#code_1.result#}}" />
            </div>
            <IconButton onClick={() => h.remove(i)} title="删除">
              ×
            </IconButton>
          </div>
        ))}
      </div>
      <AddButton label="添加候选变量" onClick={() => h.add("")} />
    </div>
  );
}

// ---------------- 模板 ----------------
export function TemplatePanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<TemplateData>;
  const vars = d.variables || [];
  const vh = useListHelper<NamedValueItem>(vars, (next) => onChange({ variables: next }));
  return (
    <div className="space-y-3">
      <div>
        <Label hint="Jinja2 语法，如 你好 {{ name }}">模板</Label>
        <TextArea rows={6} mono value={String(d.template || "")} onChange={(template) => onChange({ template })} />
      </div>
      <div>
        <Label>模板变量</Label>
        <div className="space-y-1.5">
          {vars.map((item, i) => (
            <NamedValueRow
              key={i}
              item={item}
              onChange={(next) => vh.update(i, next)}
              onRemove={() => vh.remove(i)}
              sources={sources}
              valuePlaceholder="字面量或 {{#...#}}"
            />
          ))}
        </div>
        <AddButton label="添加变量" onClick={() => vh.add({ name: "", value: "" })} />
      </div>
    </div>
  );
}

// ---------------- 知识库检索 ----------------
export function KnowledgePanel({ data, onChange, sources }: PanelProps) {
  const [kbs, setKbs] = useState<{ id: number; name: string }[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    import("@/lib/api")
      .then((m) => m.listKnowledgeBases({ page_size: 100 }))
      .then((res: { items: { id: number; name: string }[] }) => {
        if (!cancelled) setKbs(res.items);
      })
      .catch(() => {
        if (!cancelled) setLoadError("知识库列表加载失败，请刷新重试");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const kbOptions = [
    { value: "", label: loadError ? "加载失败" : "请选择知识库" },
    ...kbs.map((k) => ({ value: String(k.id), label: k.name })),
  ];
  return (
    <div className="space-y-5">
      <Section title="知识库">
      <div>
        <Select value={data.kb_id ? String(data.kb_id) : ""} onChange={(v) => onChange({ kb_id: v ? Number(v) : null })} options={kbOptions} />
        {loadError && <p className="mt-1 text-[11px] text-red-500 dark:text-red-400">{loadError}</p>}
      </div>
      </Section>
      <Section title="检索">
      <div>
        <Label hint="点 {x} 引用上游变量，如 {{#start_1.query#}}">检索语句 / 查询变量</Label>
        <VarRefInput multiline rows={2} value={String(data.query || "")} onChange={(query) => onChange({ query })} sources={sources} mono />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <Label>Top K</Label>
          <TextInput type="number" value={String(data.top_k ?? 5)} onChange={(v) => onChange({ top_k: Number(v) || 5 })} />
        </div>
        <div>
          <Label>相似度阈值</Label>
          <TextInput type="number" value={String(data.score_threshold ?? 0)} onChange={(v) => onChange({ score_threshold: Number(v) || 0 })} />
        </div>
        <div>
          <Label>单条上限(字)</Label>
          <TextInput type="number" value={String(data.max_chars ?? 10000)} onChange={(v) => onChange({ max_chars: Number(v) || 10000 })} />
        </div>
      </div>
      </Section>
      <p className="rounded-xl bg-orange-50 px-3 py-2 text-xs leading-5 text-orange-700 dark:text-orange-300 dark:bg-orange-500/15">
        输出变量：results（命中列表）、count（条数）、context（拼接引用文本，可直接填入 LLM 提示词）。
      </p>
      <ContinueOnError data={data} onChange={onChange} />
    </div>
  );
}

// =====================================================================
// Milestone 2：Dify 生态节点面板
// =====================================================================

// ---------------- 迭代 ----------------
export function IterationPanel({ data, onChange, sources }: PanelProps) {
  const sub = (data.subgraph as { nodes?: unknown[]; edges?: unknown[] }) || { nodes: [], edges: [] };
  const subText = JSON.stringify(sub, null, 2);
  return (
    <div className="space-y-5">
      <Section title="迭代对象">
      <div>
        <Label hint="引用上游数组变量">迭代输入</Label>
        <VarRefInput value={String(data.items || "")} onChange={(items) => onChange({ items })} sources={sources} placeholder="{{#code_1.list#}}" mono />
      </div>
      </Section>
      <Section title="执行">
      <div className="grid grid-cols-3 gap-2">
        <div>
          <Label>并发上限</Label>
          <TextInput type="number" value={String(data.concurrency ?? 1)} onChange={(v) => onChange({ concurrency: Number(v) || 1 })} />
        </div>
        <div>
          <Label>单项超时(s)</Label>
          <TextInput type="number" value={String(data.timeout ?? 120)} onChange={(v) => onChange({ timeout: Number(v) || 120 })} />
        </div>
        <div>
          <Label>失败策略</Label>
          <Select
            value={String(data.error_policy || "terminate")}
            onChange={(error_policy) => onChange({ error_policy })}
            options={[{ value: "terminate", label: "终止" }, { value: "skip", label: "跳过继续" }]}
          />
        </div>
      </div>
      </Section>
      <Section title="子图">
      <div>
        <Label hint="子图需含自己的 start/end；start 声明 item/index 即可接收元素">
          子图 DSL（JSON）— {(sub.nodes || []).length} 节点
        </Label>
        <TextArea
          rows={10}
          mono
          value={subText}
          onChange={(text) => {
            try {
              onChange({ subgraph: JSON.parse(text) });
            } catch {
              onChange({ subgraph: data.subgraph });
            }
          }}
        />
        <p className="mt-1 rounded-xl bg-cyan-50 px-3 py-2 text-xs leading-5 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-400">
          子图 start 节点声明输入变量 item（元素）与 index（序号）；end 节点的输出会按项聚合为 results 数组。
        </p>
      </div>
      </Section>
      <ContinueOnError data={data} onChange={onChange} />
    </div>
  );
}

// ---------------- 变量赋值 ----------------
export function AssignerPanel({ data, onChange, sources }: PanelProps) {
  // 已声明的全局变量（features.global_variables）。后端会校验 target 必须是其中之一，
  // 这里能列出来就别让用户手打名字——打错了要到运行时才报
  // VARIABLE_ASSIGN_TARGET_NOT_DECLARED。
  const declared = useWorkflowStore((s) => globalVariablesOf(s.features));
  const setGlobalVarsOpen = useWorkflowStore((s) => s.setGlobalVarsOpen);
  const target = String(data.target || "");
  return (
    <div className="space-y-3">
      {declared.length > 0 ? (
        <p className="rounded-xl bg-lime-50 px-3 py-2 text-xs leading-5 text-lime-700 dark:bg-lime-500/15 dark:text-lime-400">
          目标变量必须是已声明的全局变量；需要新增就点顶部「全局变量」。
        </p>
      ) : (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
          还没有声明任何全局变量。点顶部「全局变量」先声明一个，再回到这里选择目标。
        </p>
      )}
      <div>
        <Label>目标全局变量名</Label>
        {declared.length > 0 ? (
          <Select
            value={declared.some((v) => v.name === target) ? target : ""}
            onChange={(v) => onChange({ target: v })}
            options={[
              ...(declared.some((v) => v.name === target) ? [] : [{ value: "", label: target ? `未声明：${target}` : "请选择" }]),
              ...declared.map((v) => ({ value: v.name, label: `${v.name}（${v.type}）` })),
            ]}
          />
        ) : (
          <TextInput value={target} onChange={(v) => onChange({ target: v })} mono placeholder="counter" />
        )}
      </div>
      <button
        type="button"
        onClick={() => setGlobalVarsOpen(true)}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:border-brand-300 hover:bg-brand-50 dark:border-white/10 dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15"
      >
        <Plus className="h-3.5 w-3.5" /> 管理全局变量
      </button>
      <div>
        <Label>动作</Label>
        <Select
          value={String(data.action || "overwrite")}
          onChange={(action) => onChange({ action })}
          options={[
            { value: "overwrite", label: "覆盖 Overwrite" },
            { value: "append", label: "追加 Append（数字相加/文本拼接/列表追加）" },
            { value: "clear", label: "清空 Clear" },
          ]}
        />
      </div>
      {data.action !== "clear" && (
        <div>
          <Label>值</Label>
          <VarRefInput value={String(data.value ?? "")} onChange={(value) => onChange({ value })} sources={sources} />
        </div>
      )}
    </div>
  );
}

// ---------------- 问题分类 ----------------
function ClassifierCaseEditor({ caseItem, onCaseChange, onCaseRemove }: {
  caseItem: { id: string; name?: string; description?: string };
  onCaseChange: (next: { id: string; name?: string; description?: string }) => void;
  onCaseRemove: () => void;
}) {
  return (
    <div className="rounded-xl border border-fuchsia-100 bg-fuchsia-50/40 p-2 dark:border-fuchsia-500/30 dark:bg-fuchsia-500/15">
      <div className="flex items-center gap-1.5">
        <div className="flex-1">
          <TextInput value={caseItem.name || ""} placeholder="分类名称" onChange={(name) => onCaseChange({ ...caseItem, name })} />
        </div>
        <IconButton onClick={onCaseRemove} title="删除分类">
          ×
        </IconButton>
      </div>
      <div className="mt-1.5">
        <TextInput value={caseItem.description || ""} placeholder="分类描述（帮助模型判断，可选）" onChange={(description) => onCaseChange({ ...caseItem, description })} />
      </div>
      <p className="mt-1 text-[11px] text-slate-400 dark:text-stone-500">分支标识：case-{caseItem.id}</p>
    </div>
  );
}

export function ClassifierPanel({ data, onChange, sources }: PanelProps) {
  const classes = (data.classes as { id: string; name?: string; description?: string }[]) || [];
  const ch = useListHelper<{ id: string; name?: string; description?: string }>(classes, (next) => onChange({ classes: next }));
  return (
    <div className="space-y-3">
      <div>
        <Label hint="要分类的输入">用户输入</Label>
        <VarRefInput multiline rows={2} value={String(data.query || "")} onChange={(query) => onChange({ query })} sources={sources} mono />
      </div>
      <div>
        <Label hint="每个分类生成一条独立分支连线">分类类别</Label>
        <div className="space-y-2">
          {classes.map((c, i) => (
            <ClassifierCaseEditor
              key={c.id}
              caseItem={c}
              onCaseChange={(next) => ch.update(i, next)}
              onCaseRemove={() => ch.remove(i)}
            />
          ))}
        </div>
        <AddButton
          label="添加分类"
          onClick={() => ch.add({ id: `cat_${Date.now().toString(36)}`, name: `类别 ${classes.length + 1}`, description: "" })}
        />
      </div>
      <LlmConfigFields data={data} onChange={onChange} withTemperature />
      <div className="w-1/2">
        <Label>超时(s)</Label>
        <TextInput type="number" value={String(data.timeout ?? 60)} onChange={(v) => onChange({ timeout: Number(v) || 60 })} />
      </div>
    </div>
  );
}

// ---------------- 参数提取 ----------------
export function ExtractorPanel({ data, onChange, sources }: PanelProps) {
  const fields = (data.fields as { name: string; type?: string; description?: string; required?: boolean }[]) || [];
  const fh = useListHelper<{ name: string; type?: string; description?: string; required?: boolean }>(fields, (next) => onChange({ fields: next }));
  return (
    <div className="space-y-3">
      <div>
        <Label hint="要从中提取参数的文本">输入</Label>
        <VarRefInput multiline rows={3} value={String(data.input || "")} onChange={(input) => onChange({ input })} sources={sources} mono />
      </div>
      <div>
        <Label hint="字段将平铺为该节点的输出变量">提取字段 Schema</Label>
        <div className="space-y-1.5">
          {fields.map((f, i) => (
            <div key={i} className="space-y-1 rounded-xl border border-purple-100 p-2 dark:border-purple-500/30">
              <div className="flex items-center gap-1.5">
                <div className="flex-1">
                  <TextInput value={f.name} placeholder="字段名" mono onChange={(name) => fh.update(i, { ...f, name })} />
                </div>
                <div className="w-24">
                  <Select
                    value={f.type || "string"}
                    onChange={(t) => fh.update(i, { ...f, type: t })}
                    options={[
                      { value: "string", label: "字符串" },
                      { value: "number", label: "数字" },
                      { value: "boolean", label: "布尔" },
                      { value: "array", label: "数组" },
                    ]}
                  />
                </div>
                <IconButton onClick={() => fh.remove(i)} title="删除">
                  ×
                </IconButton>
              </div>
              {/* 与「开始」节点的输入参数同口径：必填 / 字段描述 各自带标签、两栏对齐。
                  描述原先也只有 placeholder，输入后就认不出这一格是什么了。 */}
              <div className="grid grid-cols-[auto_1fr] gap-x-4 border-t border-slate-100 pt-2.5 dark:border-white/10">
                <div>
                  <Label>必填</Label>
                  <Switch
                    checked={f.required === true}
                    onChange={(required) => fh.update(i, { ...f, required })}
                    ariaLabel="必填"
                  />
                </div>
                <div>
                  <Label>字段描述</Label>
                  <TextInput
                    value={f.description || ""}
                    placeholder="帮助模型理解要提取什么"
                    onChange={(description) => fh.update(i, { ...f, description })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
        <AddButton label="添加字段" onClick={() => fh.add({ name: "", type: "string", required: false })} />
      </div>
      <LlmConfigFields data={data} onChange={onChange} />
    </div>
  );
}

// ---------------- 文档提取 ----------------
export function DocumentPanel({ data, onChange, sources }: PanelProps) {
  return (
    <div className="space-y-3">
      <div>
        <Label hint="支持 .txt/.md/.csv/.json/.pdf/.docx">文档 URL</Label>
        <VarRefInput value={String(data.url || "")} onChange={(url) => onChange({ url })} sources={sources} placeholder="https://.../file.pdf" mono />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>下载超时(s)</Label>
          <TextInput type="number" value={String(data.timeout ?? 30)} onChange={(v) => onChange({ timeout: Number(v) || 30 })} />
        </div>
        <div>
          <Label>文本上限(字)</Label>
          <TextInput type="number" value={String(data.max_chars ?? 100000)} onChange={(v) => onChange({ max_chars: Number(v) || 100000 })} />
        </div>
      </div>
      <ContinueOnError data={data} onChange={onChange} />
    </div>
  );
}

// ---------------- 列表操作 ----------------
export function ListPanel({ data, onChange, sources }: PanelProps) {
  const flt = (data.filter as { field?: string; operator?: string; value?: string } | undefined) || {};
  const srt = (data.sort as { field?: string; order?: string } | undefined) || {};
  return (
    <div className="space-y-5">
      <Section title="数据源">
      <div>
        <Label hint="引用上游数组变量">输入列表</Label>
        <VarRefInput value={String(data.input || "")} onChange={(input) => onChange({ input })} sources={sources} mono />
      </div>
      </Section>
      <div className="rounded-xl border border-teal-100 p-2 dark:border-teal-500/30">
        <p className="mb-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">过滤（可选）</p>
        <div className="flex items-center gap-1.5">
          <div className="flex-1">
            <TextInput value={flt.field || ""} placeholder="字段（留空用元素本身）" mono onChange={(field) => onChange({ filter: { ...flt, field } })} />
          </div>
          <div className="w-28">
            <Select value={flt.operator || "gte"} onChange={(operator) => onChange({ filter: { ...flt, operator } })} options={CONDITION_OPERATORS} />
          </div>
        </div>
        <div className="mt-1.5">
          <VarRefInput value={String(flt.value ?? "")} onChange={(value) => onChange({ filter: { ...flt, value } })} sources={sources} placeholder="比较值" />
        </div>
      </div>
      <Section title="排序与分页">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>排序字段（可选）</Label>
          <TextInput value={srt.field || ""} mono onChange={(field) => onChange({ sort: { ...srt, field } })} />
        </div>
        <div>
          <Label>方向</Label>
          <Select
            value={srt.order || "asc"}
            onChange={(order) => onChange({ sort: { ...srt, order } })}
            options={[{ value: "asc", label: "升序" }, { value: "desc", label: "降序" }]}
          />
        </div>
        <div>
          <Label>偏移 Offset</Label>
          <TextInput type="number" value={String(data.offset ?? 0)} onChange={(v) => onChange({ offset: Number(v) || 0 })} />
        </div>
        <div>
          <Label>数量 Limit</Label>
          <TextInput type="number" value={String(data.limit ?? "")} onChange={(v) => onChange({ limit: Number(v) || undefined })} placeholder="不限" />
        </div>
      </div>
      </Section>
      <Section title="字段提取">
      <div>
        <Label hint="填字段名则输出该字段组成的新列表">字段提取 Map（可选）</Label>
        <TextInput value={String(data.map_field || "")} mono onChange={(map_field) => onChange({ map_field })} placeholder="text" />
      </div>
      </Section>
    </div>
  );
}

// ---------------- 工具调用 ----------------
export function ToolPanel({ data, onChange, sources }: PanelProps) {
  const auth = (data.auth as { type?: string; token?: string; header_name?: string; query_name?: string } | undefined) || { type: "none" };
  const headers = (data.headers as { key: string; value: string }[]) || [];
  const params = (data.params as { key: string; value: string }[]) || [];
  const hh = useListHelper<{ key: string; value: string }>(headers, (next) => onChange({ headers: next }));
  const ph = useListHelper<{ key: string; value: string }>(params, (next) => onChange({ params: next }));
  const bodyType = String(data.body_type || "none");
  return (
    <div className="space-y-5">
      <Section title="基本信息">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>工具名称</Label>
          <TextInput value={String(data.name || "")} onChange={(name) => onChange({ name })} placeholder="天气查询" />
        </div>
        <div>
          <Label>Method</Label>
          <Select value={String(data.method || "GET")} onChange={(method) => onChange({ method })} options={HTTP_METHODS} />
        </div>
      </div>
      <div>
        <Label>工具 URL</Label>
        <VarRefInput value={String(data.url || "")} onChange={(url) => onChange({ url })} sources={sources} mono />
      </div>
      </Section>
      <div className="rounded-xl border border-red-100 p-2 dark:border-red-500/30">
        <p className="mb-1.5 text-xs font-medium text-red-600 dark:text-red-300">鉴权</p>
        <Select
          value={auth.type || "none"}
          onChange={(type) => onChange({ auth: { ...auth, type } })}
          options={[
            { value: "none", label: "无鉴权" },
            { value: "bearer", label: "Bearer Token" },
            { value: "api_key_header", label: "API Key（自定义 Header）" },
            { value: "api_key_query", label: "API Key（Query 参数）" },
          ]}
        />
        {auth.type !== "none" && (
          <div className="mt-1.5 space-y-1.5">
            <VarRefInput value={String(auth.token || "")} onChange={(token) => onChange({ auth: { ...auth, token } })} sources={sources} placeholder="令牌（支持变量引用）" />
            {auth.type === "api_key_header" && (
              <TextInput value={auth.header_name || ""} placeholder="Header 名（默认 X-API-Key）" mono onChange={(header_name) => onChange({ auth: { ...auth, header_name } })} />
            )}
            {auth.type === "api_key_query" && (
              <TextInput value={auth.query_name || ""} placeholder="Query 参数名（默认 apikey）" mono onChange={(query_name) => onChange({ auth: { ...auth, query_name } })} />
            )}
          </div>
        )}
      </div>
      <Section title="请求头与参数">
      <div>
        <Label>Headers</Label>
        <div className="space-y-1.5">
          {headers.map((item, i) => (
            <KeyValueRow key={i} item={item} onChange={(next) => hh.update(i, next)} onRemove={() => hh.remove(i)} sources={sources} />
          ))}
        </div>
        <AddButton label="添加 Header" onClick={() => hh.add({ key: "", value: "" })} />
      </div>
      <div>
        <Label>Query Params</Label>
        <div className="space-y-1.5">
          {params.map((item, i) => (
            <KeyValueRow key={i} item={item} onChange={(next) => ph.update(i, next)} onRemove={() => ph.remove(i)} sources={sources} keyPlaceholder="参数名" />
          ))}
        </div>
        <AddButton label="添加参数" onClick={() => ph.add({ key: "", value: "" })} />
      </div>
      </Section>
      <Section title="请求体">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>Body 类型</Label>
          <Select value={bodyType} onChange={(body_type) => onChange({ body_type })} options={HTTP_BODY_TYPES} />
        </div>
        <div>
          <Label>超时(s)</Label>
          <TextInput type="number" value={String(data.timeout ?? 30)} onChange={(v) => onChange({ timeout: Number(v) || 30 })} />
        </div>
      </div>
      {bodyType !== "none" && (
        <div>
          <Label>Body</Label>
          <VarRefInput multiline rows={4} value={String(data.body ?? "{}")} onChange={(body) => onChange({ body })} sources={sources} mono />
        </div>
      )}
      </Section>
      <Section title="响应">
        <div>
          <Label hint="点路径提取响应字段作为 data 输出（如 data.list.0.temp）">响应提取路径（可选）</Label>
          <TextInput value={String(data.response_key || "")} mono onChange={(response_key) => onChange({ response_key })} placeholder="data.temp" />
        </div>
      </Section>
      <Switch checked={data.ignore_errors === true} onChange={(v) => onChange({ ignore_errors: v })} label="接口报错时继续（拿到原始响应）" />
    </div>
  );
}

// ---------------- 直接回复 ----------------
export function AnswerPanel({ data, onChange, sources }: PanelProps) {
  return (
    <div className="space-y-3">
      <div>
        <Label hint="支持变量引用；流式运行时逐字推送给用户">回复内容</Label>
        <VarRefInput multiline rows={5} value={String(data.answer || "")} onChange={(answer) => onChange({ answer })} sources={sources} placeholder="根据检索结果回答：{{#llm_1.text#}}" />
      </div>
      <Switch checked={data.stream !== false} onChange={(stream) => onChange({ stream })} label="流式推送（打字机效果）" />
      <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs leading-5 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
        回复节点常用于 Chatflow：放在 LLM/知识检索之后，执行到该节点时即时把内容推给用户，无需等整图结束。
      </p>
    </div>
  );
}
