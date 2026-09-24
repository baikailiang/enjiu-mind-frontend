"use client";

import { useEffect, useState } from "react";
import { Building2, Eye, Lock, Users } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { listOrgUnits, type OrgUnitInfo } from "@/lib/api";

type OrgUnitItem = OrgUnitInfo;
import { cn } from "@/lib/utils";

/**
 * 上传内容的可见范围选择器（可选，默认全校公开 = 升级前行为）。
 * - PUBLIC_TENANT：本租户内所有人可检索
 * - SCOPE：指定组织（部门 / 班级）内可见；没有可选组织时该项禁用
 * - PRIVATE：仅上传者本人可见
 */
export const VISIBILITY_PUBLIC = "PUBLIC_TENANT";
export const VISIBILITY_SCOPE = "SCOPE";
export const VISIBILITY_PRIVATE = "PRIVATE";

const UNIT_TYPE_LABELS: Record<string, string> = {
  college: "院系",
  department: "部门",
  class: "班级",
  team: "团队",
};

export function VisibilityPicker({
  value,
  scopeId,
  onChange,
}: {
  value: string;
  scopeId: number | null;
  onChange: (visibility: string, scopeId: number | null, scopeType?: string) => void;
}) {
  const [units, setUnits] = useState<OrgUnitItem[] | null>(null);

  useEffect(() => {
    let alive = true;
    listOrgUnits().then((items) => {
      if (alive) setUnits(items);
    });
    return () => {
      alive = false;
    };
  }, []);

  const options = [
    {
      value: VISIBILITY_PUBLIC,
      icon: Eye,
      label: "全校公开",
      desc: "本租户内所有成员可检索",
    },
    {
      value: VISIBILITY_SCOPE,
      icon: Users,
      label: "指定组织",
      desc: units && units.length > 0 ? "选定的部门 / 班级内可见" : "暂无组织可选",
      disabled: !units || units.length === 0,
    },
    {
      value: VISIBILITY_PRIVATE,
      icon: Lock,
      label: "仅自己",
      desc: "只有我可以检索",
    },
  ];

  return (
    <div className="space-y-3">
      <Label className="text-sm font-medium text-slate-700 dark:text-stone-200">
        可见范围（可选）
      </Label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {options.map((option) => {
          const Icon = option.icon;
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              disabled={option.disabled}
              onClick={() => onChange(option.value, null, undefined)}
              className={cn(
                "rounded-xl border px-3 py-2.5 text-left transition-colors",
                selected
                  ? "border-brand-400 bg-brand-50 dark:border-brand-500/50 dark:bg-brand-500/15"
                  : "border-brand-100 dark:border-white/10 bg-white/60 dark:bg-white/5 hover:border-brand-300 dark:hover:border-brand-500/30",
                option.disabled && "cursor-not-allowed opacity-50"
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-stone-200">
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {option.label}
              </span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-400 dark:text-stone-500">
                {option.desc}
              </span>
            </button>
          );
        })}
      </div>
      {value === VISIBILITY_SCOPE && units && units.length > 0 && (
        <div className="flex items-center gap-2">
          <Building2 className="h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden />
          <Select
            value={scopeId ? String(scopeId) : ""}
            onValueChange={(v) => {
              const unit = units.find((item) => item.id === Number(v));
              onChange(VISIBILITY_SCOPE, Number(v), unit?.unit_type);
            }}
          >
            <SelectTrigger className="h-8 w-64 text-sm" aria-label="范围组织">
              <SelectValue placeholder="选择部门 / 班级" />
            </SelectTrigger>
            <SelectContent>
              {units.map((unit) => (
                <SelectItem key={unit.id} value={String(unit.id)}>
                  {UNIT_TYPE_LABELS[unit.unit_type] ?? unit.unit_type} · {unit.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}
