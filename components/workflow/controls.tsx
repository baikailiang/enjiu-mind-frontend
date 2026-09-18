"use client";

/**
 * 配置面板共享控件 + 变量引用选择器（{{#node_id.var#}} 深度选择）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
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

export function Label({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300">
      {children}
      {hint && <span className="ml-1 font-normal text-slate-400 dark:text-stone-500">{hint}</span>}
    </label>
  );
}

const inputClass =
  "w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/10 px-3 py-2 text-xs text-slate-800 dark:text-stone-200 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:focus:ring-brand-400/40";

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
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2 text-xs text-slate-600 dark:text-stone-300"
    >
      <span
        className={`relative rounded-full transition-colors ${checked ? "bg-brand-500" : "bg-slate-300 dark:bg-white/15"}`}
        style={{ height: 18, width: 32 }}
      >
        {/* 滑块必须是实心浅色：轨道在选中态是实心 bg-brand-500，
            滑块若用 dark:bg-white/10 会直接融进轨道里，开关看起来是坏的。 */}
        <span
          className="absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white dark:bg-stone-100 transition-all"
          style={{ left: checked ? 16 : 2 }}
        />
      </span>
      {label}
    </button>
  );
}

export function IconButton({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-red-500 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-red-400"
    >
      {children}
    </button>
  );
}

// ---------------- 变量选择器 ----------------
function VarPickerPopover({
  sources,
  onPick,
  onClose,
}: {
  sources: UpstreamVarSource[];
  onPick: (ref: string) => void;
  onClose: () => void;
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
      <div ref={ref} className="absolute right-0 top-8 z-50 w-64 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#241d19] p-3 text-xs text-slate-500 dark:text-stone-400 shadow-warm-lg">
        <p className="font-medium text-slate-600 dark:text-stone-300">暂无可用变量</p>
        <p className="mt-1 leading-4">先从上游节点连线到当前节点，即可引用它们的输出。</p>
      </div>
    );
  }

  return (
    <div ref={ref} className="absolute right-0 top-8 z-50 max-h-72 w-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#241d19] p-1.5 shadow-warm-lg">
      {sources.map((src) => (
        <div key={src.node_id}>
          <button
            type="button"
            className="flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-700 dark:text-stone-200 hover:bg-slate-50 dark:hover:bg-white/5"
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
            <span className="text-[10px] font-normal text-slate-400 dark:text-stone-500">{src.variables.length} 项</span>
          </button>
          {expanded.has(src.node_id) && (
            <div className="ml-4 border-l border-slate-100 dark:border-white/10 pl-1.5">
              {src.variables.length === 0 && <p className="px-2 py-1 text-[11px] text-slate-400 dark:text-stone-500">该节点无输出变量</p>}
              {src.variables.map((v) => (
                <button
                  key={v.name}
                  type="button"
                  className="block w-full rounded-lg px-2 py-1 text-left text-[11px] text-slate-600 dark:text-stone-300 hover:bg-brand-50 dark:hover:bg-brand-500/15 hover:text-brand-700 dark:hover:text-brand-300"
                  onClick={() => {
                    onPick(`{{#${src.node_id}.${v.name}#}}`);
                    onClose();
                  }}
                >
                  <span className="font-mono">{v.name}</span>
                  <span className="ml-1 text-[10px] text-slate-400 dark:text-stone-500">{v.type}</span>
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
  const picker = (
    <div className="relative">
      <button
        type="button"
        title="插入上游变量（多行输入框内按 / 也可唤起）"
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 dark:border-white/10 dark:text-stone-400 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
      >
        <Braces className="h-3.5 w-3.5" />
      </button>
      {open && <VarPickerPopover sources={sources} onPick={(ref) => onChange(value ? `${value}${ref}` : ref)} onClose={() => setOpen(false)} />}
    </div>
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "/" && !open) {
      e.preventDefault(); // 不落斜杠，直接唤起变量树
      setOpen(true);
    }
  };

  return (
    <div className="flex items-start gap-1.5">
      <div className="flex-1" onKeyDown={handleKeyDown}>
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
        value={item.name}
        placeholder="变量名"
        onChange={(e) => onChange({ ...item, name: e.target.value })}
      />
      <div className="flex-1">
        <VarRefInput value={item.value} onChange={(v) => onChange({ ...item, value: v })} sources={sources} placeholder={valuePlaceholder} />
      </div>
      <IconButton onClick={onRemove} title="删除">
        <X className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

export function KeyValueRow({
  item,
  onChange,
  onRemove,
  sources,
  keyPlaceholder = "Key",
}: {
  item: { key: string; value: string };
  onChange: (next: { key: string; value: string }) => void;
  onRemove: () => void;
  sources: UpstreamVarSource[];
  keyPlaceholder?: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <input
        className={`${inputClass} w-28 shrink-0`}
        value={item.key}
        placeholder={keyPlaceholder}
        onChange={(e) => onChange({ ...item, key: e.target.value })}
      />
      <div className="flex-1">
        <VarRefInput value={item.value} onChange={(v) => onChange({ ...item, value: v })} sources={sources} />
      </div>
      <IconButton onClick={onRemove} title="删除">
        <X className="h-3.5 w-3.5" />
      </IconButton>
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
