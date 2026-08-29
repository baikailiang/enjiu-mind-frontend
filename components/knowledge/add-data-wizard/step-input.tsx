"use client";

import { useRef, useState, useEffect } from "react";
import { useWatch, type UseFormSetValue } from "react-hook-form";
import {
  FileText,
  FileImage,
  FileAudio,
  FileSpreadsheet,
  FileCode,
  File,
  Film,
  UploadCloud,
  X,
  AlertCircle,
  Presentation,
  Link,
  Globe,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WizardFormData, WizardFile, FileType, WizardControl } from "./types";
import { fileToWizardFile, formatFileSize, ACCEPTED_FILE_TYPES, MAX_FILE_SIZES, supportedFormatsHint, validateFile, type FileValidationError } from "./utils";

interface StepInputProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

/** 说明限额用的整数写法：formatFileSize 固定两位小数，「10.00 MB」读起来啰嗦 */
function sizeLimitLabel(bytes: number): string {
  return formatFileSize(bytes).replace(/\.0+(?= )/, "");
}

function FileIcon({ type }: { type: FileType }) {
  const cls = "h-5 w-5";
  switch (type) {
    case "pdf":
      return <FileText className={`${cls} text-red-500`} />;
    case "word":
      return <FileText className={`${cls} text-blue-500`} />;
    case "ppt":
      return <Presentation className={`${cls} text-orange-500`} />;
    case "sheet":
      return <FileSpreadsheet className={`${cls} text-emerald-600`} />;
    case "text":
      return <FileCode className={`${cls} text-slate-500`} />;
    case "video":
      return <Film className={`${cls} text-purple-500`} />;
    case "audio":
      return <FileAudio className={`${cls} text-green-500`} />;
    case "image":
      return <FileImage className={`${cls} text-pink-500`} />;
    default:
      return <File className={`${cls} text-slate-400`} />;
  }
}

/** 视频导入模式选项。取值与后端 video_processor.VIDEO_MODE_* 对应 */
const VIDEO_MODE_OPTIONS = [
  {
    value: "fast" as const,
    title: "极速模式（纯文案）",
    desc: "仅提取视频语音转文字",
    hint: "解析快、占用小，适合以口述讲解为主的录播课、访谈",
  },
  {
    value: "deep" as const,
    title: "深度模式（文案 + 画面）",
    desc: "语音转文字 + 多模态模型理解画面",
    hint: "画面描述与文案一起向量化，可定位到画面出现的时间点，适合板书、演示、图表多的视频",
  },
];

/**
 * 上传列表里出现视频时才显示：选极速 / 深度模式，深度模式再露出抽帧间隔。
 * 值写进 advanced.videoMode / advanced.videoSampleRate，随 config 一起提交给后端。
 */
function VideoModeSelector({ control, setValue }: StepInputProps) {
  const videoMode = useWatch({ control, name: "advanced.videoMode" });
  const interval = useWatch({ control, name: "advanced.videoSampleRate" });

  return (
    <div className="space-y-3 rounded-lg border border-purple-100 bg-purple-50/40 p-4">
      <div className="flex items-center gap-2">
        <Film className="h-4 w-4 text-purple-500" />
        <p className="text-sm font-medium text-slate-700">视频导入模式</p>
      </div>

      <div role="radiogroup" aria-label="视频导入模式" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {VIDEO_MODE_OPTIONS.map((opt) => {
          const active = videoMode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setValue("advanced.videoMode", opt.value, { shouldValidate: true })}
              className={`rounded-lg border p-3 text-left transition-colors ${
                active
                  ? "border-purple-500 bg-white ring-1 ring-purple-500"
                  : "border-slate-200 bg-white hover:border-purple-300"
              }`}
            >
              <p className={`text-sm font-medium ${active ? "text-purple-700" : "text-slate-700"}`}>
                {opt.title}
              </p>
              <p className="mt-1 text-xs text-slate-500">{opt.desc}</p>
              <p className="mt-1 text-xs italic text-slate-400">{opt.hint}</p>
            </button>
          );
        })}
      </div>

      {videoMode === "deep" && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3">
          <Label htmlFor="video-frame-interval" className="text-sm text-slate-600">
            抽帧间隔：每 {interval} 秒一帧
          </Label>
          <input
            id="video-frame-interval"
            type="range"
            min={1}
            max={30}
            step={1}
            value={interval}
            onChange={(e) =>
              setValue("advanced.videoSampleRate", Number(e.target.value), {
                shouldValidate: true,
              })
            }
            className="w-32 accent-purple-500"
          />
        </div>
      )}
    </div>
  );
}

