"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  Globe,
  Loader2,
  MessagesSquare,
  UploadCloud,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  getImportCapabilities,
  importKnowledge,
  listModels,
  type SkippedImportFile,
} from "@/lib/api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { StepInput, type InputMode } from "./step-input";
import { CapabilitiesProvider, type CapabilityMap } from "./capabilities";
import { wizardSchema, defaultValues } from "./schema";
import { buildImportConfig } from "./utils";
import { cn } from "@/lib/utils";
import type { WizardFormData } from "./types";

interface AddDataWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kbId: number;
  /** 打开时落在哪种录入方式：文件 / 问答对 / 网页 */
  initialMode?: InputMode;
  /** 从具体上传入口打开时锁定录入方式，只展示对应表单 */
  hideModeSwitch?: boolean;
  /** 导入任务提交成功后触发，供外部刷新任务列表 */
  onImported?: () => void;
}

const FILE_STEPS = [{ id: 0, title: "数据录入", description: "上传文件" }];

/** 三种单步导入的标题区：让弹窗有明确的起点，而不是一进来就是一块表单 */
const MODE_META: Record<
  InputMode,
  {
    title: string;
    icon: React.ReactNode;
    accent: string;
  }
> = {
  file: {
    title: "上传文件",
    icon: <UploadCloud className="h-5 w-5" />,
    accent: "from-brand-500 to-brand-600",
  },
  qa: {
    title: "上传问答对文档",
    icon: <MessagesSquare className="h-5 w-5" />,
    accent: "from-violet-500 to-indigo-500",
  },
  url: {
    title: "上传网页",
    icon: <Globe className="h-5 w-5" />,
    accent: "from-sky-500 to-cyan-500",
  },
};

// 网页链接没有内容理解与分块可配——后端对抓回的页面按默认策略处理，
// config 也只收抓取参数。单步直达，避免展示文件导入才有的后续步骤
const URL_STEPS = [{ id: 0, title: "数据录入", description: "输入链接并配置抓取" }];

// 问答对文档同理：一组问答就是一块，既没有视觉/媒体可配，也没有分块策略可调，
// 所以也是单步直达（模板说明就在这一步里）
const QA_STEPS = [{ id: 0, title: "数据录入", description: "上传问答对文档" }];

/**
 * 把校验错误里的提示语都取出来。
 *
 * 嵌套字段（如 advanced.vlmModel）的错误挂在父级对象上，直接读 `.message` 只会得到
 * undefined，界面上就会显示成「advanced 填写有误」这种看不出所以然的话。
 */
function collectErrorMessages(node: unknown, fallbackKey = ""): string[] {
  if (!node || typeof node !== "object") return [];
  const record = node as Record<string, unknown>;
  if (typeof record.message === "string" && record.message) return [record.message];
  const messages: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (key === "type" || key === "ref") continue;
    messages.push(...collectErrorMessages(value, key));
  }
  if (messages.length === 0 && fallbackKey) return [`${fallbackKey} 填写有误`];
  return messages;
}

