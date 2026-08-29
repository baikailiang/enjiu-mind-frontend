"use client";

import { useMemo, useState } from "react";
import { useWatch, type UseFormGetValues } from "react-hook-form";
import { FileText, FileAudio, FileVideo, FileImage, FileSpreadsheet, FileCode, File, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { importKnowledge, ApiError } from "@/lib/api";
import type { WizardFormData, FileType, WizardControl } from "./types";
import { STRATEGY_PRESETS, EMBEDDING_MODELS, formatFileSize, CRAWL_PRESETS } from "./utils";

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
  const chunkStrategy = useWatch({ control, name: "chunkStrategy" });
  const embeddingModel = useWatch({ control, name: "embeddingModel" });
  const crawlPreset = useWatch({ control, name: "crawlPreset" });

  const [uploadState, setUploadState] = useState<"idle" | "uploading" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const preset = STRATEGY_PRESETS.find((p) => p.id === intent);
  const modelLabel = EMBEDDING_MODELS.find((m) => m.value === embeddingModel)?.label ?? embeddingModel;

  const chunkLabel = useMemo(() => {
    switch (chunkStrategy) {
      case "semantic":
        return "智能语义切分";
      case "timeline":
        return "按时间轴切分";
      case "fixed":
        return "固定长度切分";
      case "qa":
        return "问答对切分";
    }
  }, [chunkStrategy]);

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

      const { files: _files, url: _url, ...configFields } = allValues;
      formData.append("config", JSON.stringify(configFields));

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
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在提交 {files.length} 个文件...
        </div>
        <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
          {files.map((f) => (
            <Card key={f.id} className="border-slate-100 p-3">
              <div className="flex items-center gap-2">
                <FileIconSmall type={f.type} />
                <span className="max-w-[220px] truncate text-sm font-medium text-slate-700">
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
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-red-700">上传失败</p>
            <p className="mt-1 text-xs text-red-600">{errorMessage}</p>
          </div>
        </div>
        <Button
          type="button"
          onClick={startProcessing}
          className="w-full bg-blue-600 text-white hover:bg-blue-700"
        >
          重试
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 汇总清单 */}
      <Card className="border-slate-100 p-4">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">执行摘要</h3>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">源文件</dt>
            <dd className="font-medium text-slate-800">
              {files.length} 个文件
              {url ? " + 1 个链接" : ""}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">解析模式</dt>
            <dd className="font-medium text-blue-700">{preset?.label}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">分块策略</dt>
            <dd className="font-medium text-slate-800">{chunkLabel}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">向量模型</dt>
            <dd className="max-w-[220px] truncate font-medium text-slate-800">{modelLabel}</dd>
          </div>
        </dl>
      </Card>

      {/* 文件清单 */}
      {files.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-slate-500">待处理文件</h4>
          <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
            {files.map((f) => (
              <div
                key={f.id}
                className="flex items-center gap-2 rounded-lg border border-slate-100 bg-white p-2 text-sm"
              >
                <FileIconSmall type={f.type} />
                <span className="min-w-0 flex-1 truncate text-slate-700">{f.name}</span>
                <span className="text-xs text-slate-400">{formatFileSize(f.size)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {url && (
        <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-white p-2 text-sm">
          <FileText className="h-4 w-4 text-slate-400" />
          <span className="min-w-0 flex-1 truncate text-slate-700">{url}</span>
          <span className="text-xs text-blue-600">
            {CRAWL_PRESETS.find((p) => p.id === crawlPreset)?.label ?? "网页抓取"}
          </span>
        </div>
      )}

      <Button
        type="button"
        onClick={startProcessing}
        className="w-full bg-blue-600 text-white hover:bg-blue-700"
      >
        开始执行
      </Button>
    </div>
  );
}
