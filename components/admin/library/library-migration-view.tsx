"use client";

import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, FileText, Info, Loader2, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ApiError,
  migrateLibraryMaterials,
  previewLibraryMigration,
} from "@/lib/school-library-admin";
import {
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INFO_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SELECT_CONTENT_CLASS,
  MODEL_SELECT_ITEM_CLASS,
  MODEL_WARN_NOTE_CLASS,
  Panel,
} from "@/components/admin/models/model-ui";
import type {
  LibraryMaterial,
  LibraryMigrationConflict,
  LibraryMigrationResult,
  LibraryOrg,
} from "@/lib/school-library-admin";

function InfoField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-[10px] border border-[#EAEFEC] bg-[#F8FAF9] px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.03]">
      <span className="text-[11px] text-[#7A8B84] dark:text-stone-400">{label}</span>
      <b className="break-words text-[13px] font-medium leading-[1.55] text-[#172A24] dark:text-stone-200">
        {value}
      </b>
    </div>
  );
}

export function LibraryMigrationView({
  source,
  materials,
  activeOrgs,
  initialTargetId,
  onBack,
  onMigrated,
}: {
  source: LibraryOrg;
  materials: LibraryMaterial[];
  activeOrgs: LibraryOrg[];
  initialTargetId?: number;
  onBack: () => void;
  onMigrated: (result: LibraryMigrationResult) => void;
}) {
  const targets = activeOrgs.filter((org) => org.id !== source.id);
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(
    initialTargetId ?? null,
  );
  const targetId = targets.some((org) => org.id === selectedTargetId)
    ? selectedTargetId
    : targets[0]?.id ?? null;
  const target = targets.find((org) => org.id === targetId) ?? null;

  const idsKey = materials.map((material) => material.id).join(",");
  const [conflicts, setConflicts] = useState<LibraryMigrationConflict[]>([]);
  const [checking, setChecking] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewVersion, setPreviewVersion] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const conflictMessage =
    conflicts.length > 0
      ? `目标已存在${conflicts.map((conflict) => `「${conflict.name}」`).join("、")}。` +
        `${materials.length} 份资料仍在${source.name}资料库，请更换目标或取消选择冲突资料。`
      : "";

  useEffect(() => {
    if (targetId == null || !idsKey) {
      setConflicts([]);
      setChecking(false);
      setPreviewError("");
      return;
    }
    let alive = true;
    setChecking(true);
    setPreviewError("");
    previewLibraryMigration({
      source_org_id: source.id,
      target_org_id: targetId,
      material_ids: idsKey.split(",").map(Number),
    })
      .then((result) => {
        if (alive) setConflicts(result.conflicts);
      })
      .catch((err) => {
        if (!alive) return;
        setConflicts([]);
        setPreviewError(
          err instanceof ApiError ? err.message : "检查目标资料库失败，请稍后重试",
        );
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, [source.id, targetId, idsKey, previewVersion]);

  async function confirm() {
    if (targetId == null || checking || conflicts.length > 0 || submitting) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const result = await migrateLibraryMaterials({
        source_org_id: source.id,
        target_org_id: targetId,
        material_ids: idsKey.split(",").map(Number),
      });
      onMigrated(result);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "迁移失败，请重试");
      if (err instanceof ApiError && err.status === 409) {
        setPreviewVersion((value) => value + 1);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        disabled={submitting}
        className="inline-flex w-fit items-center gap-1 text-[13px] text-[#556861] transition-colors hover:text-[#17654E] disabled:cursor-not-allowed disabled:opacity-50 dark:text-stone-400 dark:hover:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        返回资料库
      </button>

      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        迁移资料
      </h1>

      <Panel>
        <div className="p-4 sm:p-[18px]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <InfoField
              label="来源资料库"
              value={`${source.path}${source.archived ? "（已删除）" : ""}`}
            />
            <div className="flex min-w-0 flex-col gap-1 rounded-[10px] border border-[#EAEFEC] bg-[#F8FAF9] px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.03]">
              <span className="text-[11px] text-[#7A8B84] dark:text-stone-400">
                目标资料库
              </span>
              {targets.length > 0 ? (
                <Select
                  value={targetId != null ? String(targetId) : ""}
                  onValueChange={(value) => {
                    setSubmitError("");
                    setSelectedTargetId(Number(value));
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger
                    className={cn(
                      MODEL_INPUT_CLASS,
                      "h-[34px] w-full rounded-[8px] px-3 text-[13px]",
                    )}
                  >
                    <SelectValue placeholder="选择目标资料库" />
                  </SelectTrigger>
                  <SelectContent className={MODEL_SELECT_CONTENT_CLASS}>
                    {targets.map((org) => (
                      <SelectItem
                        key={org.id}
                        value={String(org.id)}
                        className={MODEL_SELECT_ITEM_CLASS}
                      >
                        {org.path}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <b className="text-[13px] font-medium text-[#7A8B84] dark:text-stone-400">
                  暂无可迁移的组织
                </b>
              )}
            </div>
            <InfoField label="迁移资料" value={`${materials.length} 份`} />
          </div>

          <div className="mt-3 flex items-start gap-2.5 rounded-[10px] border border-[#EAEFEC] bg-white px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.02]">
            <FileText
              className="mt-0.5 h-4 w-4 shrink-0 text-[#9AA8A2] dark:text-stone-500"
              aria-hidden
            />
            <p className="min-w-0 break-words text-[13px] leading-[1.7] text-[#556861] dark:text-stone-300">
              {materials.map((material) => `${material.name}（v${material.version}）`).join("、")}
            </p>
          </div>

          {targets.length === 0 ? (
            <div
              className={cn(
                "mt-4 flex items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[12.5px] leading-[1.7]",
                MODEL_WARN_NOTE_CLASS,
              )}
            >
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                暂无可迁移的目标组织。请先创建或恢复其他有效组织后再迁移。
              </span>
            </div>
          ) : previewError ? (
            <div
              className={cn(
                "mt-4 flex items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[12.5px] leading-[1.7]",
                MODEL_ERROR_NOTE_CLASS,
              )}
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                {previewError}
                <button
                  type="button"
                  onClick={() => setPreviewVersion((value) => value + 1)}
                  className={cn("ml-2 font-medium underline", "text-[#92382F] dark:text-rose-300")}
                >
                  重试检查
                </button>
              </span>
            </div>
          ) : conflicts.length > 0 && !checking ? (
            <div
              className={cn(
                "mt-4 flex items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[12.5px] leading-[1.7]",
                MODEL_ERROR_NOTE_CLASS,
              )}
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{conflictMessage}</span>
            </div>
          ) : (
            <div
              className={cn(
                "mt-4 flex items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[12.5px] leading-[1.7]",
                MODEL_INFO_NOTE_CLASS,
              )}
            >
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                确认后资料将移至目标组织。资料版本保留，访问权限按目标资料库判定。
              </span>
            </div>
          )}

          {submitError ? (
            <div
              className={cn(
                "mt-3 flex items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[12.5px] leading-[1.7]",
                MODEL_ERROR_NOTE_CLASS,
              )}
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{submitError}</span>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#EAEFEC] pt-4 dark:border-white/10">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={onBack}
              className={cn(
                MODEL_OUTLINE_BUTTON_CLASS,
                "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              )}
            >
              取消
            </Button>
            {conflicts.length > 0 && !checking ? (
              <Button
                type="button"
                disabled={submitting}
                onClick={onBack}
                className={cn(
                  MODEL_PRIMARY_BUTTON_CLASS,
                  "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                )}
              >
                返回调整
              </Button>
            ) : (
              <Button
                type="button"
                disabled={
                  submitting ||
                  checking ||
                  targetId == null ||
                  !target ||
                  conflicts.length > 0 ||
                  Boolean(previewError)
                }
                onClick={() => void confirm()}
                className={cn(
                  MODEL_PRIMARY_BUTTON_CLASS,
                  "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                )}
              >
                {submitting ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : null}
                {submitting ? "迁移中…" : "确认迁移"}
              </Button>
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}
