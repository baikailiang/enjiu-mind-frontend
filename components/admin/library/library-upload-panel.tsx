"use client";

import { useRef, useState } from "react";
import { AlertCircle, FileText, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ApiError, uploadLibraryMaterial } from "@/lib/school-library-admin";
import {
  MODEL_ERROR_NOTE_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  Panel,
} from "@/components/admin/models/model-ui";
import type { LibraryMaterial } from "@/lib/school-library-admin";

export function LibraryUploadPanel({
  orgId,
  onCancel,
  onUploaded,
}: {
  orgId: number;
  onCancel: () => void;
  onUploaded: (material: LibraryMaterial) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const material = await uploadLibraryMaterial(orgId, file);
      onUploaded(material);
    } catch (err) {
      toast.error("上传失败，请重试");
      setError(err instanceof ApiError ? err.message : "上传失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <div className="flex flex-col gap-4 p-4 sm:p-[18px]">
        <div className="flex items-center gap-2.5">
          <span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-[#EAF3EE] text-[#17654E] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]"
            aria-hidden
          >
            <Upload className="h-4 w-4" />
          </span>
          <p className="text-[13px] leading-[1.7] text-[#556861] dark:text-stone-300">
            上传资料后，资料库列表会显示处理状态。
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          onChange={(event) => {
            const next = event.target.files?.[0] ?? null;
            event.target.value = "";
            setFile(next);
            setError("");
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-dashed border-[#CFDDD5] bg-[#F8FAF9] px-3.5 py-3 dark:border-white/15 dark:bg-white/[0.03]">
          <span
            className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px] text-[#172A24] dark:text-stone-200"
            title={file?.name}
          >
            <FileText
              className={cn(
                "h-4 w-4 shrink-0",
                file ? "text-[#17654E] dark:text-[#BFD1CA]" : "text-[#9AA8A2] dark:text-stone-500",
              )}
              aria-hidden
            />
            <span className="min-w-0 truncate">
              {file ? (
                <>
                  已选 1 份资料：<b className="font-medium">{file.name}</b>
                </>
              ) : (
                <span className="text-[#7A8B84] dark:text-stone-400">未选择文件</span>
              )}
            </span>
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className={cn(
              MODEL_OUTLINE_BUTTON_CLASS,
              "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            选择文件
          </Button>
        </div>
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
        <div className="flex flex-wrap items-center gap-2 border-t border-[#EAEFEC] pt-3.5 dark:border-white/10">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onCancel}
            className={cn(
              MODEL_OUTLINE_BUTTON_CLASS,
              "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={!file || busy}
            onClick={() => void upload()}
            className={cn(
              MODEL_PRIMARY_BUTTON_CLASS,
              "h-[34px] rounded-[17px] px-4 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
            )}
          >
            {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {busy ? "上传中…" : "上传"}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
