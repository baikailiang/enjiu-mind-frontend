"use client";

/**
 * 各节点类型的配置面板（在右侧 Drawer 中展示）。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ChevronRight, ExternalLink, HelpCircle, Loader2, Plus, X } from "lucide-react";
import type { UpstreamVarSource } from "@/types/workflow";
import type { AiModel } from "@/types/model";
import type { McpServer, McpTool } from "@/types/mcp";
import type { SkillPack, SkillPackFile } from "@/types/skill-pack";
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
  TipIcon,
  TipLabel,
  VarRefInput,
  useListHelper,
} from "@/components/workflow/controls";
import { CONDITION_OPERATORS, START_TRIGGER_OPTIONS, startDefaultVariables, startTriggerOf } from "@/components/workflow/constants";
import { LlmModelPicker } from "@/components/workflow/llm-model-picker";
import { ListFieldCombobox, useListFieldOptions } from "@/components/workflow/list-field-input";
import { argumentDefaults, propertyType, propertyTypeLabel, schemaProperties, schemaRequired, toolOptions } from "@/components/workflow/mcp-schema";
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

// 开始节点专属：文档 / 图片是运行时的上传资产，代码节点输出等场景不适用
const START_VAR_TYPE_OPTIONS = [
  ...VAR_TYPE_OPTIONS,
  { value: "document", label: "文档" },
  { value: "image", label: "图片" },
];

const FILE_VAR_HINTS: Record<string, string> = {
  document: "支持 PDF / DOCX / PPTX / XLSX / TXT / MD / CSV / JSON，单个文件 ≤20MB",
  image: "支持 PNG / JPG / WEBP，单个文件 ≤20MB",
};

function isFileVarType(type?: string): boolean {
  return type === "document" || type === "image";
}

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
  tip,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  /** 开关下面的一句说明（可选）。走全局提示色，别手写灰阶 */
  hint?: string;
  /**
   * 说明收进标签后的问号（可选）。长说明优先用这个：平铺在开关下面会把「一行开关」
   * 撑成三行卡片，同屏几个开关高矮不齐。
   *
   * 注意问号必须画在 `Switch` 的 button **外面** —— <button> 里套
   * <button>（TipIcon 的触发器）是非法 DOM 嵌套，浏览器会重排。
   */
  tip?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 px-3 py-2.5 dark:border-white/10">
      <div className="flex items-center gap-1.5">
        <Switch checked={checked} onChange={onChange} label={label} />
        {tip && <TipIcon tip={tip} label={`${label}说明`} />}
      </div>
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
      <TipLabel tip="开始节点决定工作流如何被触发。">
        选择开始节点
      </TipLabel>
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
      <TipLabel tip="运行工作流时由调用方传入">输入参数</TipLabel>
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
                <Select
                  value={v.type || "string"}
                  onChange={(t) =>
                    h.update(i, {
                      ...v,
                      type: t as VarDecl["type"],
                      // 文件类型没有「默认值」语义，切过去时清掉旧默认值，避免 DSL 里留下无效配置
                      ...(isFileVarType(t) ? { default: null } : {}),
                    })
                  }
                  options={START_VAR_TYPE_OPTIONS}
                />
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
              {isFileVarType(v.type) ? (
                <div>
                  <Label>文件</Label>
                  <p className={`rounded-lg bg-slate-50 px-2.5 py-1.5 leading-5 dark:bg-white/5 ${HINT_FONT} ${HINT_TONE.hint}`}>
                    {FILE_VAR_HINTS[v.type || "document"]}
                  </p>
                </div>
              ) : (
                <div>
                  <Label>默认值</Label>
                  <TextInput
                    value={String(v.default ?? "")}
                    placeholder="留空表示没有默认值"
                    onChange={(d) => h.update(i, { ...v, default: d })}
                  />
                </div>
              )}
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
      <Label>输出变量</Label>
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
      {outs.some((o) => !String(o.value || "").trim()) && (
        <p className={`mt-1.5 ${HINT_FONT} ${HINT_TONE.warn}`}>
          还有输出没选值：运行时会得到空字符串。点右侧 {"{}"} 从上游变量里选，别手打。
        </p>
      )}
      <AddButton label="添加输出" onClick={() => h.add({ name: "", value: "" })} />
    </div>
  );
}

