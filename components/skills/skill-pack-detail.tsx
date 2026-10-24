"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Loader2, Pencil, ShieldAlert, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  disableSkillPack,
  downloadSkillPackZip,
  enableSkillPack,
  getSkillPack,
  listSkillPackFiles,
  setSkillPackScriptPolicy,
  uploadSkillPackAttachment,
} from "@/lib/api";
import type { SkillPackDetail as SkillPackDetailModel, SkillPackFile } from "@/types/skill-pack";
import {
  SKILL_FILE_KIND_LABELS,
  SKILL_RISK_FLAG_LABELS,
  SKILL_RISK_LABELS,
  SKILL_SOURCE_LABELS,
  SKILL_STATUS_LABELS,
} from "@/types/skill-pack";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Chip, type ChipTone, Sheet, SheetField, SheetSection } from "@/components/settings/section-ui";

const STATUS_TONE: Record<string, ChipTone> = {
  enabled: "green",
  pending: "amber",
  disabled: "gray",
};

const RISK_TONE: Record<string, ChipTone> = {
  low: "green",
  medium: "amber",
  high: "rose",
};

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

/**
 * 技能包详情抽屉。
 *
 * 放在右侧抽屉而不是居中弹窗：SKILL.md 正文 + 文件清单都很长，
 * 抽屉整高滚动更接近「翻资料」的体感（与用户 / 角色详情一致）。
 */
