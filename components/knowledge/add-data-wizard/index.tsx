"use client";

import { useEffect, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence } from "framer-motion";
import { AlertCircle, ChevronRight, ChevronLeft, BookOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, getImportCapabilities, importKnowledge } from "@/lib/api";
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
  { id: 1, title: "解析策略", description: "选择意图与高级配置" },
  { id: 2, title: "索引分块", description: "配置向量化参数" },
];

// 网页链接没有解析策略和分块可配——后端对抓回的页面按默认策略处理，
// config 也只收抓取参数。单步直达，避免展示文件导入才有的后续步骤
const URL_STEPS = [{ id: 0, title: "数据录入", description: "输入链接并配置抓取" }];

export function AddDataWizard({ open, onOpenChange, kbId, onImported }: AddDataWizardProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(0);
  const [submitState, setSubmitState] = useState<"idle" | "submitting" | "error">("idle");
  const [submitError, setSubmitError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 上传文件 / 网页链接的切换状态放在向导层：步骤数量随它变化
  const [mode, setMode] = useState<InputMode>("file");

  const {
    control,
    setValue,
    getValues,
    formState: { errors },
    trigger,
    reset,
    clearErrors,
  } = useForm<WizardFormData>({
    resolver: zodResolver(wizardSchema) as Resolver<WizardFormData>,
    defaultValues,
    mode: "onChange",
  });

  const steps = mode === "url" ? URL_STEPS : FILE_STEPS;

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
      setConfirmOpen(false);
      setMode("file");
      reset(defaultValues);
    }, 300);
  }

  const stepFields: (keyof WizardFormData)[][] = [
    ["files", "url"],
    ["intent"],
    ["chunkStrategy"],
  ];

  async function submitImport() {
    setSubmitState("submitting");
    setSubmitError("");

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

      formData.append("config", JSON.stringify(buildImportConfig(allValues, capabilities)));

      await importKnowledge(kbId, formData);
      setSubmitState("idle");
      handleClose();
      onImported?.();
    } catch (err) {
      setSubmitState("error");
      setSubmitError(err instanceof ApiError ? err.message : "提交失败，请重试");
    }
  }

  async function handleNext() {
    clearErrors();
    setSubmitError("");
    const fields = stepFields[step] as (keyof WizardFormData)[];
    const valid = fields.length > 0 ? await trigger(fields) : true;
    if (!valid) return;
    if (step < steps.length - 1) {
      setDirection(1);
      setStep((s) => s + 1);
    } else {
      setConfirmOpen(true);
    }
  }

  function handleBack() {
    if (submitState === "submitting") return;
    clearErrors();
    setSubmitError("");
    if (step > 0) {
      setDirection(-1);
      setStep((s) => s - 1);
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
        <div className="relative border-b border-brand-100/80 px-8 py-5">
          <div className="absolute left-0 top-0 h-full w-1.5 rounded-l-2xl bg-brand-600" />
          <div className="flex items-center gap-3 pl-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-100 text-brand-700">
              <BookOpen className="h-5 w-5" />
            </div>
            <DialogTitle className="text-lg font-semibold text-brand-800">
              导入知识向导
            </DialogTitle>
          </div>
        </div>

        {/* 步骤指示器 */}
        <div className="shrink-0 border-b border-brand-100/60 bg-white/40 px-8 py-5">
          <div className={`grid items-center gap-4 ${steps.length > 1 ? "grid-cols-3" : "grid-cols-1"}`}>
            {steps.map((s, idx) => {
              const active = idx === step;
              const completed = idx < step;
              return (
                <div key={s.id} className="relative flex items-center justify-center">
                  {idx < steps.length - 1 && (
                    <div className="absolute left-1/2 right-[-50%] top-[18px] h-px bg-brand-200/70" />
                  )}
                  <div className="relative z-10 flex flex-col items-center bg-transparent px-2">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold transition-colors ${
                        active
                          ? "bg-brand-600 text-white shadow-sm"
                          : completed
                          ? "bg-brand-100 text-brand-700"
                          : "border border-brand-200/70 bg-white/70 text-slate-400"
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
                        active ? "text-brand-700" : "text-slate-500"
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
                    onModeChange={setMode}
                  />
                )}
                {step === 1 && <StepIntent control={control} setValue={setValue} />}
                {step === 2 && <StepIndexing control={control} setValue={setValue} />}
              </motion.div>
            </AnimatePresence>
          </CapabilitiesProvider>
        </div>

        {/* 错误提示 */}
        {Object.keys(errors).length > 0 && (
          <div className="px-8">
            {Object.entries(errors).map(([key, err]) => (
              <p key={key} className="text-sm text-red-500">
                {(err as { message?: string }).message ?? `${key} 填写有误`}
              </p>
            ))}
          </div>
        )}

        {submitError && (
          <div className="mx-8 mb-2 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/70 p-3" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
            <p className="text-sm text-red-600">{submitError}</p>
          </div>
        )}

        {/* 底部操作 */}
        <div className="flex shrink-0 items-center justify-between border-t border-brand-100/80 px-8 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClose}
            disabled={submitState === "submitting"}
          >
            取消
          </Button>
          <div className="flex items-center gap-2">
            {step > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleBack}
                disabled={submitState === "submitting"}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                上一步
              </Button>
            ) : null}
            {step < steps.length - 1 ? (
              <Button type="button" size="sm" onClick={handleNext} disabled={submitState === "submitting"}>
                下一步
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={handleNext} disabled={submitState === "submitting"}>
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
              {submitState === "submitting" ? "提交中…" : "确认执行"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
