"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, FileJson, ListChecks, Loader2, SlidersHorizontal, Upload, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, fetchMaxKBSnapshot, importMaxKBMigration, previewMaxKBMigration } from "@/lib/api";
import type { MaxKBMigrationPreview } from "@/types/workflow";

function parseSnapshot(text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("不是合法的 JSON，请确认复制的是 MaxKB 应用完整响应");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("快照必须是 JSON 对象");
  }
  return value as Record<string, unknown>;
}

export function MaxKBMigrationDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (workflowId: number) => void;
}) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [fetched, setFetched] = useState<Record<string, unknown> | null>(null);
  const [preview, setPreview] = useState<MaxKBMigrationPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"preview" | "import" | "fetch" | "">("");
  const [fetchUrl, setFetchUrl] = useState("");
  const [fetchUser, setFetchUser] = useState("admin");
  const [fetchPass, setFetchPass] = useState("MaxKB@123");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setText("");
      setFileName("");
      setFetched(null);
      setPreview(null);
      setError("");
      setBusy("");
      setFetchUrl("");
      setFetchUser("admin");
      setFetchPass("MaxKB@123");
    }
  }, [open]);

  const onPickFile = (file: File | null) => {
    if (!file) return;
    setError("");
    setPreview(null);
    setFetched(null);
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result || ""));
    reader.onerror = () => setError("读取文件失败，请重新选择");
    reader.readAsText(file);
  };

  const previewSnapshot = async (snapshot: Record<string, unknown>) => {
    setError("");
    setBusy("preview");
    try {
      setPreview(await previewMaxKBMigration(snapshot));
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "核对转换结果失败");
    } finally {
      setBusy("");
    }
  };

  const onPreview = async () => {
    try {
      await previewSnapshot(parseSnapshot(text));
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "核对转换结果失败");
    }
  };

  const onFetch = async () => {
    if (!fetchUrl.trim()) {
      setError("请填写 MaxKB 应用链接");
      return;
    }
    setError("");
    setBusy("fetch");
    try {
      const result = await fetchMaxKBSnapshot({
        app_url: fetchUrl.trim(),
        username: fetchUser.trim() || undefined,
        password: fetchPass || undefined,
      });
      // 方式一读取的结果只用于核对和导入，不写进方式二的文本框
      setFetched(result.snapshot);
      setFileName("");
      setPreview(null);
      await previewSnapshot(result.snapshot);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "读取失败");
    } finally {
      setBusy("");
    }
  };

  const onImport = async () => {
    setError("");
    setBusy("import");
    try {
      const snapshot = fetched ?? parseSnapshot(text);
      const workflow = await importMaxKBMigration(snapshot, {
        name: preview?.name,
        description: preview?.description,
        icon: preview?.icon,
      });
      onOpenChange(false);
      onImported(workflow.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "导入失败");
    } finally {
      setBusy("");
    }
  };

  const errors = preview?.issues.filter((item) => item.level === "error") ?? [];
  // 模型/知识库缺失由上面的汇总条目展示，不再逐节点重复（兼容旧版后端返回的重复提醒）
  const warnings = (preview?.issues.filter((item) => item.level === "warning") ?? []).filter(
    (item) => item.code !== "MODEL_REQUIRED" && item.code !== "KB_REQUIRED",
  );
  const uniqueWarnings = Array.from(
    new Map(warnings.map((item) => [item.message, item])).values(),
  );
  const needsModel = (preview?.summary.needs_model ?? 0) > 0;
  const needsKb = (preview?.summary.needs_kb ?? 0) > 0;
  const manualCodes = new Set([
    "TOOL_ARG_MISSING",
    "TOOL_INPUT_UNUSED",
    "TOOL_CODE_MISSING",
    "UNMAPPED_GLOBAL",
    "UNMAPPED_VARIABLE_NODE",
  ]);
  const adjustCodes = new Set([
    "TOP_K_CLAMPED",
    "MULTI_KB",
    "MULTI_DOCUMENT",
    "QUERY_FALLBACK",
  ]);
  const manualWarnings = uniqueWarnings.filter((item) => manualCodes.has(item.code));
  const adjustWarnings = uniqueWarnings.filter((item) => adjustCodes.has(item.code));
  const otherWarnings = uniqueWarnings.filter(
    (item) => !manualCodes.has(item.code) && !adjustCodes.has(item.code),
  );
  const hasTodo = Boolean(
    preview &&
      (needsModel || needsKb || uniqueWarnings.length > 0 || errors.length > 0),
  );
  const canImport = Boolean(preview && errors.length === 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>从 MaxKB 迁移</DialogTitle>
          <DialogDescription>
            从 MaxKB 只读读取应用快照，或上传/粘贴本地 JSON，转换成工作流草稿。不会修改 MaxKB。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex flex-wrap items-center gap-2">
              <FileJson className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
                1. 获取 MaxKB 应用快照
              </p>
            </div>

            <div className="mt-3 rounded-lg border border-brand-200/70 bg-brand-50/50 p-2.5 dark:border-brand-500/30 dark:bg-brand-500/5">
              <p className="text-xs font-medium text-slate-700 dark:text-stone-200">
                方式一：从 MaxKB 只读读取
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs text-slate-500 dark:text-stone-400">
                    MaxKB 应用链接
                  </label>
                  <input
                    value={fetchUrl}
                    onChange={(e) => setFetchUrl(e.target.value)}
                    placeholder="https://ai.ejkj.top/admin/application/workspace/<应用ID>/workflow"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-brand-400 dark:border-white/10 dark:bg-[#0f1722]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-stone-400">
                    MaxKB 账号
                  </label>
                  <input
                    value={fetchUser}
                    onChange={(e) => setFetchUser(e.target.value)}
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-brand-400 dark:border-white/10 dark:bg-[#0f1722]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-stone-400">
                    MaxKB 密码
                  </label>
                  <input
                    type="text"
                    value={fetchPass}
                    onChange={(e) => setFetchPass(e.target.value)}
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-brand-400 dark:border-white/10 dark:bg-[#0f1722]"
                  />
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== "" || !fetchUrl.trim()}
                  onClick={() => void onFetch()}
                >
                  {busy === "fetch" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  读取快照
                </Button>
                <span className="text-[11px] leading-5 text-slate-400 dark:text-stone-500">
                  首次读取需要账号密码；登录成功后服务端会复用登录态，之后可只填链接。账号密码不落库，不会修改 MaxKB。
                </span>
              </div>
            </div>

            <p className="mt-3 text-xs font-medium text-slate-700 dark:text-stone-200">
              方式二：上传或粘贴本地 JSON
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="mr-1.5 h-3.5 w-3.5" />
                上传 JSON
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
              />
              <span className="text-[11px] leading-5 text-slate-400 dark:text-stone-500">
                {fileName ? `已选择：${fileName}` : "优先使用 MaxKB 应用导出或保存的完整 JSON 响应"}
              </span>
            </div>
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFetched(null);
                setPreview(null);
              }}
              placeholder='粘贴 MaxKB 应用 JSON，例如 {"data": {"name": "...", "work_flow": {...}}}'
              className="mt-2 h-32 w-full resize-y rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs leading-5 outline-none focus:border-brand-400 dark:border-white/10 dark:bg-[#0f1722] dark:text-stone-200"
            />
            <div className="mt-2 flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!text.trim() || busy !== ""}
                onClick={() => void onPreview()}
              >
                {busy === "preview" ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="mr-1.5 h-3.5 w-3.5" />
                )}
                查看待办清单
              </Button>
            </div>
          </section>

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm leading-6 text-red-600 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          )}

          {preview && hasTodo && (
            <section className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/5">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-stone-100">
                <ListChecks className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                创建草稿后的待办
              </p>

              {errors.length > 0 && (
                <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 dark:border-red-500/30 dark:bg-red-500/10">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    需要先解决的问题
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs leading-5 text-red-600 dark:text-red-300">
                    {errors.map((item, index) => (
                      <li key={`${item.code}-${item.node_id}-${index}`} className="flex gap-1.5">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-red-500" />
                        <span>
                          {item.node_id ? `${item.node_id}：` : ""}
                          {item.message}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(needsModel || needsKb) && (
                <div className="mt-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-stone-500">
                    <Wrench className="h-3 w-3" />
                    进入编辑器后手动配置
                  </p>
                  <ul className="mt-1.5 space-y-1.5 text-xs leading-5 text-slate-600 dark:text-stone-300">
                    {needsModel && (
                      <li className="flex items-center gap-2">
                        <span className="rounded-md bg-white/80 px-1.5 py-0.5 font-medium text-amber-700 dark:bg-white/10 dark:text-amber-300">
                          选择模型
                        </span>
                        <span>{preview?.summary.needs_model} 个 LLM 节点还没有选择模型</span>
                      </li>
                    )}
                    {needsKb && (
                      <li className="flex items-center gap-2">
                        <span className="rounded-md bg-white/80 px-1.5 py-0.5 font-medium text-amber-700 dark:bg-white/10 dark:text-amber-300">
                          选择知识库
                        </span>
                        <span>{preview?.summary.needs_kb} 个检索节点还没有选择知识库</span>
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {manualWarnings.length > 0 && (
                <div className="mt-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-stone-500">
                    <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                    需要人工确认
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs leading-5 text-slate-600 dark:text-stone-300">
                    {manualWarnings.map((item) => (
                      <li key={`${item.code}-${item.node_id}`} className="flex gap-1.5">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-amber-500" />
                        <span>{item.message}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {adjustWarnings.length > 0 && (
                <div className="mt-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-stone-500">
                    <SlidersHorizontal className="h-3 w-3" />
                    迁移时已自动调整
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
                    {adjustWarnings.map((item) => (
                      <li key={`${item.code}-${item.node_id}`} className="flex gap-1.5">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-400" />
                        <span>{item.message}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {otherWarnings.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-stone-500">
                    其他待办
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs leading-5 text-slate-600 dark:text-stone-300">
                    {otherWarnings.map((item) => (
                      <li key={`${item.code}-${item.node_id}`} className="flex gap-1.5">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-400" />
                        <span>{item.message}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="mt-3 border-t border-amber-200/60 pt-2 text-[11px] leading-5 text-slate-400 dark:border-amber-500/20 dark:text-stone-500">
                本次只创建草稿，不会自动发布。
              </p>
            </section>
          )}
        </div>

        <DialogFooter className="mt-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="button"
            disabled={!canImport || busy !== ""}
            onClick={() => void onImport()}
          >
            {busy === "import" ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : null}
            创建为草稿
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
