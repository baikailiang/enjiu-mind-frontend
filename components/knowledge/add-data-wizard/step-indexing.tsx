"use client";

import { useState, useEffect, useMemo } from "react";
import { useWatch, type UseFormSetValue } from "react-hook-form";
import { Check, FileText, Film, Info, Network, Timer } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Card } from "@/components/ui/card";
import type { WizardFormData, ChunkStrategy, SemanticSensitivity, WizardControl } from "./types";
import { isRenderable, useCapability, mergeLimitation } from "./capabilities";

interface StepIndexingProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

const ALL_CHUNK_OPTIONS: {
  value: ChunkStrategy;
  label: string;
  desc: string;
  note?: string;
}[] = [
  {
    value: "semantic",
    label: "智能语义切分",
    desc: "按语义边界切分，保留上下文",
    // 这一项要额外做一轮向量分析才找得到语义边界：导入会变慢，向量模型来自
    // 第三方厂商时这一轮同样按量计费。必须在选之前就说清楚
    note: "导入耗时较长，且会消耗较多 Token",
  },
  {
    value: "fixed",
    label: "固定长度切分",
    desc: "按分段长度切分，可重叠保留上下文",
  },
  {
    value: "timeline",
    label: "按时间轴切分",
    desc: "适用于音视频课程的章节划分",
  },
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
        aria-label="语义灵敏度"
        /* 取值是 0/1/2，读屏默认只会念数字；用 valuetext 换成「低 / 中 / 高」 */
        aria-valuetext={SENSITIVITY_LABELS[value]}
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
              "rounded px-2 py-1 transition-colors hover:bg-white/70 dark:hover:bg-white/10",
              value === s ? "font-medium text-brand-700 dark:text-brand-300" : "text-slate-400 dark:text-stone-500"
            )}
          >
            {SENSITIVITY_LABELS[s]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 策略卡：名称 + 一句话说明（适用类型由所在分组的标题承担，卡片上不再重复） */
function StrategyCard({
  opt,
  selected,
  onSelect,
}: {
  opt: (typeof ALL_CHUNK_OPTIONS)[number];
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <Card
      onClick={onSelect}
      className={cn(
        "cursor-pointer p-4 transition-all duration-200 hover:shadow-md",
        selected
          ? "border-2 border-brand-500 bg-brand-50 dark:bg-brand-500/15"
          : "border border-white/60 dark:border-white/10 bg-white/70 dark:bg-white/10 hover:border-brand-300 dark:hover:border-brand-400/50 hover:bg-white/90 dark:hover:bg-white/10"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-800 dark:text-stone-100">{opt.label}</span>
        {selected && <Check className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />}
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-stone-400">{opt.desc}</p>
      {/* 代价说明：选之前就要看得见，所以常驻显示，不做 tooltip */}
      {opt.note && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
          <Timer className="mt-[1px] h-3 w-3 shrink-0" />
          <span>{opt.note}</span>
        </p>
      )}
    </Card>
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
  const semanticSensitivity = useWatch({ control, name: "semanticSensitivity" });
  const maxChunkSize = useWatch({ control, name: "maxChunkSize" });
  const timeInterval = useWatch({ control, name: "timeInterval" });
  const overlapTime = useWatch({ control, name: "overlapTime" });
  const segmentLength = useWatch({ control, name: "segmentLength" });
  const overlapChars = useWatch({ control, name: "overlapChars" });

  const isMediaFiles = useMemo(
    () => files.some((f) => f.type === "audio" || f.type === "video"),
    [files]
  );
  /** 批次里有没有「按内容切块」的文件（文档 / 图片）。音视频固定走时间轴，不受策略影响 */
  const hasDocuments = useMemo(
    () => files.some((f) => f.type !== "audio" && f.type !== "video"),
    [files]
  );

  // 分块控件先过后端能力清单：不在清单 / 不适用当前模态的卡片与参数不渲染
  const capChunkStrategy = useCapability("chunkStrategy", ["document", "image"]);
  const capSemanticSensitivity = useCapability("semanticSensitivity", ["document", "image"]);
  const capMaxChunkSize = useCapability("maxChunkSize", ["document", "image"]);
  const capSegmentLength = useCapability("segmentLength", ["document", "image"]);
  const capOverlapChars = useCapability("overlapChars", ["document", "image"]);
  const capTimeInterval = useCapability("timeInterval", ["audio", "video"]);
  const capOverlapTime = useCapability("overlapTime", ["audio", "video"]);
  const capEnableKg = useCapability("enable_kg", ["document", "image", "audio", "video"]);
  const enableKg = useWatch({ control, name: "enableKg" });

  /** 文档 / 图片的候选策略卡。音视频固定按时间轴切，不参与这里的选择 */
  const docOptions = useMemo(
    () =>
      hasDocuments && isRenderable(capChunkStrategy)
        ? ALL_CHUNK_OPTIONS.filter((o) => o.value !== "timeline")
        : [],
    [hasDocuments, capChunkStrategy]
  );
  /** 纯音视频批次：时间轴是唯一有意义的切法，单独给这一张卡 */
  const showTimelineCard =
    isMediaFiles && !hasDocuments && (isRenderable(capTimeInterval) || isRenderable(capOverlapTime));

  useEffect(() => {
    // 纯音视频：策略只能是时间轴
    if (isMediaFiles && !hasDocuments && chunkStrategy !== "timeline") {
      setValue("chunkStrategy", "timeline", { shouldValidate: true });
    }
    // 有文档在场时时间轴不是可选策略（后端对文档会把 timeline 静默回落成语义，
    // 与其让界面撒谎，不如直接不给这个选项；音视频的时间轴行为不依赖这个键）
    if (hasDocuments && chunkStrategy === "timeline") {
      setValue("chunkStrategy", "semantic", { shouldValidate: true });
    }
  }, [isMediaFiles, hasDocuments, chunkStrategy, setValue]);

  return (
    <div className="space-y-6">
      {/* 分块策略按文件类型分组展示：一组「文档 · 图片」（策略二选一 + 它自己的参数），
          一组「音视频」（固定按时间轴切分 + 时间轴参数）。分组标题 + 左侧竖线把
          「哪些控件管哪类文件」变成看得见的结构，不再只靠一句说明文字 */}
      <div className="space-y-5">
        <Label className="text-base font-medium text-brand-800 dark:text-brand-200">分块策略</Label>

        {docOptions.length > 0 && (
          <section className="space-y-3">
            <header className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <span className="text-sm font-semibold text-slate-700 dark:text-stone-200">文档 · 图片</span>
            </header>
            <div className="space-y-3 border-l-2 border-brand-200/80 pl-4 dark:border-brand-500/25">
              <div className={cn("grid gap-3", docOptions.length >= 2 && "sm:grid-cols-2")}>
                {docOptions.map((opt) => (
                  <StrategyCard
                    key={opt.value}
                    opt={opt}
                    selected={chunkStrategy === opt.value}
                    onSelect={() => setValue("chunkStrategy", opt.value, { shouldValidate: true })}
                  />
                ))}
              </div>

              {/* 所选策略的参数就留在这一组里：跨组不会和音视频的参数混在一起 */}
              <AnimatePresence initial={false} mode="wait">
                {chunkStrategy === "semantic" && (isRenderable(capSemanticSensitivity) || isRenderable(capMaxChunkSize)) && (
                  <motion.div key="semantic" {...panelVariants} className="overflow-hidden">
                    <Card className="p-4">
                      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-stone-200">
                        <Info className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                        语义切分参数
                      </h4>
                      <div className="space-y-4">
                        {isRenderable(capSemanticSensitivity) && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <Label className="text-sm text-slate-600 dark:text-stone-300">语义灵敏度</Label>
                            <span className="text-sm font-medium text-brand-700 dark:text-brand-300">
                              {SENSITIVITY_LABELS[semanticSensitivity]}
                            </span>
                          </div>
                          <SensitivitySlider
                            value={semanticSensitivity}
                            onChange={(v) => setValue("semanticSensitivity", v)}
                          />
                          <p className="text-xs text-slate-400 dark:text-stone-500">{SENSITIVITY_DESC[semanticSensitivity]}</p>
                        </div>
                        )}
                        {isRenderable(capMaxChunkSize) && (
                        <div className="glass-inset space-y-3 p-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center">
                              <Label className="text-sm text-slate-600 dark:text-stone-300">最大字数限制</Label>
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
                          {/* 同一个参数的第二种调法：拖动粗调、输入框精调。两边绑的是同一个
                              字段 maxChunkSize，所以改哪边另一边立刻跟着走，不会打架 */}
                          <Slider
                            aria-label="最大字数限制"
                            min={1}
                            max={2000}
                            step={1}
                            value={[maxChunkSize]}
                            onValueChange={([v]) => setValue("maxChunkSize", v)}
                          />
                        </div>
                        )}
                      </div>
                    </Card>
                  </motion.div>
                )}

                {chunkStrategy === "fixed" && (isRenderable(capSegmentLength) || isRenderable(capOverlapChars)) && (
                  <motion.div key="fixed" {...panelVariants} className="overflow-hidden">
                    <Card className="p-4">
                      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-stone-200">
                        <Info className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                        固定长度切分参数
                      </h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {isRenderable(capSegmentLength) && (
                        <div className="glass-inset space-y-3 p-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center">
                              <Label className="text-sm text-slate-600 dark:text-stone-300">分段长度</Label>
                              <TooltipInfo text="每个文本块的字数上限。切点会优先避开句子末尾、表格与代码块，所以实际块长通常略短" />
                            </div>
                            <NumberInput
                              value={segmentLength}
                              onChange={(v) => {
                                setValue("segmentLength", v);
                                // 重叠最多只能取分段长度的一半（后端就是这么夹的）。
                                // 在这里跟着收一下，免得界面上显示 200、实际只用 50
                                const cap = Math.min(200, Math.floor(v / 2));
                                if (overlapChars > cap) setValue("overlapChars", cap);
                              }}
                              min={100}
                              max={2000}
                              defaultValue={512}
                            />
                          </div>
                          {/* 同一个参数的第二种调法：拖动粗调、输入框精调，两边绑同一字段 */}
                          <Slider
                            aria-label="分段长度"
                            min={100}
                            max={2000}
                            step={1}
                            value={[segmentLength]}
                            onValueChange={([v]) => {
                              setValue("segmentLength", v);
                              const cap = Math.min(200, Math.floor(v / 2));
                              if (overlapChars > cap) setValue("overlapChars", cap);
                            }}
                          />
                        </div>
                        )}
                        {isRenderable(capOverlapChars) && (
                        <div className="glass-inset space-y-3 p-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center">
                              <Label className="text-sm text-slate-600 dark:text-stone-300">重叠字数</Label>
                              <TooltipInfo text="相邻两个文本块之间重叠的字符数，用于保留上下文；最多取分段长度的一半" />
                            </div>
                            <NumberInput
                              value={overlapChars}
                              onChange={(v) => setValue("overlapChars", v)}
                              min={0}
                              /* 上限跟着分段长度走：重叠超过一半时每块只前进一点点，块数会失控 */
                              max={Math.min(200, Math.floor(segmentLength / 2))}
                              defaultValue={50}
                            />
                          </div>
                          <Slider
                            aria-label="重叠字数"
                            min={0}
                            max={Math.min(200, Math.floor(segmentLength / 2))}
                            step={1}
                            value={[overlapChars]}
                            onValueChange={([v]) => setValue("overlapChars", v)}
                          />
                        </div>
                        )}
                      </div>
                    </Card>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </section>
        )}

        {/* 音视频：后端对音视频永远走时间轴切分，与文档选了哪个策略无关。
            纯音视频批次仍给出唯一的那张策略卡（原有行为不回退）；混合批次不给卡片，
            只给参数——因为这里没有可选项 */}
        {isMediaFiles && (isRenderable(capTimeInterval) || isRenderable(capOverlapTime)) && (
          <section className="space-y-3">
            <header className="flex flex-wrap items-center gap-2">
              <Film className="h-4 w-4 text-violet-500 dark:text-violet-400" />
              <span className="text-sm font-semibold text-slate-700 dark:text-stone-200">音视频</span>
              <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                {hasDocuments ? "固定按时间轴切分，无需选择" : "固定按时间轴切分"}
              </span>
            </header>
            <div className="space-y-3 border-l-2 border-violet-200/70 pl-4 dark:border-violet-500/25">
              {showTimelineCard && (
                <div className="grid grid-cols-1 sm:max-w-sm">
                  <StrategyCard
                    opt={ALL_CHUNK_OPTIONS.find((o) => o.value === "timeline")!}
                    selected={chunkStrategy === "timeline"}
                    onSelect={() => setValue("chunkStrategy", "timeline", { shouldValidate: true })}
                  />
                </div>
              )}
              <AnimatePresence initial={false} mode="wait">
                {isRenderable(capTimeInterval) || isRenderable(capOverlapTime) ? (
                  <motion.div key="timeline" {...panelVariants} className="overflow-hidden">
                    <Card className="p-4">
                      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-stone-200">
                        <Info className="h-4 w-4 text-brand-600 dark:text-brand-400" />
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
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          </section>
        )}
        {/* 知识图谱：向量化完成后的可选后置任务。文档正文 / 图片 OCR /
            音视频转写文本均可参与——纯音视频批次也要能开（分块策略区
            仍按 hasDocuments 原条件，互不影响）。
            代价说明常驻显示（额外 Token 与解析时间），选之前就要看得见 */}
        {(hasDocuments || isMediaFiles) && isRenderable(capEnableKg) && (
          <section className="space-y-3">
            <header className="flex flex-wrap items-center gap-2">
              <Network className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
              <span className="text-sm font-semibold text-slate-700 dark:text-stone-200">知识图谱</span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                产教融合实体与关系抽取
              </span>
            </header>
            <div className="space-y-3 border-l-2 border-emerald-200/70 pl-4 dark:border-emerald-500/25">
              <Card className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center">
                      <Label
                        htmlFor="enable-kg"
                        className="text-sm font-medium text-slate-700 dark:text-stone-200"
                      >
                        构建知识图谱
                      </Label>
                      <TooltipInfo
                        text={mergeLimitation(
                          "向量化完成后，用大模型从文档正文抽取课程、知识点、岗位技能、实训项目、行业标准等实体及其关系，构建可视化知识图谱。抽取失败不影响文档导入与检索。",
                          capEnableKg
                        )}
                      />
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
                      <Timer className="mr-1 inline h-3 w-3 align-[-1px]" aria-hidden />
                      将消耗额外大模型 Token 与解析时间
                    </p>
                  </div>
                  <Switch
                    id="enable-kg"
                    checked={enableKg}
                    onCheckedChange={(checked) => setValue("enableKg", checked)}
                    aria-label="构建知识图谱"
                  />
                </div>
              </Card>
            </div>
          </section>
        )}
      </div>

    </div>
  );
}
