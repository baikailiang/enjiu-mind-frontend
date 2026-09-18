"use client";

import { useFormState, useWatch, type UseFormSetValue } from "react-hook-form";
import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  Film,
  Eye,
  Info,
  Plus,
  ScanSearch,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getModelCatalog, listModels } from "@/lib/api";
import type { AiModel, ModelTypeCatalog, VendorOption } from "@/types/model";
import { ModelDialog } from "@/components/models/model-dialog";
import { Button } from "@/components/ui/button";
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
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { WizardFormData, WizardControl, ImageParseStrategy } from "./types";
import { STRATEGY_PRESETS, applyPreset } from "./utils";
import { isRenderable, mergeLimitation, useCapability } from "./capabilities";

interface StepIntentProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

/**
 * 开关打开时固定使用的两种理解方式。
 *
 * 这两件事现在不单独让用户勾了——开关本身就是「要不要深度理解」的选择，
 * 开了就把两种都做上：视觉语义描述让图片内容可检索、图表数据还原把图表变成
 * 可计算的数据。后端对非图表的图片会自行丢弃「非图表」的结果，不会产生噪音。
 */
const VISION_MODES: ImageParseStrategy[] = ["visual_semantic", "chart_data"];

const panelFade = {
  initial: { opacity: 0, height: 0, marginBottom: 0 },
  animate: { opacity: 1, height: "auto", marginBottom: 12 },
  exit: { opacity: 0, height: 0, marginBottom: 0 },
  transition: { duration: 0.25, ease: "easeInOut" as const },
};

/** 视频导入模式选项。取值与后端 video_processor.VIDEO_MODE_* 对应 */
const VIDEO_MODE_OPTIONS = [
  {
    value: "fast" as const,
    title: "极速模式（纯文案）",
    desc: "仅提取视频语音转文字",
    hint: "解析快、占用小，适合以口述讲解为主的录播课、访谈",
  },
  {
    value: "deep" as const,
    title: "深度模式（文案 + 画面）",
    desc: "语音转文字 + 多模态模型理解画面",
    hint: "画面描述与文案一起向量化，可定位到画面出现的时间点，适合板书、演示、图表多的视频",
  },
];

function TooltipInfo({
  text,
  contentClassName,
}: {
  text: React.ReactNode;
  /** 覆盖气泡自身的宽度 / 换行约束。默认 max-w-xs（320px）内自动换行 */
  contentClassName?: string;
}) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="ml-1 inline-flex text-slate-400 dark:text-stone-500 hover:text-brand-600 dark:hover:text-brand-300">
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          className={cn("max-w-xs px-3 py-2 text-sm leading-relaxed", contentClassName)}
        >
          {text}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * 「视觉模型」选择器：只列模型中心里已配置（且启用）的视觉模型，按厂商分组。
 *
 * 厂商不单独问——选中哪个模型，厂商就跟着定了（由调用方一起写回 vlmVendor），
 * 用户少做一次选择，也不会出现「选了 A 家厂商却在 B 家模型上打转」的错配。
 * 值用模型记录 id 而不是模型名：不同厂商可能有同名模型，id 是唯一的。
 */
