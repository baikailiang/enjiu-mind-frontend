"use client";

import { useFormState, useWatch, type UseFormSetValue } from "react-hook-form";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AudioLines,
  Brain,
  Check,
  Eye,
  FileAudio,
  FileImage,
  FileSearch,
  FileText,
  Film,
  Info,
  Network,
  Plus,
  ScanSearch,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getModelCatalog, listModels } from "@/lib/api";
import { cachedOrgContext, loadOrgContext } from "@/lib/org-context";
import type { AiModel, ModelTypeCatalog, VendorOption } from "@/types/model";
import { ModelDialog } from "@/components/models/model-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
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
import { applyPreset } from "./utils";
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

/** 开关打开后会做的两件事，卡片里以「功能磁贴」常驻展示（关闭时压暗） */
const VISION_FEATURES = [
  {
    icon: ScanSearch,
    name: "深度识图",
    benefit: "让图片内容也可检索，实现图文同搜",
  },
  {
    icon: Sparkles,
    name: "图表数据还原",
    benefit: "把趋势图、柱状图还原成表格数据",
  },
];

/** 整张能力卡的进出场：随上传内容的模态变化出现 / 消失 */
const panelFade = {
  initial: { opacity: 0, height: 0, marginBottom: 0 },
  animate: { opacity: 1, height: "auto", marginBottom: 16 },
  exit: { opacity: 0, height: 0, marginBottom: 0 },
  transition: { duration: 0.25, ease: "easeInOut" as const },
};

/** 卡片内部子区块（模型选择行这类）随开关展开 / 收起 */
const rowFade = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: "auto" },
  exit: { opacity: 0, height: 0 },
  transition: { duration: 0.22, ease: "easeInOut" as const },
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

/**
 * 「深度思考模型」选择器。
 *
 * 和「视觉模型」那个选择器同一套外观（同样的 Select + 宽度），只是候选换成
 * 模型中心里启用中的 **llm** 模型 —— 知识图谱抽取和知识概览生成都用它。
 * 留空（选「服务端默认模型」）表示交给后端的默认记录，不传 overview_model_id /
 * kg_model_id，行为和加这个选择器之前一致。
 */
