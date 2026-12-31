"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, FileText, Globe, Loader2, MessagesSquare, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { importKnowledge } from "@/lib/api";
import {
  ACCEPTED_FILE_TYPES,
  MAX_FILE_SIZES,
  MAX_UPLOAD_FILES,
  QA_ACCEPTED_TYPES,
  QA_TEMPLATE_SAMPLE,
  formatFileSize,
  validateFile,
  validateQaFile,
  type FileValidationError,
} from "./utils";

export type InputMode = "file" | "url" | "qa";

interface AddDataWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kbId: number;
  initialMode?: InputMode;
  hideModeSwitch?: boolean;
  onImported?: () => void;
}

const MODE_META: Record<InputMode, { title: string; description: string; icon: React.ReactNode }> = {
  file: {
    title: "导入资料",
    description: "上传后由服务端解析为可阅读文本，支持文档、图片、音频和视频。",
    icon: <UploadCloud className="h-5 w-5" />,
  },
  qa: {
    title: "导入问答对文档",
    description: "支持 txt、xlsx、csv，每行一组问题与答案。",
    icon: <MessagesSquare className="h-5 w-5" />,
  },
  url: {
    title: "导入网页",
    description: "输入网页地址，由服务端抓取正文并建立资料记录。",
    icon: <Globe className="h-5 w-5" />,
  },
};

export function AddDataWizard({
  open,
  onOpenChange,
  kbId,
  initialMode = "file",
  hideModeSwitch = false,
  onImported,
}: AddDataWizardProps) {
  const [mode, setMode] = useState<InputMode>(initialMode);
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState("");
  const [validationErrors, setValidationErrors] = useState<FileValidationError[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setFiles([]);
    setUrl("");
    setValidationErrors([]);
    setError("");
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  }, [open, initialMode]);

  function pickFiles(list: FileList | null) {
    if (!list) return;
    setValidationErrors([]);
    setError("");
    const next: File[] = [];
    const failures: FileValidationError[] = [];
    for (const file of Array.from(list)) {
      if (next.length >= MAX_UPLOAD_FILES) {
        failures.push({ fileName: file.name, reason: `一次最多上传 ${MAX_UPLOAD_FILES} 个文件` });
        continue;
      }
      const problem = mode === "qa" ? validateQaFile(file) : validateFile(file);
      if (problem) failures.push(problem);
      else next.push(file);
    }
    setFiles(next);
    setValidationErrors(failures);
  }

  async function submit() {
    if (busy) return;
    setError("");
    if (mode !== "url" && files.length === 0) {
      setError(mode === "qa" ? "请上传问答对文档（txt / Excel / CSV）" : "请选择要导入的文件");
      return;
    }
    if (mode === "url" && !url.trim()) {
      setError("请输入网页链接");
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData();
      if (mode === "url") {
        formData.append("url", url.trim());
        formData.append("config", "{}");
      } else {
        for (const file of files) formData.append("files", file, file.name);
        formData.append("config", JSON.stringify(mode === "qa" ? { contentFormat: "qa" } : {}));
      }
      const response = await importKnowledge(kbId, formData);
      onImported?.();
      if (response.skipped?.length) {
        setValidationErrors(response.skipped.map((item) => ({ fileName: item.filename, reason: item.reason })));
        setFiles([]);
        return;
      }
      setFiles([]);
      setUrl("");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  const meta = MODE_META[mode];

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-hidden" onPointerDownOutside={(event) => event.preventDefault()}>
        <header className="flex items-center gap-3 border-b border-brand-100/70 px-6 py-5 pr-12 dark:border-white/10">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white" aria-hidden>
            {meta.icon}
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-lg font-semibold leading-tight text-slate-900 dark:text-stone-100">
              {meta.title}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-slate-500 dark:text-stone-400">
              {meta.description}
            </DialogDescription>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {!hideModeSwitch && (
            <div className="flex flex-wrap gap-1.5">
              {(["file", "qa", "url"] as InputMode[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => { setMode(item); setFiles([]); setUrl(""); setErrorsAndError(); }}
                  className={
                    "rounded-full border px-3 py-1.5 text-xs transition-colors " +
                    (mode === item
                      ? "border-brand-400 bg-brand-50 text-brand-700 dark:border-brand-500/50 dark:bg-brand-500/20 dark:text-brand-200"
                      : "border-brand-100 text-slate-500 hover:bg-white/70 dark:border-white/10 dark:text-stone-400 dark:hover:bg-white/10")
                  }
                >
                  {MODE_META[item].title}
                </button>
              ))}
            </div>
          )}

          {mode === "url" ? (
            <div className="space-y-2">
              <label htmlFor="kb-import-url" className="block text-sm font-medium text-slate-700 dark:text-stone-200">网页链接</label>
              <Input
                id="kb-import-url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://example.com/article"
                disabled={busy}
              />
            </div>
          ) : (
            <>
              <div
                className="rounded-xl border border-dashed border-brand-200/80 bg-brand-50/30 p-5 text-center dark:border-brand-500/30 dark:bg-white/[0.03]"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => { event.preventDefault(); pickFiles(event.dataTransfer.files); }}
              >
                <UploadCloud className="mx-auto mb-2 h-8 w-8 text-brand-400" aria-hidden />
                <p className="text-sm text-slate-600 dark:text-stone-300">
                  拖拽文件到这里，或点击选择文件（最多 {MAX_UPLOAD_FILES} 个）
                </p>
                <p className="mt-1 text-[11px] text-slate-400 dark:text-stone-500">
                  {mode === "qa"
                    ? "支持 txt / xlsx / csv"
                    : `支持文档、图片、音频、视频；单文件上限按类型为 ${formatFileSize(MAX_FILE_SIZES.pdf)} 等`}
                </p>
                <input
                  ref={inputRef}
                  type="file"
                  multiple={mode !== "qa"}
                  accept={mode === "qa" ? QA_ACCEPTED_TYPES : ACCEPTED_FILE_TYPES}
                  className="hidden"
                  onChange={(event) => pickFiles(event.target.files)}
                />
                <Button type="button" variant="outline" size="sm" className="mt-3" disabled={busy} onClick={() => inputRef.current?.click()}>
                  选择文件
                </Button>
              </div>

              {mode === "qa" && (
                <p className="rounded-lg bg-white/50 p-3 text-[11px] leading-relaxed text-slate-500 dark:bg-white/5 dark:text-stone-400">
                  示例：{QA_TEMPLATE_SAMPLE}
                </p>
              )}

              {files.length > 0 && (
                <ul className="space-y-1.5">
                  {files.map((file, index) => (
                    <li key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-lg border border-brand-100 bg-white/60 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-stone-200" title={file.name}>{file.name}</span>
                      <span className="shrink-0 text-slate-400">{formatFileSize(file.size)}</span>
                      <button
                        type="button"
                        onClick={() => setFiles((items) => items.filter((_, i) => i !== index))}
                        className="rounded p-0.5 text-slate-400 hover:text-rose-500"
                        aria-label={`移除 ${file.name}`}
                        disabled={busy}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {validationErrors.map((item) => (
            <p key={item.fileName} className="text-xs text-amber-700 dark:text-amber-300">
              {item.fileName}：{item.reason}
            </p>
          ))}
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/70 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {error}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-brand-100/80 px-6 py-4 dark:border-white/10">
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            取消
          </Button>
          <Button type="button" size="sm" onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
            {busy ? "正在提交…" : "导入"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );

  function setErrorsAndError() {
    setValidationErrors([]);
    setError("");
  }
}
