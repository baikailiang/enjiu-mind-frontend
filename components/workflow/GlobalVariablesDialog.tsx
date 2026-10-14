"use client";

/**
 * 全局变量编辑对话框。
 *
 * 变量赋值节点的 target 必须是 `features.global_variables` 里声明过的名字，否则
 * 运行时报 VARIABLE_ASSIGN_TARGET_NOT_DECLARED。此前唯一的声明方式是「导出 DSL →
 * 手工编辑 features 段 → 再导入」（AssignerPanel 里的提示就是这么写的），门槛高且
 * 容易写错结构。这里给一个可视化入口，读写的就是同一份 features。
 *
 * 控件沿用 controls.tsx 那一套（TextInput / Select / Label），与节点配置面板的
 * 视觉与交互保持一致。
 */
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Plus, Trash2, X } from "lucide-react";
import { Label, Select, TextInput } from "@/components/workflow/controls";
import { globalVariablesOf, useWorkflowStore } from "@/components/workflow/store";
import type { GlobalVariableDecl } from "@/types/workflow";

const TYPE_OPTIONS: { value: GlobalVariableDecl["type"]; label: string }[] = [
  { value: "string", label: "字符串" },
  { value: "number", label: "数字" },
  { value: "boolean", label: "布尔" },
  { value: "object", label: "对象" },
  { value: "array", label: "数组" },
];

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** 表单行：value 统一按字符串编辑，保存时再按类型转换 */
interface Row {
  name: string;
  type: GlobalVariableDecl["type"];
  value: string;
  description: string;
}

function toRows(vars: GlobalVariableDecl[]): Row[] {
  return vars.map((v) => ({
    name: v.name,
    type: v.type,
    value:
      v.value === undefined || v.value === null
        ? ""
        : typeof v.value === "object"
          ? JSON.stringify(v.value)
          : String(v.value),
    description: v.description ?? "",
  }));
}

/** 按声明类型把字符串转回值；转不了就原样留着（后端还会做一次宽松转换并给出错误） */
function coerceValue(raw: string, type: GlobalVariableDecl["type"]): unknown {
  const text = raw.trim();
  if (text === "") return undefined;
  if (type === "number") {
    const n = Number(text);
    // 审计 C8：此前解析失败「原样保留字符串」，声明类型与实际值不符，运行时炸
    // VARIABLE_TYPE_MISMATCH。现在明确报错，让用户在保存前改对。
    if (Number.isNaN(n)) throw new Error(`「${raw}」不是合法数字`);
    return n;
  }
  if (type === "boolean") {
    if (text === "true") return true;
    if (text === "false") return false;
    throw new Error(`「${raw}」不是合法布尔值（应为 true / false）`);
  }
  if (type === "object" || type === "array") {
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`「${raw}」不是合法 JSON`);
    }
  }
  return raw;
}

export default function GlobalVariablesDialog() {
  const open = useWorkflowStore((s) => s.globalVarsOpen);
  const setOpen = useWorkflowStore((s) => s.setGlobalVarsOpen);
  const features = useWorkflowStore((s) => s.features);
  const setGlobalVariables = useWorkflowStore((s) => s.setGlobalVariables);

  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");

  // 每次打开都从 features 重新取一份，避免上一次未保存的编辑残留
  useEffect(() => {
    if (!open) return;
    setRows(toRows(globalVariablesOf(features)));
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const patch = (index: number, next: Partial<Row>) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...next } : r)));

  const onSave = () => {
    const names = rows.map((r) => r.name.trim());
    if (names.some((n) => !n)) {
      setError("变量名不能为空");
      return;
    }
    const dup = names.find((n, i) => names.indexOf(n) !== i);
    if (dup) {
      setError(`变量名重复：${dup}`);
      return;
    }
    const bad = names.find((n) => !NAME_RE.test(n));
    if (bad) {
      setError(`变量名 ${bad} 非法：只能是字母/数字/下划线，且不能以数字开头`);
      return;
    }
    let vars: GlobalVariableDecl[];
    try {
      vars = rows.map((r) => ({
        name: r.name.trim(),
        type: r.type,
        value: coerceValue(r.value, r.type),
        ...(r.description.trim() ? { description: r.description.trim() } : {}),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "变量值格式不正确");
      return;
    }
    setGlobalVariables(vars);
    setOpen(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[80vh] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl outline-none dark:bg-stone-800">
          <Dialog.Title className="text-sm font-semibold text-slate-800 dark:text-stone-200">全局变量</Dialog.Title>
          <p className="mt-1 text-[11px] leading-4 text-slate-400 dark:text-stone-500">
            这里声明的变量会写进图的 features.global_variables；「变量赋值」节点的目标必须是其中之一。
          </p>

          <div className="mt-3 space-y-2">
            {rows.length === 0 && (
              <p className="py-4 text-center text-xs text-slate-400 dark:text-stone-500">还没有声明全局变量</p>
            )}
            {rows.map((row, i) => (
              <div key={i} className="rounded-xl border border-slate-100 p-2.5 dark:border-white/10">
                <div className="flex items-start gap-1.5">
                  <div className="flex-1">
                    <Label>变量名</Label>
                    <TextInput value={row.name} mono placeholder="counter" onChange={(v) => patch(i, { name: v })} />
                  </div>
                  <div className="w-28">
                    <Label>类型</Label>
                    <Select
                      value={row.type}
                      onChange={(v) => patch(i, { type: v as GlobalVariableDecl["type"] })}
                      options={TYPE_OPTIONS}
                    />
                  </div>
                  <button
                    type="button"
                    title="删除该变量"
                    onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}
                    className="mt-5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-500 dark:text-stone-500 dark:hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <div>
                    <Label>初始值（可选）</Label>
                    <TextInput
                      value={row.value}
                      mono
                      placeholder={row.type === "object" || row.type === "array" ? '{"a":1} / [1,2]' : "留空即为空值"}
                      onChange={(v) => patch(i, { value: v })}
                    />
                  </div>
                  <div>
                    <Label>说明（可选）</Label>
                    <TextInput value={row.description} onChange={(v) => patch(i, { description: v })} />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {error && <p className="mt-2 text-[11px] text-red-500 dark:text-red-400">{error}</p>}

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRows((prev) => [...prev, { name: "", type: "string", value: "", description: "" }])}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:border-brand-300 hover:bg-brand-50 dark:border-white/10 dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15"
            >
              <Plus className="h-3.5 w-3.5" /> 添加变量
            </button>
            <div className="flex-1" />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-white/10 dark:text-stone-300"
            >
              <X className="h-3 w-3" /> 取消
            </button>
            <button
              type="button"
              onClick={onSave}
              className="rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 dark:bg-brand-700 dark:hover:bg-brand-600"
            >
              保存
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
