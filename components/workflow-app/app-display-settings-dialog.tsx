"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import {
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Upload,
} from "lucide-react";

import {
  ApiError,
  updateWorkflowApp,
  uploadWorkflowAppAsset,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { WorkflowApp } from "@/types/workflow-app";
import {
  SharePagePreview,
  defaultDisplayDraft,
  displayDraftFromApp,
  type DisplayDraft,
  type DisplayLocale,
} from "@/components/workflow-app/share-page-preview";

const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const ACCEPT = "image/png,image/jpeg,image/gif,image/webp";

type TabKey = "appearance" | "content" | "access";

const TABS: { key: TabKey; label: string }[] = [
  { key: "appearance", label: "外观" },
  { key: "content", label: "内容" },
  { key: "access", label: "访问控制" },
];

function HelpTip({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="说明"
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 outline-none transition hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="start"
          className="max-w-xs bg-slate-900 text-[11px] leading-5 text-slate-100"
        >
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function AssetField({
  appId,
  label,
  hint,
  value,
  purpose,
  onChange,
  disabled,
  extra,
}: {
  appId: number;
  label: string;
  hint: string;
  value: string;
  purpose:
    | "logo"
    | "background"
    | "user_avatar"
    | "assistant_avatar"
    | "float_icon"
    | "guide_image";
  onChange: (url: string) => void;
  disabled?: boolean;
  extra?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_ASSET_BYTES) {
      setError("图片超过 10MB，请压缩后再上传");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const asset = await uploadWorkflowAppAsset(appId, purpose, file);
      onChange(asset.url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "上传失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400 dark:border-white/10 dark:bg-white/5">
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImageIcon className="h-4 w-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-stone-200">
              {label}
            </p>
            {extra}
          </div>
          <p className="mt-0.5 text-[11px] leading-4 text-slate-400 dark:text-stone-500">
            {hint}
          </p>
          {error && <p className="mt-1 text-[11px] text-red-500">{error}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={busy || disabled}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="mr-1 h-3.5 w-3.5" />
            )}
            {value ? "替换" : "上传"}
          </Button>
          {value && (
            <button
              type="button"
              className="text-[11px] text-slate-400 hover:text-red-500"
              onClick={() => onChange("")}
            >
              移除
            </button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(event) => void handleFile(event)}
      />
    </div>
  );
}

function expandHex(value: string): string | null {
  const text = (value || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text;
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    const [, r, g, b] = text;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

function ColorField({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string;
  value: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  const normalized = expandHex(value);
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-stone-200">
          {label}
        </span>
        <button
          type="button"
          className="text-[11px] text-slate-400 hover:text-brand-600 disabled:opacity-40"
          disabled={!value}
          onClick={() => onChange("")}
        >
          默认
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="color"
          value={normalized ?? fallback}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-10 cursor-pointer rounded-md border border-slate-200 bg-transparent p-0.5 dark:border-white/10"
          aria-label={`${label}取色`}
        />
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={fallback}
          className="w-28 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
        />
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-white/10">
      <div className="flex min-w-0 items-center gap-1">
        <p className="text-xs font-medium text-slate-700 dark:text-stone-200">{label}</p>
        {description && <HelpTip>{description}</HelpTip>}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

export function AppDisplaySettingsDialog({
  app,
  open,
  onOpenChange,
  onSaved,
}: {
  app: WorkflowApp | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (updated?: WorkflowApp) => void | Promise<void>;
}) {
  const [tab, setTab] = useState<TabKey>("appearance");
  const [draft, setDraft] = useState<DisplayDraft>(defaultDisplayDraft);
  const [initial, setInitial] = useState<DisplayDraft>(defaultDisplayDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [resetArmed, setResetArmed] = useState(false);

  useEffect(() => {
    if (!open || !app) return;
    const next = displayDraftFromApp(app);
    setDraft(next);
    setInitial(next);
    setError("");
    setResetArmed(false);
    setTab("appearance");
  }, [open, app]);

  if (!app) return null;

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const patch = (values: Partial<DisplayDraft>) =>
    setDraft((prev) => ({ ...prev, ...values }));

  const handleReset = () => {
    if (!resetArmed) {
      setResetArmed(true);
      return;
    }
    const defaults = defaultDisplayDraft();
    // 恢复默认只重置外观与展示，不悄悄清掉已配置的访问控制。
    setDraft({
      ...defaults,
      accessCode: draft.accessCode,
      whitelistEnabled: draft.whitelistEnabled,
      whitelistText: draft.whitelistText,
      clientDailyLimit: draft.clientDailyLimit,
    });
    setResetArmed(false);
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const whitelist = draft.whitelistText
        .split(/[\n,;\s]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      const updated = await updateWorkflowApp(app.id, {
        prologue: draft.prologue,
        theme_color: draft.themeColor,
        header_text_color: draft.headerTextColor,
        locale: draft.locale,
        logo_url: draft.logoUrl,
        background_url: draft.backgroundUrl,
        user_avatar_url: draft.userAvatar,
        assistant_avatar_url: draft.assistantAvatar,
        show_user_avatar: draft.showUserAvatar,
        show_assistant_avatar: draft.showAssistantAvatar,
        float_icon_url: draft.floatIconUrl,
        float_position: draft.floatPosition,
        float_draggable: draft.floatDraggable,
        guide_image_url: draft.guideImageUrl,
        show_guide_image: draft.showGuideImage,
        show_source: draft.showSource,
        show_history: draft.showHistory,
        show_reasoning: draft.showReasoning,
        show_execution_detail: draft.showExecutionDetail,
        allow_share_conversation: draft.allowShareConversation,
        disclaimer_text: draft.disclaimer,
        access_code: draft.accessCode,
        whitelist_enabled: draft.whitelistEnabled,
        whitelist,
        client_daily_limit: Math.max(
          0,
          Math.floor(Number(draft.clientDailyLimit) || 0),
        ),
      });
      await onSaved(updated);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    if (saving) return;
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? close() : onOpenChange(true))}>
      <DialogContent className="max-w-5xl gap-0 p-0">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 pr-12 dark:border-white/10">
          <DialogHeader className="mb-0 flex-1">
            <DialogTitle className="text-base">显示设置</DialogTitle>
            <DialogDescription className="text-xs">
              保存后立即生效，无需重新生成访问令牌。
            </DialogDescription>
          </DialogHeader>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs text-slate-500"
              onClick={handleReset}
            >
              <RotateCcw className="mr-1 h-3.5 w-3.5" />
              {resetArmed ? "确认恢复默认" : "恢复默认"}
            </Button>
            {resetArmed && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs text-slate-400"
                onClick={() => setResetArmed(false)}
              >
                取消
              </Button>
            )}
          </div>
        </div>

        <div className="grid max-h-[min(72dvh,720px)] min-h-0 grid-cols-1 md:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <div className="hidden min-h-0 border-r border-slate-200/80 p-4 md:block dark:border-white/10">
            <SharePagePreview
              draft={draft}
              appName={app.name}
              appIcon={app.icon}
            />
          </div>

          <div className="flex min-h-0 flex-col">
            <div className="flex shrink-0 gap-1 border-b border-slate-200/80 px-4 pt-3 dark:border-white/10">
              {TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`rounded-t-lg px-3 py-1.5 text-xs font-medium transition ${
                    tab === item.key
                      ? "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                      : "text-slate-500 hover:bg-slate-50 dark:text-stone-400 dark:hover:bg-white/5"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
              {tab === "appearance" && (
                <>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <ColorField
                      label="自定义主题色"
                      value={draft.themeColor}
                      fallback="#2853a2"
                      onChange={(value) => patch({ themeColor: value })}
                    />
                    <ColorField
                      label="头部标题字体颜色"
                      value={draft.headerTextColor}
                      fallback="#ffffff"
                      onChange={(value) => patch({ headerTextColor: value })}
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex items-center gap-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                        语言
                      </label>
                      <HelpTip>只影响分享页的界面文案，不影响工作流输出内容。</HelpTip>
                    </div>
                    <select
                      value={draft.locale}
                      onChange={(event) =>
                        patch({ locale: event.target.value as DisplayLocale })
                      }
                      className="mt-2 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                    >
                      <option value="zh-CN">简体中文</option>
                      <option value="en-US">English</option>
                    </select>
                  </div>

                  <AssetField
                    appId={app.id}
                    label="智能体 LOGO"
                    hint="建议 32×32，支持 JPG/PNG/GIF/WEBP，小于 10MB"
                    value={draft.logoUrl}
                    purpose="logo"
                    onChange={(url) => patch({ logoUrl: url })}
                  />
                  <AssetField
                    appId={app.id}
                    label="聊天背景"
                    hint="支持 JPG/PNG/GIF/WEBP，小于 10MB；以半透明底纹铺满页面"
                    value={draft.backgroundUrl}
                    purpose="background"
                    onChange={(url) => patch({ backgroundUrl: url })}
                  />
                  <AssetField
                    appId={app.id}
                    label="AI 回复头像"
                    hint="建议 32×32，支持 JPG/PNG/GIF/WEBP，小于 10MB"
                    value={draft.assistantAvatar}
                    purpose="assistant_avatar"
                    onChange={(url) => patch({ assistantAvatar: url })}
                    extra={
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-stone-400">
                        <Switch
                          checked={draft.showAssistantAvatar}
                          onCheckedChange={(checked) =>
                            patch({ showAssistantAvatar: checked })
                          }
                          className="scale-75"
                        />
                        显示
                      </label>
                    }
                  />
                  <AssetField
                    appId={app.id}
                    label="提问用户头像"
                    hint="建议 32×32，支持 JPG/PNG/GIF/WEBP，小于 10MB"
                    value={draft.userAvatar}
                    purpose="user_avatar"
                    onChange={(url) => patch({ userAvatar: url })}
                    extra={
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-stone-400">
                        <Switch
                          checked={draft.showUserAvatar}
                          onCheckedChange={(checked) =>
                            patch({ showUserAvatar: checked })
                          }
                          className="scale-75"
                        />
                        显示
                      </label>
                    }
                  />
                  <AssetField
                    appId={app.id}
                    label="浮窗入口图标"
                    hint="建议 32×32，支持 JPG/PNG/GIF/WEBP，小于 10MB"
                    value={draft.floatIconUrl}
                    purpose="float_icon"
                    onChange={(url) => patch({ floatIconUrl: url })}
                  />
                  <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                        图标默认位置
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-stone-400">
                        <Switch
                          checked={draft.floatDraggable}
                          onCheckedChange={(checked) =>
                            patch({ floatDraggable: checked })
                          }
                          className="scale-75"
                        />
                        可拖拽位置
                      </label>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-stone-400">
                      <select
                        value={draft.floatPosition.side}
                        onChange={(event) =>
                          patch({
                            floatPosition: {
                              ...draft.floatPosition,
                              side: event.target.value as "left" | "right",
                            },
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                      >
                        <option value="right">右</option>
                        <option value="left">左</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={draft.floatPosition.offsetX}
                        onChange={(event) =>
                          patch({
                            floatPosition: {
                              ...draft.floatPosition,
                              offsetX: Number(event.target.value) || 0,
                            },
                          })
                        }
                        className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-xs dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                      />
                      <span>px</span>
                      <select
                        value={draft.floatPosition.vside}
                        onChange={(event) =>
                          patch({
                            floatPosition: {
                              ...draft.floatPosition,
                              vside: event.target.value as "top" | "bottom",
                            },
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                      >
                        <option value="bottom">下</option>
                        <option value="top">上</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={draft.floatPosition.offsetY}
                        onChange={(event) =>
                          patch({
                            floatPosition: {
                              ...draft.floatPosition,
                              offsetY: Number(event.target.value) || 0,
                            },
                          })
                        }
                        className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-xs dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                      />
                      <span>px</span>
                    </div>
                  </div>
                </>
              )}

              {tab === "content" && (
                <>
                  <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex items-center gap-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                        开场白
                      </label>
                      <HelpTip>显示在对话开始前；留空时使用默认提示。</HelpTip>
                    </div>
                    <textarea
                      rows={3}
                      value={draft.prologue}
                      onChange={(event) => patch({ prologue: event.target.value })}
                      className="mt-2 w-full resize-y rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                    />
                  </div>

                  <ToggleRow
                    label="显示知识来源"
                    description="回答下方展示命中的知识库片段"
                    checked={draft.showSource}
                    onChange={(checked) => patch({ showSource: checked })}
                  />
                  <ToggleRow
                    label="显示执行详情"
                    description="回答下方展示节点名称、状态与耗时（不含节点 ID 和配置）"
                    checked={draft.showExecutionDetail}
                    onChange={(checked) => patch({ showExecutionDetail: checked })}
                  />
                  <ToggleRow
                    label="显示历史记录"
                    description="重新打开分享页时恢复本机之前的对话"
                    checked={draft.showHistory}
                    onChange={(checked) => patch({ showHistory: checked })}
                  />
                  <ToggleRow
                    label="显示思考过程"
                    description="模型返回思考内容时在回答上方折叠展示"
                    checked={draft.showReasoning}
                    onChange={(checked) => patch({ showReasoning: checked })}
                  />
                  <ToggleRow
                    label="允许分享对话记录"
                    description="允许把当前对话生成只读链接（7 天有效），关闭后已有链接立即失效"
                    checked={draft.allowShareConversation}
                    onChange={(checked) => patch({ allowShareConversation: checked })}
                  />

                  <AssetField
                    appId={app.id}
                    label="浮窗引导图"
                    hint="浮窗模式打开时展示在图标旁，建议 200×150 以内，小于 10MB"
                    value={draft.guideImageUrl}
                    purpose="guide_image"
                    onChange={(url) => patch({ guideImageUrl: url })}
                    extra={
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-stone-400">
                        <Switch
                          checked={draft.showGuideImage}
                          onCheckedChange={(checked) =>
                            patch({ showGuideImage: checked })
                          }
                          className="scale-75"
                        />
                        显示引导图（浮窗模式）
                      </label>
                    }
                  />

                  <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex items-center gap-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                        免责声明
                      </label>
                      <HelpTip>显示在对话页底部；留空表示不显示。</HelpTip>
                    </div>
                    <input
                      value={draft.disclaimer}
                      onChange={(event) => patch({ disclaimer: event.target.value })}
                      className="mt-2 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                    />
                  </div>
                </>
              )}

              {tab === "access" && (
                <>
                  <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex items-center gap-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                        访问口令
                      </label>
                      <HelpTip>留空表示不需要口令；设置后访问者需先输入才能开始对话。</HelpTip>
                    </div>
                    <input
                      value={draft.accessCode}
                      onChange={(event) => patch({ accessCode: event.target.value })}
                      placeholder="留空表示不启用"
                      className="mt-2 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1">
                        <span className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                          IP 白名单
                        </span>
                        <HelpTip>每行一个 IP 或 CIDR，例如 10.0.0.0/8；启用后只允许名单内地址访问。</HelpTip>
                      </span>
                      <Switch
                        checked={draft.whitelistEnabled}
                        onCheckedChange={(checked) =>
                          patch({ whitelistEnabled: checked })
                        }
                        className="scale-75"
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={draft.whitelistText}
                      onChange={(event) =>
                        patch({ whitelistText: event.target.value })
                      }
                      placeholder="每行一个 IP 或 CIDR"
                      className="mt-2 w-full resize-y rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                    <div className="flex items-center gap-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                        每客户端每日运行上限
                      </label>
                      <HelpTip>0 表示不限制；按客户端 IP 统计分享页、嵌入页和 API 的运行次数。</HelpTip>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={draft.clientDailyLimit}
                      onChange={(event) =>
                        patch({ clientDailyLimit: event.target.value })
                      }
                      className="mt-2 w-32 rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="shrink-0 border-t border-slate-200/80 px-4 py-3 dark:border-white/10">
              {error && (
                <p className="mb-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-300">
                  {error}
                </p>
              )}
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={close}
                  disabled={saving}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleSave()}
                  disabled={!dirty || saving}
                >
                  {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                  保存
                </Button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
