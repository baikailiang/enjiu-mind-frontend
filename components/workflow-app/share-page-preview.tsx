"use client";

import type { CSSProperties } from "react";

import {
  AgentAvatarMark,
  AgentBotGlyph,
  AgentLogoMark,
  UserAvatarMark,
} from "@/components/shared/agent-marks";
import type { WorkflowApp, WorkflowAppFloatPosition } from "@/types/workflow-app";

/** 显示设置弹窗里的草稿；保存前只存在前端。 */
export type DisplayLocale = "zh-CN" | "en-US";

export interface DisplayDraft {
  prologue: string;
  themeColor: string;
  headerTextColor: string;
  locale: DisplayLocale;
  logoUrl: string;
  backgroundUrl: string;
  userAvatar: string;
  assistantAvatar: string;
  showUserAvatar: boolean;
  showAssistantAvatar: boolean;
  floatIconUrl: string;
  floatPosition: WorkflowAppFloatPosition;
  floatDraggable: boolean;
  guideImageUrl: string;
  showGuideImage: boolean;
  showSource: boolean;
  showHistory: boolean;
  showReasoning: boolean;
  showExecutionDetail: boolean;
  allowShareConversation: boolean;
  disclaimer: string;
  accessCode: string;
  whitelistEnabled: boolean;
  whitelistText: string;
  clientDailyLimit: string;
}

export const DEFAULT_FLOAT_POSITION: WorkflowAppFloatPosition = {
  side: "right",
  offsetX: 24,
  vside: "bottom",
  offsetY: 24,
};

export function defaultDisplayDraft(): DisplayDraft {
  return {
    prologue: "",
    themeColor: "",
    headerTextColor: "",
    locale: "zh-CN",
    logoUrl: "",
    backgroundUrl: "",
    userAvatar: "",
    assistantAvatar: "",
    showUserAvatar: true,
    showAssistantAvatar: true,
    floatIconUrl: "",
    floatPosition: { ...DEFAULT_FLOAT_POSITION },
    floatDraggable: false,
    guideImageUrl: "",
    showGuideImage: false,
    showSource: true,
    showHistory: true,
    showReasoning: true,
    showExecutionDetail: false,
    allowShareConversation: false,
    disclaimer: "",
    accessCode: "",
    whitelistEnabled: false,
    whitelistText: "",
    clientDailyLimit: "0",
  };
}

export function displayDraftFromApp(app: WorkflowApp): DisplayDraft {
  return {
    prologue: app.prologue ?? "",
    themeColor: app.theme_color ?? "",
    headerTextColor: app.header_text_color ?? "",
    locale: app.locale === "en-US" ? "en-US" : "zh-CN",
    logoUrl: app.logo_url ?? "",
    backgroundUrl: app.background_url ?? "",
    userAvatar: app.user_avatar_url ?? "",
    assistantAvatar: app.assistant_avatar_url ?? "",
    showUserAvatar: app.show_user_avatar !== false,
    showAssistantAvatar: app.show_assistant_avatar !== false,
    floatIconUrl: app.float_icon_url ?? "",
    floatPosition: { ...DEFAULT_FLOAT_POSITION, ...(app.float_position ?? {}) },
    floatDraggable: app.float_draggable === true,
    guideImageUrl: app.guide_image_url ?? "",
    showGuideImage: app.show_guide_image === true,
    showSource: app.show_source !== false,
    showHistory: app.show_history !== false,
    showReasoning: app.show_reasoning !== false,
    showExecutionDetail: app.show_execution_detail === true,
    allowShareConversation: app.allow_share_conversation === true,
    disclaimer: app.disclaimer_text ?? "",
    accessCode: app.access_code ?? "",
    whitelistEnabled: app.whitelist_enabled === true,
    whitelistText: (app.whitelist ?? []).join("\n"),
    clientDailyLimit: String(app.client_daily_limit ?? 0),
  };
}

