"use client";

import { useState, useEffect, useMemo } from "react";
import { useWatch, type UseFormSetValue } from "react-hook-form";
import { Check, Info, Sparkles } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Card } from "@/components/ui/card";
import type { WizardFormData, ChunkStrategy, SemanticSensitivity, QaMode, WizardControl } from "./types";
import { EMBEDDING_MODELS } from "./utils";

interface StepIndexingProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

const ALL_CHUNK_OPTIONS: { value: ChunkStrategy; label: string; desc: string }[] = [
  {
    value: "semantic",
    label: "智能语义切分",
    desc: "按语义边界切分，保留上下文，推荐",
  },
  {
    value: "fixed",
    label: "固定长度切分",
    desc: "按固定 Token 数切分，简单可控",
  },
  {
    value: "qa",
    label: "问答对切分",
    desc: "按问题-答案结构切分，适用于 FAQ 与对话资料",
  },
  {
    value: "timeline",
    label: "按时间轴切分",
    desc: "适用于音视频课程的章节划分",
  },
];

const QA_MODE_OPTIONS: { value: QaMode; label: string; desc: string }[] = [
  { value: "auto", label: "自动识别", desc: "自动识别常见的问答结构与序号" },
  { value: "marker", label: "按标记切分", desc: "依据“问/答”“Q/A”等显式标记切分" },
  { value: "dialogue", label: "对话模式", desc: "按说话人轮次切分，适用于访谈与客服记录" },
];

const SENSITIVITY_ORDER: SemanticSensitivity[] = ["low", "medium", "high"];
const SENSITIVITY_LABELS: Record<SemanticSensitivity, string> = {
  low: "低",
  medium: "中",
  high: "高",
};
const SENSITIVITY_DESC: Record<SemanticSensitivity, string> = {
  low: "切块更大，保留更完整的上下文",
  medium: "平衡召回与语义连贯性",
  high: "切分更细碎，保留最精确的语义边界",
};

const METADATA_OPTIONS = [
  {
    field: "extractPublisher" as const,
    label: "自动提取发布机构",
    tooltip: "从文档元数据和正文中识别发布机构或作者单位。",
  },
  {
    field: "tagSkills" as const,
    label: "自动打技能标签",
    tooltip: "识别文档中的技能实体并自动归类到职业技能体系。",
  },
  {
    field: "detectTimeliness" as const,
    label: "自动识别时效性",
    tooltip: "判断政策、标准、数据等内容的生效或过期时间。",
  },
];

function TooltipInfo({ text }: { text: string }) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="ml-1 inline-flex text-slate-400 hover:text-blue-500">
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
      className={cn("h-8 w-24 bg-slate-50 text-sm", className)}
    />
  );
}

function SensitivitySlider({
  value,
  onChange,
}: {
  value: SemanticSensitivity;
  onChange: (value: SemanticSensitivity) => void;
}) {
  const index = SENSITIVITY_ORDER.indexOf(value);

  return (
    <div className="space-y-2">
      <Slider
        min={0}
        max={2}
        step={1}
        value={[index]}
        onValueChange={([v]) => onChange(SENSITIVITY_ORDER[v])}
      />
      <div className="flex justify-between text-xs">
        {SENSITIVITY_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onChange(s)}
            className={cn(
              "rounded px-2 py-1 transition-colors hover:bg-slate-100",
              value === s ? "font-medium text-blue-600" : "text-slate-400"
            )}
          >
            {SENSITIVITY_LABELS[s]}
          </button>
        ))}
      </div>
    </div>
  );
}

const panelVariants = {
  initial: { opacity: 0, height: 0, marginTop: 0 },
  animate: { opacity: 1, height: "auto", marginTop: 16 },
  exit: { opacity: 0, height: 0, marginTop: 0 },
  transition: { duration: 0.25, ease: "easeInOut" as const },
};

