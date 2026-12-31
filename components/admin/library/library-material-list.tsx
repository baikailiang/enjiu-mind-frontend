"use client";

import { Archive, Building2, Check, FileText, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_WARN_NOTE_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { LibraryOrgMaterials } from "@/lib/school-library-admin";

function formatDate(value: string) {
  if (!value) return "—";
  return value.slice(0, 10);
}

function formatSize(bytes: number) {
  const value = Number(bytes) || 0;
  if (value <= 0) return "0 B";
  if (value < 1024) return `${value} B`;
  const kb = value / 1024;
  if (kb < 1024) {
    return `${kb >= 10 ? kb.toFixed(1) : kb.toFixed(2).replace(/\.?0+$/, "")} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2).replace(/\.?0+$/, "")} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(2).replace(/\.?0+$/, "")} GB`;
}

export function LibraryMaterialList({
  detail,
  selectedIds,
  onToggle,
  onMigrate,
}: {
  detail: LibraryOrgMaterials;
  selectedIds: number[];
  onToggle: (materialId: number) => void;
  onMigrate: () => void;
}) {
  const { org, materials } = detail;
  const selected = new Set(selectedIds);

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <Panel>
        <div className="p-4 sm:p-[18px]">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "grid h-9 w-9 shrink-0 place-items-center rounded-[10px]",
                org.archived
                  ? "bg-[#FBF3E6] text-[#9A6B22] dark:bg-amber-500/15 dark:text-amber-300"
                  : "bg-[#EAF3EE] text-[#17654E] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]",
              )}
              aria-hidden
            >
              {org.archived ? (
                <Archive className="h-4 w-4" />
              ) : (
                <Building2 className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-bold leading-6 text-[#172A24] dark:text-stone-100">
                {org.name}资料库
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-5">
                <span className="text-[#7A8B84] dark:text-stone-400">
                  {org.archived ? "原组织路径" : "组织路径"}
                </span>
                <span className="text-[#C9D8CF] dark:text-stone-600" aria-hidden>
                  /
                </span>
                <span className="font-medium text-[#556861] dark:text-stone-300">
                  {org.path}
                </span>
              </div>
            </div>
          </div>
          {org.archived ? (
            <div
              className={cn(
                "mt-3 flex items-start gap-2 rounded-[10px] border px-3 py-2.5 text-[12.5px] leading-[1.7]",
                MODEL_WARN_NOTE_CLASS,
              )}
            >
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                组织已删除，{org.material_count} 份资料已保留。可选中资料并迁出。
              </span>
            </div>
          ) : null}
        </div>
      </Panel>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={org.archived ? "default" : "outline"}
          disabled={selected.size === 0}
          title={selected.size === 0 ? "请先选择要迁移的资料" : undefined}
          onClick={onMigrate}
          className={cn(
            org.archived ? MODEL_PRIMARY_BUTTON_CLASS : MODEL_OUTLINE_BUTTON_CLASS,
            "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          {org.archived ? `迁移所选资料（${selected.size}）` : "迁移所选资料"}
        </Button>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAEFEC] px-4 py-3.5 dark:border-white/10">
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-[#172A24] dark:text-stone-100">
            <FileText className="h-4 w-4 text-[#7A8B84] dark:text-stone-500" aria-hidden />
            {org.name}资料库
          </h2>
          <span className="inline-flex flex-wrap items-center gap-2 text-[12px] text-[#7A8B84] dark:text-stone-400">
            <span>{org.path}</span>
            <span className="h-3 w-px bg-[#DFE8E2] dark:bg-white/15" aria-hidden />
            <span className="font-medium text-[#556861] dark:text-stone-300">
              {materials.length} 份资料
            </span>
          </span>
        </div>
        {materials.length === 0 ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 px-4 py-8 text-center">
            <span
              className="grid h-11 w-11 place-items-center rounded-full bg-[#F5F8F6] text-[#9AA8A2] dark:bg-white/[0.06] dark:text-stone-500"
              aria-hidden
            >
              <FileText className="h-5 w-5" />
            </span>
            <p className="text-[14px] font-semibold text-[#172A24] dark:text-stone-100">
              暂无资料。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={cn(thClass, "w-[58px] pr-1")}>选择</th>
                  <th className={thClass}>资料名称</th>
                  <th className={thClass}>版本</th>
                  <th className={thClass}>文件大小</th>
                  <th className={thClass}>更新时间</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((material) => {
                  const checked = selected.has(material.id);
                  return (
                    <tr
                      key={material.id}
                      className={cn(
                        trClass,
                        checked &&
                          "bg-[#F7FBF9] hover:bg-[#F3F9F6] dark:bg-[#2C6B56]/10 dark:hover:bg-[#2C6B56]/15",
                      )}
                    >
                      <td className={cn(tdClass, "pr-1")}>
                        <label className="relative inline-flex h-4 w-4 cursor-pointer items-center justify-center align-middle">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onToggle(material.id)}
                            aria-label={`选择 ${material.name}`}
                            className="peer h-4 w-4 cursor-pointer appearance-none rounded-[4px] border border-[#C9D8CF] bg-white transition-colors checked:border-[#2C6B56] checked:bg-[#2C6B56] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2C6B56]/25 dark:border-white/20 dark:bg-white/[0.04] dark:checked:border-[#2C6B56] dark:checked:bg-[#2C6B56]"
                          />
                          <Check
                            className="pointer-events-none absolute h-3 w-3 text-white opacity-0 peer-checked:opacity-100"
                            strokeWidth={3}
                            aria-hidden
                          />
                        </label>
                      </td>
                      <td className={cn(tdClass, "min-w-[180px]")}>
                        <span className="flex items-start gap-2.5">
                          <FileText
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#9AA8A2] dark:text-stone-500"
                            aria-hidden
                          />
                          <span className="min-w-0 break-words">{material.name}</span>
                        </span>
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        <span className="inline-flex h-6 items-center rounded-md bg-[#F5F8F6] px-2 text-[12px] font-medium tabular-nums text-[#556861] dark:bg-white/[0.06] dark:text-stone-300">
                          v{material.version}
                        </span>
                      </td>
                      <td
                        className={cn(
                          tdClass,
                          "whitespace-nowrap text-[13px] tabular-nums text-[#556861] dark:text-stone-300",
                        )}
                        title={`${Number(material.size_bytes || 0).toLocaleString("zh-CN")} 字节`}
                      >
                        {formatSize(material.size_bytes)}
                      </td>
                      <td
                        className={cn(
                          tdClass,
                          "whitespace-nowrap text-[13px] tabular-nums text-[#556861] dark:text-stone-300",
                        )}
                      >
                        {formatDate(material.updated_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