export function StepInput({ control, setValue }: StepInputProps) {
  const files = useWatch({ control, name: "files" });
  const url = useWatch({ control, name: "url" });
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [mode, setMode] = useState<"file" | "url">(url ? "url" : "file");
  const [rejectedFiles, setRejectedFiles] = useState<FileValidationError[]>([]);

  useEffect(() => {
    if (mode === "file") {
      setValue("url", "", { shouldValidate: true });
    } else {
      setValue("files", [], { shouldValidate: true });
    }
  }, [mode, setValue]);

  const acceptedTypes = ACCEPTED_FILE_TYPES;

  async function handleFiles(fileList: FileList | null) {
    if (!fileList) return;
    const newFiles: WizardFile[] = [];
    const newErrors: FileValidationError[] = [];

    for (const file of Array.from(fileList)) {
      const error = validateFile(file);
      if (error) {
        newErrors.push(error);
        continue;
      }
      newFiles.push(await fileToWizardFile(file));
    }

    if (newFiles.length > 0) {
      setValue("files", [...files, ...newFiles], { shouldValidate: true });
    }
    if (newErrors.length > 0) {
      setRejectedFiles((prev) => [...prev, ...newErrors]);
    }
  }

  function removeFile(id: string) {
    setValue(
      "files",
      files.filter((f) => f.id !== id),
      { shouldValidate: true }
    );
  }

  function dismissRejected(index: number) {
    setRejectedFiles((prev) => prev.filter((_, i) => i !== index));
  }

  function switchMode(next: "file" | "url") {
    if (next === mode) return;
    setMode(next);
  }

  return (
    <div className="space-y-6">
      {/* 模式切换 */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => switchMode("file")}
          className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            mode === "file"
              ? "bg-blue-50 text-blue-600 ring-1 ring-blue-200"
              : "bg-slate-50 text-slate-500 hover:bg-slate-100"
          }`}
        >
          <UploadCloud className="h-4 w-4" />
          上传文件
        </button>
        <button
          type="button"
          onClick={() => switchMode("url")}
          className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            mode === "url"
              ? "bg-blue-50 text-blue-600 ring-1 ring-blue-200"
              : "bg-slate-50 text-slate-500 hover:bg-slate-100"
          }`}
        >
          <Link className="h-4 w-4" />
          网页链接
        </button>
      </div>

      {mode === "file" && (
        <>
          {/* 拖拽上传 */}
          <div>
            <Card
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleFiles(e.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center border-2 border-dashed p-8 transition-colors ${
                dragOver
                  ? "border-blue-500 bg-blue-50/50"
                  : "border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-blue-50/30"
              }`}
            >
              <UploadCloud className="mb-3 h-10 w-10 text-blue-500" />
              <p className="text-sm font-medium text-slate-700">
                拖拽文件到此处，或点击上传
              </p>
              <div className="mt-2 text-center text-xs leading-relaxed">
                <p className="text-slate-600">
                  <span className="font-bold">支持格式：</span>
                  {supportedFormatsHint()}
                </p>
                <p className="mt-1 italic text-slate-400">
                  图片单个不超过 {sizeLimitLabel(MAX_FILE_SIZES.image)}，
                  文档不超过 {sizeLimitLabel(MAX_FILE_SIZES.pdf)}，
                  音频不超过 {sizeLimitLabel(MAX_FILE_SIZES.audio)}，
                  视频不超过 {sizeLimitLabel(MAX_FILE_SIZES.video)}。
                </p>
              </div>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={acceptedTypes}
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </Card>
          </div>

          {/* 文件列表 */}
          {files.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">已添加 {files.length} 个文件</p>
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-100 bg-white p-2.5 shadow-sm"
                  >
                    {file.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={file.preview}
                        alt={file.name}
                        className="h-10 w-10 rounded object-cover"
                      />
                    ) : (
                      <FileIcon type={file.type} />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-700">
                        {file.name}
                      </p>
                      <p className="text-xs text-slate-400">{formatFileSize(file.size)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(file.id);
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 传了视频才需要选模式，纯文档 / 图片场景不打扰用户 */}
          {files.some((f) => f.type === "video") && (
            <VideoModeSelector control={control} setValue={setValue} />
          )}

          {rejectedFiles.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-red-500">{rejectedFiles.length} 个文件被拒绝</p>
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {rejectedFiles.map((err, idx) => (
                  <div
                    key={`${err.fileName}-${idx}`}
                    className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-2.5"
                  >
                    <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-red-700">
                        {err.fileName}
                      </p>
                      <p className="text-xs text-red-500">{err.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        dismissRejected(idx);
                      }}
                      className="rounded p-1 text-red-400 hover:bg-red-100 hover:text-red-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {mode === "url" && (
        <div className="space-y-3 rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-blue-500" />
            <Label className="text-base font-medium text-slate-700">网页链接</Label>
          </div>
          <Input
            placeholder="https://example.com 或 https://example.com/news/"
            value={url}
            onChange={(e) => setValue("url", e.target.value, { shouldValidate: true })}
            className="h-10 border-slate-200 bg-slate-50 text-sm placeholder:text-slate-300 focus-visible:border-blue-500"
          />
          <p className="text-sm text-slate-400">
            输入目标网页链接，下一步可配置抓取策略与解析参数
          </p>
        </div>
      )}
    </div>
  );
}