// ---------------- LLM ----------------
export function LlmPanel({ data, onChange, sources }: PanelProps) {
  const d = data as Partial<LlmData>;
  /** 图片地址列表：历史节点没有这个字段，按空数组处理 */
  const images = Array.isArray(d.images) ? d.images : [];
  /** 单次最多 4 张（与后端 image_input.MAX_IMAGES 一致，超出的会被后端截断并提示） */
  const maxImages = 4;
  const updateImage = (idx: number, value: string) =>
    onChange({ images: images.map((v, i) => (i === idx ? value : v)) });
  return (
    <div className="space-y-5">
      <Section title="模型">
        <LlmModelPicker data={data} onChange={onChange} />
        {/* 有图但选的是「深度思考」：软提示，不拦 —— model_type 只是用途声明，
            不是能力证明（qwen3.8-max 在 llm 分组里也能识图） */}
        {images.length > 0 && String(d.model_type || "") !== "vlm" && (
          <p className={`rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 leading-5 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400 ${HINT_FONT}`}>
            已配置图片，但当前选的是「深度思考」模型。若它不支持图片，运行时会报「模型不接受图片」或返回空正文 ——
            建议到上面的「视觉理解」分组里选一个模型。
          </p>
        )}
      </Section>
      <Section title="提示词">
        <div>
          <TipLabel tip="设定模型的角色与行为约束">System Prompt</TipLabel>
          <VarRefInput multiline value={String(d.system_prompt || "")} onChange={(system_prompt) => onChange({ system_prompt })} sources={sources} rows={6} />
        </div>
        <div>
          <TipLabel tip="点输入框右侧 {} 从上游变量里选，或在多行输入框内按 / 唤起">User Prompt</TipLabel>
          <VarRefInput multiline value={String(d.prompt || "")} onChange={(prompt) => onChange({ prompt })} sources={sources} rows={8} />
        </div>
      </Section>
      <Section title="图片输入" tip="可选，最多 4 张">
        <div className="space-y-2">
          {images.map((url, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <VarRefInput
                  value={url}
                  onChange={(v) => updateImage(idx, v)}
                  sources={sources}
                  placeholder="图片地址：https 直链，或插入上游变量"
                />
              </div>
              <IconButton
                onClick={() => onChange({ images: images.filter((_, i) => i !== idx) })}
                title="删除这张图"
              >
                <X className="h-3.5 w-3.5" />
              </IconButton>
            </div>
          ))}
          {images.length < maxImages && (
            <AddButton label="添加图片" onClick={() => onChange({ images: [...images, ""] })} />
          )}
          <p className={`${HINT_FONT} ${HINT_TONE.hint}`}>
            每行一个地址，支持插入上游变量（上游给出数组时会自动展开）。只接受 png / jpeg / webp，
            单张 ≤10MB、总量 ≤20MB。
          </p>
          {/* 分隔线：上面的说明是「怎么填地址」，下面是另一个选项，紧贴着会看成一句 */}
          {images.length > 0 && (
            <div className="border-t border-slate-100 pt-3 dark:border-white/10">
              <TipLabel tip="低更省 token，高看得更细">图片细节</TipLabel>
              <Select
                value={d.image_detail || "auto"}
                onChange={(image_detail) => onChange({ image_detail })}
                options={[
                  { value: "auto", label: "自动（默认）" },
                  { value: "low", label: "低（省 token）" },
                  { value: "high", label: "高（更精细）" },
                ]}
              />
            </div>
          )}
        </div>
      </Section>
      <Section title="生成参数">
      <div className="space-y-3">
        {/* 温度：独立卡片，当前值以徽标实时跟随滑杆 */}
        <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
          <div className="flex items-center justify-between">
            <TipLabel tip="越低越精确稳定，越高越发散有创造性">温度</TipLabel>
            <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-sm font-semibold tabular-nums text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
              {Number(d.temperature ?? 0.7).toFixed(1)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1.9}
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
        <SwitchRow
          checked={d.stream !== false}
          onChange={(stream) => onChange({ stream })}
          label="流式输出"
          tip="边生成边逐字返回。关闭后一次性返回完整文本；API 阻塞运行始终一次性返回，与此开关无关。"
        />
        {/* 「输出给最终用户」：把生成内容推到 answer 通道。
            只有 LLM 节点做得到**真**流式 —— answer / end 节点都在上游跑完之后才执行，
            手里只有完整文本，只能切块「假装」逐字。 */}
        <SwitchRow
          checked={d.reply_to_user === true}
          onChange={(reply_to_user) => onChange({ reply_to_user })}
          label="输出给最终用户"
          tip="把生成内容实时推给最终用户。与「流式输出」同时开启才逐字，否则一次性推送整段。"
        />
      </div>
      </Section>
      <Section title="会话上下文">
      <div className="space-y-3">
        <SwitchRow
          checked={d.use_conversation_history === true}
          onChange={(use_conversation_history) =>
            onChange({ use_conversation_history })
          }
          label="使用会话上下文"
          tip="仅对已发布应用的同一会话生效。开启后该节点会携带最近几轮用户/助手消息；同一工作流的多个 LLM 节点可分别设置。"
        />
        {d.use_conversation_history === true && (
          <div>
            <Label>携带轮数</Label>
            <TextInput
              type="number"
              value={String(d.history_turns ?? 6)}
              onChange={(v) =>
                onChange({
                  history_turns: Math.max(1, Math.min(20, Number(v) || 6)),
                })
              }
            />
            <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
              最近 1–20 轮，默认 6 轮。
            </p>
          </div>
        )}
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
      <Section
        title="输入变量"
        hint="映射为 main 的 variables 参数"
      >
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
        {/* 说明走悬浮提示：这张抽屉里检索区只有 1 行输入框的位置，
            一段三四行的说明平铺进来会把 Top K 那一排顶得很低，且每次配置都要
            重新读一遍。问号提示与提取节点的「超时/失败重试」等处保持一致。 */}
        <TipLabel
          tip={
            <>
              <p className="mb-2 text-[11px] font-medium text-stone-400">拿去库里比对的文本</p>
              <p className="mb-2">
                <span className="font-mono text-stone-100">{"{{#start_1.query#}}"}</span>
                {" 是引用上游开始节点的 "}
                <span className="font-mono text-stone-100">query</span>
                {" 变量，运行时替换成用户原话；也可直接写死一句话（调试用），或文本混排，如 "}
                <span className="font-mono text-stone-100">{"退换货政策 {{#start_1.product#}}"}</span>
                {"。"}
              </p>
              <p className="text-stone-400">
                {"点输入框右侧 {} 从上游变量里选，别手打节点 ——引用不存在的变量会直接报错，不会静默变成空值。"}
              </p>
            </>
          }
        >检索语句 / 查询变量</TipLabel>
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
    // 字号整体上调一档（14px → 15px）：这个面板字段密、又嵌着子图编辑器，
    // 沿用默认 14px 时标签和输入值看着偏小。
    //
    // 用后代选择器（`[&_label]` 这类）只调**配置项**这一层 —— label / 输入框 / 下拉 / 多行框；
    // 刻意不碰分组标题（12px semibold，本身是层级标记）和子图编辑器里的紧凑徽标
    // （10/11px，一放大会把原本一行放得下的步骤行撑成两行）。
    // 这些类只在本面板生效，`controls.tsx` 里的共享控件一行没改，其他节点面板不受影响。
    <div className="space-y-5 [&_input]:text-[15px] [&_label]:text-[15px] [&_select]:text-[15px] [&_textarea]:text-[15px]">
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
          {/* 「失败策略」的说明走**悬浮提示**，不占版面：这一格只有约 121px 宽，
              一句说明塞进去会被挤成好几行窄条，把旁边两格顶得上下不对齐。
              用 Tooltip 而不是 title 属性：Tooltip 走 Portal（不会被抽屉的 overflow-y-auto 裁掉）、
              可控制样式与延迟，键盘 focus 也能触发。 */}
          <TooltipProvider delayDuration={150}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={0}
                  className="mb-1.5 flex cursor-help items-center gap-1 rounded text-[15px] font-medium text-slate-600 outline-none focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-300"
                >
                  失败策略
                  <HelpCircle className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-stone-500" />
                </span>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                align="start"
                sideOffset={8}
                collisionPadding={12}
                className="max-w-[280px] rounded-xl border border-[#243447] bg-[#152238] px-3.5 py-3 shadow-warm-lg dark:border-white/15 dark:bg-[#243447]"
              >
                {/* 两行对照比一整句更好扫：一眼看出两个选项的差别就是「其余跑不跑」 */}
                <p className="mb-2 text-[11px] font-medium text-stone-400">单项子图失败时</p>
                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs leading-5">
                  <span className="font-semibold text-white">终止</span>
                  <span className="text-stone-300">整个迭代直接失败</span>
                  <span className="font-semibold text-white">跳过继续</span>
                  <span className="text-stone-300">这一项记失败，其余继续</span>
                </div>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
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
      {/* 三条要点各占一行。原先是一句用「；」「。」串起来的长句，
          三个信息点挤在一起，读到一半得回头找断点，所以改成列表。 */}
      <ul className={`mt-2 list-disc space-y-0.5 rounded-xl bg-cyan-50 py-2 pl-6 pr-3 leading-5 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-400 ${HINT_FONT}`}>
        <li>每个数组元素依次经过这些步骤</li>
        <li>各项结果按顺序汇总成迭代节点的 results 输出</li>
        <li>需要分支等复杂结构时切「JSON 模式」</li>
      </ul>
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
        <FullTextTip className="flex-1" text={caseItem.name}>
          <TextInput value={caseItem.name || ""} placeholder="分类名称" onChange={(name) => onCaseChange({ ...caseItem, name })} />
        </FullTextTip>
        <IconButton onClick={onCaseRemove} title="删除分类">
          ×
        </IconButton>
      </div>
      <FullTextTip className="mt-1.5" text={caseItem.description}>
        <TextInput value={caseItem.description || ""} placeholder="分类描述（帮助模型判断，可选）" onChange={(description) => onCaseChange({ ...caseItem, description })} />
      </FullTextTip>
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
        <Label>分类类别</Label>
        {/* 真机验证的结论：模型被要求「从给定类别中选最匹配的一个」，没有「其他」时
            连「你好，在吗」都会被硬塞进某个业务类别（实测分到了「查订单」）。
            现在提示词已允许模型回答「无法判断」走「否则」，但加一个「其他」类别仍然更好：
            寒暄/无关问题能单独接一条回复，而不是和真正的异常共用兜底。
            用说明色而不是琥珀色：这是配置建议，不是错误警告。 */}
        <p className={`mt-1 rounded-xl bg-teal-50 px-3 py-2 leading-5 dark:bg-teal-500/10 ${HINT_FONT} ${HINT_TONE.hint}`}>
          建议加一个「其他」类别 —— 无关问题会落进它。
        </p>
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
            {/* 原生 range 默认高约 16px，右侧 TextInput 是 42px（py-2.5 + text-sm + 边框），
                直接并排会顶边对齐、中线错开。给滑动条一个等高的居中容器对齐两者中心线。 */}
            <div className="flex h-[42px] items-center">
              <input
                type="range" min={0} max={1.9} step={0.1}
                value={Number(data.temperature ?? 0)}
                onChange={(e) => onChange({ temperature: Number(e.target.value) })}
                className="w-full accent-brand-600 dark:accent-brand-500"
              />
            </div>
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

/** 字段填法说明：行内长句拆成「标签 + 说明」对照，和「失败策略」提示同一排版 */
function FieldTip({ title, field, empty }: { title: string; field: ReactNode; empty: string }) {
  const row = "grid grid-cols-[auto_1fr] gap-x-3 text-xs leading-5";
  return (
    <>
      <p className="mb-2 text-[11px] font-medium text-stone-400">{title}</p>
      <div className={`${row} gap-y-1.5`}>
        <span className="font-semibold text-white">字段</span>
        <span className="text-stone-300">{field}</span>
        <span className="font-semibold text-white">留空</span>
        <span className="text-stone-300">{empty}</span>
        <span className="font-semibold text-white">下拉建议</span>
        <span className="text-stone-300">来自上游数组本次或最近一次运行的真实字段</span>
        <span className="font-semibold text-white">手动输入</span>
        <span className="text-stone-300">也支持 a.b 嵌套路径</span>
      </div>
    </>
  );
}

/**
 * 单行输入框的「看全文」提示：内容一长，输入框里就只露出前半截。
 * 悬浮（或键盘聚焦到框内）时用提示卡展示完整文本；空内容不弹，避免出现空白卡片。
 *
 * 提示卡限高并自身可滚：描述类字段（提取字段描述、分类描述）用户可能写几百字，
 * 不限高会顶穿视口；指针移进提示卡不会关闭，滚轮也就能读到底。
 */
function FullTextTip({
  text,
  className = "",
  children,
}: {
  text?: string;
  className?: string;
  children: ReactNode;
}) {
  const content = text?.trim();
  if (!content) return <div className={className}>{children}</div>;
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className={className}>{children}</div>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="max-h-[45vh] max-w-[320px] overflow-y-auto overscroll-contain whitespace-pre-wrap break-words rounded-xl border border-[#243447] bg-[#152238] px-3 py-2 text-xs leading-5 text-stone-200 shadow-warm-lg dark:border-white/15 dark:bg-[#243447]"
        >
          {content}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

type ExtractorField = { name: string; type?: string; item_type?: string; description?: string; required?: boolean };

/** 数组字段的元素类型选项：any = 不约束（历史行为，交给下游自己判断） */
const EXTRACTOR_ITEM_TYPES = [
  { value: "any", label: "不限" },
  { value: "string", label: "字符串" },
  { value: "number", label: "数字" },
  { value: "boolean", label: "布尔" },
  { value: "object", label: "对象" },
];

export function ExtractorPanel({ data, onChange, sources }: PanelProps) {
  const fields = (data.fields as ExtractorField[]) || [];
  const fh = useListHelper<ExtractorField>(fields, (next) => onChange({ fields: next }));

  // 重名/空名在前端就标出来：后端保存草稿是宽松的（允许没配完），
  // 但发布时会拦；等到点发布才看到红条，用户得回头一个个找是同名。
  const nameCount = new Map<string, number>();
  fields.forEach((f) => {
    const n = String(f.name || "").trim();
    if (n) nameCount.set(n, (nameCount.get(n) || 0) + 1);
  });
  const duplicateNames = [...nameCount.entries()].filter(([, count]) => count > 1).map(([name]) => name);
  const blankNameIndexes = fields.map((f, i) => (String(f.name || "").trim() ? -1 : i)).filter((i) => i >= 0);

  return (
    <div className="space-y-3">
      <div>
        <TipLabel tip="要从中提取参数的文本">输入</TipLabel>
        <VarRefInput multiline rows={3} value={String(data.input || "")} onChange={(input) => onChange({ input })} sources={sources} mono />
      </div>
      <div>
        <TipLabel tip="字段将平铺为该节点的输出变量">提取字段</TipLabel>
        {(duplicateNames.length > 0 || blankNameIndexes.length > 0) && (
          <p className="mb-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            {duplicateNames.length > 0
              ? `字段名重复：${duplicateNames.join("、")} —— 同名会写同一个输出变量、互相覆盖，发布时会被拒绝。`
              : `第 ${blankNameIndexes.map((i) => i + 1).join("、")} 个字段还没填名字，发布会失败。`}
          </p>
        )}
        <div className="space-y-1.5">
          {fields.map((f, i) => {
            return (
              <div key={i} className="space-y-1 rounded-xl border border-purple-100 p-2 dark:border-purple-500/30">
                <div className="flex items-center gap-1.5">
                  <div className="flex-1">
                    <TextInput
                      value={f.name}
                      placeholder="字段名"
                      mono
                      onChange={(v) => fh.update(i, { ...f, name: v })}
                    />
                  </div>
                  <div className="w-36 shrink-0">
                    <Select
                      value={f.type || "string"}
                      onChange={(t) =>
                        fh.update(i, {
                          ...f,
                          type: t,
                          // 切成非数组时把元素类型清掉，避免留下无意义的脏配置
                          item_type: t === "array" ? f.item_type || "any" : "",
                        })
                      }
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
                    {/* 描述是给模型看的长文本，单行框一长就只露前半截；
                        悬浮/聚焦时弹全文，方便确认自己到底写了什么 */}
                    <FullTextTip text={f.description}>
                      <TextInput
                        value={f.description || ""}
                        placeholder="帮助模型理解要提取什么"
                        onChange={(description) => fh.update(i, { ...f, description })}
                      />
                    </FullTextTip>
                  </div>
                </div>
                {f.type === "array" && (
                  <div className="border-t border-slate-100 pt-2 dark:border-white/10">
                    <Label hint="声明后节点会逐元素校验，下游拿到的类型才可靠">数组元素类型</Label>
                    <Select
                      value={f.item_type || "any"}
                      onChange={(item_type) => fh.update(i, { ...f, item_type })}
                      options={EXTRACTOR_ITEM_TYPES}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <AddButton label="添加字段" onClick={() => fh.add({ name: "", type: "string", required: false })} />
        <HintText className="mt-1 block">
          必填字段必须能从原文提取到：原文没提到会直接报「必填参数缺失」，不会被空值或默认值顶替。
        </HintText>
      </div>
      <Section title="模型">
        <LlmModelPicker data={data} onChange={onChange} />
      </Section>
      <Section title="运行参数">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <TipLabel tip="长文本/长值提取建议 300s 以上">超时(s)</TipLabel>
            <TextInput
              type="number"
              value={String(data.timeout ?? 300)}
              onChange={(v) => onChange({ timeout: Number(v) || 300 })}
            />
          </div>
          <div>
            <TipLabel tip="字段多或要求复述原文时调大">最大输出 token</TipLabel>
            <TextInput
              type="number"
              value={String(data.max_tokens ?? 2048)}
              onChange={(v) => onChange({ max_tokens: Number(v) || 2048 })}
            />
          </div>
          <div>
            <TipLabel tip="只对网络/模型抖动生效">失败重试次数</TipLabel>
            <TextInput
              type="number"
              value={String(data.max_retries ?? 0)}
              onChange={(v) => onChange({ max_retries: Math.max(0, Math.min(5, Number(v) || 0)) })}
            />
          </div>
          <div>
            {/* 抽取是「照着原文填格子」，推理型模型默认开着思考，会为一次简单
                提取烧掉几千 token、多等几分钟 —— 这正是长值提取超时的元凶 */}
            <TipLabel tip="快速=思考预算 4096；关掉更快但复述类字段易判缺失">模型思考</TipLabel>
            <Select
              value={String(data.thinking || "fast")}
              onChange={(thinking) => onChange({ thinking })}
              options={[
                { value: "fast", label: "快速（推荐）" },
                { value: "off", label: "关闭" },
                { value: "normal", label: "标准" },
                { value: "deep", label: "深度" },
              ]}
            />
          </div>
        </div>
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
        <TipLabel tip="支持 .txt / .md / .markdown / .csv / .json / .log / .pdf / .docx / .pptx / .xlsx">文档 URL</TipLabel>
        <FullTextTip text={String(data.url || "")}>
          <VarRefInput value={String(data.url || "")} onChange={(url) => onChange({ url })} sources={sources} placeholder="https://.../file.pdf" mono />
        </FullTextTip>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>下载超时(s)</Label>
          <TextInput type="number" value={String(data.download_timeout ?? data.timeout ?? 30)} onChange={(v) => onChange({ download_timeout: Number(v) || 30 })} />
        </div>
        <div>
          <TipLabel tip="整节点执行上限（含下载+解析）">解析超时(s)</TipLabel>
          <TextInput type="number" value={String(data.parse_timeout ?? 300)} onChange={(v) => onChange({ parse_timeout: Number(v) || 300 })} />
        </div>
        <div className="col-span-2">
          <Label>文本上限(字)</Label>
          <TextInput type="number" value={String(data.max_chars ?? 100000)} onChange={(v) => onChange({ max_chars: Number(v) || 100000 })} />
        </div>
      </div>
      <ContinueOnError data={data} onChange={onChange} />
    </div>
  );
}

// ---------------- 列表操作 ----------------
const LIST_FILTER_OPERATORS = [{ value: "", label: "不过滤" }, ...CONDITION_OPERATORS];

const LIST_MISSING_OPTIONS = [
  { value: "keep", label: "保留空值（null）" },
  { value: "skip", label: "跳过该条" },
  { value: "error", label: "报错中断" },
];

function parseListCount(raw: string, fallback: number | undefined): number | undefined {
  const text = raw.trim();
  if (text === "") return fallback;
  const n = Number(text);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.trunc(n));
}

export function ListPanel({ data, onChange, sources }: PanelProps) {
  const flt = (data.filter as { field?: string; operator?: string; value?: string } | undefined) || {};
  const srt = (data.sort as { field?: string; order?: string } | undefined) || {};
  const mapField = String(data.map_field || "");
  const mapMissing = String(data.map_missing || "keep");
  const hasFilterInput = Boolean(flt.field || (flt.value !== undefined && flt.value !== ""));
  const filterSkipped = !flt.operator && hasFilterInput;
  const fieldOptions = useListFieldOptions(String(data.input || ""));
  return (
    <div className="space-y-5">
      <Section title="数据源">
      <div>
        <Label hint="引用上游数组变量">输入列表</Label>
        <VarRefInput value={String(data.input || "")} onChange={(input) => onChange({ input })} sources={sources} mono />
      </div>
      </Section>
      <div className="rounded-xl border border-teal-100 p-2 dark:border-teal-500/30">
        <div className="mb-1.5 flex items-center gap-1">
          <p className="text-xs font-medium text-teal-700 dark:text-teal-400">过滤（可选）</p>
          <TipIcon
            label="过滤字段说明"
            tip={
              <FieldTip
                title="过滤字段怎么填"
                field={
                  <>
                    元素的属性名，如 <span className="font-mono text-stone-100">score</span>、
                    <span className="font-mono text-stone-100">user.name</span>
                  </>
                }
                empty="用元素本身参与比较"
              />
            }
          />
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex-1">
            <ListFieldCombobox
              value={flt.field || ""}
              onChange={(field) => onChange({ filter: { ...flt, field } })}
              options={fieldOptions.fields}
              source={fieldOptions.source}
              primitiveOnly={fieldOptions.primitiveOnly}
              loading={fieldOptions.historyLoading}
              onRequestOptions={fieldOptions.loadHistory}
              emptyOptionLabel="元素本身（留空）"
              placeholder="选择或输入字段，留空用元素本身"
              ariaLabel="过滤字段"
            />
          </div>
          <div className="w-32">
            <Select value={flt.operator || ""} onChange={(operator) => onChange({ filter: { ...flt, operator } })} options={LIST_FILTER_OPERATORS} />
          </div>
        </div>
        <div className="mt-1.5">
          <VarRefInput value={String(flt.value ?? "")} onChange={(value) => onChange({ filter: { ...flt, value } })} sources={sources} placeholder="比较值" />
        </div>
        {filterSkipped && (
          <div className="mt-1.5">
            <HintText tone="warn">已填写字段或比较值，但运算符是「不过滤」，本次不会过滤。</HintText>
          </div>
        )}
      </div>
      <Section title="排序与分页">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <TipLabel
            tip={
              <FieldTip
                title="排序字段怎么填"
                field={
                  <>
                    元素的属性名，如 <span className="font-mono text-stone-100">score</span>、
                    <span className="font-mono text-stone-100">user.age</span>
                  </>
                }
                empty="不排序"
              />
            }
          >排序字段（可选）</TipLabel>
          <ListFieldCombobox
            value={srt.field || ""}
            onChange={(field) => onChange({ sort: { ...srt, field } })}
            options={fieldOptions.fields}
            source={fieldOptions.source}
            primitiveOnly={fieldOptions.primitiveOnly}
            loading={fieldOptions.historyLoading}
            onRequestOptions={fieldOptions.loadHistory}
            emptyOptionLabel="不排序（留空）"
            placeholder="选择或输入排序字段"
            ariaLabel="排序字段"
          />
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
          <TextInput type="number" value={String(data.offset ?? 0)} onChange={(v) => onChange({ offset: parseListCount(v, 0) ?? 0 })} />
        </div>
        <div>
          <TipLabel tip="留空表示不限，0 表示取 0 条">数量 Limit</TipLabel>
          <TextInput type="number" value={data.limit === undefined || data.limit === null ? "" : String(data.limit)} onChange={(v) => onChange({ limit: parseListCount(v, undefined) })} placeholder="留空不限" />
        </div>
      </div>
      </Section>
      <Section title="字段提取">
      <div>
        <Label hint="填字段名则输出该字段组成的新列表">字段提取 Map（可选）</Label>
        <TextInput value={mapField} mono onChange={(map_field) => onChange({ map_field })} placeholder="text" />
      </div>
      {mapField.trim() !== "" && (
        <div>
          <Label hint="字段缺失或值为 null 时">缺失处理</Label>
          <Select value={mapMissing} onChange={(map_missing) => onChange({ map_missing })} options={LIST_MISSING_OPTIONS} />
          <div className="mt-1.5">
            <HintText tone={mapMissing === "keep" ? "hint" : "warn"}>
              {mapMissing === "keep"
                ? "缺失字段在结果中保留为 null。"
                : mapMissing === "skip"
                  ? "缺失字段的条目会被丢弃，count 随之减少。"
                  : "遇到缺失字段时节点会失败（错误码 LIST_OPERATOR_MAP_MISSING）。"}
            </HintText>
          </div>
        </div>
      )}
      </Section>
    </div>
  );
}

// ---------------- 工具调用（能力调用：MCP / 技能包）----------------
type CapabilityTab = "mcp" | "skill" | "legacy";

const CAPABILITY_TABS: { value: CapabilityTab; label: string }[] = [
  { value: "mcp", label: "MCP 工具" },
  { value: "skill", label: "技能包" },
  { value: "legacy", label: "旧版 REST" },
];

export function ToolPanel({ data, onChange, sources }: PanelProps) {
  const source = String(data.source || "");
  const active: CapabilityTab = source === "mcp" || source === "skill" ? source : "legacy";
  // 旧版节点（无 source）以及由旧版升级上来的节点（仍留着 url）都保留 REST 编辑入口
  const showLegacy = active === "legacy" || Boolean(String(data.url || "").trim());
  const tabs = CAPABILITY_TABS.filter((tab) => tab.value !== "legacy" || showLegacy);

  return (
    <div className="space-y-4">
      <div className={`grid gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5 ${tabs.length >= 3 ? "grid-cols-3" : "grid-cols-2"}`}>
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => {
              if (tab.value === active) return;
              onChange({
                source: tab.value === "legacy" ? "" : tab.value,
                // MCP 的 30s 是「连接 + 调用」的短超时；技能包（尤其脚本/Agent）
                // 要建沙箱、跑多轮，30s 几乎必然超时。切过来时把**没改过**的
                // 默认值 30 顺手抬到 120，用户自己填过的其它值不动。
                ...(tab.value === "skill" && Number(data.timeout || 0) === 30
                  ? { timeout: 120 }
                  : {}),
              });
            }}
            className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
              active === tab.value
                ? "bg-white text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                : "text-slate-500 hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {active === "mcp" && <McpToolForm data={data} onChange={onChange} sources={sources} />}
      {active === "skill" && <SkillToolForm data={data} onChange={onChange} sources={sources} />}
      {active === "legacy" && <LegacyRestToolForm data={data} onChange={onChange} sources={sources} />}
    </div>
  );
}

function argumentText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/**
 * 长说明块（MCP 工具用途 / 技能包用途）。
 *
 * 原来是 12px 灰色小字直接跟在选择框下面，英文说明一长就糊成一片。
 * 这里换成浅底卡片：13px + 松行高 + 最大高度内滚动，既能读又不把面板顶长。
 */
function DescriptionBlock({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-[13px] leading-6 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300">
      {children}
    </div>
  );
}

function RequiredMark() {
  return <span className="ml-0.5 text-red-500" aria-hidden>*</span>;
}

function McpToolForm({ data, onChange, sources }: PanelProps) {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [loadingServers, setLoadingServers] = useState(true);
  const [serverError, setServerError] = useState("");
  const [tools, setTools] = useState<McpTool[]>([]);
  const [loadingTools, setLoadingTools] = useState(false);
  const [toolsError, setToolsError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const api = await import("@/lib/api");
        const res = await api.listMcpServers();
        if (!cancelled) setServers(res.items || []);
      } catch (err) {
        if (!cancelled) setServerError(err instanceof Error ? err.message : "MCP 服务器加载失败");
      } finally {
        if (!cancelled) setLoadingServers(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const serverId = Number(data.server_id) || 0;
  const toolId = Number(data.tool_id) || 0;

  useEffect(() => {
    if (!serverId) {
      setTools([]);
      setToolsError("");
      return;
    }
    let cancelled = false;
    setTools([]);
    setToolsError("");
    setLoadingTools(true);
    void (async () => {
      try {
        const api = await import("@/lib/api");
        const res = await api.listMcpTools(serverId, false);
        if (!cancelled) setTools(res.items || []);
      } catch (err) {
        if (!cancelled) setToolsError(err instanceof Error ? err.message : "工具列表加载失败");
      } finally {
        if (!cancelled) setLoadingTools(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [serverId]);

  const selectedServer = servers.find((s) => s.id === serverId);
  const selectedTool = tools.find((t) => t.id === toolId);
  const schema = selectedTool?.input_schema;
  const properties = useMemo(() => schemaProperties(schema), [schema]);
  const required = useMemo(() => schemaRequired(schema), [schema]);
  const args = (data.arguments as Record<string, unknown> | undefined) || {};

  const setArgument = (name: string, value: unknown) => {
    onChange({ arguments: { ...args, [name]: value } });
  };

  const serverOptions = servers
    .filter((s) => s.is_enabled || s.id === serverId)
    .map((s) => ({
      value: String(s.id),
      label: s.is_enabled ? s.name : `${s.name}（已停用）`,
    }));

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div>
          <Label>服务器<RequiredMark /></Label>
          {loadingServers ? (
            <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" /> 正在加载服务器…
            </div>
          ) : (
            <Select
              value={serverId ? String(serverId) : ""}
              onChange={(value) => {
                const server = servers.find((s) => s.id === Number(value));
                onChange({
                  server_id: server?.id,
                  server_name: server?.name || "",
                  tool_id: undefined,
                  tool_name: "",
                  arguments: {},
                });
              }}
              options={serverOptions}
              placeholder={serverOptions.length ? "选择 MCP 服务器" : "暂无可用服务器"}
            />
          )}
          {serverError && <HintText tone="danger" className="mt-1 block">{serverError}</HintText>}
          {!loadingServers && !serverError && serverOptions.length === 0 && (
            <HintText className="mt-1 block">
              还没有可用的 MCP 服务器，请先到 <a href="/skills" className="underline underline-offset-2">技能包 / MCP</a> 页添加并同步工具。
            </HintText>
          )}
          {selectedServer && (
            <HintText className="mt-1 block">
              {selectedServer.is_enabled ? `${selectedServer.tool_count} 个已同步工具` : "该服务器已停用，运行前请先启用"}
              {selectedServer.status === "error" ? " · 最近一次连接失败" : ""}
            </HintText>
          )}
        </div>

        {serverId > 0 && (
          <div>
            <Label>工具<RequiredMark /></Label>
            {loadingTools ? (
              <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-stone-400">
                <Loader2 className="h-4 w-4 animate-spin" /> 正在加载工具…
              </div>
            ) : (
              <Select
                value={toolId ? String(toolId) : ""}
                onChange={(value) => {
                  const tool = tools.find((t) => t.id === Number(value));
                  onChange({
                    tool_id: tool?.id,
                    tool_name: tool?.original_name || tool?.name || "",
                    arguments: argumentDefaults(tool?.input_schema),
                  });
                }}
                options={toolOptions(tools)}
                placeholder={tools.length ? "选择工具" : "该服务器暂无可用工具"}
              />
            )}
            {toolsError && <HintText tone="danger" className="mt-1 block">{toolsError}</HintText>}
            {!loadingTools && !toolsError && tools.length === 0 && (
              <HintText tone="warn" className="mt-1 block">
                该服务器没有同步出可用工具，请到「技能包 / MCP」页点「立即同步」。
              </HintText>
            )}
            {!loadingTools && toolId > 0 && !selectedTool && !toolsError && tools.length > 0 && (
              <HintText tone="warn" className="mt-1 block">原工具已失效，请重新选择。</HintText>
            )}
            {selectedTool?.description && (
              <DescriptionBlock>{selectedTool.description}</DescriptionBlock>
            )}
          </div>
        )}
      </div>

      {selectedTool && (
        <Section title="工具参数" tip={properties.length ? "带 * 为必填" : undefined}>
          {properties.length === 0 ? (
            <HintText>该工具不需要参数，直接执行即可。</HintText>
          ) : (
            <div className="space-y-3">
              {properties.map(({ name, prop }) => {
                const type = propertyType(prop);
                const isRequired = required.has(name);
                const value = args[name];
                const text = argumentText(value);
                // 类型用中文徽标显示在参数名后面；说明只保留服务器原文（可能为空）
                const hint = prop.description || "";
                return (
                  <div key={name}>
                    <Label>
                      {name}
                      {isRequired && <RequiredMark />}
                      <span className="ml-1.5 align-middle text-xs font-normal text-slate-400 dark:text-stone-500">
                        {propertyTypeLabel(prop)}
                      </span>
                    </Label>
                    {type === "boolean" ? (
                      <Select
                        value={value === true ? "true" : value === false ? "false" : ""}
                        onChange={(next) => setArgument(name, next === "" ? "" : next === "true")}
                        options={[
                          { value: "", label: "未设置" },
                          { value: "true", label: "是" },
                          { value: "false", label: "否" },
                        ]}
                      />
                    ) : Array.isArray(prop.enum) && prop.enum.length > 0 ? (
                      <Select
                        value={text}
                        onChange={(next) => setArgument(name, next)}
                        options={[
                          { value: "", label: "未设置" },
                          ...prop.enum.map((item) => ({ value: String(item), label: String(item) })),
                        ]}
                      />
                    ) : type === "object" || type === "array" ? (
                      <VarRefInput
                        multiline
                        rows={3}
                        value={text}
                        onChange={(next) => setArgument(name, next)}
                        sources={sources}
                        placeholder={type === "array" ? '["a", "b"]' : '{"key": "value"}'}
                        mono
                      />
                    ) : (
                      <VarRefInput
                        value={text}
                        onChange={(next) => setArgument(name, next)}
                        sources={sources}
                        placeholder={type === "integer" || type === "number" ? "数字，或引用上游变量" : "填写值，或引用上游变量"}
                        mono={type === "integer" || type === "number"}
                      />
                    )}
                    {hint && <p className={`mt-1 ${HINT_FONT} ${HINT_TONE.hint}`}>{hint}</p>}
                  </div>
                );
              })}
            </div>
          )}
        </Section>
      )}

      <Section title="执行">
        <div className="w-32">
          <TipLabel tip="包含连接与调用">超时(秒)</TipLabel>
          <TextInput
            type="number"
            value={String(data.timeout ?? 30)}
            onChange={(value) => onChange({ timeout: Number(value) || 30 })}
          />
        </div>
      </Section>
    </div>
  );
}

function SkillToolForm({ data, onChange, sources }: PanelProps) {
  const [packs, setPacks] = useState<SkillPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [files, setFiles] = useState<SkillPackFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const api = await import("@/lib/api");
        const res = await api.listSkillPacks({ status: "enabled" });
        if (!cancelled) setPacks(res.items || []);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "技能包加载失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const skillId = Number(data.skill_id) || 0;
  const selected = packs.find((p) => p.id === skillId);
  const rawMode = String(data.execution_mode || "llm");
  const executionMode: "llm" | "script" | "agent" =
    rawMode === "script" || rawMode === "agent" ? rawMode : "llm";
  const fileInputs = (data.file_inputs as NamedValueItem[] | undefined) || [];
  const fh = useListHelper<NamedValueItem>(fileInputs, (next) => onChange({ file_inputs: next }));
  const setExecutionMode = (mode: "llm" | "script" | "agent") =>
    onChange({
      execution_mode: mode,
      // 文件输入在脚本/Agent 下有效；切到模型执行时清空，避免留下保存必失败的配置
      ...(mode === "llm" && fileInputs.length ? { file_inputs: [] } : {}),
    });

  useEffect(() => {
    if (executionMode !== "script" || !skillId) {
      setFiles([]);
      setFilesError("");
      setLoadingFiles(false);
      return;
    }
    let cancelled = false;
    setLoadingFiles(true);
    setFilesError("");
    void (async () => {
      try {
        const api = await import("@/lib/api");
        const res = await api.listSkillPackFiles(skillId);
        if (!cancelled) setFiles(res.items || []);
      } catch (err) {
        if (!cancelled) setFilesError(err instanceof Error ? err.message : "技能包文件加载失败");
      } finally {
        if (!cancelled) setLoadingFiles(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [executionMode, skillId]);

  const scriptOptions = files.filter((file) => file.kind === "script");
  /**
   * 脚本被包级开关挡住（包里有脚本、但开关没开）。
   *
   * 必须带上 `script_count > 0`：没有脚本的包开关天然是关的，只按
   * `!scripts_enabled` 判断的话，会同时弹出「开关未开启，去启用」和
   * 「该技能包没有可执行的脚本」—— 一边说没脚本一边让人去开开关，自相矛盾。
   */
  const scriptsBlocked = Boolean(selected && selected.script_count > 0 && !selected.scripts_enabled);
  /**
   * 「输入」下方那句指路里要点名的字段（含「怎么填」，直接接后半句）。
   *
   * 三种执行方式能配的项不一样：脚本执行有「脚本参数 / 文件输入 / 输入」三处，
   * Agent 执行只有「文件输入 / 输入」两处（没有脚本，也就没有脚本参数），
   * 模型执行只有「输入」一处。统一写「三处」会让人去找 Agent 模式里并不存在的
   * 「脚本参数」；写成「输入这一处各填什么」也不通 —— 一处没有「各」。
   */
  const configFieldsHint =
    executionMode === "script"
      ? "脚本参数、文件输入、输入这三处怎么填"
      : executionMode === "agent"
        ? "文件输入、输入这两处怎么填"
        : "输入这一栏怎么填";

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div>
          <Label>技能<RequiredMark /></Label>
          {loading ? (
            <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" /> 正在加载技能包…
            </div>
          ) : (
            <Select
              value={skillId ? String(skillId) : ""}
              onChange={(value) => {
                const pack = packs.find((p) => p.id === Number(value));
                onChange({
                  skill_id: pack?.id,
                  skill_name: pack?.display_name || pack?.name || "",
                  script_path: "",
                  script_name: "",
                  script_args: "",
                });
              }}
              options={packs.map((p) => ({
                value: String(p.id),
                label: `${p.display_name || p.name}（${p.name}）`,
              }))}
              placeholder={packs.length ? "选择已启用的技能包" : "暂无已启用的技能包"}
            />
          )}
          {loadError && <HintText tone="danger" className="mt-1 block">{loadError}</HintText>}
          {!loading && !loadError && packs.length === 0 && (
            <HintText className="mt-1 block">
              还没有已启用的技能包，请先到 <a href="/skills" className="underline underline-offset-2">技能包 / MCP</a> 页导入并启用。
            </HintText>
          )}
          {!loading && skillId > 0 && !selected && !loadError && packs.length > 0 && (
            <HintText tone="warn" className="mt-1 block">原技能包已停用或删除，请重新选择。</HintText>
          )}
          {selected && (
            <DescriptionBlock>
              {selected.description || "该技能包没有填写用途说明。"}
            </DescriptionBlock>
          )}
        </div>

        <div>
          <Label>执行方式</Label>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
            <button
              type="button"
              onClick={() => setExecutionMode("llm")}
              className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                executionMode === "llm"
                  ? "bg-white text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                  : "text-slate-500 hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              模型执行
            </button>
            <button
              type="button"
              onClick={() => setExecutionMode("script")}
              className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                executionMode === "script"
                  ? "bg-white text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                  : "text-slate-500 hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              脚本执行
            </button>
            <button
              type="button"
              onClick={() => setExecutionMode("agent")}
              className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                executionMode === "agent"
                  ? "bg-white text-brand-700 shadow-sm dark:bg-white/10 dark:text-brand-300"
                  : "text-slate-500 hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              Agent 执行
            </button>
          </div>
          {executionMode === "llm" && (
            <HintText className="mt-1 block">
              把 SKILL.md 作为系统指令交给模型执行；不跑脚本、不读其他文件。
            </HintText>
          )}
          {executionMode === "agent" && (
            <HintText className="mt-1 block">
              模型读 SKILL.md 后自己决定读哪个文件、跑哪个脚本，多轮执行到给出答案。
            </HintText>
          )}
          {executionMode === "script" && (
            <>
              <HintText className="mt-1 block">执行你在下方选中的脚本。</HintText>
            </>
          )}
        </div>

        {executionMode === "script" && (
          <div>
            <Label>脚本<RequiredMark /></Label>
            {loadingFiles ? (
              <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-stone-400">
                <Loader2 className="h-4 w-4 animate-spin" /> 正在加载脚本…
              </div>
            ) : (
              <Select
                value={String(data.script_path || "")}
                onChange={(script_path) => onChange({ script_path, script_name: script_path })}
                options={scriptOptions.map((file) => ({ value: file.path, label: file.path }))}
                placeholder={scriptOptions.length ? "选择要执行的脚本" : "该技能包没有脚本"}
              />
            )}
            {filesError && <HintText tone="danger" className="mt-1 block">{filesError}</HintText>}
            {scriptsBlocked && (
              <HintText tone="warn" className="mt-1 block">
                该技能包的脚本开关未开启，运行前请到「技能包」页启用。
              </HintText>
            )}
            {!scriptsBlocked && !loadingFiles && !filesError && skillId > 0 && scriptOptions.length === 0 && (
              <HintText tone="warn" className="mt-1 block">该技能包没有可执行的脚本。</HintText>
            )}
            <div className="mt-2">
              <TipLabel
                tip={
                  <>
                    <p>
                      运行时按顺序拼在脚本路径后面，相当于执行{' '}
                      <code className="font-mono">脚本.py --title 周报</code>。
                    </p>
                    <p className="mt-1.5">
                      多个参数用空格分开；值里带空格就加英文双引号，例如{' '}
                      <code className="font-mono">--title &quot;年度 总结&quot;</code>。
                      脚本不需要参数时留空。
                    </p>
                    <p className="mt-1.5">上限：最多 32 个，单个不超过 500 字符。</p>
                  </>
                }
              >
                脚本参数
              </TipLabel>
              <TextInput
                value={String(data.script_args || "")}
                onChange={(script_args) => onChange({ script_args })}
                placeholder="例如 --title 周报 --limit 10（没有参数就留空）"
                mono
              />
              <HintText className="mt-1 block">
                这个脚本认哪些参数，由脚本自己定义 —— 到{' '}
                <a href="/skills" className="underline underline-offset-2">技能包</a>{' '}
                页打开该包，看 SKILL.md 正文和文件清单；不确定就留空。
              </HintText>
            </div>
          </div>
        )}

        {executionMode !== "llm" && (
          <div>
            <TipLabel
              tip={
                executionMode === "agent" ? (
                  <>
                    <p>把上游节点的文档/图片变量交给模型使用。</p>
                    <p className="mt-1.5">
                      左边「变量名」就是模型引用这个文件时用的名字，随便起、能看懂就行
                      （例如 <code className="font-mono">doc</code>）。
                    </p>
                    <p className="mt-1.5">
                      文件要加在这一栏，模型才拿得到；只在「输入」框里写变量引用，模型读不到文件。
                    </p>
                  </>
                ) : (
                  <>
                    <p>上游节点的文档/图片变量，运行时会交给脚本处理。</p>
                    <p className="mt-1.5">
                      左边「变量名」是你给这个文件起的名字（1~64 个字符、不能重名），
                      脚本按这个名字取到对应文件。
                    </p>
                    <p className="mt-1.5">
                      脚本按固定文件名读取时，名字就要和脚本里写的一致。
                    </p>
                  </>
                )
              }
            >
              文件输入
            </TipLabel>
            <div className="space-y-1.5">
              {fileInputs.map((item, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <div className="w-28 shrink-0">
                    <TextInput
                      value={item.name}
                      onChange={(name) => fh.update(i, { ...item, name })}
                      placeholder="变量名，如 doc"
                      mono
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <VarRefInput
                      value={item.value}
                      onChange={(value) => fh.update(i, { ...item, value })}
                      sources={sources}
                      placeholder="{{#start_1.doc#}}"
                    />
                  </div>
                  <IconButton onClick={() => fh.remove(i)} title="删除">
                    ×
                  </IconButton>
                </div>
              ))}
            </div>
            <AddButton label="添加文件输入" onClick={() => fh.add({ name: "", value: "" })} />
            <HintText className="mt-1 block">
              左边填变量名，右边点 {'{}'} 选择上游的文档/图片变量；
              这个包期望什么文件、脚本怎么读，看{' '}
              <a href="/skills" className="underline underline-offset-2">技能包</a>{' '}
              页里该包的 SKILL.md 与文件清单。
            </HintText>
          </div>
        )}

        <div>
          {executionMode === "script" ? (
            <TipLabel
              tip={
                <>
                  <p>
                    这段文字会交给脚本的标准输入（stdin），相当于把正文直接喂给脚本。
                  </p>
                  <p className="mt-1.5">
                    一般引用上游变量，例如 {'{{#start_1.query#}}'}；
                    脚本只靠参数和文件输入就能干活时，这里可以留空。
                  </p>
                </>
              }
            >
              输入
            </TipLabel>
          ) : (
            <TipLabel
              tip={
                <>
                  <p>
                    交给技能处理的任务内容，通常引用开始节点里用户填的值，例如{' '}
                    <code className="font-mono">{'{{#start_1.query#}}'}</code>。
                  </p>
                  <p className="mt-1.5">
                    {executionMode === "agent"
                      ? '这里是任务描述；要处理的文档/图片走上面的「文件输入」，不要写在这里。'
                      : '模型拿它当用户消息，配合 SKILL.md 里的指令产出结果。'}
                  </p>
                </>
              }
            >
              输入<RequiredMark />
            </TipLabel>
          )}
          <VarRefInput
            multiline
            rows={4}
            value={String(data.input || "")}
            onChange={(input) => onChange({ input })}
            sources={sources}
            placeholder={
              executionMode === "script"
                ? "脚本要处理的正文（可选），如 {{#start_1.query#}}"
                : executionMode === "agent"
                  ? "交给技能处理的任务，如 {{#start_1.query#}}"
                  : "交给技能处理的内容，如 {{#start_1.query#}}"
            }
          />
          <HintText className="mt-1 block">
            输入框右侧的 {'{}'} 按钮可以插入上游变量；{configFieldsHint}，取决于该技能包的{' '}
            SKILL.md —— 到{' '}
            <a href="/skills" className="underline underline-offset-2">技能包</a> 页打开这个包即可查看。
          </HintText>
        </div>
      </div>

      {executionMode === "agent" ? (
        <Section title="执行模型" required>
          <HintText>
            {selected && selected.script_count > 0
              ? selected.scripts_enabled
                ? `模型会自己决定读哪个文件、跑哪个脚本（包内 ${selected.script_count} 个脚本）；沙箱无网络。`
                : `该技能包有 ${selected.script_count} 个脚本，但脚本开关未开启：需先到「技能包」页打开，Agent 才能执行脚本。`
              : "该技能包没有脚本：模型会读 SKILL.md、参考资料和上传的输入文件，不会执行代码。"}
          </HintText>
          <LlmModelPicker data={data} onChange={onChange} />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <TipLabel tip="含工具调用轮，用完强制出答案">最大轮次</TipLabel>
              <TextInput
                type="number"
                value={String(data.max_steps ?? 6)}
                onChange={(value) => onChange({ max_steps: Number(value) || 6 })}
              />
            </div>
            <div>
              <TipLabel tip="整节点总预算，含多次脚本执行">超时(秒)</TipLabel>
              <TextInput
                type="number"
                value={String(data.timeout ?? 180)}
                onChange={(value) => onChange({ timeout: Number(value) || 180 })}
              />
            </div>
          </div>
        </Section>
      ) : executionMode === "llm" ? (
        <Section title="执行模型" required tip="技能会把 SKILL.md 作为系统指令交给模型执行。">
          {selected && selected.script_count > 0 && (
            <HintText tone="warn">该技能包含 {selected.script_count} 个脚本；当前为模型执行，不会运行脚本。</HintText>
          )}
          <LlmModelPicker data={data} onChange={onChange} />
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label>温度</Label>
              <TextInput
                type="number"
                value={String(Number(Number(data.temperature ?? 0.2).toFixed(2)))}
                onChange={(value) => onChange({ temperature: value === "" ? 0.2 : Number(value) })}
              />
            </div>
            <div>
              <Label>最大输出</Label>
              <TextInput
                type="number"
                value={String(data.max_tokens ?? 2048)}
                onChange={(value) => onChange({ max_tokens: Number(value) || 2048 })}
              />
            </div>
            <div>
              <Label>超时(秒)</Label>
              <TextInput
                type="number"
                value={String(data.timeout ?? 120)}
                onChange={(value) => onChange({ timeout: Number(value) || 120 })}
              />
            </div>
          </div>
        </Section>
      ) : (
        <Section title="执行">
          <div className="w-32">
            <TipLabel tip="包含沙箱创建与脚本执行">超时(秒)</TipLabel>
            <TextInput
              type="number"
              value={String(data.timeout ?? 120)}
              onChange={(value) => onChange({ timeout: Number(value) || 120 })}
            />
          </div>
        </Section>
      )}
    </div>
  );
}


/** 旧版 REST 工具配置（无 source 的存量节点）：保留原有编辑能力 */
function LegacyRestToolForm({ data, onChange, sources }: PanelProps) {
  const auth = (data.auth as { type?: string; token?: string; header_name?: string; query_name?: string } | undefined) || { type: "none" };
  const headers = (data.headers as { key: string; value: string }[]) || [];
  const params = (data.params as { key: string; value: string }[]) || [];
  const hh = useListHelper<{ key: string; value: string }>(headers, (next) => onChange({ headers: next }));
  const ph = useListHelper<{ key: string; value: string }>(params, (next) => onChange({ params: next }));
  const bodyType = String(data.body_type || "none");
  return (
    <div className="space-y-5">
      <HintText tone="warn" className="block rounded-lg bg-amber-50 px-2.5 py-2 dark:bg-amber-500/10">
        旧版 REST 工具配置，仅用于兼容存量工作流。新节点请使用 MCP 工具或技能包。
      </HintText>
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
