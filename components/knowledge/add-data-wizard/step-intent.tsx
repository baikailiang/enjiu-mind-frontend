"use client";

import { useWatch, type UseFormSetValue } from "react-hook-form";
import { useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  GraduationCap,
  TrendingUp,
  Factory,
  Scale,
  Film,
  FileText,
  Check,
  Info,
  ScanLine,
  Tags,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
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
import type { WizardFormData, IntentType, WizardControl, ImageParseStrategy, PanelId } from "./types";
import { STRATEGY_PRESETS, applyPreset } from "./utils";

interface StepIntentProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

const ICONS: Record<IntentType, React.ReactNode> = {
  academic: <GraduationCap className="h-6 w-6" />,
  industry: <TrendingUp className="h-6 w-6" />,
  industry_education: <Factory className="h-6 w-6" />,
  policy: <Scale className="h-6 w-6" />,
  multimodal: <Film className="h-6 w-6" />,
  general: <FileText className="h-6 w-6" />,
};

const IMAGE_PARSE_OPTIONS: {
  value: ImageParseStrategy;
  label: string;
  desc: string;
  tooltip: string;
}[] = [
  {
    value: "visual_semantic",
    label: "视觉语义描述",
    desc: "AI 描述图片画了什么",
    tooltip: "利用多模态大模型描述图片内容，解决 RAG 无法检索图片的问题，适用于课件插图、流程图",
  },
  {
    value: "chart_data",
    label: "图表数据还原",
    desc: "将趋势图还原为表格数据",
    tooltip: "深度识别坐标轴和数值，将趋势图、柱状图还原为可计算的表格数据，针对行业研报",
  },
];

const panelFade = {
  initial: { opacity: 0, height: 0, marginBottom: 0 },
  animate: { opacity: 1, height: "auto", marginBottom: 12 },
  exit: { opacity: 0, height: 0, marginBottom: 0 },
  transition: { duration: 0.25, ease: "easeInOut" as const },
};

function TooltipInfo({ text }: { text: React.ReactNode }) {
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

function useComputedTags(
  intent: IntentType,
  advanced: WizardFormData["advanced"],
) {
  return useMemo(() => {
    const tags: string[] = [];
    switch (intent) {
      case "academic":
        if (advanced.layoutAnalysis) tags.push("双栏识别");
        if (advanced.filterReferences) tags.push("剥离引文");
        if (advanced.stripHeaderFooter) tags.push("页眉页脚清洗");
        break;
      case "industry":
        if (advanced.layoutAnalysis) tags.push("高精表格还原");
        if (advanced.imageParse.includes("chart_data")) tags.push("图表数据还原");
        if (advanced.imageParse.includes("visual_semantic")) tags.push("视觉语义描述");
        if (advanced.stripWatermark) tags.push("噪声文本过滤");
        break;
      case "industry_education":
        if (advanced.layoutAnalysis) tags.push("标题层级识别");
        if (advanced.imageParse.includes("visual_semantic")) tags.push("视觉语义描述");
        if (advanced.protectTocStructure) tags.push("目录结构保护");
        break;
      case "policy":
        if (advanced.layoutAnalysis) tags.push("条款编号识别");
        if (advanced.stripHeaderFooter) tags.push("页眉页脚清洗");
        if (advanced.smartMetadataExtract) tags.push("智能元数据提取");
        break;
      case "multimodal":
        if (advanced.speakerId) tags.push("说话人识别");
        if (advanced.stripFillerWords) tags.push("口癖过滤");
        if (advanced.videoMode === "deep") tags.push("画面理解");
        if (advanced.imageParse.includes("visual_semantic")) tags.push("配图描述");
        break;
      case "general":
        tags.push("通用解析");
        if (advanced.layoutAnalysis) tags.push("智能分块");
        tags.push("标准OCR");
        break;
    }
    return tags;
  }, [intent, advanced]);
}

export function StepIntent({ control, setValue }: StepIntentProps) {
  const intent = useWatch({ control, name: "intent" });
  const advanced = useWatch({ control, name: "advanced" });
  const url = useWatch({ control, name: "url" });

  useEffect(() => {
    applyPreset(intent, setValue);
  }, [intent, setValue]);

  const computedTags = useComputedTags(intent, advanced);
  const activePreset = STRATEGY_PRESETS.find((p) => p.id === intent);
  const visiblePanels: PanelId[] = activePreset?.visiblePanels ?? ["vision", "media", "table", "cleaning", "metadata"];

  const set = (field: string, value: unknown) =>
    setValue(field as Parameters<UseFormSetValue<WizardFormData>>[0], value as never);

  /** 勾选 / 取消一项配图理解方式。两者可同时开启，所以是数组增删而不是替换 */
  const toggleImageParse = (value: ImageParseStrategy) => {
    const current = advanced.imageParse ?? [];
    set(
      "advanced.imageParse",
      current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value],
    );
  };

  const show = (panel: PanelId) => visiblePanels.includes(panel);

  return (
    <div className="space-y-6">
      {/* 意图卡片 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {STRATEGY_PRESETS.map((preset) => {
          const selected = preset.id === intent;
          return (
            <Card
              key={preset.id}
              onClick={() => setValue("intent", preset.id, { shouldValidate: true })}
              className={cn(
                "cursor-pointer p-4 transition-all duration-200 hover:shadow-md",
                selected
                  ? "border-2 border-blue-500 bg-blue-50/60 shadow-sm"
                  : "border border-slate-100 bg-white hover:border-blue-200"
              )}
            >
              <div
                className={cn(
                  "mb-3 inline-flex rounded-lg p-2 transition-colors duration-200",
                  selected ? "bg-blue-500 text-white" : "bg-slate-100 text-slate-500"
                )}
              >
                {ICONS[preset.id]}
              </div>
              <h3 className="font-semibold text-slate-800">{preset.label}</h3>
              <p className="mt-1 text-xs text-slate-500">{preset.description}</p>
            </Card>
          );
        })}
      </div>

      {/* 功能预设标签（与实际配置同步） */}
      {computedTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-100 bg-blue-50/40 px-4 py-3 transition-all duration-300">
          <Check className="h-4 w-4 text-blue-500" />
          {computedTags.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-blue-700 shadow-sm transition-all duration-200"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* 高级配置 */}
      <Accordion type="multiple" defaultValue={["vision", "media", "table", "cleaning", "metadata"]} className="space-y-3">
        <AnimatePresence initial={false}>
          {/* 视觉 / OCR */}
          {show("vision") && (
            <motion.div key="vision" {...panelFade}>
              <AccordionItem value="vision" className="rounded-lg border border-slate-100 bg-white px-5 shadow-sm">
                <AccordionTrigger className="flex items-center gap-2 text-base font-semibold text-slate-700 hover:no-underline">
                  <ScanLine className="h-4 w-4 text-blue-500" />
                  视觉 / OCR
                </AccordionTrigger>
                <AccordionContent className="space-y-4 pb-3">
                  {/* OCR 取字恒开，不需要配置，只做一句说明 */}
                  <div className="flex items-start gap-2 rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                    <ScanLine className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <p className="text-xs leading-relaxed text-slate-500">
                      文档中的图片会自动 OCR 取字，识别出的文字并入正文一起检索，无需额外配置。
                      扫描件、图片文件同样走这一步。
                    </p>
                  </div>

                  {/* 配图深度理解（可多选，走多模态 API） */}
                  <div className="space-y-2.5">
                    <div className="flex items-center">
                      <Label className="text-sm font-medium text-slate-700">配图深度理解</Label>
                      <TooltipInfo
                        text={
                          <div className="space-y-1">
                            <div>在 OCR 取字之外，额外调用多模态大模型理解图片</div>
                            <div>视觉语义描述：AI 描述图片画了什么</div>
                            <div>图表数据还原：将趋势图还原为表格数据</div>
                            <div>两项可同时开启；不勾选则只做 OCR 取字</div>
                          </div>
                        }
                      />
                      <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                        高级 · 按量计费
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {IMAGE_PARSE_OPTIONS.map((opt) => {
                        const selected = (advanced.imageParse ?? []).includes(opt.value);
                        return (
                          <TooltipProvider key={opt.value} delayDuration={200}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Card
                                  role="checkbox"
                                  aria-checked={selected}
                                  tabIndex={0}
                                  onClick={() => toggleImageParse(opt.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === " " || e.key === "Enter") {
                                      e.preventDefault();
                                      toggleImageParse(opt.value);
                                    }
                                  }}
                                  className={cn(
                                    "cursor-pointer border p-3 transition-all duration-200",
                                    selected
                                      ? "border-2 border-blue-500 bg-blue-50/50"
                                      : "border-slate-100 bg-white hover:border-blue-200"
                                  )}
                                >
                                  <div className="flex items-center justify-between">
                                    <span
                                      className={cn(
                                        "text-sm font-medium",
                                        selected ? "text-blue-700" : "text-slate-700"
                                      )}
                                    >
                                      {opt.label}
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-blue-500" />}
                                  </div>
                                  <p className="mt-1 text-xs text-slate-400">{opt.desc}</p>
                                </Card>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs px-3 py-2 text-sm leading-relaxed">
                                {opt.tooltip}
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        );
                      })}
                    </div>
                    {(advanced.imageParse ?? []).length > 0 && (
                      <p className="text-xs text-slate-400">
                        将调用「媒体处理」里配置的多模态厂商，按图片数量产生调用费用。
                      </p>
                    )}
                  </div>
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          )}

          {/* 媒体处理 */}
          {show("media") && (
            <motion.div key="media" {...panelFade}>
              <AccordionItem value="media" className="rounded-lg border border-slate-100 bg-white px-5 shadow-sm">
                <AccordionTrigger className="flex items-center gap-2 text-base font-semibold text-slate-700 hover:no-underline">
                  <Film className="h-4 w-4 text-blue-500" />
                  媒体处理
                </AccordionTrigger>
                <AccordionContent className="space-y-4 pb-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600">ASR 精度</Label>
                        <TooltipInfo
                          text={
                            <div className="space-y-1">
                              <div>标准模型：速度快</div>
                              <div>高级模型：速度慢，但对专业术语和方言识别更准确</div>
                            </div>
                          }
                        />
                      </div>
                      <Select
                        value={advanced.asrModel}
                        onValueChange={(v) => set("advanced.asrModel", v)}
                      >
                        <SelectTrigger className="h-8 w-28 bg-slate-50 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="standard">标准</SelectItem>
                          <SelectItem value="advanced">高级</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600">说话人识别</Label>
                        <TooltipInfo text="自动区分不同说话人，适合会议记录和访谈录音。" />
                      </div>
                      <Switch
                        checked={advanced.speakerId}
                        onCheckedChange={(v) => setValue("advanced.speakerId", v)}
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600">采样率 {advanced.videoSampleRate}s</Label>
                        <TooltipInfo text="每隔多少秒提取一帧关键画面进行视觉描述，数值越小细节越丰富。" />
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={30}
                        step={1}
                        value={advanced.videoSampleRate}
                        onChange={(e) => set("advanced.videoSampleRate", Number(e.target.value))}
                        className="w-24 accent-blue-500"
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600">视频导入模式</Label>
                        <TooltipInfo
                          text={
                            <div className="space-y-1">
                              <div>纯文案：只做语音转文字，解析快、成本低</div>
                              <div>
                                文案 + 画面：额外按采样率抽帧，调多模态大模型把画面描述成文字，
                                和文案一起向量化
                              </div>
                              <div>检索命中画面后可直接跳到对应播放点，适合板书、PPT、图表多的视频</div>
                            </div>
                          }
                        />
                      </div>
                      <Select
                        value={advanced.videoMode}
                        onValueChange={(v) => set("advanced.videoMode", v)}
                      >
                        <SelectTrigger className="h-8 w-32 bg-slate-50 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="fast">纯文案</SelectItem>
                          <SelectItem value="deep">文案 + 画面</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {advanced.videoMode === "deep" && (
                    <div className="flex items-center justify-between rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600">多模态厂商</Label>
                        <TooltipInfo text="画面理解调用哪家厂商的在线 API。需要在后端配置对应厂商的密钥与模型，没配则只抽帧不理解画面。" />
                      </div>
                      <Select
                        value={advanced.vlmVendor}
                        onValueChange={(v) => set("advanced.vlmVendor", v)}
                      >
                        <SelectTrigger className="h-8 w-44 bg-white text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="qwen">阿里通义千问 VL</SelectItem>
                          <SelectItem value="zhipu">智谱 GLM-4V</SelectItem>
                          <SelectItem value="doubao">火山豆包 vision</SelectItem>
                          <SelectItem value="openai">OpenAI GPT-4o</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          )}

          {/* 智能标签与元数据 */}
          {show("metadata") && (
            <motion.div key="metadata" {...panelFade}>
              <AccordionItem value="metadata" className="rounded-lg border border-slate-100 bg-white px-5 shadow-sm">
                <AccordionTrigger className="flex items-center gap-2 text-base font-semibold text-slate-700 hover:no-underline">
                  <Tags className="h-4 w-4 text-blue-500" />
                  智能标签与信息提取
                </AccordionTrigger>
                <AccordionContent className="space-y-3 pb-3">
                  <div className="flex items-center justify-between rounded-lg border border-slate-100 p-4">
                    <div className="flex-1 pr-4">
                      <div className="flex items-center">
                        <Label className="text-sm font-medium text-slate-700">智能元数据提取</Label>
                        <TooltipInfo text="开启后，解析过程会自动提取文档的标题、作者、发布日期等关键信息，并将其存入元数据字段，而不仅仅是解析正文。" />
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {activePreset?.metadataDescription ?? "自动提取文档标题、作者、发布日期等信息"}
                      </p>
                    </div>
                    <Switch
                      checked={advanced.smartMetadataExtract}
                      onCheckedChange={(v) => setValue("advanced.smartMetadataExtract", v)}
                    />
                  </div>
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          )}
        </AnimatePresence>
      </Accordion>
    </div>
  );
}
