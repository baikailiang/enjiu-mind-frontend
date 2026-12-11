"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ApiError,
  getAdminSkill,
  getSkillRoleGrants,
  setAdminSkillStatus,
} from "@/lib/api";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { SkillAdminRecord, SkillRoleGrantEntry } from "@/types/skill-admin";

/** A05-04 技能详情：状态总览 + 只读角色使用状态。 */
export function SkillDetailView({
  skillId,
  onBack,
  onOpenVersions,
  onOpenAuth,
  onChanged,
}: {
  skillId: number;
  onBack: () => void;
  onOpenVersions: () => void;
  onOpenAuth: () => void;
  onChanged: () => void;
}) {
  const [skill, setSkill] = useState<SkillAdminRecord | null>(null);
  const [grants, setGrants] = useState<SkillRoleGrantEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [detail, rows] = await Promise.all([
        getAdminSkill(skillId),
        getSkillRoleGrants(skillId),
      ]);
      setSkill(detail);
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
    setBusy(true);
    setError("");
    try {
      setSkill(await setAdminSkillStatus(skillId, enabled));
      setConfirmStop(false);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "启停失败，请稍后重试");
    } finally {
      setBusy(false);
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
          {skill.enabled ? (
            <Button
              type="button"
              className="h-[34px] rounded-[17px] bg-[#92382F] px-4 text-[13px] text-white hover:bg-[#7E2E26] disabled:opacity-60 dark:bg-[#92382F] dark:hover:bg-[#7E2E26]"
              disabled={busy}
              onClick={() => setConfirmStop(true)}
            >
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
              停用技能
            </Button>
          ) : (
            <Button
              type="button"
              className={cn(
                MODEL_PRIMARY_BUTTON_CLASS,
                "h-[34px] rounded-[17px] px-4 text-[13px]",
              )}
              disabled={busy}
              onClick={() => void toggle(true)}
            >
              启用技能
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className={cn(
              MODEL_OUTLINE_BUTTON_CLASS,
              "h-[34px] rounded-[17px] px-4 text-[13px]",
            )}
            onClick={onOpenAuth}
          >
            编辑开放范围
          </Button>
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
              value={`v${skill.version.replace(/^v/i, "")}（${
                skill.enabled ? "已启用" : "已停用"
              }）`}
            />
            <StatusText label="导入状态" value={skill.import_label} />
            <StatusText label="学校启用" value={skill.enabled ? "已启用" : "已停用"} />
            <StatusText
              label="开放角色"
              value={skill.roles.length > 0 ? skill.roles.join("、") : "未开放"}
            />
          </div>
          <p className="mt-3 text-[11px] text-[#7A8B84] dark:text-stone-400">
            成员须具备已授权的角色，且学校启用有效。版本按当前启用版本生效。
          </p>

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
        confirmText="停用技能"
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
