"use client";

/**
 * 列表操作节点的「字段」选择器。
 *
 * 过滤/排序字段本质上是上游数组元素的属性名。DSL 里拿不到元素 schema
 * （迭代 results、代码返回的数组都只声明为 object），所以这里从实际数据反推：
 *   1. 本次运行的上游输出（nodeStates，最新）；
 *   2. 最近几次已落库运行的节点输出（刷新页面后仍可用）；
 *   3. 上游迭代节点子图里结束节点的输出名（没跑过也能给静态建议）；
 *   4. 输入框里直接写的 JSON 数组字面量。
 * 拿不到建议时仍保留手动输入；支持后端 _dig 的 a.b 嵌套路径。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, CornerDownLeft, Loader2, Minus } from "lucide-react";
import { inputClass } from "@/components/workflow/controls";
import { useWorkflowStore } from "@/components/workflow/store";
import { getWorkflowRun, listWorkflowRuns } from "@/lib/api";

const WHOLE_VAR_REF = /^\s*\{\{#([^#{}]+)#\}\}\s*$/;
const MAX_SAMPLE_ITEMS = 20;
const MAX_NESTED_DEPTH = 2;
const MAX_FIELDS = 60;

export interface ListInputRef {
  nodeId: string;
  path: string;
}

/** 整个输入值必须就是一个变量引用（列表操作的输入不允许拼其它文本） */
export function parseListInputRef(value: string): ListInputRef | null {
  const match = WHOLE_VAR_REF.exec(value);
  if (!match) return null;
  const ref = match[1].trim();
  const dot = ref.indexOf(".");
  if (dot <= 0 || dot >= ref.length - 1) return null;
  return { nodeId: ref.slice(0, dot), path: ref.slice(dot + 1) };
}

