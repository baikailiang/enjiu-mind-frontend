"use client";

import { useWatch, type UseFormSetValue } from "react-hook-form";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Film,
  Eye,
  Check,
  Info,
  ScanLine,
  Tags,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getModelCatalog } from "@/lib/api";
import type { VendorOption } from "@/types/model";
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
import type { WizardFormData, WizardControl, ImageParseStrategy, PanelId } from "./types";
import { STRATEGY_PRESETS, applyPreset } from "./utils";

interface StepIntentProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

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
          <button type="button" className="ml-1 inline-flex text-slate-400 hover:text-brand-600">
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

export function StepIntent({ control, setValue }: StepIntentProps) {
  const intent = useWatch({ control, name: "intent" });
  const advanced = useWatch({ control, name: "advanced" });
  const url = useWatch({ control, name: "url" });

  useEffect(() => {
    applyPreset(intent, setValue);
  }, [intent, setValue]);

  /**
   * 画面理解的厂商候选，取后端目录里「视觉模型」那一类的厂商——声明了 vlm 的才是
   * 真能做画面理解的那几家。前端不再自己维护名单，后端加厂商这里自动跟上。
   *
   * 只有深度模式才露出这个下拉，所以也只在那时才去拉；拉到一次就不再重复请求。
   */
  const [vlmVendors, setVlmVendors] = useState<VendorOption[]>([]);
  const needVlmVendors = advanced.videoMode === "deep";

  useEffect(() => {
    if (!needVlmVendors || vlmVendors.length > 0) return;
    let alive = true;
    getModelCatalog()
      .then((catalog) => {
        if (!alive) return;
        setVlmVendors(
          catalog.model_types.find((t) => t.value === "vlm")?.vendors ?? [],
        );
      })
      // 拉不到就退回只显示当前选中的那一项，不连累向导其它步骤
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [needVlmVendors, vlmVendors.length]);

  /** 目录还没到（或拉失败）时至少把当前值显示出来，别给一个空下拉 */
  const vlmVendorOptions: { value: string; label: string }[] =
    vlmVendors.length > 0
      ? vlmVendors
      : [{ value: advanced.vlmVendor, label: advanced.vlmVendor }];

  const activePreset = STRATEGY_PRESETS.find((p) => p.id === intent);
  const visiblePanels: PanelId[] = activePreset?.visiblePanels ?? ["vision", "ocr", "media", "table", "cleaning", "metadata"];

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
      {/* 高级配置 */}
      <Accordion type="multiple" defaultValue={["vision", "ocr", "media", "table", "cleaning", "metadata"]} className="space-y-3">
        <AnimatePresence initial={false}>
          {/* 视觉：让模型「看懂」配图，不只是把字抠出来 */}
          {show("vision") && (
            <motion.div key="vision" {...panelFade}>
              <AccordionItem value="vision" className="glass-panel px-5">
                <AccordionTrigger className="text-base font-semibold text-slate-700 hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-brand-600" />
                    视觉
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-4 pb-3">
                  <div className="glass-inset flex items-start gap-2 p-3">
                    <Eye className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <p className="text-xs leading-relaxed text-slate-500">
                      看懂画面，而不只是认出文字。由多模态大模型理解配图的内容与结构，
                      产出的描述与正文一起参与检索，让图里的信息也能被搜到。
                    </p>
                  </div>

                  {/* 配图深度理解（可多选，走多模态大模型） */}
                  <div className="space-y-2.5">
                    <div className="flex items-center">
                      <Label className="text-sm font-medium text-slate-700">配图深度理解</Label>
                      <TooltipInfo
                        text={
                          <div className="space-y-1">
                            <div>调用多模态大模型理解图片，而不是只把文字抠出来</div>
                            <div>视觉语义描述：AI 描述图片画了什么</div>
                            <div>图表数据还原：将趋势图还原为表格数据</div>
                            <div>两项可同时开启；都不选则只保留 OCR 认出的文字</div>
                          </div>
                        }
                      />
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
                                      ? "border-2 border-brand-500 bg-brand-50"
                                      : "border-white/60 bg-white/70 hover:border-brand-300 hover:bg-white/90"
                                  )}
                                >
                                  <div className="flex items-center justify-between">
                                    <span
                                      className={cn(
                                        "text-sm font-medium",
                                        selected ? "text-brand-800" : "text-slate-700"
                                      )}
                                    >
                                      {opt.label}
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-brand-600" />}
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
                        使用「媒体处理」里配置的多模态厂商，与视频画面理解共用一套配置。
                      </p>
                    )}
                  </div>
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          )}

          {/* OCR：图中文字提取，恒开，不需要配置 */}
          {show("ocr") && (
            <motion.div key="ocr" {...panelFade}>
              <AccordionItem value="ocr" className="glass-panel px-5">
                <AccordionTrigger className="text-base font-semibold text-slate-700 hover:no-underline">
                  <span className="flex items-center gap-2">
                    <ScanLine className="h-4 w-4 text-brand-600" />
                    OCR
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-3 pb-3">
                  <div className="glass-inset flex items-start gap-2 p-3">
                    <ScanLine className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <p className="text-xs leading-relaxed text-slate-500">
                      图中文字，一览无余。系统自动识别文档配图及扫描件，全文内容无缝覆盖。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                      <Check className="h-3 w-3" />
                      默认开启，无需配置
                    </span>
                    <span className="text-[11px] text-slate-400">
                      本地识别，不产生额外调用
                    </span>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          )}

          {/* 媒体处理 */}
          {show("media") && (
            <motion.div key="media" {...panelFade}>
              <AccordionItem value="media" className="glass-panel px-5">
                <AccordionTrigger className="text-base font-semibold text-slate-700 hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Film className="h-4 w-4 text-brand-600" />
                    媒体处理
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-4 pb-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="glass-inset flex items-center justify-between p-3">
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
                        <SelectTrigger className="h-8 w-28 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="standard">标准</SelectItem>
                          <SelectItem value="advanced">高级</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="glass-inset flex items-center justify-between p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600">说话人识别</Label>
                        <TooltipInfo text="自动区分不同说话人，适合会议记录和访谈录音。" />
                      </div>
                      <Switch
                        checked={advanced.speakerId}
                        onCheckedChange={(v) => setValue("advanced.speakerId", v)}
                      />
                    </div>
                    <div className="glass-inset flex items-center justify-between p-3">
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
                        className="w-24 accent-[#c4674a]"
                      />
                    </div>
                    <div className="glass-inset flex items-center justify-between p-3">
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
                        <SelectTrigger className="h-8 w-32 text-sm">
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
                    <div className="flex items-center justify-between rounded-xl border border-brand-200/70 bg-brand-50/70 p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600">多模态厂商</Label>
                        <TooltipInfo text="画面理解调用哪家厂商的在线 API。需要在后端配置对应厂商的密钥与模型，没配则只抽帧不理解画面。" />
                      </div>
                      <Select
                        value={advanced.vlmVendor}
                        onValueChange={(v) => set("advanced.vlmVendor", v)}
                      >
                        <SelectTrigger className="h-8 w-44 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {vlmVendorOptions.map((v) => (
                            <SelectItem key={v.value} value={v.value}>
                              {v.label}
                            </SelectItem>
                          ))}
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
              <AccordionItem value="metadata" className="glass-panel px-5">
                <AccordionTrigger className="text-base font-semibold text-slate-700 hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Tags className="h-4 w-4 text-brand-600" />
                    智能标签与信息提取
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-3 pb-3">
                  <div className="glass-inset flex items-center justify-between p-4">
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
