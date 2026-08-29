"use client";

import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronRight, ChevronLeft, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { StepInput } from "./step-input";
import { StepIntent } from "./step-intent";
import { StepIndexing } from "./step-indexing";
import { StepReview } from "./step-review";
import { wizardSchema, defaultValues } from "./schema";
import type { WizardFormData } from "./types";

interface AddDataWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kbId: number;
  /** 导入任务提交成功后触发，供外部刷新任务列表 */
  onImported?: () => void;
}

const STEPS = [
  { id: 0, title: "数据录入", description: "上传文件或输入链接" },
  { id: 1, title: "解析策略", description: "选择意图与高级配置" },
  { id: 2, title: "索引分块", description: "配置向量化参数" },
  { id: 3, title: "确认执行", description: "检查并启动任务" },
];

export function AddDataWizard({ open, onOpenChange, kbId, onImported }: AddDataWizardProps) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(0);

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

  function handleClose() {
    onOpenChange(false);
    setTimeout(() => {
      setStep(0);
      reset(defaultValues);
    }, 300);
  }

  const stepFields: (keyof WizardFormData)[][] = [
    ["files", "url"],
    ["intent"],
    ["chunkStrategy", "embeddingModel"],
    [],
  ];

  async function handleNext() {
    clearErrors();
    const fields = stepFields[step] as (keyof WizardFormData)[];
    const valid = fields.length > 0 ? await trigger(fields) : true;
    if (!valid) return;
    if (step < STEPS.length - 1) {
      setDirection(1);
      setStep((s) => s + 1);
    }
  }

  function handleBack() {
    clearErrors();
    if (step > 0) {
      setDirection(-1);
      setStep((s) => s - 1);
    }
  }

  function onComplete() {
    handleClose();
    onImported?.();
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
      <DialogContent className="flex max-h-[85vh] max-w-5xl flex-col overflow-hidden border-slate-100 p-0">
        <div className="relative border-b border-slate-100 px-8 py-5">
          <div className="absolute left-0 top-0 h-full w-1.5 rounded-l-xl bg-blue-600" />
          <div className="flex items-center gap-3 pl-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <BookOpen className="h-5 w-5" />
            </div>
            <DialogTitle className="text-lg font-semibold text-slate-900">
              导入知识向导
            </DialogTitle>
          </div>
        </div>

        {/* 步骤指示器 */}
        <div className="shrink-0 bg-slate-50 px-8 py-5">
          <div className="flex items-center justify-between">
            {STEPS.map((s, idx) => {
              const active = idx === step;
              const completed = idx < step;
              return (
                <div key={s.id} className="flex flex-1 items-center">
                  <div className="flex flex-col items-center">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold transition-colors ${
                        active
                          ? "bg-blue-600 text-white"
                          : completed
                          ? "bg-blue-100 text-blue-600"
                          : "bg-white text-slate-400 border border-slate-200"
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
                        active ? "text-blue-600" : "text-slate-500"
                      }`}
                    >
                      {s.title}
                    </span>
                  </div>
                  {idx < STEPS.length - 1 && (
                    <div className="mx-3 h-px flex-1 bg-slate-200" />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 步骤内容 */}
        <div className="relative min-h-[400px] flex-1 overflow-y-auto px-8 py-5">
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
              {step === 0 && <StepInput control={control} setValue={setValue} />}
              {step === 1 && <StepIntent control={control} setValue={setValue} />}
              {step === 2 && <StepIndexing control={control} setValue={setValue} />}
              {step === 3 && <StepReview control={control} onComplete={onComplete} kbId={kbId} getValues={getValues} />}
            </motion.div>
          </AnimatePresence>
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

        {/* 底部操作 */}
        <div className="shrink-0 flex items-center justify-between border-t border-slate-100 px-8 py-4">
          {step > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleBack}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              上一步
            </Button>
          ) : (
            <div />
          )}

          {step < STEPS.length - 1 ? (
            <Button
              type="button"
              size="sm"
              onClick={handleNext}
              className="bg-blue-600 text-white hover:bg-blue-700"
            >
              下一步
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