export function parseJsonArrayLiteral(value: string): unknown[] | null {
  const text = value.trim();
  if (!text.startsWith("[")) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** 与后端 list_operator._dig 一致：对象按 key、数组按数字下标逐层取值 */
export function digOutput(root: unknown, path: string): unknown {
  let cur = root;
  for (const part of path.split(".")) {
    if (Array.isArray(cur)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      cur = cur[index];
    } else if (cur && typeof cur === "object") {
      if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

function asArray(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return parseJsonArrayLiteral(value);
  return null;
}

/**
 * 从样本元素里提取字段路径：顶层字段在前，嵌套字段在后。
 * 只取前 20 个元素、嵌套一层，避免大数组让菜单变得不可用。
 */
export function fieldPathsFromItems(items: unknown[]): string[] {
  const sample = items.slice(0, MAX_SAMPLE_ITEMS);
  const seen = new Set<string>();
  const out: string[] = [];

  const add = (path: string) => {
    if (seen.has(path) || out.length >= MAX_FIELDS) return;
    seen.add(path);
    out.push(path);
  };

  for (const item of sample) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    for (const key of Object.keys(item)) if (key) add(key);
  }

  const walk = (value: unknown, prefix: string, depth: number) => {
    if (!value || typeof value !== "object" || Array.isArray(value) || depth > MAX_NESTED_DEPTH) return;
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (!key) continue;
      const path = `${prefix}.${key}`;
      add(path);
      walk(child, path, depth + 1);
    }
  };

  for (const item of sample) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    for (const [key, child] of Object.entries(item as Record<string, unknown>)) {
      walk(child, key, 2);
    }
  }

  return out;
}

interface SourceNodeLike {
  nodeType?: string;
  data?: Record<string, unknown>;
}

/** 迭代节点的 results 元素字段 = 子图结束节点声明的输出名 */
function staticFieldsForSource(node: SourceNodeLike | undefined, path: string): string[] {
  if (!node || node.nodeType !== "iteration" || path !== "results") return [];
  const subgraph = node.data?.subgraph as { nodes?: { type?: string; data?: Record<string, unknown> }[] } | undefined;
  const fields: string[] = [];
  for (const child of subgraph?.nodes || []) {
    if (child.type !== "end") continue;
    const outputs = child.data?.outputs as { name?: unknown }[] | undefined;
    for (const out of outputs || []) {
      if (typeof out.name === "string" && out.name && !fields.includes(out.name)) fields.push(out.name);
    }
  }
  return fields;
}

export type ListFieldOptionSource = "literal" | "live" | "history" | "static" | "none";

export interface ListFieldOptions {
  fields: string[];
  source: ListFieldOptionSource;
  /** 有数组样本，但元素全是基本类型（不存在可填的字段） */
  primitiveOnly: boolean;
  historyLoading: boolean;
  loadHistory: () => void;
}

export function useListFieldOptions(input: string): ListFieldOptions {
  const workflowId = useWorkflowStore((s) => s.workflowId);
  const ref = useMemo(() => parseListInputRef(input), [input]);
  const literalItems = useMemo(() => parseJsonArrayLiteral(input), [input]);
  const liveOutputs = useWorkflowStore((s) => (ref ? s.nodeStates[ref.nodeId]?.outputs : undefined));
  const sourceNode = useWorkflowStore((s) => (ref ? s.nodes.find((n) => n.id === ref.nodeId) : undefined));

  const literalFields = useMemo(() => (literalItems ? fieldPathsFromItems(literalItems) : []), [literalItems]);
  const liveItems = useMemo(
    () => (ref && liveOutputs ? asArray(digOutput(liveOutputs, ref.path)) : null),
    [ref, liveOutputs],
  );
  const liveFields = useMemo(() => (liveItems ? fieldPathsFromItems(liveItems) : []), [liveItems]);
  const staticFields = useMemo(
    () =>
      ref
        ? staticFieldsForSource(
            sourceNode ? { nodeType: sourceNode.data.nodeType, data: sourceNode.data.data } : undefined,
            ref.path,
          )
        : [],
    [ref, sourceNode],
  );

  const requestKey = ref ? `${workflowId ?? "draft"}:${ref.nodeId}:${ref.path}` : "";
  const [historyState, setHistoryState] = useState<{ key: string; items: unknown[] | null } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const requestedKey = useRef<string | null>(null);

  useEffect(() => {
    // 输入引用换了，旧引用上的历史样本不能再拿来提示
    requestedKey.current = null;
    setHistoryState(null);
    setHistoryLoading(false);
  }, [requestKey]);

  const loadHistory = useCallback(() => {
    if (!workflowId || !ref || requestedKey.current === requestKey) return;
    requestedKey.current = requestKey;
    setHistoryLoading(true);
    void (async () => {
      try {
        const list = await listWorkflowRuns(workflowId, 1, 3);
        for (const run of list.items) {
          // 运行正文受限时 outputs 不会返回，跳过即可；字段建议继续找可见的运行或静态定义。
          if (run.payload_visible === false) continue;
          const detail = await getWorkflowRun(workflowId, run.id);
          const execution = detail.node_executions?.find((e) => e.node_id === ref.nodeId && e.outputs);
          if (!execution?.outputs) continue;
          const items = asArray(digOutput(execution.outputs, ref.path));
          if (items) {
            setHistoryState({ key: requestKey, items });
            return;
          }
        }
        setHistoryState({ key: requestKey, items: null });
      } catch {
        // 字段建议只是辅助：接口失败时静默降级为手动输入
        setHistoryState({ key: requestKey, items: null });
      } finally {
        setHistoryLoading(false);
      }
    })();
  }, [workflowId, ref, requestKey]);

  const historyItems = historyState?.key === requestKey ? historyState.items : null;
  const historyFields = useMemo(() => (historyItems ? fieldPathsFromItems(historyItems) : []), [historyItems]);

  const sampleItems = literalItems ?? liveItems ?? historyItems;
  const fields = literalFields.length
    ? literalFields
    : liveFields.length
      ? liveFields
      : historyFields.length
        ? historyFields
        : staticFields;

  // 来源要和实际采用的 fields 一致：例如只拿到基本类型样本时，字段可能来自静态定义
  const source: ListFieldOptionSource = literalFields.length
    ? "literal"
    : liveFields.length
      ? "live"
      : historyFields.length
        ? "history"
        : staticFields.length
          ? "static"
          : literalItems
            ? "literal"
            : liveItems
              ? "live"
              : historyItems
                ? "history"
                : "none";

  return {
    fields,
    source,
    primitiveOnly: Boolean(sampleItems && sampleItems.length > 0 && fields.length === 0),
    historyLoading,
    loadHistory,
  };
}

type FieldRow =
  | { kind: "clear"; value: string; label: string }
  | { kind: "free"; value: string; label: string }
  | { kind: "field"; value: string; label: string };

const SOURCE_HINTS: Record<Exclude<ListFieldOptionSource, "none">, string> = {
  literal: "字段来自输入框里的 JSON 数组",
  live: "字段来自本次运行的上游输出",
  history: "字段来自最近一次运行的输出",
  static: "字段来自上游迭代节点的结束输出",
};

export function ListFieldCombobox({
  value,
  onChange,
  options,
  source,
  primitiveOnly,
  loading,
  onRequestOptions,
  emptyOptionLabel,
  placeholder,
  ariaLabel = "字段",
}: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  source: ListFieldOptionSource;
  primitiveOnly: boolean;
  loading: boolean;
  onRequestOptions?: () => void;
  /** 空值选项的文案：过滤是「元素本身」，排序是「不排序」 */
  emptyOptionLabel: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const rows = useMemo<FieldRow[]>(() => {
    const query = typed ? value.trim().toLowerCase() : "";
    const out: FieldRow[] = [];
    if (!query) out.push({ kind: "clear", value: "", label: emptyOptionLabel });
    if (query && value.trim() && !options.some((o) => o.toLowerCase() === value.trim().toLowerCase())) {
      out.push({ kind: "free", value: value.trim(), label: `使用「${value.trim()}」` });
    }
    for (const field of options) {
      if (query && !field.toLowerCase().includes(query)) continue;
      out.push({ kind: "field", value: field, label: field });
    }
    return out;
  }, [emptyOptionLabel, options, typed, value]);

  const openMenu = () => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estimated = Math.min(Math.max(rows.length, 1), 6) * 38 + 76;
    const openUp = rect.bottom + estimated > window.innerHeight && rect.top > estimated;
    setPos({
      top: openUp ? Math.max(8, rect.top - estimated - 6) : rect.bottom + 6,
      left: rect.left,
      width: rect.width,
    });
    const selected = options.findIndex((o) => o === value);
    setHighlight(selected >= 0 ? selected + 1 : 0);
    setTyped(false);
    setOpen(true);
    onRequestOptions?.();
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.("[data-list-field-menu]")) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onViewportChange = () => setOpen(false);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open]);

  const commit = (next: string) => {
    onChange(next);
    setOpen(false);
    setTyped(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      if (!rows.length) return;
      setHighlight((index) =>
        event.key === "ArrowDown" ? (index + 1) % rows.length : (index - 1 + rows.length) % rows.length,
      );
      return;
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      const row = rows[highlight];
      if (row) commit(row.value);
      else setOpen(false);
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  };

  const emptyHint = primitiveOnly
    ? "上游列表是基本类型，元素没有字段；字段留空，直接用元素本身即可。"
    : "暂无可选字段。先运行一次上游节点，或直接输入字段名。";

  return (
    <div ref={wrapRef} className="relative">
      <input
        type="text"
        autoComplete="off"
        data-form-type="other"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        className={`${inputClass} pr-9 font-mono`}
        value={value}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(event.target.value);
          setTyped(true);
          setHighlight(0);
          if (!open) openMenu();
        }}
        onClick={() => {
          if (!open) openMenu();
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="选择字段"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (open ? setOpen(false) : openMenu())}
        className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
      >
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && pos
        ? createPortal(
            <div
              data-list-field-menu
              role="listbox"
              style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
              className="z-[60] max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-warm-lg dark:border-white/10 dark:bg-[#151e2a]"
            >
              {loading && options.length === 0 && (
                <div className="flex items-center gap-2 px-2.5 py-2 text-xs text-slate-400 dark:text-stone-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  正在读取最近一次运行的字段…
                </div>
              )}
              {rows.map((row, index) => {
                const selected = row.kind === "field" ? row.value === value : row.kind === "clear" && value === "";
                return (
                  <button
                    key={`${row.kind}:${row.value}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setHighlight(index)}
                    onClick={() => commit(row.value)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                      index === highlight ? "bg-brand-50 dark:bg-brand-500/15" : ""
                    }`}
                  >
                    {row.kind === "clear" ? (
                      <Minus
                        className={`h-4 w-4 shrink-0 ${
                          selected ? "text-brand-600 dark:text-brand-400" : "text-transparent"
                        }`}
                      />
                    ) : row.kind === "free" ? (
                      <CornerDownLeft className="h-4 w-4 shrink-0 text-slate-400 dark:text-stone-500" />
                    ) : (
                      <Check
                        className={`h-4 w-4 shrink-0 ${
                          selected ? "text-brand-600 dark:text-brand-400" : "text-transparent"
                        }`}
                      />
                    )}
                    <span
                      className={`min-w-0 flex-1 truncate ${
                        row.kind === "field" ? "font-mono text-sm" : "text-sm"
                      } ${row.kind === "free" ? "text-brand-700 dark:text-brand-300" : "text-slate-700 dark:text-stone-200"}`}
                    >
                      {row.label}
                    </span>
                  </button>
                );
              })}
              {!loading && options.length === 0 && (
                <div className="px-2.5 py-2 text-xs leading-5 text-slate-500 dark:text-stone-400">{emptyHint}</div>
              )}
              <div className="mt-1 space-y-0.5 border-t border-slate-100 px-2.5 py-2 text-xs leading-[18px] text-slate-600 dark:border-white/15 dark:text-stone-300">
                {source !== "none" && <p className="font-medium">{SOURCE_HINTS[source]}</p>}
                <p className="text-slate-500 dark:text-stone-400">可直接输入字段名，支持 a.b 嵌套路径</p>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
