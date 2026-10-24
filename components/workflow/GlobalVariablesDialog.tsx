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
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Braces, Loader2, Plus, Trash2, X } from "lucide-react";
import { HINT_TONE, Label, Select, TextInput } from "@/components/workflow/controls";
import { getWorkflow } from "@/lib/api";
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

/** 表单区骨架屏：正在同步最新声明期间占位。
 *
 *  为什么需要它：本地为空**不等于**「真的没有声明」—— 旧标签页 / 刚打开的页面内存里
 *  就是空的，声明要等一次网络往返才拿得到。这段时间如果渲染「还没有声明全局变量」，
 *  等于给用户看了一个错误结论（本组件原先就是这样，表现为「先闪一下空表单再变出内容」）。
 *  所以同步期间一律显示骨架，不下结论。 */
function VariablesSkeleton() {
  return (
    <div className="space-y-2.5" aria-hidden>
      {[0, 1].map((i) => (
        <div
          key={i}
          className="animate-pulse rounded-xl border border-slate-200/70 bg-slate-50/50 p-3 dark:border-white/10 dark:bg-white/[0.03]"
        >
          <div className="flex items-start gap-2">
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 w-12 rounded bg-slate-200/80 dark:bg-white/10" />
              <div className="h-11 rounded-xl bg-slate-200/60 dark:bg-white/[0.07]" />
            </div>
            <div className="w-32 space-y-1.5">
              <div className="h-3.5 w-8 rounded bg-slate-200/80 dark:bg-white/10" />
              <div className="h-11 rounded-xl bg-slate-200/60 dark:bg-white/[0.07]" />
            </div>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="h-11 rounded-xl bg-slate-200/60 dark:bg-white/[0.07]" />
            <div className="h-11 rounded-xl bg-slate-200/60 dark:bg-white/[0.07]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function GlobalVariablesDialog() {
  const open = useWorkflowStore((s) => s.globalVarsOpen);
  const setOpen = useWorkflowStore((s) => s.setGlobalVarsOpen);
  const setGlobalVariables = useWorkflowStore((s) => s.setGlobalVariables);

  /**
   * 表单行。`null` = **还没拿到任何数据**（既不是「有」也不是「没有」）——
   * 这个区分是修「打开先闪一下空表单」的关键：
   * 原先初值是 `[]`，打开的第一帧必然命中「还没有声明全局变量」的空态分支，
   * 而声明要等一次 `getWorkflow` 往返才填进来，中间那段时间用户看到的就是空表单。
   */
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  /** 正在拉服务端最新声明（期间禁用保存，免得把还没填上的空表单存下去） */
  const [syncing, setSyncing] = useState(false);
  /** 表单被改过（加/删/改字段）。关窗（X/遮罩/Esc）会自动保存，只有点「取消」才是放弃 */
  const [touched, setTouched] = useState(false);
  /** 用户已经在「有改动」的提示下再点了一次关闭，第二次放行 */
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** 当前 rows 属于哪个工作流。换工作流后必须丢弃，否则会短暂显示上一个工作流的变量 */
  const rowsOwnerRef = useRef<number | null>(null);

  /**
   * 打开时决定表单的初值：**干净的本地状态就以服务端为准，否则以本地为准**。
   *
   * 为什么不能只用本地：`features.global_variables` 是**整份替换**，而这个表单的初值
   * 只来自内存。旧标签页 / 热更新后的页面内存里是空的（或过期的），表单就空着 ——
   * 用户随手加一个变量一保存，就把别人的声明整份覆盖掉了（静默丢数据）。
   * 拉一次服务端最新声明来填，这类覆盖就不可能发生。
   *
   * 为什么本地脏了就不拉：本地有未保存改动时，它一定不比服务端旧（而且后端有
   * `expected_revision` 兜着冲突），此时用服务端覆盖反而是丢本地改动。
   *
   * ⚠️ 这里**只填表单、不写回 store，也不动 revision**：写回会让文档变脏并触发一次保存；
   * 而擅自采用服务端 revision 会把并发护栏绕过去（旧页面就能整份覆盖新内容了）。
   *
   * 渲染起点（2026-10-16）：`rows` 初值是 `null` 而不是 `[]`，并且**本地非空时先用手上的
   * 内容把表单填上**再等服务端。这样打开时看到的是「内容」或「骨架」，不会先闪一下
   * 「还没有声明全局变量」—— 本地空不等于真的没有，那段时间不该下结论。
   */
  useEffect(() => {
    if (!open) return;
    setError("");
    setTouched(false);
    setConfirmDiscard(false);
    const st = useWorkflowStore.getState();

    // 换了工作流：先丢掉上一个工作流的行，别让用户看到别人的变量
    if (rowsOwnerRef.current !== st.workflowId) {
      rowsOwnerRef.current = st.workflowId;
      setRows(null);
    }

    const local = globalVariablesOf(st.features);
    if (st.saveState !== "saved" || !st.workflowId) {
      // 本地脏（有未保存改动）或还没有 workflowId：本地就是权威，不拉服务端
      setRows(toRows(local));
      return;
    }

    // 本地干净：先用本地内容填上（通常就是服务端那一份），避免首帧闪空态。
    // 本地为空时**保持原样**（首次是 null → 骨架屏；再次打开沿用上次内容），
    // 交给下面的请求来定论。
    if (local.length > 0) setRows(toRows(local));

    let alive = true;
    setSyncing(true);
    getWorkflow(st.workflowId)
      .then((detail) => {
        if (!alive) return;
        const serverFeatures = detail.graph_dsl?.features as Record<string, unknown> | undefined;
        setRows(toRows(globalVariablesOf(serverFeatures)));
      })
      .catch(() => {
        // 拉不到就退回本地：不能因为一次网络抖动把用户挡在弹窗外
        if (alive) setRows(toRows(local));
      })
      .finally(() => {
        if (alive) setSyncing(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const patch = (index: number, next: Partial<Row>) => {
    setTouched(true);
    setRows((prev) => (prev ? prev.map((r, i) => (i === index ? { ...r, ...next } : r)) : prev));
  };

  const addRow = () => {
    setTouched(true);
    setRows((prev) => [...(prev ?? []), { name: "", type: "string", value: "", description: "" }]);
  };

  const removeRow = (index: number) => {
    setTouched(true);
    setRows((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
  };

  /**
   * 把当前表单校验并应用成声明（写入 features + 立即请求落库）。
   *
   * 返回错误文案；返回 null 表示已应用成功。
   *
   * 「完全空白的行」直接忽略：用户点了「添加变量」但还没填，不该把他拦在弹窗里。
   */
  const applyRows = (): string | null => {
    const effective = (rows ?? []).filter((r) => r.name.trim() || r.value.trim() || r.description.trim());
    const names = effective.map((r) => r.name.trim());
    if (names.some((n) => !n)) {
      return "变量名不能为空";
    }
    const dup = names.find((n, i) => names.indexOf(n) !== i);
    if (dup) {
      return `变量名重复：${dup}`;
    }
    const bad = names.find((n) => !NAME_RE.test(n));
    if (bad) {
      return `变量名 ${bad} 非法：只能是字母/数字/下划线，且不能以数字开头`;
    }
    let vars: GlobalVariableDecl[];
    try {
      vars = effective.map((r) => ({
        name: r.name.trim(),
        type: r.type,
        value: coerceValue(r.value, r.type),
        ...(r.description.trim() ? { description: r.description.trim() } : {}),
      }));
    } catch (err) {
      return err instanceof Error ? err.message : "变量值格式不正确";
    }
    setGlobalVariables(vars);
    // 立刻要求落库，不等自动保存那 800ms 防抖：关窗/刷新后必须已经是这次的内容
    useWorkflowStore.getState().requestSave();
    return null;
  };

  /**
   * 关闭弹窗（X / 遮罩 / Esc /「保存」）＝ **保存并关闭**。
   *
   * 为什么关窗要保存：用户的心智是「点「添加变量」加了一个变量 = 已经加上了」，
   * 而不是「要再点一次「保存」才算数」。早先关窗直接丢弃未保存的编辑，于是
   * 「加一个、关掉、再打开」看起来就像没加/只剩最新一个（历史 bug）。
   * 校验不通过时不关窗、把原因显示出来，让用户就地改。
   */
  const saveAndClose = () => {
    if (touched) {
      const err = applyRows();
      if (err) {
        setError(err);
        return;
      }
    }
    setTouched(false);
    setConfirmDiscard(false);
    setOpen(false);
  };

  /**
   * 「取消」：明确放弃本次编辑（有改动时要点两次，防误触）。
   *
   * 关窗已经会保存，所以「丢改动」只可能由这个按钮触发 —— 也正因为它危险，
   * 保留「第一次只提示」的护栏。
   */
  const discardAndClose = () => {
    if (touched && !confirmDiscard) {
      setConfirmDiscard(true);
      setError("有改动未保存：直接关闭弹窗（或点「保存」）会保存；确实要放弃本次编辑，请再点一次「取消」。");
      return;
    }
    setTouched(false);
    setConfirmDiscard(false);
    setOpen(false);
  };

  // 表单区三态：骨架（还没拿到数据 / 同步中且手上为空）→ 空态（确实没有）→ 变量行。
  // `rows === null` 单独算骨架：effect 要等首帧渲染完才跑，那一帧 rows 还是 null，
  // 若把它当空态就会闪一下「还没有声明全局变量」—— 正是要修的那个问题。
  const showSkeleton = rows === null || (syncing && rows.length === 0);
  const showEmpty = !showSkeleton && (rows?.length ?? 0) === 0;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else saveAndClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-sm dark:bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[80vh] w-[min(600px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl outline-none dark:bg-[#131c28]">
          <Dialog.Title className="text-lg font-semibold text-slate-800 dark:text-stone-100">全局变量</Dialog.Title>
          {/* 说明文字走 controls.tsx 的提示色（青），但字号比面板里的 12px 大一档 ——
              弹窗里没有面板那种密集字段，13px 更好读。
              文案只说「会发生什么」，不出现 features.global_variables 这类内部字段名 ——
              用户看不懂内部结构，只需要知道「声明过的变量赋值节点才能改」。 */}
          <p className={`mt-2 text-[13px] leading-5 ${HINT_TONE.hint}`}>
            {"在这里声明工作流运行中要用的变量。只有声明过的变量，「变量赋值」节点才能选中并改值。"}
          </p>

          <div className="mt-4 space-y-2.5">
            {showSkeleton && <VariablesSkeleton />}
            {showEmpty && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-white/10">
                <Braces className="h-5 w-5 text-slate-300 dark:text-stone-600" />
                <p className="text-sm font-medium text-slate-500 dark:text-stone-400">还没有声明全局变量</p>
                <p className="text-[13px] leading-5 text-slate-400 dark:text-stone-500">
                  点下面「添加变量」加一个；变量名只能用英文/数字/下划线，且不能以数字开头
                </p>
              </div>
            )}
            {rows?.map((row, i) => (
              <div
                key={i}
                className="rounded-xl border border-slate-200/70 bg-slate-50/50 p-3 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <Label>变量名</Label>
                    <TextInput value={row.name} mono placeholder="英文变量名" onChange={(v) => patch(i, { name: v })} />
                  </div>
                  <div className="w-32">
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
                    onClick={() => removeRow(i)}
                    className="mt-6 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:text-stone-500 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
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

          {error && (
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-[13px] leading-5 text-red-600 dark:bg-red-500/10 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 底部操作条：用一条分隔线把「表单区」和「按钮区」分开，
              按钮整体放大一档（原来 12px 小按钮在 600px 宽的弹窗里显得很轻）。 */}
          <div className="-mx-6 mt-5 flex items-center gap-2 border-t border-slate-100 px-6 pt-4 dark:border-white/10">
            <button
              type="button"
              disabled={syncing}
              onClick={addRow}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-medium text-slate-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.06] dark:text-stone-300 dark:shadow-none dark:hover:border-brand-400/50 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
            >
              <Plus className="h-4 w-4" /> 添加变量
            </button>
            <div className="flex-1" />
            {/* 同步中不让保存：此时表单可能还是空的，存下去就把已有声明整份覆盖了 */}
            {syncing && (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-400 dark:text-stone-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在同步最新声明…
              </span>
            )}
            <button
              type="button"
              onClick={discardAndClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13px] font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 active:scale-[0.97] dark:border-white/10 dark:bg-white/[0.06] dark:text-stone-300 dark:shadow-none dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" /> {confirmDiscard ? "放弃编辑" : "取消"}
            </button>
            <button
              type="button"
              onClick={saveAndClose}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2 text-[13px] font-medium text-white shadow-sm transition hover:bg-brand-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-brand-700 dark:hover:bg-brand-600"
            >
              保存
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
