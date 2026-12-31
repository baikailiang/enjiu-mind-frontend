"use client";

import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { Chip, MODEL_LINK_CLASS } from "@/components/admin/models/model-ui";
import type { EnterpriseState } from "@/lib/school-market-admin";

export function EnterpriseUploadStatus({
  enterprise,
  version,
}: {
  enterprise: EnterpriseState;
  version: string;
}) {
  if (enterprise.enterprise_status === "uploaded" && enterprise.enterprise_version === version) {
    return <Chip tone="green">已上传广场</Chip>;
  }
  if (enterprise.enterprise_status === "outdated") {
    return <Chip tone="amber">待更新</Chip>;
  }
  if (enterprise.enterprise_status === "failed") {
    return <Chip tone="rose">上传失败</Chip>;
  }
  return <Chip tone="gray">未上传</Chip>;
}

export function EnterpriseUploadAction({
  enterprise,
  version,
  canUpload,
  busy,
  onUpload,
  hideWhenUploaded = false,
}: {
  enterprise: EnterpriseState;
  version: string;
  canUpload: boolean;
  busy: boolean;
  onUpload: () => void;
  hideWhenUploaded?: boolean;
}) {
  if (!canUpload) return null;
  const uploaded = enterprise.enterprise_status === "uploaded" && enterprise.enterprise_version === version;
  if (uploaded) {
    if (hideWhenUploaded) return null;
    return (
      <span
        className="text-[12px] text-[#17654E] dark:text-[#BFD1CA]"
        title={enterprise.enterprise_uploaded_at ? `上传时间：${enterprise.enterprise_uploaded_at}` : undefined}
      >
        已上传广场
      </span>
    );
  }
  const label =
    enterprise.enterprise_status === "outdated"
      ? "更新广场"
      : enterprise.enterprise_status === "failed"
        ? "重试上传"
        : "上传广场";
  return (
    <button
      type="button"
      disabled={busy}
      title={enterprise.enterprise_status === "failed" ? enterprise.enterprise_error || undefined : undefined}
      onClick={onUpload}
      className={cn(
        "inline-flex items-center gap-1 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50",
        MODEL_LINK_CLASS,
      )}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
      {busy ? "上传中…" : label}
    </button>
  );
}
