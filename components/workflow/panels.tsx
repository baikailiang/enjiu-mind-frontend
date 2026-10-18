"use client";

/**
 * 各节点类型的配置面板（在右侧 Drawer 中展示）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ChevronRight, ExternalLink, Plus, X } from "lucide-react";
import type { UpstreamVarSource } from "@/types/workflow";
import type { AiModel } from "@/types/model";
import type { PanelProps } from "@/components/workflow/controls";
import {
  HINT_FONT,
  HINT_TONE,
  HintText,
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
import { CONDITION_OPERATORS, START_TRIGGER_OPTIONS, startDefaultVariables, startTriggerOf } from "@/components/workflow/constants";
import { LlmModelPicker } from "@/components/workflow/llm-model-picker";
import { SubgraphEditor } from "@/components/workflow/subgraph-editor";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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

/**
 * 代码编辑器按需加载：CodeMirror 只在客户端初始化，且体积不小，
 * 没必要进工作流页面的首屏包（不用代码节点的用户一分钱都不用付）。
 */
const CodeEditor = dynamic(() => import("@/components/workflow/code-editor"), {
  ssr: false,
  loading: () => (
    // 底色要和真正的编辑器一致（深色）：否则点开代码节点会先闪一下白框再变黑
    <div className={`flex h-[160px] items-center justify-center rounded-xl border border-slate-700 bg-[#1e1e1e] text-slate-400 ${HINT_FONT}`}>
      加载代码编辑器…
    </div>
  ),
});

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

/**
 * 独立成行的开关：统一「圆角卡片 + 内边距」的外观。
 *
 * 原先各面板各写各的：「流式输出」包了卡片、「跟随重定向」「接口报错时继续」「流式推送」
 * 是裸开关、「失败时继续执行下游节点」只包了一条分隔线。结果是同一屏里两个开关
 * 一个缩进 13px（卡片边框 + 内边距）、一个贴着左边缘，看着就是没对齐。这里收口成一份。
 */
function SwitchRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  /** 开关下面的一句说明（可选）。走全局提示色，别手写灰阶 */
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 px-3 py-2.5 dark:border-white/10">
      <Switch checked={checked} onChange={onChange} label={label} />
      {hint && <p className={`mt-1 ${HINT_FONT} ${HINT_TONE.hint}`}>{hint}</p>}
    </div>
  );
}

