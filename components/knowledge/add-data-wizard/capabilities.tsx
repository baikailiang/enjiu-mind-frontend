"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ImportCapability } from "@/lib/api";

/** 能力清单 applies_to 的取值。url 与文件两类来源在这里统一成模态。 */
export type WizardModality = "url" | "document" | "image" | "audio" | "video";

export type CapabilityMap = Map<string, ImportCapability>;

export interface CapabilityView {
  /** full 正常渲染；partial 渲染并展示后端限制说明；hidden 不渲染 */
  visibility: "full" | "partial" | "hidden";
  limitations: string | null;
}

const FULL: CapabilityView = { visibility: "full", limitations: null };
const HIDDEN: CapabilityView = { visibility: "hidden", limitations: null };

const CapabilitiesContext = createContext<CapabilityMap | null>(null);

export function CapabilitiesProvider({
  capabilities,
  children,
}: {
  capabilities: CapabilityMap | null;
  children: ReactNode;
}) {
  return (
    <CapabilitiesContext.Provider value={capabilities}>
      {children}
    </CapabilitiesContext.Provider>
  );
}

/**
 * 查一个配置项在给定模态下能不能展示。
 *
 * 清单没加载到（或拉取失败）时一律按支持处理：宁可短暂多显示，也不能让
 * 一次请求失败把向导的配置项全部藏掉。partial 会把后端下发的限制说明带
 * 回来，调用方负责拼进悬停提示。
 */
export function useCapability(key: string, modalities: WizardModality[]): CapabilityView {
  const capabilities = useContext(CapabilitiesContext);
  if (!capabilities) return FULL;
  const item = capabilities.get(key);
  if (!item || !item.applies_to.some((m) => modalities.includes(m as WizardModality))) {
    return HIDDEN;
  }
  if (item.status === "partial") {
    return { visibility: "partial", limitations: item.limitations ?? null };
  }
  return item.status === "implemented" ? FULL : HIDDEN;
}

/** 发送侧与展示侧共用同一条判定：不在清单 / 不适用 / 未实现的键不进 payload */
export function capabilityAllows(
  capabilities: CapabilityMap | null,
  key: string,
  modalities: WizardModality[]
): boolean {
  if (!capabilities) return true;
  const item = capabilities.get(key);
  if (!item) return false;
  return (
    item.applies_to.some((m) => modalities.includes(m as WizardModality)) &&
    (item.status === "implemented" || item.status === "partial")
  );
}

export function isRenderable(cap: CapabilityView): boolean {
  return cap.visibility !== "hidden";
}

/** 把后端下发的 partial 限制说明拼到界面自己的提示后面（已包含则不重复） */
export function mergeLimitation(base: string, cap: CapabilityView): string {
  if (cap.visibility === "partial" && cap.limitations && !base.includes(cap.limitations)) {
    return `${base}${base.endsWith("。") ? "" : "。"}${cap.limitations}`;
  }
  return base;
}
