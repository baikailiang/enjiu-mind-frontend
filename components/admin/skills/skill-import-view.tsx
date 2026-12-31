"use client";

import { useRef, useState } from "react";
import { AlertCircle, ArrowLeft, FileArchive, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ApiError, importAdminSkill } from "@/lib/school-market-admin";
import { SkillPackageFormatHelp } from "@/components/admin/skill-package-format-help";
import {
  MODEL_ERROR_NOTE_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  Panel,
} from "@/components/admin/models/model-ui";
import type { SkillAdminRecord } from "@/lib/school-market-admin";

/** A05-02 导入技能：选择 zip 后立即校验并落库。 */
export function SkillImportView({
  skillId,
  onBack,
  onImported,
}: {
  skillId?: string;
  onBack: () => void;
  onImported: (skill: SkillAdminRecord) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    setError("");
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setError("请选择技能包 zip 文件。");
      return;
    }
    setImporting(true);
    try {
      onImported(await importAdminSkill(file, skillId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "导入失败，请稍后重试");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        {skillId ? "返回技能详情" : "返回技能列表"}
      </button>

      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        {skillId ? "导入新版本" : "导入技能"}
      </h1>

      {error ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-[13px]",
            MODEL_ERROR_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}

      <Panel>
        <div className="p-5">
          <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">
            技能包文件
          </h2>
          <p className="mt-1 text-[12px] text-[#556861] dark:text-stone-400">
            ZIP 根目录需包含 SKILL.md，可选 actions.json 与 resources/ 目录。选定文件后校验并保存草稿，启用或发布更新后会同步到桌面端。
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-8">
            <span className="inline-flex min-w-0 items-center gap-2 text-[13px] text-[#556861] dark:text-stone-300">
              <FileArchive
                className="h-4 w-4 shrink-0 text-[#7A8B84] dark:text-stone-400"
                aria-hidden
              />
              <span className="truncate">{fileName || "尚未选择文件"}</span>
            </span>
            <input
              ref={inputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
            <Button
              type="button"
              className={cn(
                MODEL_PRIMARY_BUTTON_CLASS,
                "h-[34px] rounded-[17px] px-4 text-[13px]",
              )}
              disabled={importing}
              onClick={() => inputRef.current?.click()}
            >
              {importing ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
              ) : null}
              {importing ? "校验并导入中…" : "选择文件"}
            </Button>
          </div>

          <SkillPackageFormatHelp className="mt-5" />
        </div>
      </Panel>
    </div>
  );
}
