"use client";

/**
 * 配置面板共享控件 + 变量引用选择器（{{#node_id.var#}} 深度选择）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Braces, ChevronDown, ChevronRight, X } from "lucide-react";
import {
  SECRET_MASKED_CLASS,
  SecretRevealButton,
} from "@/components/ui/secret-input";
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
   *  用青色而不是灰色：灰字在一片中性色里几乎沉底，青色和品牌橙、琥珀、红都区分得开 */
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

export function Label({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <label className="mb-1.5 block text-sm font-medium text-slate-600 dark:text-stone-300">
      {children}
      {hint && <span className={`ml-1 ${HINT_FONT} ${HINT_TONE.hint}`}>{hint}</span>}
    </label>
  );
}

/**
 * 配置面板里的分组小标题。
 *
 * 字段多的节点（HTTP / 工具调用各 9 个字段）原先是一路平铺下来，没有段落感，
 * 找一项要滚着看半天。这里用「小标题 + 一条延伸的细线」分段 ——
 * 比加粗大标题克制，不会和字段标签抢层级。
 */
export function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs font-semibold text-slate-500 dark:text-stone-400">{title}</span>
        {hint && <span className={`shrink-0 ${HINT_FONT} ${HINT_TONE.hint}`}>{hint}</span>}
        <span className="h-px flex-1 bg-slate-100 dark:bg-white/10" />
      </div>
      {children}
    </div>
  );
}

const inputClass =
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
          className="absolute top-0.5 h-4 w-4 rounded-full bg-white dark:bg-stone-100 transition-all"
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

function VarPickerPopover({
  sources,
  onPick,
  onClose,
  style,
}: {
  sources: UpstreamVarSource[];
  onPick: (ref: string) => void;
  onClose: () => void;
  /** 由调用方按按钮位置算好的视口坐标（弹层是 fixed 定位，见 VarRefInput 的注释） */
  style?: React.CSSProperties;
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
      <div ref={ref} style={style} className="fixed z-[60] w-64 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#241d19] p-3 text-sm text-slate-500 dark:text-stone-400 shadow-warm-lg">
        <p className="font-medium text-slate-600 dark:text-stone-300">暂无可用变量</p>
        <p className="mt-1 leading-5">先从上游节点连线到当前节点，即可引用它们的输出。</p>
      </div>
    );
  }

  return (
    <div ref={ref} style={style} className="fixed z-[60] max-h-80 w-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#241d19] p-1.5 shadow-warm-lg">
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
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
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

  /** 贴着按钮右缘显示；下方放不下就向上弹（弹层高度按源码里的 max-h-80 估） */
  const openPicker = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const top = below < PICKER_MAX_H + 12 ? Math.max(8, r.top - PICKER_MAX_H - 8) : r.bottom + 6;
    const left = Math.max(8, Math.min(r.right - PICKER_W, window.innerWidth - PICKER_W - 8));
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
        title="插入上游变量（多行输入框内按 / 也可唤起）"
        onClick={() => (open ? setOpen(false) : openPicker())}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 dark:border-white/10 dark:text-stone-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
      >
        <Braces className="h-4 w-4" />
      </button>
      {open &&
        pos &&
        createPortal(
          <VarPickerPopover
            sources={sources}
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
        {multiline ? (
          <TextArea value={value} onChange={onChange} rows={rows} placeholder={placeholder} mono={mono} />
        ) : (
          <TextInput value={value} onChange={onChange} placeholder={placeholder} mono={mono} />
        )}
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
        className={`${inputClass} flex-1`}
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
