"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { cn } from "@/lib/utils";
import {
  ApiError,
  getAdminSkill,
  getSkillRoleGrants,
  setAdminSkillStatus,
  updateSkillCategory,
  uploadSchoolMarketItem,
  SKILL_CATEGORY_OPTIONS,
} from "@/lib/school-market-admin";
import { EnterpriseUploadAction } from "@/components/admin/enterprise-upload-action";
import {
  Chip,
  MODEL_DANGER_BUTTON_CLASS,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { SkillAdminRecord } from "@/lib/school-market-admin";
import type { SkillRoleGrantEntry } from "@/types/skill-admin";

/** A05-04 技能详情：状态总览 + 只读角色使用状态。 */
export function SkillDetailView({
  skillId,
  onBack,
  onOpenVersions,
  onOpenAuth,
  onImportVersion,
  onChanged,
}: {
  skillId: string;
  onBack: () => void;
  onOpenVersions: () => void;
  onOpenAuth: () => void;
  onImportVersion: () => void;
  onChanged: () => void;
}) {
  const [skill, setSkill] = useState<SkillAdminRecord | null>(null);
  const [grants, setGrants] = useState<SkillRoleGrantEntry[]>([]);
  const [category, setCategory] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [detail, rows] = await Promise.all([
        getAdminSkill(skillId),
        getSkillRoleGrants(skillId),
      ]);
      setSkill(detail);
      setCategory(detail.category || "");
      setGrants(rows);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载技能详情失败");
    } finally {
      setLoading(false);
    }
  }, [skillId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(enabled: boolean) {
    if (!skill) return;
    setBusy(true);
    setError("");
    try {
      setSkill(await setAdminSkillStatus(skillId, enabled, skill.revision));
      setConfirmStop(false);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "启停失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function saveCategory() {
    if (!skill || savingCategory) return;
    setSavingCategory(true);
    setError("");
    try {
      const updated = await updateSkillCategory(skillId, category, skill.revision);
      setSkill(updated);
      setCategory(updated.category || "");
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存分类失败，请稍后重试");
    } finally {
      setSavingCategory(false);
    }
  }

  async function uploadEnterprise() {
    if (!skill || uploading) return;
    setUploading(true);
    setError("");
    try {
      const state = await uploadSchoolMarketItem(skillId);
      setSkill((current) => (current ? { ...current, ...state } : current));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "上传广场失败，请稍后重试");
    } finally {
      setUploading(false);
    }
  }

  if (loading && !skill) {
    return (
      <div className="flex flex-col gap-4">
        <div className={cn("skeleton-block h-9 w-40 rounded-lg", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-56 rounded-xl", MODEL_SKELETON_CLASS)} />
      </div>
    );
  }

  if (!skill) {
    return (
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          返回技能列表
        </button>
        <Panel>
          <div
            className={cn(
              "flex items-start gap-2 p-4 text-[13px]",
              MODEL_ERROR_NOTE_CLASS,
            )}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error || "技能不存在或已被删除"}
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        返回技能列表
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          {skill.name}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <EnterpriseUploadAction
            enterprise={skill}
            version={skill.version}
            canUpload={skill.enabled && !skill.pending}
            busy={uploading}
            onUpload={() => void uploadEnterprise()}
          />
          {skill.enabled && skill.pending && <Button type="button" className={cn(MODEL_PRIMARY_BUTTON_CLASS, "h-[34px] rounded-[17px] px-4 text-[13px]")}
            disabled={busy} onClick={() => void toggle(true)}>发布更新</Button>}
          {skill.enabled ? (
            <Button
              type="button"
              variant="outline"
              className={cn(
                MODEL_DANGER_BUTTON_CLASS,
                "h-[34px] rounded-[17px] px-4 text-[13px]",
              )}
              disabled={busy}
              onClick={() => setConfirmStop(true)}
            >
              停用
            </Button>
          ) : (
            <Button type="button" variant="outline" className={cn(MODEL_OUTLINE_BUTTON_CLASS, "h-[34px] rounded-[17px] px-4 text-[13px]")}
              disabled={busy || !skill.has_package}
              title={!skill.has_package ? "请先导入技能包" : undefined}
              onClick={() => void toggle(true)}>启用</Button>
          )}
          <Button type="button" variant="outline" className={cn(MODEL_OUTLINE_BUTTON_CLASS, "h-[34px] rounded-[17px] px-4 text-[13px]")}
            onClick={onOpenAuth}>编辑开放范围</Button>
          <Button type="button" variant="outline" className={cn(MODEL_OUTLINE_BUTTON_CLASS, "h-[34px] rounded-[17px] px-4 text-[13px]")}
            onClick={onImportVersion}>导入新版本</Button>
        </div>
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

      <Panel>
        <div className="p-[18px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">
              技能状态
            </h2>
            <button
              type="button"
              onClick={onOpenVersions}
              className="text-[12.5px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
            >
              查看版本记录
            </button>
          </div>

          <div className="mt-3 grid gap-x-10 gap-y-4 sm:grid-cols-2">
            <StatusText
              label="当前版本"
              value={skill.version ? `v${skill.version.replace(/^v/i, "")}` : "未发布"}
            />
            <StatusText label="导入状态" value={skill.import_label} />
            <StatusText label="学校启用" value={skill.enabled ? "已启用" : "已停用"} />
            <StatusText
              label="开放角色"
              value={skill.roles.length > 0 ? skill.roles.join("、") : "未开放"}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-[#EAEFEC] pt-4 dark:border-white/10">
            <label className="flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-[320px]">
              <span className="text-[12px] text-[#7A8B84] dark:text-stone-400">分类（选填）</span>
              <Input
                list="skill-detail-category-options"
                value={category}
                maxLength={40}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="如：人才培养、教学设计、质量管理"
                className={cn(MODEL_INPUT_CLASS, "h-9 rounded-[8px] px-[11px] text-[13px]")}
              />
              <datalist id="skill-detail-category-options">
                {SKILL_CATEGORY_OPTIONS.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
            </label>
            <Button
              type="button"
              variant="outline"
              className={cn(MODEL_OUTLINE_BUTTON_CLASS, "h-[34px] rounded-[17px] px-4 text-[13px]")}
              disabled={savingCategory || category.trim() === (skill.category || "")}
              onClick={() => void saveCategory()}
            >
              {savingCategory ? "保存中…" : "保存分类"}
            </Button>
          </div>

          <div className="mt-4 border-t border-[#EAEFEC] pt-4 dark:border-white/10">
            <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">
              角色使用授权
            </h2>
            {grants.length === 0 ? (
              <p className="py-4 text-center text-[12.5px] text-[#7A8B84] dark:text-stone-400">
                角色数据尚未接入，暂无法授权。
              </p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th className={thClass}>角色</th>
                      <th className={thClass}>角色使用授权</th>
                      <th className={thClass}>当前使用状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grants.map((entry) => (
                      <tr key={entry.ref} className={trClass}>
                        <td className={cn(tdClass, "text-[13px]")}>
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="text-[#172A24] dark:text-stone-100">
                              {entry.name || entry.ref}
                            </span>
                            {entry.missing ? (
                              <Chip tone="gray">角色已不可用</Chip>
                            ) : null}
                          </span>
                        </td>
                        <td className={cn(tdClass, "whitespace-nowrap")}>
                          {entry.granted ? (
                            <Chip tone="green">已授权</Chip>
                          ) : (
                            <Chip tone="gray">未授权</Chip>
                          )}
                        </td>
                        <td className={cn(tdClass, "whitespace-nowrap")}>
                          {entry.granted && skill.enabled ? (
                            <Chip tone="green">可使用</Chip>
                          ) : (
                            <Chip tone="gray">暂不可用</Chip>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Panel>

      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title={`停用「${skill.name}」？`}
        description="停用后，本校所有角色的下一次调用都会被拒绝。已保存的角色授权与版本记录会保留。"
        confirmText="停用"
        destructive
        busy={busy}
        variant="admin"
        onConfirm={() => void toggle(false)}
      />

    </div>
  );
}

function StatusText({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-[#7A8B84] dark:text-stone-400">{label}</div>
      <div className="mt-1 text-[13px] font-medium text-[#172A24] dark:text-stone-100">
        {value}
      </div>
    </div>
  );
}