function ContinueOnError({ data, onChange }: { data: Record<string, unknown>; onChange: (patch: Record<string, unknown>) => void }) {
  return (
    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-white/10">
      <SwitchRow
        checked={data.continue_on_error === true}
        onChange={(v) => onChange({ continue_on_error: v })}
        label="失败时继续执行下游节点"
      />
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
                <HintText tone="hint" className="block truncate">{opt.desc}</HintText>
                {!opt.available && opt.reason && (
                  <HintText tone="warn" className="mt-0.5 block">{opt.reason}</HintText>
                )}
              </span>
              {opt.available && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-stone-500" />}
            </button>
          );
        })}
      </div>
      <p className={`mt-3 leading-5 ${HINT_FONT} ${HINT_TONE.hint}`}>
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
      <Label hint="运行工作流时由调用方传入">输入参数</Label>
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
              <div className="w-36 shrink-0">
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
      <Label hint="工作流跑完后对外给出的结果">输出变量映射</Label>
      {outs.length === 0 ? (
        <p className={`rounded-xl border border-dashed border-slate-200 px-3 py-3 leading-5 dark:border-white/10 ${HINT_FONT} ${HINT_TONE.hint}`}>
          还没有输出。点下面「添加输出」加一行：左边写输出名（例如{" "}
          <span className="font-mono">out</span>），右边选上游节点的变量。
        </p>
      ) : (
        <div className="space-y-1.5">
          {outs.map((o, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <div className="w-24 shrink-0">
                <TextInput
                  mono
                  value={o.name}
                  placeholder="输出名"
                  onChange={(name) => h.update(i, { ...o, name })}
                />
              </div>
              <span className="shrink-0 text-slate-300 dark:text-stone-600">=</span>
              <div className="min-w-0 flex-1">
                <VarRefInput
                  value={o.value}
                  onChange={(value) => h.update(i, { ...o, value })}
                  sources={sources}
                  placeholder="上游变量或字面量"
                />
              </div>
              <IconButton onClick={() => h.remove(i)} title="删除">
                <X className="h-3.5 w-3.5" />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      <AddButton label="添加输出" onClick={() => h.add({ name: "", value: "" })} />
    </div>
  );
}

// ---------------- LLM ----------------
export function LlmPanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<LlmData>;
  return (
    <div className="space-y-5">
      <Section title="模型">
        <LlmModelPicker data={data} onChange={onChange} />
      </Section>
      <Section title="提示词">
        <div>
          <Label hint="设定模型的角色与行为约束">System Prompt</Label>
          <VarRefInput multiline value={String(d.system_prompt || "")} onChange={(system_prompt) => onChange({ system_prompt })} sources={sources} rows={6} />
        </div>
        <div>
          <Label hint="点 {x} 插入上游变量，或按 / 唤起">User Prompt</Label>
          <VarRefInput multiline value={String(d.prompt || "")} onChange={(prompt) => onChange({ prompt })} sources={sources} rows={8} />
        </div>
      </Section>
      <Section title="生成参数">
      <div className="space-y-3">
        {/* 温度：独立卡片，当前值以徽标实时跟随滑杆 */}
        <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
          <div className="flex items-center justify-between">
            <Label hint="越低越精确稳定，越高越发散有创造性">温度</Label>
            <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-sm font-semibold tabular-nums text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
              {Number(d.temperature ?? 0.7).toFixed(1)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={Number(d.temperature ?? 0.7)}
            onChange={(e) => onChange({ temperature: Number(e.target.value) })}
            className="mt-2.5 w-full accent-brand-600 dark:accent-brand-500"
          />
          <div className="mt-1 flex justify-between text-xs text-slate-400 dark:text-stone-500">
            <span>精确</span>
            <span>平衡</span>
            <span>发散</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Max Tokens</Label>
            <TextInput type="number" value={String(d.max_tokens ?? "")} onChange={(v) => onChange({ max_tokens: Number(v) || undefined })} />
          </div>
          <div>
            <Label>超时(秒)</Label>
            <TextInput type="number" value={String(d.timeout ?? 120)} onChange={(v) => onChange({ timeout: Number(v) || 120 })} />
          </div>
        </div>
        <SwitchRow checked={d.stream !== false} onChange={(stream) => onChange({ stream })} label="流式输出" />
        {/* 「输出给最终用户」：把生成内容推到 answer 通道。
            只有 LLM 节点做得到**真**流式 —— answer / end 节点都在上游跑完之后才执行，
            手里只有完整文本，只能切块「假装」逐字。 */}
        <SwitchRow
          checked={d.reply_to_user === true}
          onChange={(reply_to_user) => onChange({ reply_to_user })}
          label="输出给最终用户"
          hint="打开后模型生成的内容会实时推给最终用户；要和上面的「流式输出」一起打开才有逐字效果。"
        />
      </div>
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
        <Label hint="必须写 main(variables) 函数，用 return 返回一个字典（dict）">代码</Label>
        <CodeEditor
          value={String(d.code || "")}
          onChange={(code) => onChange({ code })}
          language={d.language === "javascript" ? "javascript" : "python3"}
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
              <div className="w-36 shrink-0">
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
  /** URL 是否处于「展开成大输入框」状态（点一下展开、点到别处收回） */
  const [urlExpanded, setUrlExpanded] = useState(false);
  const urlBoxRef = useRef<HTMLDivElement>(null);
  // 展开时单行 input 被换成 textarea，焦点会丢 —— 主动把光标放进大框，免得用户再点一次
  useEffect(() => {
    if (!urlExpanded) return;
    urlBoxRef.current?.querySelector("textarea")?.focus();
  }, [urlExpanded]);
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
          <div className="min-w-0 flex-1">
            <Label>URL</Label>
            {/* URL 常常长到一行显示不全（带一串查询参数 / {{#...#}} 引用时）。两个交互都要：
                ① 悬停 → 浮层给出**完整 URL**（不用点开就能看全）；
                ② 点一下输入框 → 就地展开成 5 行大输入框（完整内容、方便编辑），点到别处收回单行。
                展开时元素从 input 换成 textarea、焦点会丢，所以下面用 effect 把光标放进大框里。 */}
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    ref={urlBoxRef}
                    className="min-w-0"
                    onFocusCapture={(e) => {
                      const tag = (e.target as HTMLElement).tagName;
                      if (tag === "INPUT" || tag === "TEXTAREA") setUrlExpanded(true);
                    }}
                    onBlurCapture={(e) => {
                      // 焦点还在这一块内部（例如点了右侧「插入变量」按钮 / 弹层）就保持展开
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setUrlExpanded(false);
                    }}
                  >
                    <VarRefInput
                      multiline={urlExpanded}
                      rows={5}
                      value={String(d.url || "")}
                      onChange={(url) => onChange({ url })}
                      sources={sources}
                      placeholder="https://api.example.com/v1?q={{#start_1.query#}}"
                      mono
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  align="start"
                  className="max-w-[min(620px,85vw)] whitespace-pre-wrap break-all font-mono text-[11px] leading-5"
                >
                  {String(d.url || "").trim() || "尚未填写 URL"}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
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
              <KeyValueRow key={i} item={item} onChange={(next) => hh.update(i, next)} onRemove={() => hh.remove(i)} sources={sources} warnNonAscii />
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
      <SwitchRow checked={d.follow_redirects !== false} onChange={(v) => onChange({ follow_redirects: v })} label="跟随重定向" />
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
      <p className={`mt-1 ${HINT_FONT} ${HINT_TONE.meta}`}>分支标识：case-{caseItem.id}</p>
    </div>
  );
}

export function IfElsePanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<IfElseData>;
  const cases = d.cases || [];
  const ch = useListHelper<CaseItem>(cases, (next) => onChange({ cases: next }));
  return (
    <div className="space-y-3">
      <p className={`rounded-xl bg-brand-50 px-3 py-2 leading-5 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300 ${HINT_FONT}`}>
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
            <span className={`w-5 text-center ${HINT_FONT} ${HINT_TONE.meta}`}>{i + 1}</span>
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
/** 提示文案里的代码片段：等宽 + 整体不换行。
 *  中文断行是逐字判断的，`{{ v if v is not none else '无' }}` 会被拆成两截、
 *  看起来像语法写错了；nowrap 让它要么整段留在行尾，要么整体掉到下一行 */
function HintCode({ children }: { children: string }) {
  return <code className="whitespace-nowrap font-mono text-[0.92em]">{children}</code>;
}

export function TemplatePanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<TemplateData>;
  const vars = d.variables || [];
  const vh = useListHelper<NamedValueItem>(vars, (next) => onChange({ variables: next }));
  return (
    <div className="space-y-3">
      <div>
        <Label
          hint={
            /* 指向官方「Template Designer Documentation」：变量、过滤器、控制结构、表达式全在这页，
               比链到首页更有用。官方没有中文版（/zh-cn/ 会无限重定向），只能给英文 */
            <a
              href="https://jinja.palletsprojects.com/en/stable/templates/"
              target="_blank"
              rel="noreferrer"
              title="打开 Jinja2 官方语法文档（英文）"
              className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
            >
              Jinja2 语法
              <ExternalLink className="h-3 w-3" />
            </a>
          }
        >
          模板
        </Label>
        <TextArea rows={6} mono value={String(d.template || "")} onChange={(template) => onChange({ template })} />
        {/* 只留最容易踩的一条：用户第一反应是往正文里写 {{#...#}}，必错（Jinja2 的 # 是非法字符）。
            语法细节和 None / True 的渲染行为交给官方文档，不再在面板里堆文字 */}
        <p className={`mt-1.5 ${HINT_FONT} ${HINT_TONE.hint}`}>
          引用上游变量：先在下方「模板变量」加一行
          <br />
          如 <HintCode>{"q = {{#start_1.query#}}"}</HintCode>，正文写 <HintCode>{"{{ q }}"}</HintCode>
        </p>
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
        {loadError && <p className={`mt-1 ${HINT_FONT} ${HINT_TONE.danger}`}>{loadError}</p>}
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
      <p className={`rounded-xl bg-orange-50 px-3 py-2 leading-5 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 ${HINT_FONT}`}>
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
      <SubgraphEditor
        value={data.subgraph}
        onChange={(subgraph) => onChange({ subgraph: subgraph as Record<string, unknown> })}
      />
      <p className={`mt-2 rounded-xl bg-cyan-50 px-3 py-2 leading-5 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-400 ${HINT_FONT}`}>
        每个数组元素依次经过这些步骤；end 的输出按项聚合为 results 数组。需要分支等复杂结构时切「JSON 模式」。
      </p>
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
  //
  // ⚠️ 必须「先订阅 features（引用稳定）+ useMemo 派生列表」，不能写成
  // `useWorkflowStore((s) => globalVariablesOf(s.features))`：后者每次调用都返回
  // **新数组**，而 zustand v5 用 useSyncExternalStore 直接比对快照引用，新引用永远
  // 「不相等」→ 渲染时发现快照变了 → 再渲染，于是拖入变量赋值节点就炸
  // 「Maximum update depth exceeded」。回归见 config-drawer.test.tsx。
  const features = useWorkflowStore((s) => s.features);
  const declared = useMemo(() => globalVariablesOf(features), [features]);
  const setGlobalVarsOpen = useWorkflowStore((s) => s.setGlobalVarsOpen);
  const target = String(data.target || "");

  // 「值」的选择器里要**排掉目标变量自己**：读自己语法上合法，但实际几乎总是误操作 ——
  // overwrite 选自己 = 值不变（白写一次），append 选自己 = 数字翻倍 / 字符串自我拼接，
  // 而且**运行时不报错**，静默把数据搞乱；界面上也没法区分「我要写的那个变量」和
  // 「我能读的变量」。只过滤全局变量那一组：上游节点输出里的同名变量是另一回事
  // （引用写法不同：{{#code_1.counter#}}）。
  // 过滤后这一组空了就整组不显示，免得出现「全局变量 0 项」的空壳。
  const valueSources = useMemo(
    () =>
      sources
        .map((s) =>
          s.is_global
            ? { ...s, variables: s.variables.filter((v) => v.name !== target) }
            : s
        )
        .filter((s) => !s.is_global || s.variables.length > 0),
    [sources, target]
  );
  return (
    <div className="space-y-3">
      {declared.length > 0 ? (
        <p className={`rounded-xl bg-lime-50 px-3 py-2 leading-5 text-lime-700 dark:bg-lime-500/15 dark:text-lime-400 ${HINT_FONT}`}>
          目标变量必须是已声明的全局变量；需要新增就点顶部「全局变量」。
        </p>
      ) : (
        <p className={`rounded-xl bg-amber-50 px-3 py-2 leading-5 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 ${HINT_FONT}`}>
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
          <TextInput value={target} onChange={(v) => onChange({ target: v })} mono placeholder="英文变量名" />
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
          <VarRefInput value={String(data.value ?? "")} onChange={(value) => onChange({ value })} sources={valueSources} />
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
      <p className={`mt-1 ${HINT_FONT} ${HINT_TONE.meta}`}>分支标识：case-{caseItem.id}</p>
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
        <Label hint="每个分类生成一条独立分支连线；未命中走 else">分类类别</Label>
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
      <Section title="模型">
        <LlmModelPicker data={data} onChange={onChange} />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <Label>温度 {String(data.temperature ?? 0)}</Label>
            <input
              type="range" min={0} max={2} step={0.1}
              value={Number(data.temperature ?? 0)}
              onChange={(e) => onChange({ temperature: Number(e.target.value) })}
              className="w-full accent-brand-600 dark:accent-brand-500"
            />
          </div>
          <div>
            <Label>超时(s)</Label>
            <TextInput type="number" value={String(data.timeout ?? 60)} onChange={(v) => onChange({ timeout: Number(v) || 60 })} />
          </div>
        </div>
      </Section>
      <ContinueOnError data={data} onChange={onChange} />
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
                <div className="w-36 shrink-0">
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
      <Section title="模型">
        <LlmModelPicker data={data} onChange={onChange} />
      </Section>
      <ContinueOnError data={data} onChange={onChange} />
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
            <SecretInput value={String(auth.token || "")} onChange={(token) => onChange({ auth: { ...auth, token } })} placeholder="令牌（可输入 {{#...#}} 变量引用）" />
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
            <KeyValueRow key={i} item={item} onChange={(next) => hh.update(i, next)} onRemove={() => hh.remove(i)} sources={sources} warnNonAscii />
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
      <SwitchRow checked={data.ignore_errors === true} onChange={(v) => onChange({ ignore_errors: v })} label="接口报错时继续（拿到原始响应）" />
    </div>
  );
}

// ---------------- 直接回复 ----------------
export function AnswerPanel({ data, onChange, sources }: PanelProps) {
  return (
    <div className="space-y-3">
      <div>
        <Label hint="支持变量引用；渲染结果写入输出，供结束节点引用">回复内容</Label>
        <VarRefInput multiline rows={5} value={String(data.answer || "")} onChange={(answer) => onChange({ answer })} sources={sources} placeholder="根据检索结果回答：{{#llm_1.text#}}" />
      </div>
    </div>
  );
}
