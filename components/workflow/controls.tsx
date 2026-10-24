"use client";

/**
 * 配置面板共享控件 + 变量引用选择器（{{#node_id.var#}} 深度选择）。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Braces, Check, ChevronDown, ChevronRight, Copy, HelpCircle, X } from "lucide-react";
import {
  SECRET_MASKED_CLASS,
  SecretRevealButton,
} from "@/components/ui/secret-input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { UpstreamVarSource } from "@/types/workflow";

export interface PanelProps {
  data: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  sources: UpstreamVarSource[];
}

/**
 * 提示文案的统一规范。
 *
 * 原先每个面板各写各的：`Label` 的 hint 跟着 label 继承 `text-sm`、`Section` 的 hint 是
 * `text-xs`、还有一批 `text-[11px]` —— 同一屏里三种字号，看着很碎；颜色也都是随手挑的
 * 灰阶，「注意事项」「错误」两类信息长得一模一样，扫一眼分不出来。
 *
 * 这里收口成一份：**字号统一 12px / 常规字重**，颜色按「这条提示是干嘛用的」分语义。
 * 新增提示文案时从这里取，不要再手写 `text-[11px]` / 随手挑灰阶。
 */
export const HINT_FONT = "text-xs font-normal";

/**
 * 提示文案的语义色板。
 *
 * **只有一类是「说明文字」**：字段说明、分组说明、操作引导都是同一类信息
 * （解释这块是干什么的 / 该填什么），必须用同一种颜色 —— 之前把「分组说明」
 * 单独配了蓝灰，结果代码节点的「输入变量 / 输出变量」说明跟旁边的字段说明不同色，
 * 看着像漏改了。所以这里合并成一个 `hint`。
 *
 * 剩下三档是**真的有语义差异**才分色：注意事项（限制）、错误、纯标识。
 */
export const HINT_TONE = {
  /** 说明文字：字段说明 / 分组说明 / 操作引导。**最常见，要显眼** ——
   *  用青色而不是灰色：灰字在一片中性色里几乎沉底，青色和品牌蓝、琥珀、红都区分得开 */
  hint: "text-teal-600 dark:text-teal-300",
  /** 注意事项：限制 / 前提条件 */
  warn: "text-amber-600 dark:text-amber-400",
  /** 错误：加载失败 / 必填缺失 */
  danger: "text-red-600 dark:text-red-400",
  /** 纯标识：序号、分支 id 这类元信息，最浅 */
  meta: "text-slate-400/80 dark:text-stone-500/80",
} as const;

export type HintTone = keyof typeof HINT_TONE;

/** 统一的提示文案。字号由 `HINT_FONT` 收口，颜色由 `tone` 决定。 */
export function HintText({
  tone = "hint",
  className = "",
  children,
}: {
  tone?: HintTone;
  className?: string;
  children: React.ReactNode;
}) {
  return <span className={`${HINT_FONT} ${HINT_TONE[tone]} ${className}`}>{children}</span>;
}

export function Label({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label className="mb-1.5 block text-sm font-medium text-slate-600 dark:text-stone-300">
      {children}
      {hint && <span className={`ml-1 ${HINT_FONT} ${HINT_TONE.hint}`}>{hint}</span>}
    </label>
  );
}

/**
 * 提示气泡的统一外观。
 *
 * 原先住在 panels.tsx，但 `Section` 的 `tip` 也要用同一套气泡 —— 而 controls 与
 * panels 是单向依赖（panels 引 controls），气泡留在 panels 里 controls 就用不上。
 * 下沉到这里后样式只有一份，panels 直接 import，不再各写一套 className。
 */
export function TipBubble({ children }: { children: ReactNode }) {
  return (
    <TooltipContent
      side="top"
      align="start"
      sideOffset={8}
      collisionPadding={12}
      className="max-w-[280px] whitespace-normal break-words rounded-xl border border-[#243447] bg-[#152238] px-3.5 py-3 text-xs leading-5 text-stone-200 shadow-warm-lg dark:border-white/15 dark:bg-[#243447]"
    >
      {children}
    </TooltipContent>
  );
}