export function AddDataWizard({
  open,
  onOpenChange,
  kbId,
  initialMode = "file",
  hideModeSwitch = false,
  onImported,
}: AddDataWizardProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(0);
  const [submitState, setSubmitState] = useState<"idle" | "submitting" | "error">("idle");
  /** 文件上传进度（%）；null=尚未开始传输（准备/无文件请求）或已结束 */
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState("");
  /** 提交成功但没能登记成任务的文件（格式不支持 / 落盘失败），逐个带原因展示 */
  const [skippedFiles, setSkippedFiles] = useState<SkippedImportFile[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 文件上传 / 网页链接的切换状态放在向导层：步骤数量随它变化
  const [mode, setMode] = useState<InputMode>("file");
  /** 自动增强能力被跳过时的说明（缺默认模型等） */
  const [autoNotes, setAutoNotes] = useState<string[]>([]);
  const defaultsPromiseRef = useRef<Promise<void> | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  /**
   * 「下一步」是否正在处理中。
   *
   * handleNext 里要 await 校验（异步），而按钮在这期间并不会禁用。用户连点两下时，
   * 两次点击读到的是同一个 step：各自都认为"该往下一步走"，于是 setStep 被推两次，
   * 一次点击跨过两步——中间那一步的字段校验被整个跳过（连点三下还会把 step 推出
   * 有效范围，界面上三个步骤全变对勾、内容区一片空白）。
   * 用这个 ref 挡掉并发的那几次点击：一次点击最多前进一步。
   */
  const advancingRef = useRef(false);

  const {
    control,
    setValue,
    getValues,
    formState: { errors },
    trigger,
    reset,
    clearErrors,
    setError,
  } = useForm<WizardFormData>({
    resolver: zodResolver(wizardSchema) as Resolver<WizardFormData>,
    defaultValues,
    mode: "onChange",
  });

  // 每次打开：重置为自动增强配置，并解析模型中心的默认模型。
  // 只认默认模型；没有默认模型就关闭对应增强能力，绝不影响主入库链路。
  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setStep(0);
    setDirection(0);
    setSubmitState("idle");
    setSubmitError("");
    setSkippedFiles([]);
    setAutoNotes([]);
    reset(defaultValues);

    defaultsPromiseRef.current = (async () => {
      const notes: string[] = [];
      if (initialMode !== "url") {
        try {
          const [vlmRes, llmRes] = await Promise.all([
            listModels("vlm"),
            listModels("llm"),
          ]);
          if (!openRef.current) return;

          if (initialMode === "file") {
            const defaultVlm = vlmRes.items.find(
              (model) => model.enabled && model.is_default
            );
            if (defaultVlm) {
              setValue("advanced.vlmVendor", defaultVlm.vendor);
              setValue("advanced.vlmModel", defaultVlm.model_name);
            } else {
              setValue("advanced.imageParse", []);
              setValue("advanced.videoMode", "fast");
              notes.push("未配置默认视觉模型，图片/视频画面理解将跳过");
            }
          }

          const defaultLlm = llmRes.items.find(
            (model) => model.enabled && model.is_default
          );
          if (defaultLlm) {
            setValue("kgModelId", defaultLlm.id);
            setValue("overviewModelId", defaultLlm.id);
          } else {
            setValue("enableKg", false);
            setValue("enableOverview", false);
            notes.push("未配置默认深度思考模型，知识图谱与知识概览将跳过");
          }
        } catch {
          // 模型中心不可用：增强能力全部跳过，导入本身继续
          if (initialMode === "file") {
            setValue("advanced.imageParse", []);
            setValue("advanced.videoMode", "fast");
          }
          setValue("enableKg", false);
          setValue("enableOverview", false);
          notes.push("模型中心不可用，增强能力将跳过");
        }
      }
      if (openRef.current) setAutoNotes(notes);
    })();
  }, [open, initialMode, reset, setValue]);

  const steps = mode === "url" ? URL_STEPS : mode === "qa" ? QA_STEPS : FILE_STEPS;
  const errorMessages = collectErrorMessages(errors);

  // 能力清单是展示与提交共用的唯一事实来源。拉取失败时保持 null：
  // 展示按全部支持渲染、提交按全量发送，回到清单接入前的硬编码行为
  const [capabilities, setCapabilities] = useState<CapabilityMap | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    getImportCapabilities(kbId)
      .then((res) => {
        if (alive) setCapabilities(new Map(res.items.map((item) => [item.key, item])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, kbId]);

  function handleClose() {
    if (submitState === "submitting") return;
    onOpenChange(false);
    setTimeout(() => {
      setStep(0);
      setSubmitState("idle");
      setSubmitError("");
      setUploadPercent(null);
      setSkippedFiles([]);
      setConfirmOpen(false);
      reset(defaultValues);
    }, 300);
  }

  const stepFields: (keyof WizardFormData)[][] = [["files", "url"]];

  async function submitImport() {
    // 已经提交过、只是有文件被跳过：再点一次就是重复导入，直接挡掉
    if (skippedFiles.length > 0) return;
    setSubmitState("submitting");
    setSubmitError("");

    try {
      setUploadPercent(null);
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

      formData.append(
        "config",
        JSON.stringify(
          buildImportConfig(allValues, capabilities, mode === "qa" ? "qa" : "document")
        )
      );

      // 与文档可见范围相关的表单字段已移除：现在只有「知识库的可见范围」一个入口，
      // 导入的文档一律跟随所属知识库（任务行不带任何范围标签）。
      const response = await importKnowledge(kbId, formData, (percent) =>
        setUploadPercent(percent),
      );
      setUploadPercent(null);
      setSubmitState("idle");
      // 先把任务列表刷出来：被跳过的文件不影响已提交的那些
      onImported?.();
      if (response.skipped.length > 0) {
        // 有文件没进任务列表：停在向导里把「哪个文件、为什么」说清楚，
        // 直接关掉的话用户只会发现「我传的 N 个，列表里怎么少了一个」
        setConfirmOpen(false);
        setSkippedFiles(response.skipped);
        return;
      }
      handleClose();
    } catch (err) {
      setUploadPercent(null);
      setSubmitState("error");
      setSubmitError(err instanceof ApiError ? err.message : "提交失败，请重试");
    }
  }

  /** 上传文件 / 问答对选中后直接提交，不再弹确认框 */
  async function handleAutoSubmit() {
    if (mode === "url" || submitState === "submitting" || skippedFiles.length > 0) {
      return;
    }
    if (advancingRef.current) return;
    advancingRef.current = true;
    try {
      // 等默认模型解析完成：视觉/图谱/概览的开关要等默认模型结果才能定下来
      await defaultsPromiseRef.current;
      if (!openRef.current) return;
      clearErrors();
      setSubmitError("");
      const valid = await trigger(["files"]);
      if (!valid) {
        if (mode === "qa" && !getValues("files").length) {
          setError("files", { message: "请上传问答对文档（txt / Excel / CSV）" });
        }
        return;
      }
      await submitImport();
    } finally {
      advancingRef.current = false;
    }
  }

  async function handleNext() {
    // 上一次点击还在校验/切换中，忽略这一次（原因见 advancingRef 的注释）
    if (advancingRef.current) return;
    // 已经提交过、只是有文件被跳过：此时再点就是重复导入，挡掉
    if (skippedFiles.length > 0) return;
    advancingRef.current = true;
    try {
      clearErrors();
      setSubmitError("");
      const fields = stepFields[step] as (keyof WizardFormData)[];
      const valid = fields.length > 0 ? await trigger(fields) : true;
      if (!valid) {
        // 表单校验里那句提示是「请至少上传一个文件或输入一个网页链接」，
        // 在指定了单一形态的页签下它不成立（问答对不收链接、网页链接不收文件），
        // 按当前形态换成实话
        if (mode === "qa" && !getValues("files").length) {
          setError("files", { message: "请上传问答对文档（txt / Excel / CSV）" });
        } else if (mode === "url" && !getValues("url").trim()) {
          // 校验错误落在 files 字段上（refine 的 path），先清掉它再挂 url 自己的，
          // 否则两条提示会一起显示
          clearErrors("files");
          setError("url", { message: "请输入网页链接" });
        }
        return;
      }
      if (step < steps.length - 1) {
        setDirection(1);
        // 夹住上界：越界的 step 会让内容区没有任何步骤可渲染
        setStep((s) => Math.min(s + 1, steps.length - 1));
      } else {
        setConfirmOpen(true);
      }
    } finally {
      advancingRef.current = false;
    }
  }

  async function handleConfirmedSubmit() {
    setConfirmOpen(false);
    await submitImport();
  }

  function handleConfirmOpenChange(nextOpen: boolean) {
    if (submitState !== "submitting") {
      setConfirmOpen(nextOpen);
    }
  }

  const variants = {
    enter: (direction: number) => ({
      x: direction > 0 ? 100 : -100,
      opacity: 0,
    }),
    center: {
      x: 0,
      opacity: 1,
    },
    exit: (direction: number) => ({
      x: direction < 0 ? 100 : -100,
      opacity: 0,
    }),
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        aria-describedby={undefined}
        className={cn(
          // 三种入口都是单步表单：高度跟着内容走，只有内容过长时才滚。
          // 文件 / 问答对内容更宽，用 7xl 让上传区铺得更开；网页表单窄一些，用 3xl。
          "flex max-h-[92dvh] flex-col overflow-hidden p-0",
          mode === "url" ? "max-w-3xl" : "max-w-7xl",
        )}
        onPointerDownOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        {/* 标题区：单步弹窗也需要一个明确的起点，读屏标题与视觉标题共用 */}
        <header className="flex shrink-0 items-center gap-3 border-b border-brand-100/70 px-9 py-6 pr-16 dark:border-white/10">
          <span
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ring-1 ring-inset ring-white/25",
              MODE_META[mode].accent,
            )}
            aria-hidden
          >
            {MODE_META[mode].icon}
          </span>
          <DialogTitle className="text-xl font-semibold leading-tight text-slate-900 dark:text-stone-100">
            {MODE_META[mode].title}
          </DialogTitle>
        </header>

        {/* 单步内容：正常文档流参与高度计算，内容过长时在这里滚动 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-9 py-7">
          <CapabilitiesProvider capabilities={capabilities}>
            <AnimatePresence initial={false} custom={direction} mode="wait">
              <motion.div
                key={`${mode}-${step}`}
                custom={direction}
                variants={variants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25, ease: "easeInOut" }}
                className="w-full"
              >
                {step === 0 && (
                  <StepInput
                    control={control}
                    setValue={setValue}
                    mode={mode}
                    onModeChange={(next) => {
                      // 切形态要把上一形态留下的校验报错一并清掉：报错是「当时的输入」
                      // 造成的，换了形态输入就作废了，报错还挂着会让新形态看起来
                      // 一进来就是错的（比如问答对的「请上传问答对文档…」挂到上传文件里）
                      clearErrors();
                      setMode(next);
                    }}
                    hideModeSwitch={hideModeSwitch}
                    singleFile={mode !== "url"}
                    onFileSelected={() => void handleAutoSubmit()}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </CapabilitiesProvider>
        </div>

        {/* 错误提示 */}
        {errorMessages.length > 0 && (
          <div className="shrink-0 space-y-1 px-7 pb-1">
            {errorMessages.map((message, index) => (
              <p key={`${message}-${index}`} className="text-xs text-red-500 dark:text-red-400">
                {message}
              </p>
            ))}
          </div>
        )}

        {skippedFiles.length > 0 && (
          <div
            className="mx-7 mb-2 flex shrink-0 items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/15"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                {skippedFiles.length} 个文件没有进入任务列表
              </p>
              <ul className="space-y-0.5">
                {skippedFiles.map((file) => (
                  <li key={file.filename} className="text-xs text-amber-700 dark:text-amber-300">
                    <span className="font-medium">{file.filename}</span>：{file.reason}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-amber-600 dark:text-amber-300/80">
                其余文件已提交，可关闭本窗口在任务列表里跟进进度。
              </p>
            </div>
          </div>
        )}

        {autoNotes.length > 0 && (
          <div className="mx-7 mb-2 shrink-0 space-y-1 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            {autoNotes.map((note, index) => (
              <p key={`${note}-${index}`}>{note}</p>
            ))}
          </div>
        )}

        {submitError && (
          <div
            className="mx-7 mb-2 flex shrink-0 items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/70 p-3 dark:border-red-500/30 dark:bg-red-500/15"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
            <p className="text-sm text-red-600 dark:text-red-300">{submitError}</p>
          </div>
        )}

        {/* 底部操作：文件 / 问答对是「选完即导入」，只保留关闭与状态；
            网页是显式提交，保留取消 / 确认执行 */}
        <div
          className={cn(
            "flex shrink-0 items-center gap-3 border-t border-brand-100/80 px-7 py-4 dark:border-white/10",
            mode === "url" ? "justify-between" : "justify-end",
          )}
        >
          {mode === "url" ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClose}
                disabled={submitState === "submitting"}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleNext}
                disabled={submitState === "submitting"}
              >
                {submitState === "submitting" && (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                )}
                {submitState === "submitting" ? "提交中…" : "确认执行"}
              </Button>
            </>
          ) : (
            <>
              {submitState === "submitting" ? (
                <span className="flex items-center gap-2 text-sm text-slate-500 dark:text-stone-400">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {uploadPercent !== null ? `正在上传 ${uploadPercent}%` : "正在提交…"}
                </span>
              ) : submitState === "error" ? (
                <Button type="button" size="sm" onClick={() => void handleAutoSubmit()}>
                  重试
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClose}
                >
                  关闭
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
      <Dialog open={confirmOpen} onOpenChange={handleConfirmOpenChange}>
        <DialogContent
          className="max-w-md"
          onPointerDownOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          <DialogTitle>确认执行导入</DialogTitle>
          <DialogDescription className="mt-2">
            配置完成后将开始处理数据并建立索引，确认现在执行吗？
          </DialogDescription>
          <div className="mt-6 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={submitState === "submitting"}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={() => void handleConfirmedSubmit()}
              disabled={submitState === "submitting"}
            >
              {submitState === "submitting" && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitState === "submitting"
                ? uploadPercent !== null
                  ? `文件上传中 ${uploadPercent}%…`
                  : "提交中…"
                : "确认执行"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