function ThinkingModelSelect({
  models,
  value,
  onChange,
  selectId,
}: {
  models: AiModel[];
  value: number | null;
  onChange: (id: number) => void;
  selectId: string;
}) {
  // 不提供「服务端默认模型」这一项：候选就是模型中心里启用的深度思考模型，
  // 选中哪个就是哪个。默认值由调用方在模型列表拉回来后补上（见下面的 effect），
  // 所以正常情况下这里不会停在占位文案上
  return (
    <Select
      value={value == null ? undefined : String(value)}
      onValueChange={(v) => onChange(Number(v))}
    >
      {/* min-w-0：这两处选择器待在双列卡片里，行宽不够时允许收缩（文字会按
          line-clamp-1 截断），别把旁边的「新增」按钮挤出圆角框 */}
      <SelectTrigger id={selectId} className="w-full min-w-0 sm:w-[240px]">
        <SelectValue placeholder="请选择深度思考模型" />
      </SelectTrigger>
      <SelectContent>
        {models.map((m) => (
          <SelectItem key={m.id} value={String(m.id)}>
            <span className="flex items-center gap-2">
              <span className="truncate">{m.name}</span>
              {/* 平台级模型不是本组织配的：标出来用户才知道密钥归平台管 */}
              {m.scope === "platform" && (
                <span
                  title="平台级：全平台所有组织共用，只有平台超级管理员能修改"
                  className="shrink-0 rounded bg-amber-50 px-1 text-[11px] text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                >
                  平台共享
                </span>
              )}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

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
                  {model.scope === "platform" && (
                    <span
                      title="平台级：全平台所有组织共用，只有平台超级管理员能修改"
                      className="shrink-0 rounded bg-amber-50 px-1 text-[11px] text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    >
                      平台共享
                    </span>
                  )}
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
  const enableKg = useWatch({ control, name: "enableKg" });
  const enableOverview = useWatch({ control, name: "enableOverview" });
  const overviewModelId = useWatch({ control, name: "overviewModelId" });
  const kgModelId = useWatch({ control, name: "kgModelId" });

  /**
   * 当前登录者是不是平台超管。只为一件事：模型弹窗里「共享给全平台」那个开关
   * 只对超管渲染（后端也会拒，不给入口是为了让用户不必先点一次再看「你没权限」）。
   *
   * 走 org-context 的缓存：钥匙包在进入控制台时已经拉过一次，这里通常只是读
   * 内存/本地缓存；缓存缺失时会补一次请求（`loadOrgContext` 自带 in-flight 去重）。
   * 拿不到就按「不是超管」处理 —— 少渲染一个开关，比多渲染一个点不动/会被 403 的
   * 开关安全。
   */
  const [isSuperuser, setIsSuperuser] = useState(() =>
    Boolean(cachedOrgContext()?.is_superuser),
  );
  useEffect(() => {
    let alive = true;
    void loadOrgContext().then((ctx) => {
      if (alive) setIsSuperuser(Boolean(ctx?.is_superuser));
    });
    return () => {
      alive = false;
    };
  }, []);

  /** 深度思考模型的候选（模型中心 llm 类型）。raw 是整份列表——「新增」弹窗拿它
      挡重复登记；选择器用的是其中启用的部分（overviewModels）。
      拉不到不影响主流程：不选就是用服务端默认记录 */
  const [llmModelsRaw, setLlmModelsRaw] = useState<AiModel[]>([]);
  /** 列表拉完没有。没拉完之前不显示「还没有深度思考模型」的空态，免得刚进来
      就闪一条误导提示（与视觉模型同一套约定） */
  const [llmModelsLoaded, setLlmModelsLoaded] = useState(false);
  const overviewModels = useMemo(
    () => llmModelsRaw.filter((m) => m.enabled),
    [llmModelsRaw]
  );
  useEffect(() => {
    listModels("llm")
      .then((res) => {
        setLlmModelsRaw(res.items);
        setLlmModelsLoaded(true);
      })
      // 拉不到也得把 loaded 置真：否则「还没有模型」的空态提示永远等不来
      .catch(() => setLlmModelsLoaded(true));
  }, []);

  /** 「新增深度思考模型」弹窗（模型中心里那个，直接嵌在这里用）与它配套的
      厂商目录。目录只在图谱 / 概览开着时才拉：新增按钮只出现在这两个
      选择器旁边，两个都没开就用不到 */
  const [llmTypeCatalog, setLlmTypeCatalog] = useState<ModelTypeCatalog | null>(null);
  const [newLlmModelOpen, setNewLlmModelOpen] = useState(false);
  /** 这次「新增」是给哪个选择器点的：保存成功后把新模型填回那个字段。
      另一个选择器还空着时由上面默认值的 effect 自动补，不用记它 */
  const [newLlmModelTarget, setNewLlmModelTarget] = useState<"kg" | "overview" | null>(null);
  const needLlmOptions = enableKg || enableOverview;

  useEffect(() => {
    if (!needLlmOptions || llmTypeCatalog) return;
    let alive = true;
    getModelCatalog()
      .then((catalog) => {
        if (!alive) return;
        setLlmTypeCatalog(catalog.model_types.find((t) => t.value === "llm") ?? null);
      })
      // 拉不到就维持 null：「新增」按钮保持禁用，不影响其它配置
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [needLlmOptions, llmTypeCatalog]);

  // 模型列表回来后，把两个选择器的默认值补上（优先模型中心里标了默认的那条）。
  // 不补的话下拉会停在占位文案上，而用户看到的应该是「一个具体的模型」
  useEffect(() => {
    if (overviewModels.length === 0) return;
    const fallback = overviewModels.find((m) => m.is_default) ?? overviewModels[0];
    if (overviewModelId == null) setValue("overviewModelId", fallback.id);
    if (kgModelId == null) setValue("kgModelId", fallback.id);
  }, [overviewModels, overviewModelId, kgModelId, setValue]);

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

  /**
   * 在「新增深度思考模型」里保存回来后，重新拉一遍列表并把刚加的那条直接填回
   * 发起新增的那个选择器（与视觉模型的 handleVisionModelSaved 同一套约定：
   * 刚加的记录按 id 最大认——原本一条都没有时，「新出现的记录」是整份列表，
   * 只按「不在旧列表里」挑会挑中别人的模型，id 自增、后加的一定最大）。
   *
   * 另一个选择器还空着时不用管：默认值那个 effect 会在列表刷新后自动补上。
   */
  async function handleThinkingModelSaved() {
    try {
      const res = await listModels("llm");
      setLlmModelsRaw(res.items);
      setLlmModelsLoaded(true);
      const knownIds = new Set(llmModelsRaw.map((item) => item.id));
      const added = res.items
        .filter((item) => item.enabled && !knownIds.has(item.id))
        .sort((a, b) => b.id - a.id)[0];
      const pick =
        added ??
        res.items.find((item) => item.enabled && item.is_default) ??
        res.items.find((item) => item.enabled);
      if (pick && newLlmModelTarget) {
        setValue(
          newLlmModelTarget === "kg" ? "kgModelId" : "overviewModelId",
          pick.id
        );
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
   * 本批有没有文件。知识图谱 / 知识概览只对「有文件」的批次出现 ——
   * 纯链接导入走的是 URL 配置链路，后端不认那两个键（见下方区块的说明）。
   * 判定口径必须与提交侧 `buildImportConfig` 的 hasFiles 一致。
   */
  const hasFiles = files.length > 0;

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

  /**
   * 顶栏「本批内容」徽标：把这一步的配置项为什么长这样（跟着上传内容的模态走）
   * 变成一眼可读的信息。纯展示，类型与数量都来自已上传的 files，
   * 配色与「数据录入」一步的模态介绍保持同一套口径。
   */
  const batchChips = [
    hasTextContent
      ? {
          key: "doc",
          label: "文档",
          count: files.filter((f) =>
            ["pdf", "word", "ppt", "sheet", "text"].includes(f.type),
          ).length,
          icon: FileText,
          chip: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
        }
      : null,
    hasImage
      ? {
          key: "image",
          label: "图片",
          count: files.filter((f) => f.type === "image").length,
          icon: FileImage,
          chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400",
        }
      : null,
    hasAudio
      ? {
          key: "audio",
          label: "音频",
          count: files.filter((f) => f.type === "audio").length,
          icon: FileAudio,
          chip: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
        }
      : null,
    hasVideo
      ? {
          key: "video",
          label: "视频",
          count: files.filter((f) => f.type === "video").length,
          icon: Film,
          chip: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
        }
      : null,
  ].filter((chip) => chip !== null);

  return (
    <div className="space-y-4">
      {/* 顶栏：本批内容的模态一览。这一步的配置项是按上传内容动态出现的，
          先把「这批有什么」说清楚，下面的卡片才不会显得忽多忽少 */}
      <div className="glass-inset flex flex-wrap items-center gap-x-2.5 gap-y-2 px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700 dark:text-stone-200">
          <SlidersHorizontal className="h-4 w-4 text-brand-600 dark:text-brand-300" />
          本批内容
        </span>
        {batchChips.map((chip) => (
          <span
            key={chip.key}
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
              chip.chip,
            )}
          >
            <chip.icon className="h-3.5 w-3.5" />
            {chip.label}
            {chip.count > 1 ? ` × ${chip.count}` : ""}
          </span>
        ))}
      </div>

      <AnimatePresence initial={false}>
        {/* 视觉：让模型「看懂」配图，不只是把字抠出来。
            原来的折叠面板默认全开，点击展开只是多余的一层交互——
            改成常驻的能力卡，开关就在卡片头上，状态一眼可见 */}
        {show("vision") && (
          <motion.div key="vision" {...panelFade} className="overflow-hidden">
            <section className="glass-panel relative">
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-1 rounded-l-2xl bg-brand-500/70 dark:bg-brand-400/40"
              />
              <header className="flex items-center gap-3 px-5 py-4">
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-200",
                    visionEnabled
                      ? "bg-brand-600 text-white shadow-sm dark:bg-brand-500"
                      : "bg-brand-100 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300",
                  )}
                >
                  <Eye className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                      视觉理解
                    </h3>
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                      图片
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-stone-400">
                    让模型看懂配图，而不只是把图上的字抠出来
                  </p>
                </div>
                {/* 开关就是「视觉」的入口，放在卡片头上：整张卡的状态一眼可见。
                    开关状态就是 imageParse 有没有值，不另立一个字段 */}
                <div className="flex shrink-0 items-center gap-2">
                  <Label
                    htmlFor="vision-enabled"
                    className="cursor-pointer text-sm font-medium text-slate-700 dark:text-stone-200"
                  >
                    启用深度识图
                  </Label>
                  <TooltipInfo
                    text="开启后按量计费：上传内容中有图片时，每张图片都会按勾选的方式调用一次多模态模型；没有图片则不会调用。"
                  />
                  <Switch
                    id="vision-enabled"
                    checked={visionEnabled}
                    onCheckedChange={toggleVision}
                  />
                </div>
              </header>

              <div className="px-5 pb-4">
                {/* 开关能得到什么：两块功能磁贴与开着的两种方式一一对应，
                    常驻展示（关掉时压暗），不再另立一块说明文字 */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {VISION_FEATURES.map((feature) => (
                    <div
                      key={feature.name}
                      className={cn(
                        "glass-inset flex items-start gap-3 p-3.5 transition-all duration-200",
                        visionEnabled
                          ? "border-brand-200/80 bg-brand-50/50 dark:border-brand-500/25 dark:bg-brand-500/10"
                          : "opacity-55 dark:opacity-45",
                      )}
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/80 text-brand-600 shadow-sm dark:bg-white/10 dark:text-brand-300">
                        <feature.icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-slate-700 dark:text-stone-200">
                          {feature.name}
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-stone-400">
                          {feature.benefit}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 开完开关只剩一件事：挑一个模型。厂商不再单独问——选中哪个
                    模型，厂商就跟着定了（两个字段一起写回） */}
                <AnimatePresence initial={false}>
                  {visionEnabled && isRenderable(capVlmModelImage) && (
                    <motion.div key="vision-model" {...rowFade} className="overflow-hidden">
                      <div className="mt-3 space-y-2 rounded-xl border border-brand-200/70 bg-brand-50/60 px-3.5 py-3 dark:border-brand-500/30 dark:bg-brand-500/12">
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

                        {/* 校验提示与空态说明都挂在这一行下面，出错时用户不用往上找。
                            两条不互斥：报错时如果连一条可选的视觉模型都没有，把「怎么补」
                            的说明也一起给出来，别只留一句红字让用户自己猜 */}
                        {modelError && (
                          <p className="text-xs text-red-500 dark:text-red-400">{modelError}</p>
                        )}
                        {vlmModelsLoaded && visionModelChoices.length === 0 && (
                          <p className="text-xs text-slate-500 dark:text-stone-400">
                            模型中心里还没有视觉模型。点「新增」填一家厂商与密钥，存好回到这里就能选。
                          </p>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </section>
          </motion.div>
        )}

        {/* 不再有 OCR 这一项：图片文字提取在后端恒开、本地跑、不产生调用，
            没有可配的东西，摆一个只能点开的说明反而让人以为要选择 */}

        {/* 视频导入模式：从「数据录入」挪到这儿——它是「怎么解析」的选择，
            不是录入的一部分。抽帧间隔（采样率）在下面的媒体处理里，选了深度才出现 */}
        {hasVideo && isRenderable(capVideoMode) && (
          <motion.div key="video-mode" {...panelFade} className="overflow-hidden">
            <section className="glass-panel relative">
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-1 rounded-l-2xl bg-violet-500/70 dark:bg-violet-400/40"
              />
              <header className="flex items-center gap-3 px-5 py-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
                  <Film className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                      视频导入模式
                    </h3>
                    <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                      视频
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-stone-400">
                    决定语音识别之外，是否解析画面内容
                  </p>
                </div>
              </header>

              <div className="px-5 pb-4">
                <div role="radiogroup" aria-label="视频导入模式" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                          "flex flex-col rounded-xl border p-4 text-left transition-all duration-200",
                          active
                            ? "border-violet-400 bg-violet-50/60 shadow-sm ring-1 ring-violet-400 dark:border-violet-500/50 dark:bg-violet-500/15 dark:ring-violet-500/50"
                            : "border-white/70 bg-white/60 hover:border-violet-300 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:hover:border-violet-500/30 dark:hover:bg-white/10",
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          {/* 模式图标：极速=闪电、深度=脑。选中时实底反白，
                              和右上的选中标记一起把「选了哪张」钉死 */}
                          <span
                            className={cn(
                              "flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-200",
                              active
                                ? "bg-violet-500 text-white shadow-sm"
                                : "bg-violet-100 text-violet-500 dark:bg-violet-500/15 dark:text-violet-300",
                            )}
                          >
                            {opt.value === "fast" ? (
                              <Zap className="h-4 w-4" />
                            ) : (
                              <Brain className="h-4 w-4" />
                            )}
                          </span>
                          {/* 选中标记：两张卡并排时只靠边框颜色不够醒目 */}
                          <span
                            className={cn(
                              "mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-colors duration-200",
                              active
                                ? "border-violet-500 bg-violet-500 text-white"
                                : "border-slate-300 dark:border-white/20",
                            )}
                          >
                            {active && <Check className="h-3 w-3" />}
                          </span>
                        </div>
                        <p
                          className={cn(
                            "mt-3 text-sm font-semibold",
                            active
                              ? "text-violet-800 dark:text-violet-300"
                              : "text-slate-700 dark:text-stone-200",
                          )}
                        >
                          {opt.title}
                        </p>
                        {/* 做什么（说明）/ 适合谁（适用场景）分两层：前者直接跟标题，
                            后者放进浅底块，和上面拉开距离，不再三行挤在一起 */}
                        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-stone-400">
                          {opt.desc}
                        </p>
                        <p className="mt-3 rounded-lg bg-white/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-500 dark:bg-white/5 dark:text-stone-400">
                          {opt.hint}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </motion.div>
        )}

        {/* 媒体处理 */}
        {show("media") && mediaPanelVisible && (
          <motion.div key="media" {...panelFade} className="overflow-hidden">
            <section className="glass-panel relative">
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-1 rounded-l-2xl bg-violet-500/70 dark:bg-violet-400/40"
              />
              <header className="flex items-center gap-3 px-5 py-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
                  <AudioLines className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                      媒体处理
                    </h3>
                    <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                      音频 · 视频
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-stone-400">
                    语音识别与画面抽帧的细节
                  </p>
                </div>
              </header>

              <div className="px-5 pb-4">
                {/* 设置项从一格格拼块改成一行行清单：左边说明、右边控件，
                    谁在配什么不再靠格子位置猜 */}
                <div className="glass-inset divide-y divide-brand-100/60 dark:divide-white/5">
                  {isRenderable(capAsrModel) && (
                    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">ASR 精度</Label>
                        <TooltipInfo
                          text={
                            <div className="space-y-1">
                              <div>标准：速度快</div>
                              <div>高级：速度慢，但对专业术语和方言识别更准确</div>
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
                    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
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
                    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="flex items-center">
                        <Label className="text-sm text-slate-600 dark:text-stone-300">采样率</Label>
                        <TooltipInfo text="每隔多少秒提取一帧关键画面进行视觉描述，数值越小细节越丰富。" />
                      </div>
                      <div className="flex items-center gap-3">
                        {/* 数值放进徽标里跟着滑杆走，和「数据录入」之外的其它
                            参数展示方式一致 */}
                        <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-brand-700 dark:bg-white/10 dark:text-brand-300">
                          {advanced.videoSampleRate}s
                        </span>
                        <Slider
                          aria-label="采样率"
                          min={1}
                          max={30}
                          step={1}
                          value={[advanced.videoSampleRate]}
                          onValueChange={([v]) => set("advanced.videoSampleRate", v)}
                          className="w-36"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {hasVideo && advanced.videoMode === "deep" && (
                  <p className="mt-3 rounded-lg bg-amber-50/80 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                    深度模式每 {advanced.videoSampleRate}s 抽 1 帧，单个视频最多 600 帧、
                    最多 200 次画面理解（每次最多 4 帧）；视频较长时会自动放宽抽帧间隔
                    和画面理解窗口，保证全片都有画面；画面没有明显变化时会跳过重复调用。
                  </p>
                )}

                {/* 与视觉面板同一个选择器：候选按厂商分组，选哪条就用哪家厂商。
                    厂商不再单独问，也就不会有「选了 A 家厂商却在 B 家模型上打转」的错配 */}
                <AnimatePresence initial={false}>
                  {hasVideo && advanced.videoMode === "deep" && isRenderable(capVlmModelVideo) && (
                    <motion.div key="video-model" {...rowFade} className="overflow-hidden">
                      <div className="mt-3 space-y-2 rounded-xl border border-brand-200/70 bg-brand-50/60 px-3.5 py-3 dark:border-brand-500/30 dark:bg-brand-500/12">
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
                        {/* 同视觉面板：报错与「没有可选模型」的说明不互斥，一起给出 */}
                        {modelError && (
                          <p className="text-xs text-red-500 dark:text-red-400">{modelError}</p>
                        )}
                        {vlmModelsLoaded && visionModelChoices.length === 0 && (
                          <p className="text-xs text-slate-500 dark:text-stone-400">
                            模型中心里还没有视觉模型。点「新增」填一家厂商与密钥，存好回到这里就能选。
                          </p>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </section>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 知识图谱与知识概览：结构相同（开关 + 深度思考模型）的两个轻量项，
          并排成双列省纵向空间。各自保留原有的色系——图谱 emerald、概览 sky，
          和「视觉」的 brand、「媒体」的 violet 区分开。

          只对「有文件」的批次出现。后端 URL 配置链路不认 enable_kg /
          enable_overview —— 它们不在 URL 白名单里，纯链接导入时带上会被
          400 拒掉；把开关留在界面上等于骗用户。这里的口径与提交侧
          （utils.ts 的 hasFiles）严格一致：界面上看得到的，提交时一定发得出去。 */}
      {hasFiles && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="glass-panel relative overflow-hidden">
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-1 rounded-l-2xl bg-emerald-500/70 dark:bg-emerald-400/40"
            />
            <header className="flex items-center gap-3 px-5 py-4">
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-200",
                  enableKg
                    ? "bg-emerald-600 text-white shadow-sm dark:bg-emerald-500"
                    : "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
                )}
              >
                <Network className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                    知识图谱
                  </h3>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                    全部文件
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-stone-400">
                  抽取实体与关系，构建知识网络
                </p>
              </div>
              <Switch
                id="enable-kg"
                checked={enableKg}
                onCheckedChange={(checked) => setValue("enableKg", checked)}
              />
            </header>
            <AnimatePresence initial={false}>
              {enableKg && (
                <motion.div key="kg-model" {...rowFade} className="overflow-hidden">
                  <div className="mx-5 mb-4 space-y-2 rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3.5 py-3 dark:border-emerald-500/30 dark:bg-emerald-500/12">
                    <div className="flex items-center justify-between gap-3">
                      <Label className="shrink-0 text-sm text-slate-600 dark:text-stone-300">深度思考模型</Label>
                      {/* min-w-0：允许这一组在行内被压缩，宽度不足时由选择器收缩消化，
                          「新增」按钮保持在框内 */}
                      <div className="flex min-w-0 items-center gap-2">
                        <ThinkingModelSelect
                          models={overviewModels}
                          value={kgModelId}
                          onChange={(id) => setValue("kgModelId", id)}
                          selectId="kg-model"
                        />
                        {/* 与视觉模型同一个入口：模型中心里还没有可选的深度思考模型时，
                            不用跳出向导，就地补一条 */}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="shrink-0"
                          onClick={() => {
                            setNewLlmModelTarget("kg");
                            setNewLlmModelOpen(true);
                          }}
                          disabled={!llmTypeCatalog}
                          title={llmTypeCatalog ? "在模型中心新增一个深度思考模型" : "厂商目录还没加载好"}
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          新增
                        </Button>
                      </div>
                    </div>
                    {llmModelsLoaded && overviewModels.length === 0 && (
                      <p className="text-xs text-slate-500 dark:text-stone-400">
                        模型中心里还没有可选的深度思考模型。点「新增」填一家厂商与密钥，存好回到这里就能选。
                      </p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          <section className="glass-panel relative overflow-hidden">
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-1 rounded-l-2xl bg-sky-500/70 dark:bg-sky-400/40"
            />
            <header className="flex items-center gap-3 px-5 py-4">
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-200",
                  enableOverview
                    ? "bg-sky-600 text-white shadow-sm dark:bg-sky-500"
                    : "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
                )}
              >
                <FileSearch className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                    知识概览
                  </h3>
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-400">
                    全部文件
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-stone-400">
                  为每个文件生成结构化的知识概览
                </p>
              </div>
            </header>
            <AnimatePresence initial={false}>
              {enableOverview && (
                <motion.div key="overview-model" {...rowFade} className="overflow-hidden">
                  <div className="mx-5 mb-4 space-y-2 rounded-xl border border-sky-200/70 bg-sky-50/60 px-3.5 py-3 dark:border-sky-500/30 dark:bg-sky-500/12">
                    <div className="flex items-center justify-between gap-3">
                      <Label className="shrink-0 text-sm text-slate-600 dark:text-stone-300">深度思考模型</Label>
                      {/* 同知识图谱：行宽不足时选择器收缩，按钮不挤出框 */}
                      <div className="flex min-w-0 items-center gap-2">
                        <ThinkingModelSelect
                          models={overviewModels}
                          value={overviewModelId}
                          onChange={(id) => setValue("overviewModelId", id)}
                          selectId="overview-model"
                        />
                        {/* 同知识图谱：就地新增，存好直接选上 */}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="shrink-0"
                          onClick={() => {
                            setNewLlmModelTarget("overview");
                            setNewLlmModelOpen(true);
                          }}
                          disabled={!llmTypeCatalog}
                          title={llmTypeCatalog ? "在模型中心新增一个深度思考模型" : "厂商目录还没加载好"}
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          新增
                        </Button>
                      </div>
                    </div>
                    {llmModelsLoaded && overviewModels.length === 0 && (
                      <p className="text-xs text-slate-500 dark:text-stone-400">
                        模型中心里还没有可选的深度思考模型。点「新增」填一家厂商与密钥，存好回到这里就能选。
                      </p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </div>
      )}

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
          isSuperuser={isSuperuser}
          onSaved={() => void handleVisionModelSaved()}
        />
      )}

      {/* 深度思考模型的「新增」弹窗：与上面视觉模型那套同一个组件，只是目录换成
          llm 那一类。保存完由 handleThinkingModelSaved 把新模型填回发起的选择器 */}
      {llmTypeCatalog && (
        <ModelDialog
          open={newLlmModelOpen}
          onOpenChange={setNewLlmModelOpen}
          catalog={llmTypeCatalog}
          editing={null}
          isFirstOfType={llmModelsRaw.length === 0}
          existing={llmModelsRaw}
          isSuperuser={isSuperuser}
          onSaved={() => void handleThinkingModelSaved()}
        />
      )}
    </div>
  );
}