export function StepIndexing({ control, setValue }: StepIndexingProps) {
  const files = useWatch({ control, name: "files" });
  const chunkStrategy = useWatch({ control, name: "chunkStrategy" });
  const embeddingModel = useWatch({ control, name: "embeddingModel" });
  const semanticSensitivity = useWatch({ control, name: "semanticSensitivity" });
  const maxChunkSize = useWatch({ control, name: "maxChunkSize" });
  const timeInterval = useWatch({ control, name: "timeInterval" });
  const overlapTime = useWatch({ control, name: "overlapTime" });
  const segmentLength = useWatch({ control, name: "segmentLength" });
  const overlapChars = useWatch({ control, name: "overlapChars" });
  const qaMode = useWatch({ control, name: "qaMode" });
  const extractPublisher = useWatch({ control, name: "extractPublisher" });
  const tagSkills = useWatch({ control, name: "tagSkills" });
  const detectTimeliness = useWatch({ control, name: "detectTimeliness" });

  const metadataMap = { extractPublisher, tagSkills, detectTimeliness };

  const isMediaFiles = useMemo(
    () => files.some((f) => f.type === "audio" || f.type === "video"),
    [files]
  );

  const availableOptions = useMemo(() => {
    if (isMediaFiles) {
      return ALL_CHUNK_OPTIONS.filter((o) => o.value === "timeline");
    }
    return ALL_CHUNK_OPTIONS.filter((o) => o.value !== "timeline");
  }, [isMediaFiles]);

  useEffect(() => {
    if (isMediaFiles && chunkStrategy !== "timeline") {
      setValue("chunkStrategy", "timeline", { shouldValidate: true });
    }
    if (!isMediaFiles && chunkStrategy === "timeline") {
      setValue("chunkStrategy", "semantic", { shouldValidate: true });
    }
  }, [isMediaFiles, chunkStrategy, setValue]);

  return (
    <div className="space-y-6">
      {/* 分块策略 */}
      <div className="space-y-3">
        <Label className="text-base font-medium text-slate-800">分块策略</Label>
        <div
          className={cn(
            "grid gap-3",
            availableOptions.length === 1 && "grid-cols-1 sm:max-w-sm sm:mx-auto",
            availableOptions.length === 2 && "grid-cols-1 sm:grid-cols-2",
            availableOptions.length === 3 && "grid-cols-1 sm:grid-cols-3",
            availableOptions.length === 4 && "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
          )}
        >
          {availableOptions.map((opt) => {
            const selected = chunkStrategy === opt.value;
            return (
              <Card
                key={opt.value}
                onClick={() => setValue("chunkStrategy", opt.value, { shouldValidate: true })}
                className={cn(
                  "cursor-pointer p-4 transition-all duration-200 hover:shadow-md",
                  selected
                    ? "border-2 border-blue-500 bg-blue-50/60"
                    : "border border-slate-100 bg-white hover:border-blue-200"
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">{opt.label}</span>
                  {selected && <Check className="h-4 w-4 text-blue-500" />}
                </div>
                <p className="mt-1 text-xs text-slate-500">{opt.desc}</p>
              </Card>
            );
          })}
        </div>
      </div>

      {/* 分块参数面板 */}
      <AnimatePresence initial={false} mode="wait">
        {chunkStrategy === "semantic" && (
          <motion.div key="semantic" {...panelVariants} className="overflow-hidden">
            <Card className="border-slate-100 bg-white p-4 shadow-sm">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Info className="h-4 w-4 text-blue-500" />
                语义切分参数
              </h4>
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm text-slate-600">语义灵敏度</Label>
                    <span className="text-sm font-medium text-blue-600">
                      {SENSITIVITY_LABELS[semanticSensitivity]}
                    </span>
                  </div>
                  <SensitivitySlider
                    value={semanticSensitivity}
                    onChange={(v) => setValue("semanticSensitivity", v)}
                  />
                  <p className="text-xs text-slate-400">{SENSITIVITY_DESC[semanticSensitivity]}</p>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div className="flex items-center">
                    <Label className="text-sm text-slate-600">最大字数限制</Label>
                    <TooltipInfo text="单个语义块允许的最大字数，超过后会强制切分" />
                  </div>
                  <NumberInput
                    value={maxChunkSize}
                    onChange={(v) => setValue("maxChunkSize", v)}
                    min={1}
                    max={2000}
                    defaultValue={512}
                  />
                </div>
              </div>
            </Card>
          </motion.div>
        )}

        {chunkStrategy === "timeline" && (
          <motion.div key="timeline" {...panelVariants} className="overflow-hidden">
            <Card className="border-slate-100 bg-white p-4 shadow-sm">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Info className="h-4 w-4 text-blue-500" />
                时间轴切分参数
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div className="flex items-center">
                    <Label className="text-sm text-slate-600">时间间隔（秒）</Label>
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
                <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div className="flex items-center">
                    <Label className="text-sm text-slate-600">重叠时间（秒）</Label>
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
              </div>
            </Card>
          </motion.div>
        )}

        {chunkStrategy === "fixed" && (
          <motion.div key="fixed" {...panelVariants} className="overflow-hidden">
            <Card className="border-slate-100 bg-white p-4 shadow-sm">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Info className="h-4 w-4 text-blue-500" />
                固定长度切分参数
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div className="flex items-center">
                    <Label className="text-sm text-slate-600">分段长度</Label>
                    <TooltipInfo text="每个文本块固定包含的字符数" />
                  </div>
                  <NumberInput
                    value={segmentLength}
                    onChange={(v) => setValue("segmentLength", v)}
                    min={100}
                    max={2000}
                    defaultValue={512}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div className="flex items-center">
                    <Label className="text-sm text-slate-600">重叠字数</Label>
                    <TooltipInfo text="相邻两个文本块之间重叠的字符数，用于保留上下文" />
                  </div>
                  <NumberInput
                    value={overlapChars}
                    onChange={(v) => setValue("overlapChars", v)}
                    min={0}
                    max={200}
                    defaultValue={50}
                  />
                </div>
              </div>
            </Card>
          </motion.div>
        )}

        {chunkStrategy === "qa" && (
          <motion.div key="qa" {...panelVariants} className="overflow-hidden">
            <Card className="border-slate-100 bg-white p-4 shadow-sm">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Info className="h-4 w-4 text-blue-500" />
                问答对切分参数
              </h4>
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div className="flex items-center">
                    <Label className="text-sm text-slate-600">问答识别模式</Label>
                    <TooltipInfo text="选择识别文档中问答结构的方式" />
                  </div>
                  <Select
                    value={qaMode}
                    onValueChange={(v) => setValue("qaMode", v as QaMode, { shouldValidate: true })}
                  >
                    <SelectTrigger className="h-8 w-44 bg-white text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {QA_MODE_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-sm">
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <p className="text-xs text-slate-400">
                  {QA_MODE_OPTIONS.find((o) => o.value === qaMode)?.desc}
                </p>
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 向量模型 */}
      <div className="space-y-2">
        <Label className="text-base font-medium text-slate-800">向量模型</Label>
        <Select
          value={embeddingModel}
          onValueChange={(v) => setValue("embeddingModel", v, { shouldValidate: true })}
        >
          <SelectTrigger className="h-10 bg-white text-sm">
            <SelectValue placeholder="选择 Embedding 模型" />
          </SelectTrigger>
          <SelectContent>
            {EMBEDDING_MODELS.map((m) => (
              <SelectItem key={m.value} value={m.value} className="text-sm">
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

      </div>

      {/* 高级设置 */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Label className="text-base font-medium text-slate-800">高级设置</Label>
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
            <Sparkles className="h-3 w-3" />
            付费功能
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {METADATA_OPTIONS.map((opt) => (
            <Card
              key={opt.field}
              onClick={() => setValue(opt.field, !metadataMap[opt.field], { shouldValidate: true })}
              className={cn(
                "cursor-pointer border p-4 transition-all duration-200 hover:shadow-md",
                metadataMap[opt.field]
                  ? "border-amber-400 bg-amber-50/40"
                  : "border-slate-100 bg-white hover:border-amber-200"
              )}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center">
                  <span className="text-sm font-medium text-slate-700">{opt.label}</span>
                  <TooltipInfo text={opt.tooltip} />
                </div>
                <Switch
                  checked={metadataMap[opt.field]}
                  onCheckedChange={(v) => setValue(opt.field, v)}
                />
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