function VisionModelSelect({
  models,
  value,
  vendorLabel,
  onChange,
  ariaLabel,
  disabled,
  placeholder = "请选择视觉模型",
}: {
  models: AiModel[];
  /** 当前选中的模型记录 id（字符串），空串表示还没选 */
  value: string;
  vendorLabel: (vendor: string) => string;
  onChange: (model: AiModel) => void;
  ariaLabel: string;
  /** 候选还在加载 / 一条都没有时禁用，避免用户点开一个空下拉 */
  disabled?: boolean;
  /** 触发器上的占位文字（加载中显示「正在加载…」，布局全程是同一个下拉框） */
  placeholder?: string;
}) {
  const selected = models.find((model) => String(model.id) === value) ?? null;
  /** 显示名与真正调用的模型名不一致时两个都给出来，只显示前者会让人对不上自己配的是哪个 */
  const itemLabel = (model: AiModel) =>
    model.name && model.name !== model.model_name
      ? `${model.name}（${model.model_name}）`
      : model.model_name;

  const groups = new Map<string, AiModel[]>();
  for (const model of models) {
    const list = groups.get(model.vendor) ?? [];
    list.push(model);
    groups.set(model.vendor, list);
  }

  return (
    <Select
      value={value || undefined}
      onValueChange={(next) => {
        const picked = models.find((model) => String(model.id) === next);
        if (picked) onChange(picked);
      }}
      disabled={disabled}
    >
      <SelectTrigger className="h-8 w-64 text-sm" aria-label={ariaLabel}>
        {/* 收起时只显示名称 + 厂商徽标：连模型名一起塞进去会把「（qwen3-vl-plus）」
            截成半截，反倒看不清选了什么；完整写法在展开的选项里 */}
        <SelectValue placeholder={placeholder}>
          {selected ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate">{selected.name || selected.model_name}</span>
              <span className="shrink-0 rounded bg-white/70 px-1 text-[11px] text-slate-500 dark:bg-white/10 dark:text-stone-400">
                {vendorLabel(selected.vendor)}
              </span>
            </span>
          ) : null}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-[min(20rem,var(--radix-select-content-available-height))]">
        {Array.from(groups.entries()).map(([vendor, items]) => (
          <SelectGroup key={vendor}>
            <SelectLabel className="text-[13px] font-semibold text-brand-700 dark:text-brand-300">
              {vendorLabel(vendor)}
            </SelectLabel>
            {items.map((model) => (
              <SelectItem key={model.id} value={String(model.id)}>
                <span className="flex items-center gap-2">
                  <span className="truncate">{itemLabel(model)}</span>
                  {model.is_default && (
                    <span className="shrink-0 rounded bg-brand-100 px-1 text-[11px] text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                      默认
                    </span>
                  )}
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

export function StepIntent({ control, setValue }: StepIntentProps) {
  const intent = useWatch({ control, name: "intent" });
  const advanced = useWatch({ control, name: "advanced" });
  const files = useWatch({ control, name: "files" });

  const set = (field: string, value: unknown) =>
    setValue(field as Parameters<UseFormSetValue<WizardFormData>>[0], value as never);

  /** 开关开着却没选视觉模型时的字段错误（规则在 schema.ts 的 superRefine 里） */
  const { errors } = useFormState({ control });
  const modelError = errors.advanced?.vlmModel?.message;

  useEffect(() => {
    applyPreset(intent, setValue);
  }, [intent, setValue]);

  /**
   * 视觉模型的候选全部来自模型中心，前端不维护名单。
   *
   * 目录那一份用来拿厂商显示名与新增弹窗的候选；listModels 那一份是真正给用户
   * 挑的东西本身——一个厂商可以登记多个，用户在模型中心配了什么这里就能选到什么。
   * 只有开关打开或走了视频深度模式才去拉；拉到一次就不再重复请求。
   */
  const [vlmVendors, setVlmVendors] = useState<VendorOption[]>([]);
  const [vlmTypeCatalog, setVlmTypeCatalog] = useState<ModelTypeCatalog | null>(null);
  const [vlmModels, setVlmModels] = useState<AiModel[]>([]);
  /** 模型列表拉完没有。没拉完之前不做「一条都没有」的判断，免得刚开开关就弹新增弹窗 */
  const [vlmModelsLoaded, setVlmModelsLoaded] = useState(false);
  /** 「新增视觉模型」弹窗（就是模型中心里那个，直接嵌在这里用） */
  const [newModelOpen, setNewModelOpen] = useState(false);
  const needsImageVlm = advanced.imageParse.length > 0;
  const needsVideoVlm =
    files.some((file) => file.type === "video") && advanced.videoMode === "deep";
  const needVlmOptions = needsImageVlm || needsVideoVlm;

  useEffect(() => {
    if (!needVlmOptions || vlmVendors.length > 0) return;
    let alive = true;
    getModelCatalog()
      .then((catalog) => {
        if (!alive) return;
        const vlmType = catalog.model_types.find((t) => t.value === "vlm") ?? null;
        setVlmVendors(vlmType?.vendors ?? []);
        setVlmTypeCatalog(vlmType);
      })
      // 拉不到就退回只显示当前选中的那一项，不连累向导其它步骤
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [needVlmOptions, vlmVendors.length]);

  useEffect(() => {
    if (!needVlmOptions || vlmModels.length > 0) return;
    let alive = true;
    listModels("vlm")
      .then((res) => {
        if (!alive) return;
        setVlmModels(res.items);
        setVlmModelsLoaded(true);
      })
      // 拉不到也得把 loaded 置真：否则「正在加载」会永远挂着，
      // 「还没有视觉模型」的空态与「新增」入口也永远出不来
      .catch(() => {
        if (alive) setVlmModelsLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [needVlmOptions, vlmModels.length]);

  /** 厂商标识 → 显示名（目录里那份口径，和模型中心的页签一致） */
  const vendorLabel = (vendor: string) =>
    vlmVendors.find((v) => v.value === vendor)?.label || vendor;

  /** 视觉面板给用户挑的全部候选：模型中心里启用中的视觉模型，不分厂商 */
  const visionModelChoices = vlmModels.filter(
    (item) => item.enabled && item.model_name.trim().length > 0,
  );

  /** 当前选中的那条记录：下拉回显与「是否已选」的判断都看它 */
  const selectedVisionModel =
    visionModelChoices.find(
      (item) =>
        item.model_name === advanced.vlmModel && item.vendor === advanced.vlmVendor,
    ) ?? null;

  /**
   * 开关打开 / 视频切到深度模式后只差一件事：选个模型。所以一条都没选时替用户
   * 选上——优先模型中心里标了默认的那条，省掉一次点击；一条可选的都没有才把
   * 「新增视觉模型」弹出来，不让用户卡在「开了却选不了」。
   */
  const autoPromptedRef = useRef(false);
  useEffect(() => {
    if (!needVlmOptions || !vlmModelsLoaded || advanced.vlmModel) return;
    const preferred =
      visionModelChoices.find((item) => item.is_default) ?? visionModelChoices[0];
    if (preferred) {
      set("advanced.vlmVendor", preferred.vendor);
      set("advanced.vlmModel", preferred.model_name);
      return;
    }
    if (!autoPromptedRef.current && vlmTypeCatalog) {
      autoPromptedRef.current = true;
      setNewModelOpen(true);
    }
  }, [
    needVlmOptions,
    vlmModelsLoaded,
    advanced.vlmModel,
    visionModelChoices.length,
    vlmTypeCatalog,
    set,
  ]);

  /**
   * 在「新增视觉模型」里保存回来后，重新拉一遍列表并把刚加的那条直接选上，
   * 用户不用再回下拉里找一遍。
   *
   * 刚加的那条按 id 最大来认：原本一条都没有时，「新出现的记录」是整份列表，
   * 只按「不在旧列表里」挑会挑中列表里的第一条（可能是别人的模型）。id 自增，
   * 后加的一定最大。
   */
  async function handleVisionModelSaved() {
    try {
      const res = await listModels("vlm");
      setVlmModels(res.items);
      setVlmModelsLoaded(true);
      const knownIds = new Set(vlmModels.map((item) => item.id));
      const added = res.items
        .filter((item) => item.enabled && !knownIds.has(item.id))
        .sort((a, b) => b.id - a.id)[0];
      const pick =
        added ??
        res.items.find((item) => item.enabled && item.is_default) ??
        res.items.find((item) => item.enabled);
      if (pick) {
        set("advanced.vlmVendor", pick.vendor);
        set("advanced.vlmModel", pick.model_name);
      }
    } catch {
      // 拉不到就维持现状：用户还能自己再点一次「新增」
    }
  }

  const hasImage = files.some((file) => file.type === "image");
  const hasTextContent = files.some((file) =>
    ["pdf", "word", "ppt", "sheet", "text"].includes(file.type),
  );
  const hasAudio = files.some((file) => file.type === "audio");
  const hasVideo = files.some((file) => file.type === "video");

  /**
   * 画面理解的总开关，直接绑在 imageParse 数组的有无上，不另立一个字段：
   * 一个状态一个来源，预设、提交 payload 与后端消费的都是它，不会出现
   * 「开关开着却一个方式都没选」这种自相矛盾的中间态。
   * 打开就把两种方式都做上（见 VISION_MODES），用户接下来只需要选一个模型。
   */
  const visionEnabled = (advanced.imageParse ?? []).length > 0;
  const toggleVision = (enabled: boolean) => {
    set("advanced.imageParse", enabled ? VISION_MODES : []);
  };

  const show = (panel: "vision" | "media") => {
    if (panel === "vision") return hasImage || hasTextContent;
    return hasAudio || hasVideo;
  };

  // 控件先过后端能力清单：不在清单 / 不适用当前模态的不渲染，partial 带出后端限制说明。
  // 后端增删或降级配置项时界面自动跟随。
  const capVlmModelImage = useCapability("advanced.vlmModel", ["document", "image"]);
  const capAsrModel = useCapability("advanced.asrModel", ["audio", "video"]);
  const capSpeakerId = useCapability("advanced.speakerId", ["audio", "video"]);
  const capVideoSampleRate = useCapability("advanced.videoSampleRate", ["video"]);
  const capVideoMode = useCapability("advanced.videoMode", ["video"]);
  const capVlmModelVideo = useCapability("advanced.vlmModel", ["video"]);
  const mediaPanelVisible =
    isRenderable(capAsrModel) ||
    isRenderable(capSpeakerId) ||
    isRenderable(capVideoSampleRate) ||
    isRenderable(capVideoMode);

  return (
    <div className="space-y-6">
      {/* 高级配置 */}
      <Accordion type="multiple" defaultValue={["vision", "media"]} className="space-y-3">
        <AnimatePresence initial={false}>
          {/* 视觉：让模型「看懂」配图，不只是把字抠出来 */}
          {show("vision") && (
            <motion.div key="vision" {...panelFade}>
              <AccordionItem value="vision" className="glass-panel px-5">
                <AccordionTrigger className="text-base font-semibold text-slate-700 dark:text-stone-200 hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-brand-600 dark:text-brand-300" />
                    视觉
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-4 pb-3">
                  {/* 开关就是「视觉」的入口：开了能得到什么，直接讲在开关下面，
                      两行各对应下面一个可选方式，不再另立一块说明。
                      开关状态就是 imageParse 有没有值，不另立一个字段 */}
                  <div className="rounded-xl border border-brand-200/70 dark:border-brand-500/30 bg-brand-50/70 dark:bg-brand-500/15 p-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center">
                        <Label
                          htmlFor="vision-enabled"
                          className="text-sm font-medium text-slate-700 dark:text-stone-200"
                        >
                          启用深度识图
                        </Label>
                        <TooltipInfo
                          /* 一行说明，压到 320px 里会折行；放开宽度并禁止换行 */
                          contentClassName="max-w-none whitespace-nowrap"
                          text="开启后按量计费：每张配图都会按勾选的方式调一次多模态接口"
                        />
                      </div>
                      <Switch
                        id="vision-enabled"
                        checked={visionEnabled}
                        onCheckedChange={toggleVision}
                      />
                    </div>

                    {/* 能力说明：两行与下面的两个可选方式一一对应，
                        前半句（能力名）加粗、后半句（收益）留灰，扫一眼就知道开关管什么 */}
                    <div className="mt-2.5 space-y-1.5">
                      <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-500 dark:text-stone-400">
                        <ScanSearch className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-300" />
                        <span>
                          <span className="font-medium text-slate-600 dark:text-stone-300">深度识图</span>
                          ：让图片内容也可检索，实现图文同搜
                        </span>
                      </p>
                      <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-500 dark:text-stone-400">
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-300" />
                        <span>
                          <span className="font-medium text-slate-600 dark:text-stone-300">图表数据还原</span>
                          ：把趋势图、柱状图还原成表格数据
                        </span>
                      </p>
                    </div>
                  </div>

                  {visionEnabled && isRenderable(capVlmModelImage) && (
                    <div className="space-y-2 rounded-xl border border-brand-200/70 dark:border-brand-500/30 bg-brand-50/70 dark:bg-brand-500/15 p-3">
                      {/* 开完开关只剩一件事：挑一个模型。厂商不再单独问——选中哪个
                          模型，厂商就跟着定了（两个字段一起写回） */}
                      <div className="flex items-center justify-between gap-3">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">视觉模型</Label>
                        <div className="flex items-center gap-2">
                          {/* 下拉框从头到尾都在：候选没拉完只是禁用 + 换占位文字，
                              不做文字换文字——否则加载完成的一瞬会闪一下再消失 */}
                          <VisionModelSelect
                            models={visionModelChoices}
                            value={selectedVisionModel ? String(selectedVisionModel.id) : ""}
                            vendorLabel={vendorLabel}
                            onChange={(model) => {
                              // 模型和厂商一起写：厂商由模型带出来，界面上不再单独出现
                              set("advanced.vlmVendor", model.vendor);
                              set("advanced.vlmModel", model.model_name);
                            }}
                            ariaLabel="视觉模型"
                            disabled={!vlmModelsLoaded || visionModelChoices.length === 0}
                            placeholder={vlmModelsLoaded ? undefined : "正在加载视觉模型…"}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                            onClick={() => setNewModelOpen(true)}
                            disabled={!vlmTypeCatalog}
                            title={vlmTypeCatalog ? "在模型中心新增一个视觉模型" : "厂商目录还没加载好"}
                          >
                            <Plus className="mr-1 h-3.5 w-3.5" />
                            新增
                          </Button>
                        </div>
                      </div>

                      {/* 校验提示与空态说明都挂在这一行下面，出错时用户不用往上找 */}
                      {modelError ? (
                        <p className="text-xs text-red-500 dark:text-red-400">{modelError}</p>
                      ) : vlmModelsLoaded && visionModelChoices.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-stone-400">
                          模型中心里还没有视觉模型。点「新增」填一家厂商与密钥，存好回到这里就能选。
                        </p>
                      ) : null}
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          )}

          {/* 不再有 OCR 这一项：图片文字提取在后端恒开、本地跑、不产生调用，
              没有可配的东西，摆一个只能点开的说明反而让人以为要选择 */}

          {/* 视频导入模式：从「数据录入」挪到这儿——它是「怎么解析」的选择，
              不是录入的一部分。抽帧间隔（采样率）在下面的媒体处理里，选了深度才出现 */}
          {hasVideo && isRenderable(capVideoMode) && (
            <motion.div key="video-mode" {...panelFade}>
              <div className="space-y-4 rounded-xl border border-violet-200/60 dark:border-violet-500/30 bg-violet-50/40 dark:bg-violet-500/15 p-4 backdrop-blur-sm">
                <div className="flex items-center gap-2">
                  <Film className="h-4 w-4 text-violet-500 dark:text-violet-400" />
                  <p className="text-sm font-medium text-slate-700 dark:text-stone-200">视频导入模式</p>
                </div>

                <div role="radiogroup" aria-label="视频导入模式" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {VIDEO_MODE_OPTIONS.map((opt) => {
                    const active = advanced.videoMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => set("advanced.videoMode", opt.value)}
                        className={cn(
                          "flex flex-col rounded-xl border p-4 text-left transition-colors",
                          active
                            ? "border-violet-400 bg-white ring-1 ring-violet-400 dark:bg-violet-500/15"
                            : "border-white/70 dark:border-white/10 bg-white/70 dark:bg-white/10 hover:border-violet-300 dark:hover:border-violet-500/30 hover:bg-white dark:hover:bg-white/15"
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className={cn("text-sm font-medium", active ? "text-violet-700 dark:text-violet-400" : "text-slate-700 dark:text-stone-200")}>
                            {opt.title}
                          </p>
                          {/* 选中标记：两张卡并排时只靠边框颜色不够醒目 */}
                          <span
                            className={cn(
                              "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                              active ? "border-violet-500 bg-violet-500 text-white" : "border-slate-300 dark:border-white/20"
                            )}
                          >
                            {active && <Check className="h-3 w-3" />}
                          </span>
                        </div>
                        {/* 做什么（说明）/ 适合谁（适用场景）分两层：前者直接跟标题，
                            后者放进浅底块，和上面拉开距离，不再三行挤在一起 */}
                        <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-stone-400">{opt.desc}</p>
                        <p className="mt-3 rounded-lg bg-slate-50/80 px-3 py-2 text-[11px] leading-relaxed text-slate-500 dark:bg-white/5 dark:text-stone-400">
                          {opt.hint}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}

          {/* 媒体处理 */}
          {show("media") && mediaPanelVisible && (
            <motion.div key="media" {...panelFade}>
              <AccordionItem value="media" className="glass-panel px-5">
                <AccordionTrigger className="text-base font-semibold text-slate-700 dark:text-stone-200 hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Film className="h-4 w-4 text-brand-600 dark:text-brand-300" />
                    媒体处理
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-4 pb-3">
                  <div className={cn("grid grid-cols-1 gap-3", hasVideo ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2")}>
                    {isRenderable(capAsrModel) && (
                    <div className="glass-inset flex items-center justify-between p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">ASR 精度</Label>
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
                    )}
                    {isRenderable(capSpeakerId) && (
                    <div className="glass-inset flex items-center justify-between p-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">说话人识别</Label>
                        <TooltipInfo text={mergeLimitation(
                          "自动区分不同说话人，适合会议记录和访谈录音。",
                          capSpeakerId
                        )} />
                      </div>
                      <Switch
                        checked={advanced.speakerId}
                        onCheckedChange={(v) => setValue("advanced.speakerId", v)}
                      />
                    </div>
                    )}
                    {/* 抽帧采样只对深度模式有意义：极速模式不抽帧，摆出来会让人
                        以为极速也在调画面理解。极速模式压根不会用到这个值 */}
                    {hasVideo && advanced.videoMode === "deep" && isRenderable(capVideoSampleRate) && (
                      <div className="glass-inset flex items-center justify-between p-3">
                        <div className="flex items-center">
                          <Label className="text-sm text-slate-600 dark:text-stone-300">采样率 {advanced.videoSampleRate}s</Label>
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
                    )}
                  </div>
                  {hasVideo && advanced.videoMode === "deep" && isRenderable(capVlmModelVideo) && (
                    <div className="space-y-2 rounded-xl border border-brand-200/70 dark:border-brand-500/30 bg-brand-50/70 dark:bg-brand-500/15 p-3">
                      {/* 与视觉面板同一个选择器：候选按厂商分组，选哪条就用哪家厂商。
                          厂商不再单独问，也就不会有「选了 A 家厂商却在 B 家模型上打转」的错配 */}
                      <div className="flex items-center justify-between gap-3">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">视觉模型</Label>
                        <div className="flex items-center gap-2">
                          {/* 同视觉面板：下拉框全程都在，加载中只是禁用 + 换占位文字 */}
                          <VisionModelSelect
                            models={visionModelChoices}
                            value={selectedVisionModel ? String(selectedVisionModel.id) : ""}
                            vendorLabel={vendorLabel}
                            onChange={(model) => {
                              // 模型和厂商一起写：厂商由模型带出来
                              set("advanced.vlmVendor", model.vendor);
                              set("advanced.vlmModel", model.model_name);
                            }}
                            ariaLabel="视觉模型"
                            disabled={!vlmModelsLoaded || visionModelChoices.length === 0}
                            placeholder={vlmModelsLoaded ? undefined : "正在加载视觉模型…"}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                            onClick={() => setNewModelOpen(true)}
                            disabled={!vlmTypeCatalog}
                            title={vlmTypeCatalog ? "在模型中心新增一个视觉模型" : "厂商目录还没加载好"}
                          >
                            <Plus className="mr-1 h-3.5 w-3.5" />
                            新增
                          </Button>
                        </div>
                      </div>
                      {modelError ? (
                        <p className="text-xs text-red-500 dark:text-red-400">{modelError}</p>
                      ) : vlmModelsLoaded && visionModelChoices.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-stone-400">
                          模型中心里还没有视觉模型。点「新增」填一家厂商与密钥，存好回到这里就能选。
                        </p>
                      ) : null}
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            </motion.div>
          )}
        </AnimatePresence>
      </Accordion>

      {/* 模型中心里那个新增弹窗，直接嵌在这里用：一条视觉模型都没有时不用让用户
          跳出去再回来。它是自己的 Dialog，叠在向导之上，保存完由 onSaved 回调回来 */}
      {vlmTypeCatalog && (
        <ModelDialog
          open={newModelOpen}
          onOpenChange={setNewModelOpen}
          catalog={vlmTypeCatalog}
          editing={null}
          isFirstOfType={vlmModels.length === 0}
          existing={vlmModels}
          onSaved={() => void handleVisionModelSaved()}
        />
      )}
    </div>
  );
}
