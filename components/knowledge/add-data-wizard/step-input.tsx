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
  MessagesSquare,
  Download,
  Table2,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WizardFormData, WizardFile, FileType, WizardControl } from "./types";
import { fileToWizardFile, formatFileSize, ACCEPTED_FILE_TYPES, MAX_FILE_SIZES, MAX_UPLOAD_FILES, extensionsByType, supportedExtensionCount, validateFile, validateQaFile, QA_ACCEPTED_TYPES, QA_TEMPLATE_SAMPLE, type FileValidationError } from "./utils";
import { UrlConfig } from "./url-config";

export type InputMode = "file" | "url" | "qa";

interface StepInputProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
  /** 上传文件 / 网页链接的切换状态由向导层持有：向导要据此决定展示几步 */
  mode: InputMode;
  onModeChange: (mode: InputMode) => void;
  /** 从具体入口打开时锁定录入方式，不再展示三选一 */
  hideModeSwitch?: boolean;
  /** 每次只允许一个文件；选中后由外层直接提交 */
  singleFile?: boolean;
  /** 文件写入表单后触发（用于上传即导入） */
  onFileSelected?: () => void;
}

/** 说明限额用的整数写法：formatFileSize 固定两位小数，「10.00 MB」读起来啰嗦 */
function sizeLimitLabel(bytes: number): string {
  return formatFileSize(bytes).replace(/\.0+(?= )/, "");
}

/**
 * 四类模态的支持情况。格式列表与扩展名总数都从 utils 的白名单推导，
 * 以后加格式只改白名单一处；「能力」那一行写的是后端真实会做的事。
 */
