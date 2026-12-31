"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { cn } from "@/lib/utils";
import {
  ApiError,
  getBundledSkill,
  listBundledSkills,
  removeBundledSkill,
  replaceBundledSkill,
  uploadBundledSkill,
  type BundledSkillDetail,
  type BundledSkillSummary,
} from "@/lib/school-market-admin";
import { SkillPackageFormatHelp } from "@/components/admin/skill-package-format-help";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INFO_NOTE_CLASS,
  MODEL_LINK_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
} from "@/components/admin/models/model-ui";

const STATUS_META: Record<string, { label: string; tone: "green" | "amber" | "gray" }> = {
  published: { label: "已发布", tone: "green" },
  changed: { label: "待发布", tone: "amber" },
  unpublished: { label: "未发布", tone: "gray" },
};

function languageLabel(language: string) {
  return language === "powershell" ? "PowerShell（需要 Windows）" : "JavaScript";
}

export function ExpertBundledSkills({
  expertId,
  revision,
  onRevisionChange,
}: {
  expertId: string;
  revision: number;
  onRevisionChange: (revision: number) => void;
}) {
  const [skills, setSkills] = useState<BundledSkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<BundledSkillSummary | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [viewId, setViewId] = useState("");
  const [detail, setDetail] = useState<BundledSkillDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingAction = useRef<{ kind: "upload" } | { kind: "replace"; skillId: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSkills(await listBundledSkills(expertId));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载随包技能失败");
    } finally {
      setLoading(false);
    }
  }, [expertId]);

  useEffect(() => {
    void load();
  }, [load]);

  function chooseFile(action: { kind: "upload" } | { kind: "replace"; skillId: string }) {
    pendingAction.current = action;
    if (inputRef.current) {
      inputRef.current.value = "";
      inputRef.current.click();
    }
  }

  async function handleFile(file?: File) {
    const action = pendingAction.current;
    if (!action || !file) return;
    setBusy(action.kind === "upload" ? "upload" : "replace:" + action.skillId);
    setError("");
    setNotice("");
    try {
      const result = action.kind === "upload"
        ? await uploadBundledSkill(expertId, file, revision)
        : await replaceBundledSkill(expertId, action.skillId, file, revision);
      if (result.revision !== revision) onRevisionChange(result.revision);
      await load();
      setNotice(result.repeated ? "内容未变化，保持当前随包技能。" : action.kind === "upload" ? "随包技能已添加。" : "随包技能已替换。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "随包技能上传失败，请检查 ZIP 后重试");
    } finally {
      setBusy(null);
      pendingAction.current = null;
    }
  }

  async function openDetail(skillId: string) {
    setViewId(skillId);
    setDetail(null);
    setDetailError("");
    setViewOpen(true);
    setDetailLoading(true);
    try {
      setDetail(await getBundledSkill(expertId, skillId));
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : "加载随包技能详情失败");
    } finally {
      setDetailLoading(false);
    }
  }

  async function removeSkill() {
    if (!removeTarget) return;
    setBusy("remove:" + removeTarget.skill_id);
    setError("");
    setNotice("");
    try {
      const result = await removeBundledSkill(expertId, removeTarget.skill_id, revision);
      if (result.revision !== revision) onRevisionChange(result.revision);
      setRemoveTarget(null);
      await load();
      setNotice("随包技能已移除。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "移除随包技能失败");
    } finally {
      setBusy(null);
    }
  }

  const viewSkill = detail ?? skills.find((skill) => skill.skill_id === viewId);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-[#7A8B84] dark:text-stone-400">
          随当前专家一起发布和安装的技能包
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className={cn(MODEL_OUTLINE_BUTTON_CLASS, "h-8 rounded-full px-3.5 text-[12px]")}
            disabled={busy !== null}
            onClick={() => void load()}
          >
            <RefreshCw className={cn("mr-1 h-3.5 w-3.5", loading && "animate-spin")} aria-hidden />
            刷新
          </Button>
          <Button
            type="button"
            className="h-8 rounded-full bg-[#2C6B56] px-3.5 text-[12px] text-white hover:bg-[#245A42]"
            disabled={busy !== null}
            onClick={() => chooseFile({ kind: "upload" })}
          >
            <Upload className="mr-1 h-3.5 w-3.5" aria-hidden />
            {busy === "upload" ? "上传中…" : "上传技能 ZIP"}
          </Button>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void handleFile(file);
        }}
      />

      <SkillPackageFormatHelp bundled />

      {error && (
        <div className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-[12.5px]", MODEL_ERROR_NOTE_CLASS)}>
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}
      {notice && (
        <div className={cn("rounded-lg border px-3 py-2 text-[12.5px]", MODEL_INFO_NOTE_CLASS)}>{notice}</div>
      )}

      {loading && skills.length === 0 ? (
        <p className="flex items-center gap-2 py-4 text-[12.5px] text-[#7A8B84] dark:text-stone-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          正在加载随包技能…
        </p>
      ) : skills.length === 0 ? (
        <div className="flex items-center gap-2 rounded-[8px] border border-dashed border-[#DFE8E2] bg-[#F8FAF9] px-3.5 py-3 text-[12.5px] text-[#556861] dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400">
          尚未添加随包技能。
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {skills.map((skill) => {
            const status = STATUS_META[skill.status] ?? STATUS_META.unpublished;
            const acting = busy === "replace:" + skill.skill_id || busy === "remove:" + skill.skill_id;
            return (
              <div
                key={skill.skill_id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-[10px] border border-[#EAEFEC] bg-[#F8FAF9] px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-medium text-[#172A24] dark:text-stone-100">
                      {skill.name}
                    </span>
                    <Chip tone={status.tone}>{status.label}</Chip>
                  </div>
                  <p className="mt-1 text-[12px] text-[#7A8B84] dark:text-stone-400">
                    标识 {skill.skill_id} · 动作 {skill.actions_count} 个 · 资源 {skill.resources_count} 个
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void openDetail(skill.skill_id)}
                    className={cn("inline-flex items-center gap-1 text-[13px] font-medium", MODEL_LINK_CLASS)}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden />
                    查看
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => chooseFile({ kind: "replace", skillId: skill.skill_id })}
                    className={cn("inline-flex items-center gap-1 text-[13px] font-medium disabled:opacity-50", MODEL_LINK_CLASS)}
                  >
                    {acting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                    替换
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => setRemoveTarget(skill)}
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-[#92382F] hover:underline disabled:opacity-50 dark:text-[#E29A93]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    移除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={viewOpen} onOpenChange={(open) => { if (!open) { setViewOpen(false); setDetail(null); } }}>
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>随包技能：{viewSkill?.name ?? viewId}</DialogTitle>
            <DialogDescription>
              标识 {viewId}{viewSkill ? ` · 版本 ${viewSkill.version}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detailLoading ? (
            <p className="flex items-center gap-2 py-6 text-sm text-[#7A8B84] dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在读取技能内容…
            </p>
          ) : detailError ? (
            <div className={cn("rounded-lg border px-3 py-2 text-[12.5px]", MODEL_ERROR_NOTE_CLASS)}>{detailError}</div>
          ) : detail ? (
            <div className="flex flex-col gap-4 text-[13px]">
              <div className={cn("rounded-lg border px-3.5 py-3 text-[12.5px] leading-relaxed", MODEL_INFO_NOTE_CLASS)}>
                文件格式通过；脚本仅在管理服务端做静态校验，未在本机验证实际执行效果，需在桌面任务中验收。
                {detail.actions.some((action) => action.language === "powershell") ? " 包含 PowerShell 动作，运行需要 Windows 环境。" : ""}
              </div>
              <div>
                <h3 className="mb-1.5 text-[13px] font-semibold text-[#172A24] dark:text-stone-100">SKILL.md</h3>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[#EAEFEC] bg-[#F8FAF9] p-3 text-[12px] leading-relaxed text-[#34424A] dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-300">
                  {detail.skill_md || "（无正文）"}
                </pre>
              </div>
              <div>
                <h3 className="mb-1.5 text-[13px] font-semibold text-[#172A24] dark:text-stone-100">脚本动作</h3>
                {detail.actions.length ? (
                  <ul className="flex flex-col gap-2">
                    {detail.actions.map((action, index) => (
                      <li key={action.id + index} className="rounded-lg border border-[#EAEFEC] px-3 py-2 dark:border-white/10">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[#172A24] dark:text-stone-100">{action.id}</span>
                          <Chip tone={action.language === "powershell" ? "amber" : "sky"}>{languageLabel(action.language)}</Chip>
                        </div>
                        {action.description ? (
                          <p className="mt-1 text-[12px] text-[#556861] dark:text-stone-400">{action.description}</p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12px] text-[#7A8B84] dark:text-stone-400">无脚本动作。</p>
                )}
              </div>
              <div>
                <h3 className="mb-1.5 text-[13px] font-semibold text-[#172A24] dark:text-stone-100">资源文件</h3>
                {detail.resources.length ? (
                  <ul className="flex flex-col gap-1 rounded-lg border border-[#EAEFEC] bg-[#F8FAF9] px-3 py-2 text-[12px] text-[#556861] dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400">
                    {detail.resources.map((name) => <li key={name}>resources/{name}</li>)}
                  </ul>
                ) : (
                  <p className="text-[12px] text-[#7A8B84] dark:text-stone-400">无资源文件。</p>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => { if (!open) setRemoveTarget(null); }}
        title={removeTarget ? `移除随包技能「${removeTarget.name}」？` : "移除随包技能？"}
        description="仅从当前草稿移除；已发布专家继续使用原发布包，点击“发布更新”后才生效。"
        confirmText="移除"
        destructive
        busy={busy !== null}
        variant="admin"
        onConfirm={() => void removeSkill()}
      />
    </div>
  );
}
