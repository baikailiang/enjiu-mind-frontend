"use client";

import { useState, useEffect, useMemo } from "react";
import { useWatch, type UseFormSetValue } from "react-hook-form";
import { Film, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Card } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { WizardFormData, WizardControl } from "./types";
import { isRenderable, useCapability } from "./capabilities";

interface StepIndexingProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

function TooltipInfo({ text }: { text: string }) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="ml-1 inline-flex text-slate-400 dark:text-stone-500 hover:text-brand-600 dark:hover:text-brand-300">
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs px-3 py-2 text-sm leading-relaxed">
          {text}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function NumberInput({
  value,
  onChange,
  min,
  max,
  defaultValue,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  defaultValue: number;
  className?: string;
}) {
  const [displayValue, setDisplayValue] = useState(String(value));

  useEffect(() => {
    setDisplayValue(String(value));
  }, [value]);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    setDisplayValue(raw);
    if (raw === "") return;
    const num = Number(raw);
    if (!Number.isNaN(num)) {
      onChange(Math.min(max, Math.max(min, num)));
    }
  }

  function handleBlur() {
    if (displayValue === "") {
      setDisplayValue(String(defaultValue));
      onChange(defaultValue);
    }
  }

  return (
    <Input
      type="number"
      min={min}
      max={max}
      value={displayValue}
      onChange={handleChange}
      onBlur={handleBlur}
      className={cn("h-8 w-24 text-sm", className)}
    />
  );
}

/**
 * 音视频切片参数。
 *
 * 文档 / 图片的切片已经全部由后端自动决定（策略、正文/表格块大小、
 * 表格表示、是否启用语义），这里不再展示任何相关选项；只有音视频
 * 的时间轴需要人工配置。
 */
export function StepIndexing({ control, setValue }: StepIndexingProps) {
  const files = useWatch({ control, name: "files" });
  const timeInterval = useWatch({ control, name: "timeInterval" });
  const overlapTime = useWatch({ control, name: "overlapTime" });

  const hasMedia = useMemo(
    () => files.some((file) => file.type === "audio" || file.type === "video"),
    [files]
  );
  const hasDocuments = useMemo(
    () => files.some((file) => file.type !== "audio" && file.type !== "video"),
    [files]
  );

  const capTimeInterval = useCapability("timeInterval", ["audio", "video"]);
  const capOverlapTime = useCapability("overlapTime", ["audio", "video"]);

  if (!hasMedia) {
    return null;
  }

  return (
    <div className="space-y-6">
      {hasDocuments && (
        <div className="rounded-xl border border-brand-100/70 bg-white/50 px-4 py-3 text-xs leading-relaxed text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
          文档与图片的切片由系统自动完成：按标题、表格结构和正文字数决定块大小与切分方式，无需手动配置。
        </div>
      )}

      <section className="space-y-3">
        <header className="flex flex-wrap items-center gap-2">
          <Film className="h-4 w-4 text-violet-500 dark:text-violet-400" />
          <span className="text-sm font-semibold text-slate-700 dark:text-stone-200">音视频</span>
          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
            固定按时间轴切分
          </span>
        </header>
        <div className="space-y-3 border-l-2 border-violet-200/70 pl-4 dark:border-violet-500/25">
          {(isRenderable(capTimeInterval) || isRenderable(capOverlapTime)) && (
            <Card className="p-4">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-stone-200">
                音视频时间轴切分参数
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {isRenderable(capTimeInterval) && (
                  <div className="glass-inset space-y-3 p-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">时间间隔（秒）</Label>
                        <TooltipInfo text="每隔多少秒将音视频切分为一个独立段落" />
                      </div>
                      <NumberInput
                        value={timeInterval}
                        onChange={(v) => setValue("timeInterval", v)}
                        min={5}
                        max={300}
                        defaultValue={30}
                      />
                    </div>
                    <Slider
                      aria-label="时间间隔"
                      min={5}
                      max={300}
                      step={1}
                      value={[timeInterval]}
                      onValueChange={([v]) => setValue("timeInterval", v)}
                    />
                  </div>
                )}
                {isRenderable(capOverlapTime) && (
                  <div className="glass-inset space-y-3 p-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">重叠时间（秒）</Label>
                        <TooltipInfo text="相邻两个段落之间重叠的秒数，保证上下文连贯" />
                      </div>
                      <NumberInput
                        value={overlapTime}
                        onChange={(v) => setValue("overlapTime", v)}
                        min={0}
                        max={60}
                        defaultValue={5}
                      />
                    </div>
                    <Slider
                      aria-label="重叠时间"
                      min={0}
                      max={60}
                      step={1}
                      value={[overlapTime]}
                      onValueChange={([v]) => setValue("overlapTime", v)}
                    />
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
      </section>
    </div>
  );
}