const MODALITY_CHIP_LIMIT = 5;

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
    chip: "bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400",
  },
  {
    key: "image",
    label: "图片",
    icon: <FileImage className="h-5 w-5" />,
    types: ["image"],
    limitType: "image",
    ability: "OCR 取字 · 视觉描述",
    accent: "from-emerald-500 to-teal-500",
    chip: "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
  {
    key: "audio",
    label: "音频",
    icon: <FileAudio className="h-5 w-5" />,
    types: ["audio"],
    limitType: "audio",
    ability: "语音识别 · 说话人识别 · 语义寻帧",
    accent: "from-violet-500 to-purple-500",
    chip: "bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-400",
  },
  {
    key: "video",
    label: "视频",
    icon: <Film className="h-5 w-5" />,
    types: ["video"],
    limitType: "video",
    ability: "转写 · 画面理解 · 语义寻帧",
    accent: "from-amber-500 to-orange-500",
    chip: "bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
];

/** 按模态展示支持的格式与大小上限，突出「四类模态都能吃」这件事 */
function ModalitySupport() {
  const grouped = extensionsByType();

  return (
    <div className="rounded-xl border border-brand-100/70 bg-white/45 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-brand-600 to-brand-500 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
          <Sparkles className="h-3 w-3" />
          多模态知识入库
        </span>
        <span className="text-[11px] text-slate-500 dark:text-stone-400">
          文档 · 图片 · 音频 · 视频共 {supportedExtensionCount()} 种格式，自动识别解析方式
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {MODALITIES.map((modality) => {
          const formats = modality.types.flatMap((t) => grouped[t] ?? []);
          return (
            <div
              key={modality.key}
              className="group relative overflow-hidden rounded-lg border border-white/60 bg-white/70 p-2.5 transition-colors dark:border-white/10 dark:bg-white/10 hover:bg-white/90 dark:hover:bg-white/[0.08]"
            >
              {/* 顶部一道渐变色条，四类各一色，扫一眼就能区分 */}
              <span
                className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${modality.accent}`}
                aria-hidden
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex rounded-md bg-gradient-to-br ${modality.accent} p-1 text-white shadow-sm [&>svg]:h-4 [&>svg]:w-4`}
                  >
                    {modality.icon}
                  </span>
                  <span className="text-[13px] font-semibold text-slate-800 dark:text-stone-200">
                    {modality.label}
                  </span>
                </div>
                <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${modality.chip}`}>
                  ≤ {sizeLimitLabel(MAX_FILE_SIZES[modality.limitType])}
                </span>
              </div>

              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-stone-400">
                {modality.ability}
              </p>

              <div className="mt-1.5 flex flex-wrap gap-1">
                {formats.slice(0, MODALITY_CHIP_LIMIT).map((format) => (
                  <span
                    key={format}
                    className="rounded bg-brand-50 dark:bg-brand-500/15 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-stone-300 transition-colors group-hover:bg-brand-100/70 dark:group-hover:bg-brand-500/15"
                  >
                    {format}
                  </span>
                ))}
                {formats.length > MODALITY_CHIP_LIMIT && (
                  // 文档类扩展名多（MD/MARKDOWN、HTML/HTM/XHTML 这种同义名），
                  // 全铺开会很杂，收进一个 +N 里，鼠标悬停能看全
                  <span
                    title={formats.slice(MODALITY_CHIP_LIMIT).join("、")}
                    className="cursor-help rounded bg-brand-50 dark:bg-brand-500/15 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-stone-400"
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
      return <FileText className={`${cls} text-red-500 dark:text-red-400`} />;
    case "word":
      return <FileText className={`${cls} text-sky-600 dark:text-sky-400`} />;
    case "ppt":
      return <Presentation className={`${cls} text-orange-500 dark:text-orange-400`} />;
    case "sheet":
      return <FileSpreadsheet className={`${cls} text-emerald-600 dark:text-emerald-400`} />;
    case "text":
      return <FileCode className={`${cls} text-slate-500 dark:text-stone-400`} />;
    case "video":
      return <Film className={`${cls} text-purple-500 dark:text-purple-400`} />;
    case "audio":
      return <FileAudio className={`${cls} text-green-500 dark:text-green-400`} />;
    case "image":
      return <FileImage className={`${cls} text-pink-500 dark:text-pink-400`} />;
    default:
      return <File className={`${cls} text-slate-400 dark:text-stone-500`} />;
  }
}

/**
 * 问答对说明里「问题 / 答案」这两个关键词的写法。
 *
 * 出现的地方（TXT 标题、TXT 正文、Excel 正文、Excel 表头示例）全部用它，
 * 保证同款样式：品牌色 + 加粗。关键词自己就够醒目，所以各处不再用
 * 「/」「、」「|」这类连接符号把它们串起来。
 */
const QA_KEYWORD_CLASS =
  "font-semibold text-brand-700 dark:text-brand-300";

/**
 * 问答对文档的写法说明。
 *
 * 必须放在「选文件之前」就能看到的位置：用户手上那份表长什么样，直接决定导入能不能
 * 成功。所以讲清三件事——支持哪些类型、每行怎么写、导入后会变成什么。
 * 示例内容与「下载示例模板」给的文件完全一致，照着填就能用。
 */
function QaDocGuide() {
  function downloadTemplate() {
    // 纯前端生成：模板就是几行文本，不值得为它加一个后端接口
    const blob = new Blob([`${QA_TEMPLATE_SAMPLE}\n`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "问答对文档模板.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const rules = [
    {
      key: "txt",
      icon: <FileCode className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" />,
      title: (
        <>TXT：<span className={QA_KEYWORD_CLASS}>问题</span> <span className={QA_KEYWORD_CLASS}>答案</span> 两段式</>
      ),
      body: (
        <div className="space-y-1">
          <p>一行以「<span className={QA_KEYWORD_CLASS}>问题：</span>」起头写问题，下一行以「<span className={QA_KEYWORD_CLASS}>答案：</span>」起头写答案。</p>
          <p>一处写不完就换行接着写；一组写完直接写下一组，中间不用空行。</p>
        </div>
      ),
    },
    {
      key: "table",
      icon: <Table2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" />,
      title: "Excel / CSV：两列",
      body: (
        <div className="space-y-1">
          <p>第一列写<span className={QA_KEYWORD_CLASS}>问题</span>，第二列写<span className={QA_KEYWORD_CLASS}>答案</span>；也可以带「<span className={QA_KEYWORD_CLASS}>问题</span> <span className={QA_KEYWORD_CLASS}>答案</span>」表头行。</p>
          <p>一个工作簿里的多个工作表会全部导入。</p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-2.5 rounded-xl border border-brand-100/70 bg-white/45 p-3 dark:border-white/10 dark:bg-white/[0.04]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-100 dark:bg-brand-500/15 px-2.5 py-1 text-xs font-semibold text-brand-800 dark:text-brand-200">
          <MessagesSquare className="h-3.5 w-3.5" />
          问答对文档怎么写
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {rules.map((rule) => (
          <div key={rule.key} className="glass-inset flex items-start gap-2 p-2.5">
            {rule.icon}
            <div className="space-y-1">
              <p className="text-[13px] font-medium text-slate-700 dark:text-stone-200">
                {rule.title}
              </p>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-stone-400">
                {rule.body}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-slate-500 dark:text-stone-400">示例</p>
          <button
            type="button"
            onClick={downloadTemplate}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-700 transition-colors hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40 dark:text-brand-300 dark:hover:bg-brand-500/15"
          >
            <Download className="h-3.5 w-3.5" />
            下载示例模板
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-white/60 bg-white/70 p-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/10 dark:text-stone-300">
          {QA_TEMPLATE_SAMPLE}
        </pre>
      </div>

      <p className="text-xs leading-relaxed text-slate-500 dark:text-stone-400">
        导入后一组问答就是一条检索记录，问题和答案不会被拆开。
      </p>
    </div>
  );
}

/** 拖拽上传区。常规文件与问答对文档共用，只换接受类型与提示文案 */
function UploadZone({
  accept,
  hint,
  multiple = true,
  onFiles,
}: {
  accept: string;
  hint: string;
  multiple?: boolean;
  onFiles: (files: FileList | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  return (
    <Card
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onFiles(e.dataTransfer.files);
      }}
      onClick={() => inputRef.current?.click()}
      className={`flex cursor-pointer flex-col items-center justify-center border-2 border-dashed px-10 py-28 transition-colors ${
        dragOver
          ? "border-brand-500 bg-brand-50/80 dark:bg-brand-500/15"
          : "border-brand-200 dark:border-brand-500/30 bg-white/50 dark:bg-white/10 hover:border-brand-400 dark:hover:border-brand-400/50 hover:bg-brand-50/50 dark:hover:bg-brand-500/15"
      }`}
    >
      <UploadCloud className="mb-5 h-24 w-24 text-brand-500 dark:text-brand-400" />
      <p className="text-2xl font-medium text-slate-700 dark:text-stone-200">
        拖拽文件到此处，或点击上传
      </p>
      <p className="mt-2.5 text-lg text-slate-400 dark:text-stone-500">{hint}</p>
      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        className="hidden"
        onChange={(e) => onFiles(e.target.files)}
      />
    </Card>
  );
}

/** 已添加的文件列表。两种上传形态共用 */
function WizardFileList({
  files,
  single = false,
  onRemove,
}: {
  files: WizardFile[];
  single?: boolean;
  onRemove: (id: string) => void;
}) {
  if (files.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500 dark:text-stone-400">
        {single ? "已选择 1 个文件" : `已添加 ${files.length} / ${MAX_UPLOAD_FILES} 个文件`}
      </p>
      <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
        {files.map((file) => (
          <div key={file.id} className="glass-inset flex items-center gap-3 p-2.5">
            {file.preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={file.preview} alt={file.name} className="h-10 w-10 rounded object-cover" />
            ) : (
              <FileIcon type={file.type} />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-700 dark:text-stone-200">
                {file.name}
              </p>
              <p className="text-xs text-slate-400 dark:text-stone-500">{formatFileSize(file.size)}</p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(file.id);
              }}
              className="rounded p-1 text-slate-400 dark:text-stone-500 hover:bg-red-50 dark:hover:bg-red-500/15 hover:text-red-500 dark:hover:text-red-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 被拒绝的文件。按格式与大小分开说明，用户能直接照着改 */
function RejectedFileList({
  errors,
  onDismiss,
}: {
  errors: FileValidationError[];
  onDismiss: (index: number) => void;
}) {
  if (errors.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs text-red-500 dark:text-red-400">{errors.length} 个文件未添加</p>
      <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
        {errors.map((err, idx) => (
          <div
            key={`${err.fileName}-${idx}`}
            className="flex items-center gap-3 rounded-xl border border-red-200/80 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/15 p-2.5 backdrop-blur-sm"
          >
            <AlertCircle className="h-5 w-5 shrink-0 text-red-500 dark:text-red-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-red-700 dark:text-red-300">
                {err.fileName}
              </p>
              <p className="text-xs text-red-500 dark:text-red-400">{err.reason}</p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss(idx);
              }}
              className="rounded p-1 text-red-400 hover:bg-red-100 dark:hover:bg-red-500/15 hover:text-red-600 dark:hover:text-red-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 上传形态的切换按钮。三种形态的样式完全一致，抽出来免得改一处漏两处 */
function ModeButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
        active
          ? "bg-brand-100 dark:bg-brand-500/15 text-brand-800 dark:text-brand-200 ring-1 ring-brand-200 dark:ring-brand-400/40"
          : "bg-white/60 dark:bg-white/10 text-slate-500 dark:text-stone-400 hover:bg-white/85 dark:hover:bg-white/10 hover:text-brand-700 dark:hover:text-brand-300"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

export function StepInput({
  control,
  setValue,
  mode,
  onModeChange,
  hideModeSwitch = false,
  singleFile = false,
  onFileSelected,
}: StepInputProps) {
  const files = useWatch({ control, name: "files" });
  const url = useWatch({ control, name: "url" });
  const [rejectedFiles, setRejectedFiles] = useState<FileValidationError[]>([]);

  useEffect(() => {
    // 清空时不带 shouldValidate：这一步只是「换形态」，用户还没提交意图，
    // 立刻校验会让「文件为空」的报错在用户什么都没做时就挂出来
    // （QA 形态下那句还是含「网页链接」的通用文案）。校验留给点「确认执行」时
    if (mode === "file") {
      // 切回常规文件：只要清掉链接即可，文件列表留着（可能只是切错又切回来）
      setValue("url", "");
      return;
    }
    // 网页链接与问答对文档都得清掉文件列表：两者的接受类型与常规文件不重合，
    // 留着会让用户以为上一批文件已经算数了
    setValue("files", []);
    if (mode === "qa") {
      setValue("url", "");
    }
  }, [mode, setValue]);

  /** 按当前上传形态选校验规则：问答对文档只认 txt / Excel / CSV */
  const validate = mode === "qa" ? validateQaFile : validateFile;

  async function handleFiles(fileList: FileList | null) {
    if (!fileList) return;
    const incoming = Array.from(fileList);
    // 上传即导入模式每次只处理一个文件：拖拽多个时只取第一个
    const candidates = singleFile ? incoming.slice(0, 1) : incoming;
    const newFiles: WizardFile[] = [];
    const newErrors: FileValidationError[] = [];
    // 一次最多 MAX_UPLOAD_FILES 个：已经加满后多出来的部分不收，逐个说明原因
    let room = Math.max(0, MAX_UPLOAD_FILES - (singleFile ? 0 : files.length));

    for (const file of candidates) {
      if (room === 0) {
        newErrors.push({
          fileName: file.name,
          reason: `一次最多上传 ${MAX_UPLOAD_FILES} 个文件，本次没有添加`,
        });
        continue;
      }
      const error = validate(file);
      if (error) {
        newErrors.push(error);
        continue;
      }
      newFiles.push(await fileToWizardFile(file));
      room -= 1;
    }

    if (newFiles.length > 0) {
      const nextFiles = singleFile ? [newFiles[0]] : [...files, ...newFiles];
      setValue("files", nextFiles, { shouldValidate: true });
      onFileSelected?.();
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

  function switchMode(next: InputMode) {
    if (next === mode) return;
    onModeChange(next);
  }

  return (
    <div className="space-y-4">
      {/* 模式切换：三条上传路径，接受的文件类型与后续步骤都不一样。
          从「上传文件 / 问答对 / 网页」具体入口进来时锁定方式，不展示切换 */}
      {!hideModeSwitch && (
        <div className="flex flex-wrap gap-2">
          <ModeButton
            active={mode === "file"}
            onClick={() => switchMode("file")}
            icon={<UploadCloud className="h-4 w-4" />}
            label="上传文件"
          />
          <ModeButton
            active={mode === "qa"}
            onClick={() => switchMode("qa")}
            icon={<MessagesSquare className="h-4 w-4" />}
            label="问答对文档"
          />
          <ModeButton
            active={mode === "url"}
            onClick={() => switchMode("url")}
            icon={<Link className="h-4 w-4" />}
            label="网页链接"
          />
        </div>
      )}

      {mode === "file" && (
        <>
          <UploadZone
            accept={ACCEPTED_FILE_TYPES}
            multiple={!singleFile}
            hint={
              singleFile
                ? "选择文件后立即上传并开始解析；每次仅支持 1 个文件"
                : `可一次混传多种类型，系统按文件类型自动选择解析方式；一次最多 ${MAX_UPLOAD_FILES} 个文件`
            }
            onFiles={handleFiles}
          />

          {/* 支持的模态与格式 */}
          <ModalitySupport />

          <WizardFileList files={files} single={singleFile} onRemove={removeFile} />

          <RejectedFileList errors={rejectedFiles} onDismiss={dismissRejected} />
        </>
      )}

      {mode === "qa" && (
        <>
          <UploadZone
            accept={QA_ACCEPTED_TYPES}
            multiple={!singleFile}
            hint={
              singleFile
                ? "选择文件后立即上传并开始解析；每次仅支持 1 个文件"
                : `支持 TXT / Excel / CSV；一次最多 ${MAX_UPLOAD_FILES} 个文件`
            }
            onFiles={handleFiles}
          />

          {/* 模板说明放在上传区下面：先让用户看到该往哪传，再讲清楚怎么写 */}
          <QaDocGuide />

          <WizardFileList files={files} single={singleFile} onRemove={removeFile} />

          <RejectedFileList errors={rejectedFiles} onDismiss={dismissRejected} />
        </>
      )}

      {mode === "url" && (
        <div className="space-y-4">
          <div className="space-y-2.5 rounded-xl border border-brand-100/70 bg-white/45 p-4 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <Label className="text-sm font-medium text-slate-700 dark:text-stone-200">
                网页链接
              </Label>
            </div>
            <Input
              placeholder="https://example.com 或 https://example.com/news/"
              value={url}
              onChange={(e) => setValue("url", e.target.value, { shouldValidate: true })}
              className="h-10 text-sm"
            />
          </div>
          <UrlConfig control={control} setValue={setValue} />
        </div>
      )}

    </div>
  );
}
