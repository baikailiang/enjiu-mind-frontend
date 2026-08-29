"use client";

import { useState, useEffect } from "react";
import { useWatch, type UseFormSetValue } from "react-hook-form";
import {
  GraduationCap,
  Newspaper,
  Camera,
  Info,
  ChevronDown,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { WizardFormData, WizardControl, CrawlPreset, AttachmentFormat } from "./types";
import { CRAWL_PRESETS, applyCrawlPreset } from "./utils";

interface UrlConfigProps {
  control: WizardControl;
  setValue: UseFormSetValue<WizardFormData>;
}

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

const PRESET_ICONS: Record<CrawlPreset, React.ReactNode> = {
  academic_site: <GraduationCap className="h-6 w-6" />,
  dynamic_news: <Newspaper className="h-6 w-6" />,
  general_snapshot: <Camera className="h-6 w-6" />,
};

const FORMAT_OPTIONS: { value: AttachmentFormat; label: string }[] = [
  { value: "pdf", label: "PDF" },
  { value: "ppt", label: "PPT" },
  { value: "word", label: "Word" },
  { value: "excel", label: "Excel" },
  { value: "image", label: "图片" },
];

export function UrlConfig({ control, setValue }: UrlConfigProps) {
  const crawlPreset = useWatch({ control, name: "crawlPreset" });
  const crawlDepth = useWatch({ control, name: "crawlDepth" });
  const maxPages = useWatch({ control, name: "maxPages" });
  const includeAttachments = useWatch({ control, name: "includeAttachments" });
  const syncFrequency = useWatch({ control, name: "syncFrequency" });
  const attachmentFormats = useWatch({ control, name: "attachmentFormats" });
  const fileSizeMin = useWatch({ control, name: "fileSizeMin" });
  const fileSizeMax = useWatch({ control, name: "fileSizeMax" });
  const archivedSnapshot = useWatch({ control, name: "archivedSnapshot" });
  const waitDuration = useWatch({ control, name: "waitDuration" });
  const etagCheck = useWatch({ control, name: "etagCheck" });
  const requestInterval = useWatch({ control, name: "requestInterval" });
  const includePaths = useWatch({ control, name: "includePaths" });
  const excludePaths = useWatch({ control, name: "excludePaths" });

  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    applyCrawlPreset(crawlPreset, setValue);
  }, [crawlPreset, setValue]);

  function toggleFormat(format: AttachmentFormat) {
    const next = attachmentFormats.includes(format)
      ? attachmentFormats.filter((f) => f !== format)
      : [...attachmentFormats, format];
    setValue("attachmentFormats", next);
  }

  const activePreset = CRAWL_PRESETS.find((p) => p.id === crawlPreset);

  return (
    <div className="space-y-5">
      {/* 第一层：基础配置 */}
      <div className="space-y-4">
        {/* 抓取预设 */}
        <div>
          <Label className="mb-2 block text-base font-medium text-slate-700">
            抓取预设
          </Label>
          <div className="grid grid-cols-3 gap-3">
            {CRAWL_PRESETS.map((preset) => {
              const active = crawlPreset === preset.id;
              return (
                <Card
                  key={preset.id}
                  onClick={() => setValue("crawlPreset", preset.id)}
                  className={`cursor-pointer p-4 transition-all ${
                    active
                      ? "border-blue-300 bg-blue-50/60 ring-1 ring-blue-200"
                      : "border-slate-100 bg-white hover:border-blue-200 hover:bg-blue-50/30"
                  }`}
                >
                  <div className={`mb-2 ${active ? "text-blue-600" : "text-slate-400"}`}>
                    {PRESET_ICONS[preset.id]}
                  </div>
                  <p className={`text-sm font-semibold ${active ? "text-blue-700" : "text-slate-700"}`}>
                    {preset.label}
                  </p>
                  <p className="mt-1 text-sm leading-snug text-slate-400 line-clamp-2">
                    {preset.description}
                  </p>
                </Card>
              );
            })}
          </div>
          {activePreset && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {activePreset.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-blue-50 px-2.5 py-0.5 text-sm font-medium text-blue-600"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 核心开关 */}
        <div className="flex items-center gap-6 rounded-lg border border-slate-100 bg-white px-4 py-3.5 shadow-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={includeAttachments}
              onChange={(e) => setValue("includeAttachments", e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-blue-500"
            />
            <span className="text-sm font-medium text-slate-700">包含附件</span>
            <TooltipInfo text="自动发现并下载页面中的 PDF/PPTX/DOCX 等附件资源" />
          </label>
          <div className="flex items-center gap-2">
            <Label className="whitespace-nowrap text-sm font-medium text-slate-700">定期同步</Label>
            <Select
              value={syncFrequency}
              onValueChange={(v) => setValue("syncFrequency", v as typeof syncFrequency)}
            >
              <SelectTrigger className="h-9 w-28 bg-slate-50 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="manual">手动</SelectItem>
                <SelectItem value="daily">每天</SelectItem>
                <SelectItem value="weekly">每周</SelectItem>
                <SelectItem value="monthly">每月</SelectItem>
              </SelectContent>
            </Select>
            <TooltipInfo text="系统自动检查网页变动并差量更新知识库" />
          </div>
        </div>
      </div>

      {/* 高级设置展开入口 */}
      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        className="flex w-full items-center justify-center gap-1.5 text-sm font-medium text-blue-600 transition-colors hover:text-blue-700"
      >
        {showAdvanced ? "收起" : "显示"}高级抓取设置
        <ChevronDown
          className={`h-4 w-4 transition-transform ${showAdvanced ? "rotate-180" : ""}`}
        />
      </button>

      {/* 第二层 + 第三层：高级配置 */}
      {showAdvanced && (
        <Accordion type="multiple" defaultValue={["scope", "deep"]} className="space-y-3">
          {/* 第二层：范围与逻辑控制 */}
          <AccordionItem value="scope" className="rounded-lg border border-slate-100 bg-white px-5 shadow-sm">
            <AccordionTrigger className="text-base font-semibold text-slate-700">
              范围与逻辑控制
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pb-2">
              {/* 深度与数量 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600">
                    抓取深度
                    <TooltipInfo text="递归跟踪链接的层数，1-5 层，默认 2 层适合大多数场景" />
                  </Label>
                  <Select
                    value={String(crawlDepth)}
                    onValueChange={(v) => setValue("crawlDepth", Number(v))}
                  >
                    <SelectTrigger className="h-10 bg-slate-50 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {n} 层
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600">
                    最大页面数
                    <TooltipInfo text="设置抓取上限，防止爬虫运行过多页面" />
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    value={maxPages}
                    onChange={(e) => setValue("maxPages", Number(e.target.value) || 500)}
                    className="h-10 bg-slate-50 text-sm"
                  />
                </div>
              </div>

              {/* 路径过滤 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600">
                    包含路径
                    <TooltipInfo text="只抓取匹配此路径模式的页面，例如 */news/*" />
                  </Label>
                  <Input
                    placeholder="例如：*/news/*"
                    value={includePaths}
                    onChange={(e) => setValue("includePaths", e.target.value)}
                    className="h-10 bg-slate-50 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600">
                    排除路径
                    <TooltipInfo text="跳过匹配此路径模式的页面，例如 */login/*" />
                  </Label>
                  <Input
                    placeholder="例如：*/login/*, */search/*"
                    value={excludePaths}
                    onChange={(e) => setValue("excludePaths", e.target.value)}
                    className="h-10 bg-slate-50 text-sm"
                  />
                </div>
              </div>

              {/* 附件发现策略 */}
              {includeAttachments && (
                <div className="space-y-3 rounded-lg border border-slate-100 bg-slate-50/50 p-4">
                  <p className="text-sm font-semibold text-slate-600">附件发现策略</p>
                  <div>
                    <Label className="mb-2 block text-sm text-slate-500">文件格式限制</Label>
                    <div className="flex flex-wrap gap-4">
                      {FORMAT_OPTIONS.map((opt) => (
                        <label key={opt.value} className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={attachmentFormats.includes(opt.value)}
                            onChange={() => toggleFormat(opt.value)}
                            className="h-4 w-4 rounded border-slate-300 accent-blue-500"
                          />
                          <span className="text-sm text-slate-600">{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-sm text-slate-500">最小文件 (MB)</Label>
                      <Input
                        type="number"
                        min={0}
                        max={fileSizeMax}
                        value={fileSizeMin}
                        onChange={(e) => setValue("fileSizeMin", Number(e.target.value) || 0)}
                        className="h-10 bg-white text-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm text-slate-500">最大文件 (MB)</Label>
                      <Input
                        type="number"
                        min={fileSizeMin}
                        max={100}
                        value={fileSizeMax}
                        onChange={(e) => setValue("fileSizeMax", Number(e.target.value) || 100)}
                        className="h-10 bg-white text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 引用溯源快照 */}
              <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/50 p-4">
                <div>
                  <p className="text-sm font-medium text-slate-700">引用溯源快照</p>
                  <p className="mt-0.5 text-sm text-slate-400">
                    保存网页原始 HTML 快照，确保学术引用的真实性
                  </p>
                </div>
                <Switch
                  checked={archivedSnapshot}
                  onCheckedChange={(v) => setValue("archivedSnapshot", v)}
                />
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* 第三层：深度解析与性能 */}
          <AccordionItem value="deep" className="rounded-lg border border-slate-100 bg-white px-5 shadow-sm">
            <AccordionTrigger className="text-base font-semibold text-slate-700">
              深度解析与性能
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pb-2">
              {/* 等待时长 */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label className="text-sm font-medium text-slate-700">
                    等待时长 (秒)
                    <TooltipInfo text="页面加载后的等待秒数，处理延迟加载的内容（如动态渲染的表格）" />
                  </Label>
                  <p className="mt-0.5 text-sm text-slate-400">处理延迟加载内容</p>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={30}
                  value={waitDuration}
                  onChange={(e) => setValue("waitDuration", Number(e.target.value) || 0)}
                  className="h-10 w-24 bg-slate-50 text-sm"
                />
              </div>

              {/* 差量更新 */}
              <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/50 p-4">
                <div>
                  <p className="text-sm font-medium text-slate-700">
                    差量更新 (ETag)
                    <TooltipInfo text="仅当网页内容发生字节级变动时才更新，节省向量消耗" />
                  </p>
                  <p className="mt-0.5 text-sm text-slate-400">
                    仅内容变动时更新，节省向量消耗
                  </p>
                </div>
                <Switch
                  checked={etagCheck}
                  onCheckedChange={(v) => setValue("etagCheck", v)}
                />
              </div>

              {/* 采集礼仪 */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label className="text-sm font-medium text-slate-700">
                    请求间隔 (ms)
                    <TooltipInfo text="两次请求之间的延迟毫秒数，防止被目标网站封禁 IP" />
                  </Label>
                  <p className="mt-0.5 text-sm text-slate-400">防止被目标网站封禁 IP</p>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={10000}
                  step={100}
                  value={requestInterval}
                  onChange={(e) => setValue("requestInterval", Number(e.target.value) || 500)}
                  className="h-10 w-28 bg-slate-50 text-sm"
                />
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </div>
  );
}