/** 标题 + 问号：说明收进问号里，标题行只留一个图标，不再把长文案平铺在字段旁边 */
export function TipLabel({ children, tip }: { children: ReactNode; tip: ReactNode }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className="mb-1.5 flex w-fit cursor-help items-center gap-1 rounded text-sm font-medium text-slate-600 outline-none focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-300"
          >
            {children}
            <HelpCircle className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-stone-500" />
          </span>
        </TooltipTrigger>
        <TipBubble>{tip}</TipBubble>
      </Tooltip>
    </TooltipProvider>
  );
}

/** 只有问号图标的提示：用在「过滤（可选）」这种自带分组小标题的位置 */
export function TipIcon({ tip, label = "说明" }: { tip: ReactNode; label?: string }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="shrink-0 rounded text-slate-400 outline-none transition hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-500 dark:hover:text-stone-300"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TipBubble>{tip}</TipBubble>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * 配置面板里的分组小标题。
 *
 * 字段多的节点（HTTP / 工具调用各 9 个字段）原先是一路平铺下来，没有段落感，
 * 找一项要滚着看半天。这里用「小标题 + 一条延伸的细线」分段 ——
 * 比加粗大标题克制，不会和字段标签抢层级。
 */
export function Section({ title, hint, tip, required, children }: { title: string; hint?: string; tip?: ReactNode; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs font-semibold text-slate-500 dark:text-stone-400">{title}</span>
        {required && <span className="shrink-0 text-red-500" aria-hidden>*</span>}
        {tip && <TipIcon tip={tip} label={`${title}说明`} />}
        {hint && <span className={`shrink-0 ${HINT_FONT} ${HINT_TONE.hint}`}>{hint}</span>}
        <span className="h-px flex-1 bg-slate-100 dark:bg-white/10" />
      </div>
      {children}
    </div>
  );
}

export const inputClass =
  "w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/10 px-3 py-2.5 text-sm text-slate-800 dark:text-stone-200 outline-none transition placeholder:text-slate-400 dark:placeholder:text-stone-500 hover:border-slate-300 dark:hover:border-white/20 focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:focus:ring-brand-400/40";

export function TextInput({
  value,
  onChange,
  placeholder,
  mono,
  type = "text",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  /** 只用来选 number/email 这类普通类型；密钥字段请用下面的 SecretInput */
  type?: string;
}) {
  return (
    <input
      type={type}
      // 挡掉浏览器自动填充：Chrome/Edge 会把工作流面板这一组裸输入框误判成
      // 「地址 / 车辆信息」表单，在输入框失焦时弹「保存信息」。
      // `data-form-type="other"` 是给自动填充引擎的额外提示（Chrome 有时忽略 off）。
      autoComplete="off"
      data-form-type="other"
      className={`${inputClass} ${mono ? "font-mono" : ""}`}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/**
 * 密钥输入框（API Key 用）。
 *
 * 样式沿用工作流面板这套紧凑输入框，但**不要**给它传 `type="password"`：
 * Chromium 会把页面上的 password 输入框当成登录凭据，抽屉卸载时弹
 * 「要更新 admin 的密码吗」。改成 text + 遮蔽 class 就不再有这个提示，
 * 遮挡效果不变。完整原因见 `components/ui/secret-input.tsx` 顶部注释。
 */
export function SecretInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [revealed, setRevealed] = useState(false);
  // 空值时不遮：占位提示也会被 text-security 一起打码
  const masked = !revealed && value.length > 0;

  return (
    <div className="relative">
      <input
        type="text"
        autoComplete="off"
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        className={`${inputClass} pr-7 ${masked ? SECRET_MASKED_CLASS : ""}`}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      <SecretRevealButton
        revealed={revealed}
        onToggle={() => setRevealed((prev) => !prev)}
        className="right-1.5 p-0.5"
        iconClassName="h-3.5 w-3.5"
      />
    </div>
  );
}

export function TextArea({
  value,
  onChange,
  rows = 3,
  placeholder,
  mono,
}: {
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  mono?: boolean;
}) {
  return (
    <textarea
      autoComplete="off"
      data-form-type="other"
      className={`${inputClass} resize-y leading-5 ${mono ? "font-mono" : ""}`}
      rows={rows}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  /** value 为空串时显示的占位项（禁用且不可选中） */
  placeholder?: string;
}) {
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      {placeholder ? (
        <option value="" disabled hidden>
          {placeholder}
        </option>
      ) : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * 开关。
 *
 * `label` 会显示在开关右侧；当标签由外部 `<Label>` 提供时（例如和输入框并排
 * 组成两栏、需要两个标签对齐在同一水平线上），可以不传 `label`，
 * 用 `ariaLabel` 保证可访问名称不丢。
 */
export function Switch({
  checked,
  onChange,
  label,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-label={ariaLabel ?? label}
      aria-pressed={checked}
      className="flex items-center gap-2 text-sm text-slate-600 dark:text-stone-300"
    >
      <span
        className={`relative rounded-full transition-colors ${checked ? "bg-brand-500" : "bg-slate-300 dark:bg-white/15"}`}
        style={{ height: 20, width: 36 }}
      >
        {/* 滑块必须是实心浅色：轨道在选中态是实心 bg-brand-500，
            滑块若用 dark:bg-white/10 会直接融进轨道里，开关看起来是坏的。 */}
        <span
          className="absolute top-0.5 h-4 w-4 rounded-full bg-white dark:bg-slate-100 transition-all"
          style={{ left: checked ? 18 : 2 }}
        />
      </span>
      {label ? <span>{label}</span> : null}
    </button>
  );
}

export function IconButton({ onClick, title, children, disabled }: { onClick: () => void; title: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-red-500 disabled:opacity-40 disabled:hover:bg-transparent dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-red-400 dark:disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

// ---------------- 变量选择器 ----------------
/** 变量弹层的尺寸（与下面的 w-80 / max-h-80 对应）：用来算「下方放不下就向上弹」，以及右对齐时别越出视口 */
const PICKER_W = 320;
const PICKER_MAX_H = 336;
/**
 * 空态（没有任何上游变量）的弹层尺寸，与下面的 `w-60` 对应。
 *
 * 空态里只有两行说明，沿用 320px 会把文字顶到弹层最左缘 —— 而弹层又是右对齐
 * `{}` 按钮的，于是文案离按钮将近 300px，看起来像浮在抽屉中间。收窄到 240px，
 * 文案刚好占满一行半，视觉上就贴在按钮左下角。
 */
const EMPTY_PICKER_W = 240;
const EMPTY_PICKER_MAX_H = 120;

/**
 * 「已插入变量」的配色。
 *
 * 同一个变量（同一个 ref）始终同色 —— 插两次也是同色，一眼能认出「这是同一个」；
 * 不同变量按首次出现的顺序取色，超过 6 个循环。色相拉开（学院蓝 / 天蓝 / 绿 / 紫 / 粉 / 琥珀），
 * 在浅色和深色底上都能分辨，也不和旁边的品牌蓝撞成一片。
 */
const TOKEN_TONES = [
  "bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-500/30",
  "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
  "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
  "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30",
  "bg-pink-50 text-pink-700 ring-pink-200 dark:bg-pink-500/15 dark:text-pink-300 dark:ring-pink-500/30",
  "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
] as const;

/**
 * 弹层顶部的「已插入变量」管理区。
 *
 * 原来这块是输入框下方常驻的一行标签，会把同一行的其它控件顶得高低不齐
 * （模板变量那行的「变量名」输入框就被挤到下面去了）。挪进弹层后，输入框高度恒定，
 * 行内所有控件自然齐平；按钮上的角标负责「已插入几个」的即时反馈。
 *
 * 单独抽出来是因为「上游连线已断、但输入框里还留着引用」时也要能删 ——
 * 那种情况下弹层走的是「暂无可用变量」分支，同样得把这区显示出来。
 */
function InsertedTokens({
  tokens,
  sources,
  onRemove,
}: {
  tokens: { ref: string; start: number; end: number }[];
  sources: UpstreamVarSource[];
  onRemove?: (index: number) => void;
}) {
  if (!tokens.length) return null;

  /** ref → 配色下标，按首次出现顺序分配 */
  const toneIndex = new Map<string, number>();
  tokens.forEach((t) => {
    if (!toneIndex.has(t.ref)) toneIndex.set(t.ref, toneIndex.size);
  });

  return (
    <div className="mb-1 rounded-lg border border-slate-100 bg-slate-50/70 p-1.5 dark:border-white/10 dark:bg-white/5">
      <div className="flex items-center justify-between px-1 pb-1.5">
        <span className={`${HINT_FONT} ${HINT_TONE.meta}`}>已插入 {tokens.length} 个变量</span>
        <span className={`${HINT_FONT} ${HINT_TONE.meta}`}>点 × 删除</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {tokens.map((t, i) => (
          <span
            key={`${t.ref}-${t.start}`}
            className={`inline-flex max-w-full items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium ring-1 ${
              TOKEN_TONES[(toneIndex.get(t.ref) ?? 0) % TOKEN_TONES.length]
            }`}
          >
            <span className="max-w-44 truncate" title={t.ref}>
              {varFriendlyName(t.ref, sources)}
            </span>
            <button
              type="button"
              title="删除这个变量"
              className="ml-0.5 shrink-0 rounded p-0.5 opacity-60 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/15"
              onClick={() => onRemove?.(i)}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

function VarPickerPopover({
  sources,
  onPick,
  onClose,
  style,
  tokens = [],
  onRemove,
}: {
  sources: UpstreamVarSource[];
  onPick: (ref: string) => void;
  onClose: () => void;
  /** 由调用方按按钮位置算好的视口坐标（弹层是 fixed 定位，见 VarRefInput 的注释） */
  style?: React.CSSProperties;
  /** 输入框里已有的变量（含位置），用于弹层顶部「已插入」管理区 */
  tokens?: { ref: string; start: number; end: number }[];
  onRemove?: (index: number) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set(sources.slice(0, 1).map((s) => s.node_id)));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as globalThis.Node)) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  if (!sources.length) {
    return (
      <div ref={ref} style={style} className="fixed z-[60] max-h-80 w-60 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 text-sm text-slate-500 shadow-warm-lg dark:border-white/10 dark:bg-[#151e2a] dark:text-stone-400">
        {/* 上游连线断了但值里还留着引用时，这里也要能删 —— 否则只能去输入框里手动圈选 */}
        <InsertedTokens tokens={tokens} sources={sources} onRemove={onRemove} />
        <div className="p-2">
          <p className="font-medium text-slate-600 dark:text-stone-300">暂无可用变量</p>
          <p className="mt-1 leading-5">先从上游节点连线到当前节点，即可引用它们的输出。</p>
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} style={style} className="fixed z-[60] max-h-80 w-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#151e2a] p-1.5 shadow-warm-lg">
      <InsertedTokens tokens={tokens} sources={sources} onRemove={onRemove} />
      {sources.map((src) => (
        <div key={src.node_id}>
          <button
            type="button"
            className="flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-slate-700 dark:text-stone-200 hover:bg-slate-50 dark:hover:bg-white/5"
            onClick={() =>
              setExpanded((prev) => {
                const next = new Set(prev);
                if (next.has(src.node_id)) next.delete(src.node_id);
                else next.add(src.node_id);
                return next;
              })
            }
          >
            {expanded.has(src.node_id) ? <ChevronDown className="h-3 w-3 text-slate-400 dark:text-stone-500" /> : <ChevronRight className="h-3 w-3 text-slate-400 dark:text-stone-500" />}
            <span className="flex-1 truncate">{src.title}</span>
            {/* 全局变量不是画布节点，标一下「运行时」，免得用户去画布上找一个不存在的节点 */}
            {src.is_global && (
              <span className={`${HINT_FONT} ${HINT_TONE.meta}`}>运行时</span>
            )}
            <span className={`${HINT_FONT} ${HINT_TONE.meta}`}>{src.variables.length} 项</span>
          </button>
          {expanded.has(src.node_id) && (
            <div className="ml-4 border-l border-slate-100 dark:border-white/10 pl-1.5">
              {src.variables.length === 0 && (
                <p className={`px-2 py-1 ${HINT_FONT} ${HINT_TONE.hint}`}>该节点无输出变量</p>
              )}
              {src.variables.map((v) => (
                <button
                  key={v.name}
                  type="button"
                  className="block w-full rounded-lg px-2 py-1.5 text-left text-[13px] text-slate-600 dark:text-stone-300 hover:bg-brand-50 dark:hover:bg-brand-500/15 hover:text-brand-700 dark:hover:text-brand-300"
                  onClick={() => {
                    onPick(`{{#${src.node_id}.${v.name}#}}`);
                    onClose();
                  }}
                >
                  <span className="font-mono">{v.name}</span>
                  <span className={`ml-1 ${HINT_FONT} ${HINT_TONE.meta}`}>{v.type}</span>
                  {/* 可选字段在原文没提到时根本不会出现在输出里，引用它会直接
                      VARIABLE_NOT_FOUND。之前变量树一视同仁，用户无从判断
                      哪些引用「可能拿不到值」。 */}
                  {v.may_be_missing === "true" && (
                    <span
                      className="ml-1 rounded bg-amber-50 px-1 text-[11px] text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                      title="可选字段：原文没提到时不会输出，下游引用它会报「变量不存在」，建议用变量聚合节点兜底"
                    >
                      可能缺失
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** 变量引用 token：{{#节点.字段#}} / {{#_global.名字#}} */
const VAR_TOKEN_RE = /\{\{#([^#{}]+)#\}\}/g;

/** 解析值里所有变量引用的出现位置。同一变量出现多次各算一次——标签删除删的就是那一次 */
function parseVarTokens(value: string): { ref: string; start: number; end: number }[] {
  const out: { ref: string; start: number; end: number }[] = [];
  VAR_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = VAR_TOKEN_RE.exec(value))) {
    out.push({ ref: m[1].trim(), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** 把引用翻译成「节点标题 · 字段」友好名，与变量选择弹框里的命名一致 */
function varFriendlyName(ref: string, sources: UpstreamVarSource[]): string {
  const dot = ref.indexOf(".");
  if (dot === -1) return ref;
  const nodeId = ref.slice(0, dot);
  const field = ref.slice(dot + 1);
  const src = sources.find((s) => s.node_id === nodeId);
  return src ? `${src.title} · ${field}` : ref;
}

/** 高亮层内容：把变量 token 渲染成胶囊底色块（文字透明——真实文字由上层输入框显示） */
function renderTokenPills(value: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokens = parseVarTokens(value);
  let cur = 0;
  tokens.forEach((t, i) => {
    if (t.start > cur) nodes.push(<span key={`t${i}`}>{value.slice(cur, t.start)}</span>);
    nodes.push(
      <span key={`v${i}`} className="rounded bg-brand-100 px-0.5 text-transparent dark:bg-brand-500/25">
        {value.slice(t.start, t.end)}
      </span>,
    );
    cur = t.end;
  });
  if (cur < value.length) nodes.push(<span key="tail">{value.slice(cur)}</span>);
  return nodes;
}

/**
 * 带「变量胶囊高亮 + 悬浮全文」的字段本体（VarRefInput 内部用）。
 *
 * 高亮层垫在输入框下面，几何上完全对齐（同内边距/同字号/同字体），变量 token
 * 的位置涂上胶囊底色；输入框文字保持可见、背景透明——这样删变量时能一眼看清
 * 每个 {{#...#}} 的范围，不容易带错邻居。胶囊层文字透明、只留底色，避免与输入框
 * 文字叠影。单行框内容横向溢出、多行框纵向溢出时，悬浮显示完整内容。
 */
function VarTokenField({
  value,
  onChange,
  placeholder,
  mono,
  multiline,
  rows = 3,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  multiline?: boolean;
  rows?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState(false);
  /** 浮层向上还是向下弹：输入框贴近抽屉顶部时向上弹会被裁掉，自动换向 */
  const [placement, setPlacement] = useState<"top" | "bottom">("top");
  /** 浮层的固定定位坐标（视口坐标）。浮层走 createPortal 挂到 body ——
      absolute 浮层在配置抽屉这种 overflow 容器里会被右缘裁掉 */
  const [tipPos, setTipPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const syncScroll = () => {
    const el = inputRef.current ?? taRef.current;
    const ov = overlayRef.current;
    if (el && ov) {
      ov.scrollLeft = el.scrollLeft;
      ov.scrollTop = el.scrollTop;
    }
  };
  useEffect(syncScroll, [value]);

  const hoverCheck = () => {
    const el = inputRef.current ?? taRef.current;
    const wrap = wrapRef.current;
    if (!el || !wrap) return;
    const overflow =
      el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    setTip(overflow);
    if (!overflow) {
      setTipPos(null);
      return;
    }
    const rect = wrap.getBoundingClientRect();
    const above = rect.top;
    const below = window.innerHeight - rect.bottom;
    setPlacement(above >= below ? "top" : "bottom");
    // 浮层宽度封顶 440，且左右都夹在视口内（Right 遮挡就是这么来的：
    // absolute 浮层从输入框左缘起排，右半截伸出抽屉被裁掉）
    const width = Math.min(440, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    // 浮层高度估算：标题栏 ≈30 + 内容 max-h ≈224 + 边框内边距
    const EST_H = 260;
    const top =
      above >= below ? Math.max(8, rect.top - EST_H - 6) : Math.min(rect.bottom + 6, window.innerHeight - EST_H - 8);
    setTipPos({ left, top, width });
  };

  const copyValue = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* 剪贴板不可用（如非安全上下文）就静默失败，浮层本身仍可阅读 */
    }
  };

  // 输入框背景必须透明，垫在下面的胶囊层才透得出来；文字保持可见，输入/选区/光标行为不变
  const fieldClass = `${inputClass.replace("bg-white dark:bg-white/10", "bg-transparent dark:bg-transparent")} relative z-10 ${
    mono ? "font-mono" : ""
  } ${multiline ? "resize-y leading-5" : ""}`;

  return (
    <div ref={wrapRef} className="relative" onMouseEnter={hoverCheck} onMouseLeave={() => setTip(false)}>
      <div
        ref={overlayRef}
        aria-hidden
        className={`pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-xl border border-transparent px-3 py-2.5 text-sm text-transparent ${
          mono ? "font-mono" : ""
        } ${multiline ? "whitespace-pre-wrap break-words leading-5" : "whitespace-pre"}`}
      >
        {renderTokenPills(value)}
      </div>
      {multiline ? (
        <textarea
          ref={taRef}
          autoComplete="off"
          data-form-type="other"
          className={fieldClass}
          rows={rows}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
        />
      ) : (
        <input
          ref={inputRef}
          type="text"
          autoComplete="off"
          data-form-type="other"
          className={fieldClass}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
        />
      )}
      {/* 内容超出可视区时，悬浮展示全文（绝对定位，不挤动布局）。
          浮层里变量同样渲染成可见的品牌色胶囊 + 标题栏标明变量个数，并提供一键复制 */}
      {/* 浮层挂 body + fixed 定位：配置抽屉是 overflow 容器，absolute 浮层的
          右半截会被抽屉右缘裁掉（End 节点多变量输入框上实测）；坐标由
          hoverCheck 按输入框位置现算并夹在视口内。字号 13/14px，原来 11/12px 太小 */}
      {tip && value && tipPos &&
        createPortal(
          <div
            style={{
              position: "fixed",
              left: tipPos.left,
              top: tipPos.top,
              width: tipPos.width,
            }}
            className="z-[70] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-white/15 dark:bg-[#151e2a]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-white/10 dark:bg-white/5">
              <span className="text-xs font-semibold tracking-wide text-slate-500 dark:text-stone-400">
                完整内容{parseVarTokens(value).length > 0 ? ` · ${parseVarTokens(value).length} 个变量` : ""}
              </span>
              <button
                type="button"
                onClick={() => void copyValue()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-500 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 dark:border-white/10 dark:text-stone-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "已复制" : "复制"}
              </button>
            </div>
            <div className="max-h-56 overflow-auto whitespace-pre-wrap px-3 py-2.5 text-sm leading-6 text-slate-700 [overflow-wrap:anywhere] dark:text-stone-200">
              {(() => {
                const tokens = parseVarTokens(value);
                if (!tokens.length) return value;
                const parts: React.ReactNode[] = [];
                let cur = 0;
                tokens.forEach((t, i) => {
                  if (t.start > cur) parts.push(<span key={`p${i}`}>{value.slice(cur, t.start)}</span>);
                  parts.push(
                    <span
                      key={`v${i}`}
                      /* 必须是纯 inline：inline-block 无论里面套 inline 还是 block，基线都不等于
                         文字基线（套 block 时取 block 底边，实测整体下沉 7px；套 overflow:hidden
                         时取盒子底边），胶囊里的字就会和「前」「后」错开。纯 inline 与周围文字
                         同处一个 line box，基线天然一致。代价是不能再 max-w/truncate ——
                         变量 token 本身很短，tip 容器也有 overflow-wrap:anywhere 兜底换行 */
                      className="mx-px rounded bg-brand-50 px-1 py-px font-mono text-[13px] text-brand-700 ring-1 ring-brand-200 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-500/30"
                    >
                      {`{{#${t.ref}#}}`}
                    </span>,
                  );
                  cur = t.end;
                });
                if (cur < value.length) parts.push(<span key="tail">{value.slice(cur)}</span>);
                return parts;
              })()}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** 带变量选择器的输入框：点击 {x} 或在多行框内按 "/" 唤起上游变量树（MaxKB 交互对齐） */
export function VarRefInput({
  value,
  onChange,
  sources,
  placeholder,
  multiline,
  rows = 3,
  mono,
}: {
  value: string;
  onChange: (v: string) => void;
  sources: UpstreamVarSource[];
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  mono?: boolean;
}) {
  const [open, setOpen] = useState(false);
  /** 弹层坐标（视口坐标）。配置抽屉主体是 overflow-y-auto，弹层若用 absolute 挂在里面会被裁掉 ——
   *  左值/右值那种「按钮贴着抽屉右缘」的字段，弹层向左伸出去的那 88px 直接看不见（实测）。
   *  所以改成 createPortal 到 body + position: fixed，坐标按按钮 getBoundingClientRect 现算；
   *  与 model-select.tsx 的模型下拉同一套打法。 */
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  /** 当前值里的变量引用（含位置）：按钮角标、弹层里的「已插入」区都读这一份 */
  const tokens = parseVarTokens(value);

  /** 删掉第 index 个引用。按位置切片而不是按字符串替换 —— 同一个变量插两次时，
      只有被点的那一处会消失 */
  const removeToken = (index: number) => {
    const t = tokens[index];
    if (!t) return;
    onChange(value.slice(0, t.start) + value.slice(t.end));
  };

  /** 贴着按钮右缘显示；下方放不下就向上弹（弹层高度按源码里的 max-h-80 估）。
   *  空态弹层窄得多（只有两行说明），宽度和高度估值都得跟着换，否则会按 320px
   *  右对齐算出坐标、实际却渲染 240px，结果弹层整体偏左 80px。 */
  const openPicker = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const empty = sources.length === 0;
    const width = empty ? EMPTY_PICKER_W : PICKER_W;
    const maxH = empty ? EMPTY_PICKER_MAX_H : PICKER_MAX_H;
    const below = window.innerHeight - r.bottom;
    const top = below < maxH + 12 ? Math.max(8, r.top - maxH - 8) : r.bottom + 6;
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    setPos({ top, left });
    setOpen(true);
  };

  // 弹层是 fixed 定位：抽屉一滚就与按钮脱位（改窗口大小同理），直接关掉最省事
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const picker = (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        title={
          tokens.length > 0
            ? `已插入 ${tokens.length} 个变量，点此查看 / 删除或继续插入`
            : "插入上游变量（多行输入框内按 / 也可唤起）"
        }
        onClick={() => (open ? setOpen(false) : openPicker())}
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 dark:border-white/10 dark:text-stone-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
      >
        <Braces className="h-4 w-4" />
        {tokens.length > 0 && (
          <span className="pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-medium leading-none text-white ring-2 ring-white dark:ring-[#151e2a]">
            {tokens.length}
          </span>
        )}
      </button>
      {open &&
        pos &&
        createPortal(
          <VarPickerPopover
            sources={sources}
            tokens={tokens}
            onRemove={removeToken}
            onPick={(ref) => onChange(value ? `${value}${ref}` : ref)}
            onClose={() => setOpen(false)}
            style={{ top: pos.top, left: pos.left }}
          />,
          document.body,
        )}
    </div>
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "/" && !open) {
      e.preventDefault(); // 不落斜杠，直接唤起变量树
      openPicker();
    }
  };

  return (
    <div className="flex items-start gap-1.5">
      {/* min-w-0 必须有：flex 项默认 min-width:auto，会被内部 <input> 的 min-content 撑住不让缩，
          窄面板（如右侧配置抽屉）里整行就会横向溢出、出现横向滚动条 */}
      <div className="min-w-0 flex-1" onKeyDown={handleKeyDown}>
        <VarTokenField value={value} onChange={onChange} placeholder={placeholder} mono={mono} multiline={multiline} rows={rows} />
      </div>
      {picker}
    </div>
  );
}

/** 值输入：支持变量引用（左侧大输入 + 右侧 {x}） */
export function NamedValueRow({
  item,
  onChange,
  onRemove,
  sources,
  valuePlaceholder,
}: {
  item: { name: string; value: string };
  onChange: (next: { name: string; value: string }) => void;
  onRemove: () => void;
  sources: UpstreamVarSource[];
  valuePlaceholder?: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <input
        /* 固定宽度而不是 flex-1：变量名通常只有几个字符，和值平分宽度会让值框只剩
           110px 左右（里面还要塞 {x} 按钮），引用一长就看不见、天天弹悬浮提示。
           「!」不能省：inputClass 自带 w-full，同一属性谁后生成谁赢，实测 w-full 赢 */
        className={`${inputClass} !w-28 shrink-0`}
        autoComplete="off"
        data-form-type="other"
        value={item.name}
        placeholder="变量名"
        onChange={(e) => onChange({ ...item, name: e.target.value })}
      />
      <div className="min-w-0 flex-1">
        <VarRefInput value={item.value} onChange={(v) => onChange({ ...item, value: v })} sources={sources} placeholder={valuePlaceholder} />
      </div>
      <IconButton onClick={onRemove} title="删除">
        <X className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

/** 头部 Key/Value 里出现非 ASCII(如中文)时的检测:HTTP 头只支持 ASCII */
const NON_ASCII = /[^\x00-\x7F]/;

export function KeyValueRow({
  item,
  onChange,
  onRemove,
  sources,
  keyPlaceholder = "Key",
  warnNonAscii = false,
}: {
  item: { key: string; value: string };
  onChange: (next: { key: string; value: string }) => void;
  onRemove: () => void;
  sources: UpstreamVarSource[];
  keyPlaceholder?: string;
  /** 请求头场景开启:Key/Value 含中文时行内提示(后端会拒绝,提前在界面上说清楚) */
  warnNonAscii?: boolean;
}) {
  const hasNonAscii = warnNonAscii && (NON_ASCII.test(item.key) || NON_ASCII.test(item.value));
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <input
          /* !w-28 的「!」不能省：inputClass 里带 w-full，而 w-full 与 w-28 是同一属性，
             Tailwind 生成 CSS 的先后顺序决定谁赢（实测 w-full 赢）→ Key 框会撑满整行，
             把值那一列挤成 0 宽、整行横向溢出（配置抽屉里就必须左右拖着才能看全）。
             加 ! 让宽度确实是 7rem。 */
          className={`${inputClass} !w-28 shrink-0`}
          autoComplete="off"
          data-form-type="other"
          value={item.key}
          placeholder={keyPlaceholder}
          onChange={(e) => onChange({ ...item, key: e.target.value })}
        />
        <div className="min-w-0 flex-1">
          <VarRefInput value={item.value} onChange={(v) => onChange({ ...item, value: v })} sources={sources} />
        </div>
        <IconButton onClick={onRemove} title="删除">
          <X className="h-3.5 w-3.5" />
        </IconButton>
      </div>
      {hasNonAscii && (
        <p className={`mt-1 leading-4 ${HINT_FONT} ${HINT_TONE.warn}`}>
          请求头不支持中文,请把中文内容放到查询参数或请求体里
        </p>
      )}
    </div>
  );
}

export function useListHelper<T>(list: T[], onChange: (next: T[]) => void) {
  return useMemo(
    () => ({
      list,
      add: (item: T) => onChange([...list, item]),
      update: (idx: number, next: T) => onChange(list.map((v, i) => (i === idx ? next : v))),
      remove: (idx: number) => onChange(list.filter((_, i) => i !== idx)),
    }),
    [list, onChange],
  );
}
