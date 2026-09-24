"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence } from "framer-motion";
import { AlertCircle, ChevronRight, ChevronLeft, BookOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  getImportCapabilities,
  importKnowledge,
  type SkippedImportFile,
} from "@/lib/api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { StepInput, type InputMode } from "./step-input";
import { StepIntent } from "./step-intent";
import { StepIndexing } from "./step-indexing";
import { CapabilitiesProvider, type CapabilityMap } from "./capabilities";
import { wizardSchema, defaultValues } from "./schema";
import { buildImportConfig } from "./utils";
import type { WizardFormData } from "./types";

interface AddDataWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kbId: number;
  /** 导入任务提交成功后触发，供外部刷新任务列表 */
  onImported?: () => void;
}

const FILE_STEPS = [
  { id: 0, title: "数据录入", description: "上传文件或输入链接" },
  { id: 1, title: "解析策略", description: "配置画面与音视频的解析方式" },
  { id: 2, title: "索引分块", description: "配置向量化参数" },
];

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

export function AddDataWizard({ open, onOpenChange, kbId, onImported }: AddDataWizardProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(0);
  const [submitState, setSubmitState] = useState<"idle" | "submitting" | "error">("idle");
  /** 文件上传进度（%）；null=尚未开始传输（准备/无文件请求）或已结束 */
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState("");
  /** 提交成功但没能登记成任务的文件（格式不支持 / 落盘失败），逐个带原因展示 */
  const [skippedFiles, setSkippedFiles] = useState<SkippedImportFile[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 上传文件 / 网页链接的切换状态放在向导层：步骤数量随它变化
  const [mode, setMode] = useState<InputMode>("file");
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

  // 步骤数量随上传形态变化：文件三条链路里只有「常规文档」需要配置后续两步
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
      setMode("file");
      reset(defaultValues);
    }, 300);
  }

  const stepFields: (keyof WizardFormData)[][] = [
    ["files", "url"],
    // advanced 一起校验：开关开着却没选视觉模型的错误挂在 advanced.vlmModel 上
    ["intent", "advanced"],
    ["chunkStrategy"],
  ];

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

      // 可见范围（可选 Form 字段，后端不传即跟随知识库）：仅文件上传携带。
      // 值直接来自向导表单，服务端会再做白名单校验
      if (mode === "file") {
        if (allValues.visibility && allValues.visibility !== "PUBLIC_TENANT") {
          formData.append("visibility", allValues.visibility);
        }
        if (allValues.visibility === "SCOPE" && allValues.visibilityScopeId) {
          formData.append(
            "scope_type",
            allValues.visibilityScopeType || "department"
          );
          formData.append("scope_id", String(allValues.visibilityScopeId));
        }
      }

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

  function handleBack() {
    if (submitState === "submitting") return;
    clearErrors();
    setSubmitError("");
    if (step > 0) {
      setDirection(-1);
      // 夹住下界：连点两下会一次退两步，退到 -1 的时候内容区同样是空白
      setStep((s) => Math.max(s - 1, 0));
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
        className="flex h-[92vh] max-h-[900px] max-w-5xl flex-col overflow-hidden p-0"
        onPointerDownOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <div className="relative border-b border-brand-100/80 dark:border-brand-500/30 px-8 py-5">
          <div className="absolute left-0 top-0 h-full w-1.5 rounded-l-2xl bg-brand-600 dark:bg-brand-500" />
          <div className="flex items-center gap-3 pl-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-100 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300">
              <BookOpen className="h-5 w-5" />
            </div>
            <DialogTitle className="text-lg font-semibold text-brand-800 dark:text-brand-200">
              导入知识向导
            </DialogTitle>
          </div>
        </div>

        {/* 步骤指示器 */}
        <div className="shrink-0 border-b border-brand-100/60 dark:border-brand-500/30 bg-white/40 dark:bg-white/5 px-8 py-5">
          <div className={`grid items-center gap-4 ${steps.length > 1 ? "grid-cols-3" : "grid-cols-1"}`}>
            {steps.map((s, idx) => {
              const active = idx === step;
              const completed = idx < step;
              return (
                <div key={s.id} className="relative flex items-center justify-center">
                  <div className="relative z-10 flex flex-col items-center bg-transparent px-2">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold transition-colors ${
                        active
                          ? "bg-brand-600 dark:bg-brand-700 text-white shadow-sm"
                          : completed
                          ? "bg-brand-100 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300"
                          : "border border-brand-200/70 dark:border-brand-500/30 bg-white/70 dark:bg-white/10 text-slate-400 dark:text-stone-500"
                      }`}
                    >
                      {completed ? (
                        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                          <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                      ) : (
                        idx + 1
                      )}
                    </div>
                    <span
                      className={`mt-2 text-sm font-medium ${
                        active ? "text-brand-700 dark:text-brand-300" : "text-slate-500 dark:text-stone-400"
                      }`}
                    >
                      {s.title}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 步骤内容 */}
        <div className="relative min-h-0 flex-1 overflow-y-auto px-8 py-6">
          <CapabilitiesProvider capabilities={capabilities}>
            <AnimatePresence initial={false} custom={direction} mode="wait">
              <motion.div
                key={step}
                custom={direction}
                variants={variants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25, ease: "easeInOut" }}
                className="absolute inset-x-6 top-4"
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
                  />
                )}
                {step === 1 && <StepIntent control={control} setValue={setValue} />}
                {step === 2 && <StepIndexing control={control} setValue={setValue} />}
              </motion.div>
            </AnimatePresence>
          </CapabilitiesProvider>
        </div>

        {/* 错误提示 */}
        {errorMessages.length > 0 && (
          <div className="px-8">
            {errorMessages.map((message, index) => (
              <p key={`${message}-${index}`} className="text-sm text-red-500 dark:text-red-400">
                {message}
              </p>
            ))}
          </div>
        )}

        {skippedFiles.length > 0 && (
          <div
            className="mx-8 mb-2 flex items-start gap-2 rounded-xl border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/15 p-3"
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

        {submitError && (
          <div className="mx-8 mb-2 flex items-start gap-2 rounded-xl border border-red-200/80 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/15 p-3" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
            <p className="text-sm text-red-600 dark:text-red-300">{submitError}</p>
          </div>
        )}

        {/* 底部操作 */}
        <div className="flex shrink-0 items-center justify-between border-t border-brand-100/80 dark:border-brand-500/30 px-8 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClose}
            disabled={submitState === "submitting"}
          >
            {skippedFiles.length > 0 ? "关闭" : "取消"}
          </Button>
          <div className="flex items-center gap-2">
            {step > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleBack}
                disabled={submitState === "submitting" || skippedFiles.length > 0}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                上一步
              </Button>
            ) : null}
            {step < steps.length - 1 ? (
              <Button
                type="button"
                size="sm"
                onClick={handleNext}
                disabled={submitState === "submitting" || skippedFiles.length > 0}
              >
                下一步
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={handleNext}
                disabled={submitState === "submitting" || skippedFiles.length > 0}
              >
                {submitState === "submitting" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                {submitState === "submitting" ? "提交中…" : "确认执行"}
              </Button>
            )}
          </div>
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
