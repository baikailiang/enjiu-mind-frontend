"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { SchoolRoleMembers } from "@/components/admin/school-role-members";
import { cachedOrgContext } from "@/lib/org-context";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  ApiError,
  getAdminSkill,
  getSkillRoleGrants,
  grantSkillRole,
  revokeSkillRole,
} from "@/lib/school-market-admin";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_LINK_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { SkillAdminRecord } from "@/lib/school-market-admin";
import type { SkillRoleGrantEntry } from "@/types/skill-admin";

/** A05-05 编辑开放范围：角色使用授权与角色成员管理。 */
export function SkillAuthView({
  skillId,
  title,
  onBack,
  backLabel = "返回技能列表",
}: {
  skillId: string;
  title: string;
  onBack: () => void;
  backLabel?: string;
}) {
  const orgName = cachedOrgContext()?.tenant_name || "本校";
  const [skill, setSkill] = useState<SkillAdminRecord | null>(null);
  const [grants, setGrants] = useState<SkillRoleGrantEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [roleBusy, setRoleBusy] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<SkillRoleGrantEntry | null>(null);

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
      setError(err instanceof ApiError ? err.message : "加载技能授权失败");
    } finally {
      setLoading(false);
    }
  }, [skillId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleGrant(entry: SkillRoleGrantEntry) {
    setRoleBusy(entry.ref);
    setError("");
    try {
      await grantSkillRole(skillId, entry.ref);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "开放角色失败，请稍后重试");
    } finally {
      setRoleBusy(null);
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    const target = revokeTarget;
    setRoleBusy(target.ref);
    setError("");
    try {
      await revokeSkillRole(skillId, target.ref);
      setRevokeTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "撤回授权失败，请稍后重试");
    } finally {
      setRoleBusy(null);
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
          {backLabel}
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

  const enabled = skill.enabled;

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        {backLabel}
      </button>

      <div>
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          {title}
        </h1>
        <p className="mt-0.5 text-[12px] text-[#7A8B84] dark:text-stone-400">
          本校技能 · {skill.version ? `当前版本 v${skill.version.replace(/^v/i, "")}` : "未发布"}
        </p>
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
          <section>
            <h2 className="text-[14px] font-bold text-[#172A24] dark:text-stone-100">
              角色使用授权
            </h2>
            <p className="mt-1 mb-2 text-[12px] text-[#7A8B84] dark:text-stone-400">
              适用范围：{orgName}。按校级角色控制此技能的使用。
            </p>
            {grants.length === 0 ? (
              <p className="py-4 text-center text-[12.5px] text-[#7A8B84] dark:text-stone-400">
                角色数据尚未接入，暂无法授权。
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th className={thClass}>角色</th>
                      <th className={thClass}>使用授权</th>
                      <th className={thClass}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grants.map((entry) => {
                      const acting = roleBusy === entry.ref;
                      return (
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
                            {acting ? (
                              <span className="inline-flex items-center gap-1 text-[13px] text-[#7A8B84] dark:text-stone-400">
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  aria-hidden
                                />
                                处理中
                              </span>
                            ) : entry.granted ? (
                              <button
                                type="button"
                                disabled={!enabled || roleBusy !== null}
                                onClick={() => setRevokeTarget(entry)}
                                className="text-[13px] font-medium text-[#92382F] hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#E29A93]"
                              >
                                撤回授权
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!enabled || roleBusy !== null}
                                onClick={() => void handleGrant(entry)}
                                className={cn(
                                  "text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50",
                                  MODEL_LINK_CLASS,
                                )}
                              >
                                开放给角色
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </Panel>

      <SchoolRoleMembers onChanged={load} />

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        title={
          revokeTarget
            ? `撤回${revokeTarget.name || revokeTarget.ref}的授权？`
            : "撤回角色授权？"
        }
        description={
          revokeTarget
            ? `撤回后，${revokeTarget.name || revokeTarget.ref}成员下一次使用该技能时将被拒绝。其他角色授权保持原样。`
            : ""
        }
        confirmText="撤回授权"
        destructive
        busy={roleBusy !== null}
        variant="admin"
        onConfirm={() => void handleRevoke()}
      />
    </div>
  );
}
