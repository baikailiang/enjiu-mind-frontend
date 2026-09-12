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
  Sparkles,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WizardFormData, WizardFile, FileType, WizardControl } from "./types";
import { fileToWizardFile, formatFileSize, ACCEPTED_FILE_TYPES, MAX_FILE_SIZES, extensionsByType, supportedExtensionCount, validateFile, type FileValidationError } from "./utils";
import { UrlConfig } from "./url-config";

export type InputMode = "file" | "url";

interface StepInputProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
  /** 上传文件 / 网页链接的切换状态由向导层持有：向导要据此决定展示几步 */
  mode: InputMode;
  onModeChange: (mode: InputMode) => void;
}

/** 说明限额用的整数写法：formatFileSize 固定两位小数，「10.00 MB」读起来啰嗦 */
function sizeLimitLabel(bytes: number): string {
  return formatFileSize(bytes).replace(/\.0+(?= )/, "");
}

/**
 * 四类模态的支持情况。格式列表与扩展名总数都从 utils 的白名单推导，
 * 以后加格式只改白名单一处；「能力」那一行写的是后端真实会做的事。
 */
const MODALITY_CHIP_LIMIT = 6;

const MODALITIES: {
  key: string;
  label: string;
  icon: React.ReactNode;
  types: FileType[];
  limitType: FileType;
  ability: string;
  accent: string;
  chip: string;
}[] = [
  {
    key: "doc",
    label: "文档",
    icon: <FileText className="h-5 w-5" />,
    types: ["pdf", "word", "ppt", "sheet", "text"],
    limitType: "pdf",
    ability: "版面 · 表格 · 配图 OCR · 学术公式",
    accent: "from-blue-500 to-indigo-500",
    chip: "bg-blue-50 text-blue-700",
  },
  {
    key: "image",
    label: "图片",
    icon: <FileImage className="h-5 w-5" />,
    types: ["image"],
    limitType: "image",
    ability: "OCR 取字 · 视觉描述",
    accent: "from-emerald-500 to-teal-500",
    chip: "bg-emerald-50 text-emerald-700",
  },
  {
    key: "audio",
    label: "音频",
    icon: <FileAudio className="h-5 w-5" />,
    types: ["audio"],
    limitType: "audio",
    ability: "语音转写 · 说话人识别",
    accent: "from-violet-500 to-purple-500",
    chip: "bg-violet-50 text-violet-700",
  },
  {
    key: "video",
    label: "视频",
    icon: <Film className="h-5 w-5" />,
    types: ["video"],
    limitType: "video",
    ability: "转写 · 画面理解 · 时间点定位",
    accent: "from-amber-500 to-orange-500",
    chip: "bg-amber-50 text-amber-700",
  },
];

