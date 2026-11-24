"use client";

import { useState } from "react";
import { useWatch, type UseFormSetValue } from "react-hook-form";
import { Info } from "lucide-react";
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
import type { WizardFormData, WizardControl, AttachmentFormat } from "./types";
import { isRenderable, useCapability } from "./capabilities";

interface UrlConfigProps {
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

const FORMAT_OPTIONS: { value: AttachmentFormat; label: string }[] = [
  { value: "pdf", label: "PDF" },
  { value: "ppt", label: "PPTX" },
  { value: "word", label: "DOCX" },
  { value: "excel", label: "XLSX" },
  { value: "image", label: "图片" },
];

export function UrlConfig({ control, setValue }: UrlConfigProps) {
  const crawlDepth = useWatch({ control, name: "crawlDepth" });
  const maxPages = useWatch({ control, name: "maxPages" });
  const includeAttachments = useWatch({ control, name: "includeAttachments" });
  const syncFrequency = useWatch({ control, name: "syncFrequency" });
  const attachmentFormats = useWatch({ control, name: "attachmentFormats" });
  const fileSizeMin = useWatch({ control, name: "fileSizeMin" });
  const fileSizeMax = useWatch({ control, name: "fileSizeMax" });
  const etagCheck = useWatch({ control, name: "etagCheck" });
  const requestInterval = useWatch({ control, name: "requestInterval" });
  const includePaths = useWatch({ control, name: "includePaths" });
  const excludePaths = useWatch({ control, name: "excludePaths" });

  // 每个抓取参数先过后端能力清单：不在清单 / 不适用 url 的控件直接不渲染。
  // 后端增删配置项时这份界面自动跟随，不用两边人肉对齐。
  const capIncludeAttachments = useCapability("includeAttachments", ["url"]);
  const capSyncFrequency = useCapability("syncFrequency", ["url"]);
  const capCrawlDepth = useCapability("crawlDepth", ["url"]);
  const capMaxPages = useCapability("maxPages", ["url"]);
  const capIncludePaths = useCapability("includePaths", ["url"]);
  const capExcludePaths = useCapability("excludePaths", ["url"]);
  const capAttachmentFormats = useCapability("attachmentFormats", ["url"]);
  const capFileSizeMin = useCapability("fileSizeMin", ["url"]);
  const capFileSizeMax = useCapability("fileSizeMax", ["url"]);
  const capEtagCheck = useCapability("etagCheck", ["url"]);
  const capRequestInterval = useCapability("requestInterval", ["url"]);

  const basicVisible =
    isRenderable(capIncludeAttachments) || isRenderable(capSyncFrequency);
  const scopeVisible =
    isRenderable(capCrawlDepth) ||
    isRenderable(capMaxPages) ||
    isRenderable(capIncludePaths) ||
    isRenderable(capExcludePaths) ||
    isRenderable(capAttachmentFormats) ||
    isRenderable(capFileSizeMin) ||
    isRenderable(capFileSizeMax);
  const deepVisible = isRenderable(capEtagCheck) || isRenderable(capRequestInterval);

  const [showAdvanced, setShowAdvanced] = useState(false);

  function toggleFormat(format: AttachmentFormat) {
    const next = attachmentFormats.includes(format)
      ? attachmentFormats.filter((f) => f !== format)
      : [...attachmentFormats, format];
    setValue("attachmentFormats", next);
  }

  return (
    <div className="space-y-3">
      {/* 基础配置 */}
      {basicVisible && (
        <div className="glass-inset flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          {isRenderable(capIncludeAttachments) && (
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={includeAttachments}
                onChange={(e) => setValue("includeAttachments", e.target.checked)}
                className="h-4 w-4 rounded border-brand-300 dark:border-brand-500/30 accent-brand-600"
              />
              <span className="text-sm font-medium text-slate-700 dark:text-stone-200">抓取附件</span>
              <TooltipInfo text="自动发现并下载页面中的 PDF、PPTX、DOCX、XLSX 和图片附件" />
            </label>
          )}
          {isRenderable(capSyncFrequency) && (
            <div className="flex items-center gap-2">
              <Label className="whitespace-nowrap text-sm font-medium text-slate-700 dark:text-stone-200">定期同步</Label>
              <Select
                value={syncFrequency}
                onValueChange={(v) => setValue("syncFrequency", v as typeof syncFrequency)}
              >
                <SelectTrigger className="h-9 w-28 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">手动</SelectItem>
                  <SelectItem value="daily">每天</SelectItem>
                  <SelectItem value="weekly">每周</SelectItem>
                  <SelectItem value="monthly">每月</SelectItem>
                </SelectContent>
              </Select>
              <TooltipInfo
                text={
                  syncFrequency === "manual"
                    ? "手动模式不会自动同步网页变动"
                    : "系统会按所选频率检查网页变动并差量更新知识库"
                }
              />
            </div>
          )}
        </div>
      )}