function safeColor(value: string, fallback = "#2853a2"): string {
  const text = (value || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text;
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    const [, r, g, b] = text;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

function previewOffset(value: number): number {
  return Math.max(8, Math.min(56, Math.round((Number(value) || 0) / 2)));
}

/**
 * 显示设置的静态预览：用与真实分享页一致的 token 画一屏骨架，
 * 不发起请求，只随草稿变化重绘。
 */
export function SharePagePreview({
  draft,
  appName,
  appIcon,
}: {
  draft: DisplayDraft;
  appName: string;
  appIcon: string;
}) {
  const theme = safeColor(draft.themeColor);
  const hasTheme = Boolean((draft.themeColor || "").trim());
  const titleColor = draft.headerTextColor
    ? safeColor(draft.headerTextColor, "#ffffff")
    : "#ffffff";
  const position = draft.floatPosition;
  const floatStyle: CSSProperties = {
    [position.vside === "top" ? "top" : "bottom"]: previewOffset(position.offsetY),
    [position.side === "left" ? "left" : "right"]: previewOffset(position.offsetX),
  };
  const prologue = draft.prologue.trim();

  return (
    <div className="relative flex h-full min-h-[420px] w-full flex-col rounded-2xl border border-slate-200 bg-slate-100 p-3 dark:border-white/10 dark:bg-white/5">
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-white shadow-sm dark:bg-[#0f1720]"
        style={
          draft.backgroundUrl
            ? {
                backgroundImage: `url(${draft.backgroundUrl})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }
            : undefined
        }
      >
        <div
          className={`flex items-center gap-2 px-3 py-2.5 ${
            hasTheme ? "" : "bg-gradient-to-r from-brand-600 to-brand-400"
          }`}
          style={hasTheme ? { background: `linear-gradient(90deg, ${theme}, ${theme}b3)` } : undefined}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/20 text-xs">
            {draft.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.logoUrl} alt="" className="h-full w-full object-cover" />
            ) : appIcon && appIcon !== "🧩" ? (
              appIcon
            ) : (
              <AgentLogoMark className="h-full w-full" />
            )}
          </span>
          <span
            className="min-w-0 flex-1 truncate text-xs font-semibold"
            style={{ color: titleColor }}
          >
            {appName || "智能体名称"}
          </span>
          <span className="text-white/80" style={{ color: titleColor, opacity: 0.75 }}>
            ⤢
          </span>
          <span className="text-white/80" style={{ color: titleColor, opacity: 0.75 }}>
            ×
          </span>
        </div>

        <div className="flex-1 space-y-3 overflow-hidden px-3 py-3">
          {prologue ? (
            <div className="max-w-[86%] whitespace-pre-wrap rounded-xl rounded-tl-sm border border-slate-200 bg-white/90 px-2.5 py-2 text-[11px] leading-5 text-slate-600">
              {prologue}
            </div>
          ) : (
            <div className="flex items-start gap-1.5">
              {draft.showAssistantAvatar && (
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-[9px] text-slate-500">
                  {draft.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={draft.logoUrl} alt="" className="h-full w-full object-cover" />
                  ) : appIcon && appIcon !== "🧩" ? (
                    appIcon
                  ) : (
                    <AgentAvatarMark className="h-full w-full" />
                  )}
                </span>
              )}
              <div className="w-[72%] space-y-1.5 rounded-xl rounded-tl-sm border border-slate-200 bg-white px-2.5 py-2">
                <div className="h-2 w-[86%] rounded-full bg-slate-200" />
                <div className="h-2 w-[64%] rounded-full bg-slate-200" />
                <div className="h-2 w-[40%] rounded-full bg-slate-100" />
              </div>
            </div>
          )}
          <div className="flex items-end justify-end gap-1.5">
            <div
              className="h-8 w-[62%] rounded-xl rounded-tr-sm border border-slate-200 bg-white px-2.5"
            />
            {draft.showUserAvatar && (
              <span className="mb-0.5 flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-300 text-[9px] text-white">
                {draft.userAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.userAvatar} alt="" className="h-full w-full object-cover" />
                ) : (
                  <UserAvatarMark className="h-full w-full" />
                )}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 px-3 pb-3">
          <div className="flex h-7 flex-1 items-center rounded-full border border-slate-200 bg-white px-2.5 text-[10px] text-slate-400">
            输入你的问题…
          </div>
          <span
            className="flex h-7 w-7 items-center justify-center rounded-full text-xs text-white"
            style={{ backgroundColor: theme }}
          >
            ➤
          </span>
        </div>

        {draft.showGuideImage && (
          <div
            className="absolute w-24 overflow-hidden rounded-lg border border-slate-200 bg-white shadow"
            style={{
              [position.vside === "top" ? "top" : "bottom"]:
                previewOffset(position.offsetY) + 40,
              [position.side === "left" ? "left" : "right"]:
                previewOffset(position.offsetX),
            }}
            aria-hidden
          >
            {draft.guideImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.guideImageUrl} alt="" className="h-16 w-full object-cover" />
            ) : (
              <div className="flex h-16 items-center justify-center px-1 text-center text-[9px] leading-4 text-slate-400">
                引导图
                <br />
                （未上传）
              </div>
            )}
          </div>
        )}

        <span
          className="absolute flex h-8 w-8 items-center justify-center overflow-hidden rounded-full text-sm text-white shadow-lg"
          style={{ ...floatStyle, backgroundColor: theme }}
        >
          {draft.floatIconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={draft.floatIconUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <AgentBotGlyph className="h-4 w-4" />
          )}
        </span>
      </div>
      <p className="mt-2 text-center text-[10px] text-slate-400 dark:text-stone-500">
        预览仅示意布局与配色，实际内容以分享页为准
      </p>
    </div>
  );
}