/** 按模态展示支持的格式与大小上限，突出「四类模态都能吃」这件事 */
function ModalitySupport() {
  const grouped = extensionsByType();

  return (
    <div className="glass-panel p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-brand-600 to-brand-500 px-2.5 py-1 text-xs font-semibold text-white shadow-sm">
          <Sparkles className="h-3.5 w-3.5" />
          多模态知识入库
        </span>
        <span className="text-xs text-slate-500">
          文档 · 图片 · 音频 · 视频 四类共 {supportedExtensionCount()} 种格式，
          上传后自动识别类型并选择解析方式
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {MODALITIES.map((modality) => {
          const formats = modality.types.flatMap((t) => grouped[t] ?? []);
          return (
            <div
              key={modality.key}
              className="group relative overflow-hidden rounded-xl border border-white/60 bg-white/70 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/90 hover:shadow-warm"
            >
              {/* 顶部一道渐变色条，四类各一色，扫一眼就能区分 */}
              <span
                className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${modality.accent}`}
                aria-hidden
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex rounded-md bg-gradient-to-br ${modality.accent} p-1.5 text-white shadow-sm`}
                  >
                    {modality.icon}
                  </span>
                  <span className="text-sm font-semibold text-slate-800">
                    {modality.label}
                  </span>
                </div>
                <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${modality.chip}`}>
                  ≤ {sizeLimitLabel(MAX_FILE_SIZES[modality.limitType])}
                </span>
              </div>

              <p className="mt-2 text-[11px] font-medium leading-relaxed text-slate-500">
                {modality.ability}
              </p>

              <div className="mt-2 flex flex-wrap gap-1">
                {formats.slice(0, MODALITY_CHIP_LIMIT).map((format) => (
                  <span
                    key={format}
                    className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 transition-colors group-hover:bg-brand-100/70"
                  >
                    {format}
                  </span>
                ))}
                {formats.length > MODALITY_CHIP_LIMIT && (
                  // 文档类扩展名多（MD/MARKDOWN、HTML/HTM/XHTML 这种同义名），
                  // 全铺开会很杂，收进一个 +N 里，鼠标悬停能看全
                  <span
                    title={formats.slice(MODALITY_CHIP_LIMIT).join("、")}
                    className="cursor-help rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500"
                  >
                    +{formats.length - MODALITY_CHIP_LIMIT}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FileIcon({ type }: { type: FileType }) {
  const cls = "h-5 w-5";
  switch (type) {
    case "pdf":
      return <FileText className={`${cls} text-red-500`} />;
    case "word":
      return <FileText className={`${cls} text-sky-600`} />;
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
function VideoModeSelector({
  control,
  setValue,
}: {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}) {
  const videoMode = useWatch({ control, name: "advanced.videoMode" });
  const interval = useWatch({ control, name: "advanced.videoSampleRate" });

  return (
    <div className="space-y-3 rounded-xl border border-violet-200/60 bg-violet-50/40 p-4 backdrop-blur-sm">
      <div className="flex items-center gap-2">
        <Film className="h-4 w-4 text-violet-500" />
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
                  ? "border-violet-400 bg-white ring-1 ring-violet-400"
                  : "border-white/70 bg-white/70 hover:border-violet-300 hover:bg-white"
              }`}
            >
              <p className={`text-sm font-medium ${active ? "text-violet-700" : "text-slate-700"}`}>
                {opt.title}
              </p>
              <p className="mt-1 text-xs text-slate-500">{opt.desc}</p>
              <p className="mt-1 text-xs italic text-slate-400">{opt.hint}</p>
            </button>
          );
        })}
      </div>

      {videoMode === "deep" && (
        <div className="flex items-center justify-between rounded-xl border border-white/70 bg-white/80 p-3">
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
            className="w-32 accent-violet-500"
          />
        </div>
      )}
    </div>
  );
}

export function StepInput({ control, setValue, mode, onModeChange }: StepInputProps) {
  const files = useWatch({ control, name: "files" });
  const url = useWatch({ control, name: "url" });
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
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
    onModeChange(next);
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
              ? "bg-brand-100 text-brand-800 ring-1 ring-brand-200"
              : "bg-white/60 text-slate-500 hover:bg-white/85 hover:text-brand-700"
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
              ? "bg-brand-100 text-brand-800 ring-1 ring-brand-200"
              : "bg-white/60 text-slate-500 hover:bg-white/85 hover:text-brand-700"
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
                  ? "border-brand-500 bg-brand-50/80"
                  : "border-brand-200 bg-white/50 hover:border-brand-400 hover:bg-brand-50/50"
              }`}
            >
              <UploadCloud className="mb-3 h-10 w-10 text-brand-500" />
              <p className="text-sm font-medium text-slate-700">
                拖拽文件到此处，或点击上传
              </p>
              <p className="mt-1.5 text-xs text-slate-400">
                可一次混传多种类型，系统按文件类型自动选择解析方式
              </p>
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

          {/* 支持的模态与格式 */}
          <ModalitySupport />

          {/* 文件列表 */}
          {files.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">已添加 {files.length} 个文件</p>
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="glass-inset flex items-center gap-3 p-2.5"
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
                    className="flex items-center gap-3 rounded-xl border border-red-200/80 bg-red-50/70 p-2.5 backdrop-blur-sm"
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
        <div className="glass-panel space-y-3 p-5">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-brand-600" />
            <Label className="text-base font-medium text-slate-700">网页链接</Label>
          </div>
          <Input
            placeholder="https://example.com 或 https://example.com/news/"
            value={url}
            onChange={(e) => setValue("url", e.target.value, { shouldValidate: true })}
            className="h-10 text-sm"
          />
          <UrlConfig control={control} setValue={setValue} />
        </div>
      )}
    </div>
  );
}