      {/* 高级设置展开入口：两区都没了可显示的控件时连入口一起隐藏 */}
      {(scopeVisible || deepVisible) && (
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1 text-xs font-medium text-brand-700 transition-colors hover:bg-brand-50/70 hover:text-brand-800 dark:text-brand-300 dark:hover:bg-brand-500/10 dark:hover:text-brand-200"
        >
          {showAdvanced ? "收起" : "显示"}高级抓取设置
          <span aria-hidden className={`text-xs transition-transform ${showAdvanced ? "rotate-180" : ""}`}>⌄</span>
        </button>
      )}

      {/* 第二层 + 第三层：高级配置 */}
      {showAdvanced && (scopeVisible || deepVisible) && (
        <Accordion type="multiple" defaultValue={["scope", "deep"]} className="space-y-3">
          {/* 第二层：抓取范围与数量 */}
          {scopeVisible && (
          <AccordionItem value="scope" className="glass-panel px-5">
            <AccordionTrigger className="text-base font-semibold text-slate-700 dark:text-stone-200">
              抓取范围与数量
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pb-2">
              {/* 深度与数量 */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {isRenderable(capCrawlDepth) && (
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600 dark:text-stone-300">
                    抓取深度
                    <TooltipInfo text="递归跟踪链接的层数，1-5 层，默认 2 层适合大多数场景" />
                  </Label>
                  <Select
                    value={String(crawlDepth)}
                    onValueChange={(v) => setValue("crawlDepth", Number(v))}
                  >
                    <SelectTrigger className="h-10 text-sm">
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
                )}
                {isRenderable(capMaxPages) && (
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600 dark:text-stone-300">
                    最大页面数
                    <TooltipInfo text="设置抓取上限，防止爬虫运行过多页面" />
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    value={maxPages}
                    onChange={(e) => setValue("maxPages", Number(e.target.value) || 500)}
                    className="h-10 text-sm"
                  />
                </div>
                )}
              </div>

              {/* 路径过滤 */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {isRenderable(capIncludePaths) && (
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600 dark:text-stone-300">
                    包含路径
                    <TooltipInfo text="只抓取匹配此路径模式的页面，例如 */news/*" />
                  </Label>
                  <Input
                    placeholder="例如：*/news/*"
                    value={includePaths}
                    onChange={(e) => setValue("includePaths", e.target.value)}
                    className="h-10 text-sm"
                  />
                </div>
                )}
                {isRenderable(capExcludePaths) && (
                <div className="space-y-1.5">
                  <Label className="text-sm text-slate-600 dark:text-stone-300">
                    排除路径
                    <TooltipInfo text="跳过匹配此路径模式的页面，例如 */login/*" />
                  </Label>
                  <Input
                    placeholder="例如：*/login/*, */search/*"
                    value={excludePaths}
                    onChange={(e) => setValue("excludePaths", e.target.value)}
                    className="h-10 text-sm"
                  />
                </div>
                )}
              </div>

              {/* 附件发现策略 */}
              {includeAttachments &&
                isRenderable(capIncludeAttachments) &&
                (isRenderable(capAttachmentFormats) ||
                  isRenderable(capFileSizeMin) ||
                  isRenderable(capFileSizeMax)) && (
                <div className="glass-inset space-y-3 p-4">
                  <p className="text-sm font-semibold text-slate-600 dark:text-stone-300">附件发现策略</p>
                  {isRenderable(capAttachmentFormats) && (
                    <div>
                      <Label className="mb-2 block text-sm text-slate-500 dark:text-stone-400">
                        附件格式（不选择则抓取全部支持格式）
                        {capAttachmentFormats.visibility === "partial" &&
                          capAttachmentFormats.limitations && (
                            <TooltipInfo text={capAttachmentFormats.limitations} />
                          )}
                      </Label>
                      <div className="flex flex-wrap gap-4">
                        {FORMAT_OPTIONS.map((opt) => (
                          <label key={opt.value} className="flex cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={attachmentFormats.includes(opt.value)}
                              onChange={() => toggleFormat(opt.value)}
                              className="h-4 w-4 rounded border-brand-300 dark:border-brand-500/30 accent-brand-600"
                            />
                            <span className="text-sm text-slate-600 dark:text-stone-300">{opt.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  {(isRenderable(capFileSizeMin) || isRenderable(capFileSizeMax)) && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {isRenderable(capFileSizeMin) && (
                        <div className="space-y-1.5">
                          <Label className="text-sm text-slate-500 dark:text-stone-400">最小文件 (MB)</Label>
                          <Input
                            type="number"
                            min={0}
                            max={fileSizeMax}
                            value={fileSizeMin}
                            onChange={(e) => setValue("fileSizeMin", Number(e.target.value) || 0)}
                            className="h-10 text-sm"
                          />
                        </div>
                      )}
                      {isRenderable(capFileSizeMax) && (
                        <div className="space-y-1.5">
                          <Label className="text-sm text-slate-500 dark:text-stone-400">最大文件 (MB)</Label>
                          <Input
                            type="number"
                            min={fileSizeMin}
                            max={100}
                            value={fileSizeMax}
                            onChange={(e) => setValue("fileSizeMax", Number(e.target.value) || 100)}
                            className="h-10 text-sm"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </AccordionContent>
          </AccordionItem>
          )}

          {/* 第三层：更新检测与请求节奏 */}
          {deepVisible && (
          <AccordionItem value="deep" className="glass-panel px-5">
            <AccordionTrigger className="text-base font-semibold text-slate-700 dark:text-stone-200">
              更新检测与请求节奏
            </AccordionTrigger>
            <AccordionContent className="space-y-4 pb-2">
              {/* 差量更新 */}
              {isRenderable(capEtagCheck) && (
                <div className="glass-inset flex items-center justify-between p-4">
                  <div>
                    <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
                      差量更新 (ETag)
                      <TooltipInfo text="仅当网页内容发生字节级变动时才更新，节省向量消耗" />
                    </p>
                    <p className="mt-0.5 text-sm text-slate-400 dark:text-stone-500">
                      仅内容变动时更新，节省向量消耗
                    </p>
                  </div>
                  <Switch
                    checked={etagCheck}
                    onCheckedChange={(v) => setValue("etagCheck", v)}
                  />
                </div>
              )}

              {/* 采集礼仪 */}
              {isRenderable(capRequestInterval) && (
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label className="text-sm font-medium text-slate-700 dark:text-stone-200">
                      请求间隔 (ms)
                      <TooltipInfo text="两次请求之间的最小间隔毫秒数，防止被目标网站封禁 IP。" />
                    </Label>
                    <p className="mt-0.5 text-sm text-slate-400 dark:text-stone-500">防止被目标网站封禁 IP</p>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={10000}
                    step={100}
                    value={requestInterval}
                    onChange={(e) => setValue("requestInterval", Number(e.target.value) || 500)}
                    className="h-10 w-28 text-sm"
                  />
                </div>
              )}
            </AccordionContent>
          </AccordionItem>
          )}
        </Accordion>
      )}
    </div>
  );
}