export function SkillPackDetailSheet({
  packId,
  open,
  onOpenChange,
  canManage,
  onEdit,
  onDeleted,
  onChanged,
}: {
  packId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  onEdit: (pack: SkillPackDetailModel) => void;
  onDeleted: () => void;
  onChanged: () => void;
}) {
  const [pack, setPack] = useState<SkillPackDetailModel | null>(null);
  const [files, setFiles] = useState<SkillPackFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [attachmentPath, setAttachmentPath] = useState("");
  const attachmentRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (packId === null) return;
    try {
      const [detail, fileList] = await Promise.all([getSkillPack(packId), listSkillPackFiles(packId)]);
      setPack(detail);
      setFiles(fileList.items);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "加载技能包失败");
    }
  }, [packId]);

  useEffect(() => {
    if (!open) {
      setPack(null);
      setFiles(null);
      setAttachmentPath("");
      return;
    }
    void load();
  }, [open, load]);

  async function act(task: () => Promise<unknown>, okText: string) {
    setBusy(true);
    try {
      await task();
      toast.success(okText);
      await load();
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "操作失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      className="sm:w-[560px]"
      title={pack?.display_name || pack?.name || "技能包"}
      subtitle={pack ? `${pack.name} · ${SKILL_SOURCE_LABELS[pack.source_type] ?? pack.source_type}` : undefined}
      headerExtra={
        pack ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Chip tone={STATUS_TONE[pack.status] ?? "gray"}>{SKILL_STATUS_LABELS[pack.status] ?? pack.status}</Chip>
            {pack.requires_authorization ? <Chip tone="amber">需授权</Chip> : null}
            <Chip tone={RISK_TONE[pack.risk_level] ?? "gray"}>风险 {SKILL_RISK_LABELS[pack.risk_level]}</Chip>
          </div>
        ) : undefined
      }
    >
      {!pack ? (
        <div className="flex items-center gap-2 py-6 text-[13px] text-slate-400 dark:text-stone-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          加载中
        </div>
      ) : (
        <div className="space-y-5 [&_h3]:text-[13px] [&_h3]:text-slate-600 dark:[&_h3]:text-stone-300">
          <SheetSection title="用途说明">
            <p className="text-[14px] leading-6 text-slate-700 dark:text-stone-200">
              {pack.description || "—"}
            </p>
          </SheetSection>

          <SheetSection title="开关">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] text-slate-700 dark:text-stone-100">启用技能包</p>
                  <p className="text-[12.5px] text-slate-500 dark:text-stone-400">停用后不会被消费方加载</p>
                </div>
                <Switch
                  checked={pack.status === "enabled"}
                  disabled={!canManage || busy}
                  onCheckedChange={(next) => {
                    if (!canManage) return;
                    void act(
                      () => (next ? enableSkillPack(pack.id) : disableSkillPack(pack.id)),
                      next ? "已启用" : "已停用",
                    );
                  }}
                  aria-label="启用技能包"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-[14px] text-slate-700 dark:text-stone-100">
                    允许执行脚本
                    {pack.script_count > 0 ? <ShieldAlert className="h-3.5 w-3.5 text-amber-500" aria-hidden /> : null}
                  </p>
                  <p className="text-[12.5px] text-slate-500 dark:text-stone-400">
                    {pack.script_count > 0
                      ? `包内有 ${pack.script_count} 个脚本；默认关闭，开启前请先看下面的扫描结果`
                      : "该技能包里没有脚本"}
                  </p>
                </div>
                <Switch
                  checked={pack.scripts_enabled}
                  disabled={!canManage || busy || pack.script_count === 0}
                  onCheckedChange={(next) => {
                    if (!canManage) return;
                    void act(() => setSkillPackScriptPolicy(pack.id, next), next ? "已允许执行脚本" : "已关闭脚本执行");
                  }}
                  aria-label="允许执行脚本"
                />
              </div>
            </div>
          </SheetSection>

          <SheetSection title="SKILL.md 正文">
            <pre className="whitespace-pre-wrap break-words rounded-xl border border-slate-200/70 bg-slate-50 px-3.5 py-3 font-mono text-[13px] leading-6 text-slate-800 dark:border-white/10 dark:bg-white/[0.06] dark:text-stone-100">
              {pack.body || "（读取不到 SKILL.md 内容）"}
            </pre>
          </SheetSection>

          <SheetSection title={`文件清单（${pack.file_count}）`}>
            {files === null ? (
              <p className="text-[12px] text-slate-400 dark:text-stone-500">加载中…</p>
            ) : (
              <div className="space-y-1.5">
                {files.map((file) => (
                  <div key={file.path} className="flex items-start gap-2 py-0.5 text-[13px]">
                    <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-white/10 dark:text-stone-300">
                      {SKILL_FILE_KIND_LABELS[file.kind] ?? file.kind}
                    </span>
                    <span className="min-w-0 flex-1 break-all font-mono leading-5 text-slate-800 dark:text-stone-100">
                      {file.path}
                    </span>
                    {file.risk_flags.map((flag) => (
                      <Chip key={flag} tone="rose">
                        {SKILL_RISK_FLAG_LABELS[flag] ?? flag}
                      </Chip>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </SheetSection>

          {canManage ? (
            <SheetSection title="添加附件">
              <div className="space-y-2">
                <Input
                  value={attachmentPath}
                  onChange={(e) => setAttachmentPath(e.target.value)}
                  placeholder="包内相对路径，如 references/ref.md"
                  className="font-mono text-[13px]"
                />
                <input
                  ref={attachmentRef}
                  type="file"
                  className="block w-full text-[13px] text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-100 file:px-3 file:py-1.5 file:text-[13px] file:text-brand-800 dark:text-stone-300 dark:file:bg-brand-500/20 dark:file:text-brand-200"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    const file = attachmentRef.current?.files?.[0];
                    if (!attachmentPath.trim()) {
                      toast.error("请先填写包内相对路径");
                      return;
                    }
                    if (!file) {
                      toast.error("请先选择文件");
                      return;
                    }
                    void act(async () => {
                      await uploadSkillPackAttachment(pack.id, attachmentPath.trim(), file);
                      if (attachmentRef.current) attachmentRef.current.value = "";
                      setAttachmentPath("");
                    }, "附件已上传");
                  }}
                >
                  <Upload className="mr-1 h-3.5 w-3.5" aria-hidden />
                  上传附件
                </Button>
              </div>
            </SheetSection>
          ) : null}

          <SheetSection title="信息">
            <SheetField label="版本">{pack.version}</SheetField>
            <SheetField label="许可证">{pack.license || "—"}</SheetField>
            <SheetField label="预授权工具">
              <span className="break-all font-mono text-[12.5px]">{pack.allowed_tools || "—"}</span>
            </SheetField>
            <SheetField label="来源">
              <span className="break-all">{pack.source_url || SKILL_SOURCE_LABELS[pack.source_type]}</span>
            </SheetField>
            {pack.requires_authorization ? (
              <SheetField label="授权要求">
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <Chip tone="amber">需授权</Chip>
                  <span className="text-[12.5px] text-slate-600 dark:text-stone-300">
                    {pack.metadata["skillhub.pricing_note"] ||
                      "付费技能，需先在来源平台购买或授权后才能使用"}
                  </span>
                </span>
              </SheetField>
            ) : null}
            {pack.metadata["skillhub.original_name"] ? (
              <SheetField label="原始名称">
                <span className="break-all">{pack.metadata["skillhub.original_name"]}</span>
                <span className="ml-1 text-[12px] text-slate-400 dark:text-stone-500">
                  （含中文，不符合 name 规则，已改用 ASCII slug 作包名）
                </span>
              </SheetField>
            ) : null}
            <SheetField label="更新时间">{formatTime(pack.updated_at)}</SheetField>
          </SheetSection>

          <SheetSection title="操作">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void downloadSkillPackZip(pack.id, pack.name).catch((err) =>
                    toast.error(err instanceof ApiError ? err.message : "导出失败"),
                  )
                }
              >
                <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                导出 zip
              </Button>
              {canManage ? (
                <>
                  <Button type="button" size="sm" variant="outline" onClick={() => onEdit(pack)}>
                    <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden />
                    编辑
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-red-600 hover:text-red-700 dark:text-red-400"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(`确定删除技能包「${pack.name}」吗？`)) return;
                      void act(async () => {
                        const { deleteSkillPack } = await import("@/lib/api");
                        await deleteSkillPack(pack.id);
                        onOpenChange(false);
                        onDeleted();
                      }, "已删除技能包");
                    }}
                  >
                    <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden />
                    删除
                  </Button>
                </>
              ) : null}
            </div>
          </SheetSection>
        </div>
      )}
    </Sheet>
  );
}
