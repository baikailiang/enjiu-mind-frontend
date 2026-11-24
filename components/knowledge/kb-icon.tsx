"use client";

import {
  Book,
  Factory,
  FileText,
  Globe,
  GraduationCap,
  Link,
  TrendingUp,
} from "lucide-react";
import type { KnowledgeBaseIcon } from "@/types/knowledge";

export const ICONS: { name: KnowledgeBaseIcon; Icon: React.ComponentType<{ className?: string }> }[] = [
  { name: "Book", Icon: Book },
  { name: "GraduationCap", Icon: GraduationCap },
  { name: "Factory", Icon: Factory },
  { name: "TrendingUp", Icon: TrendingUp },
  { name: "Link", Icon: Link },
  { name: "FileText", Icon: FileText },
  { name: "Globe", Icon: Globe },
];

export function getFirstLetter(name: string): string {
  const char = name.trim().charAt(0);
  return char ? char.toUpperCase() : "知";
}

interface KbIconDisplayProps {
  icon?: KnowledgeBaseIcon;
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function KbIconDisplay({ icon, name, size = "md", className }: KbIconDisplayProps) {
  const boxCls =
    size === "sm"
      ? "h-8 w-8 rounded-md text-xs"
      : size === "lg"
        ? "h-14 w-14 rounded-2xl text-2xl"
        : "h-11 w-11 rounded-lg text-base";
  const iconCfg = ICONS.find((i) => i.name === icon);
  const colorCls = className || "bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300";
  if (iconCfg) {
    const Icon = iconCfg.Icon;
    return (
      <span className={`inline-flex items-center justify-center ${boxCls} ${colorCls} ${className ?? ""}`}>
        <Icon className={size === "sm" ? "h-4 w-4" : size === "lg" ? "h-7 w-7" : "h-5 w-5"} />
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center justify-center font-semibold ${boxCls} ${colorCls}`}>
      {getFirstLetter(name)}
    </span>
  );
}
