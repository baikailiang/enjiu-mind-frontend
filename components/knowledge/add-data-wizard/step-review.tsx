"use client";

import { useMemo, useState } from "react";
import { useWatch, type UseFormGetValues } from "react-hook-form";
import { FileText, FileAudio, FileVideo, FileImage, FileSpreadsheet, FileCode, File, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { importKnowledge, ApiError } from "@/lib/api";
import type { WizardFormData, FileType, WizardControl } from "./types";
import { STRATEGY_PRESETS, formatFileSize, buildImportConfig } from "./utils";

interface StepReviewProps {
  control: WizardControl;
  onComplete: () => void;
  kbId: number;
  getValues: UseFormGetValues<WizardFormData>;
}

function FileIconSmall({ type }: { type: FileType }) {
  const cls = "h-4 w-4";
  switch (type) {
    case "pdf":
    case "word":
    case "ppt":
      return <FileText className={cls} />;
    case "sheet":
      return <FileSpreadsheet className={cls} />;
    case "text":
      return <FileCode className={cls} />;
    case "video":
      return <FileVideo className={cls} />;
    case "audio":
      return <FileAudio className={cls} />;
    case "image":
      return <FileImage className={cls} />;
    default:
      return <File className={cls} />;
  }
}

export function StepReview({ control, onComplete, kbId, getValues }: StepReviewProps) {
  const files = useWatch({ control, name: "files" });
  const url = useWatch({ control, name: "url" });
  const intent = useWatch({ control, name: "intent" });

  const [uploadState, setUploadState] = useState<"idle" | "uploading" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const preset = STRATEGY_PRESETS.find((p) => p.id === intent);

  const chunkLabel = useMemo(() => {
    const hasMedia = files.some((file) => file.type === "audio" || file.type === "video");
    const hasDocuments = files.some(
      (file) => file.type !== "audio" && file.type !== "video"
    );
    if (hasMedia && hasDocuments) return "文档/图片自动切分；音视频按时间轴";
    if (hasMedia) return "按时间轴切分";
    return "文档/图片自动切分";
  }, [files]);

  async function startProcessing() {
    setUploadState("uploading");
    setErrorMessage("");

    try {
      const allValues = getValues();
      const formData = new FormData();

      for (const wf of allValues.files) {
        if (wf.rawFile) {
          formData.append("files", wf.rawFile, wf.name);
        }
      }

      if (allValues.url.trim()) {
        formData.append("url", allValues.url.trim());
      }

      formData.append("config", JSON.stringify(buildImportConfig(allValues)));

      await importKnowledge(kbId, formData);
      // 任务已提交到后端，解析在后台进行：直接关闭向导，由详情页的任务列表跟进状态
      onComplete();
    } catch (err) {
      setUploadState("error");
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : "上传失败，请重试"
      );
    }
  }

  if (uploadState === "uploading") {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-stone-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在提交 {files.length} 个文件...
        </div>
        <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
          {files.map((f) => (
            <Card key={f.id} className="p-3">
              <div className="flex items-center gap-2">
                <FileIconSmall type={f.type} />
                <span className="max-w-[220px] truncate text-sm font-medium text-slate-700 dark:text-stone-200">
                  {f.name}
                </span>
              </div>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (uploadState === "error") {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-xl border border-red-200/80 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/15 p-4 backdrop-blur-sm">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500 dark:text-red-400" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-red-700 dark:text-red-300">上传失败</p>
            <p className="mt-1 text-xs text-red-600 dark:text-red-300">{errorMessage}</p>
          </div>
        </div>
        <Button type="button" onClick={startProcessing} className="w-full">
          重试
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 汇总清单 */}
      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-brand-800 dark:text-brand-200">执行摘要</h3>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500 dark:text-stone-400">源文件</dt>
            <dd className="font-medium text-slate-800 dark:text-stone-200">
              {files.length} 个文件
              {url ? " + 1 个链接" : ""}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500 dark:text-stone-400">解析模式</dt>
            <dd className="font-medium text-brand-700 dark:text-brand-300">{preset?.label}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500 dark:text-stone-400">切片策略</dt>
            <dd className="font-medium text-slate-800 dark:text-stone-200">{chunkLabel}</dd>
          </div>
        </dl>
      </Card>

      {/* 文件清单 */}
      {files.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-slate-500 dark:text-stone-400">待处理文件</h4>
          <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
            {files.map((f) => (
              <div
                key={f.id}
                className="glass-inset flex items-center gap-2 p-2 text-sm"
              >
                <FileIconSmall type={f.type} />
                <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-stone-200">{f.name}</span>
                <span className="text-xs text-slate-400 dark:text-stone-500">{formatFileSize(f.size)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {url && (
        <div className="glass-inset flex items-center gap-2 p-2 text-sm">
          <FileText className="h-4 w-4 text-slate-400 dark:text-stone-500" />
          <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-stone-200">{url}</span>
          <span className="text-xs text-brand-700 dark:text-brand-300">网页抓取</span>
        </div>
      )}

      <Button type="button" onClick={startProcessing} className="w-full">
        开始执行
      </Button>
    </div>
  );
}
