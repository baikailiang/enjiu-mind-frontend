"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  getModelDetail,
  getModelRoleGrants,
  grantModelRole,
  revokeModelRole,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AiModelDetail, ModelRoleGrantEntry } from "@/types/model";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  MODEL_BACK_LINK_CLASS,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_LINK_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tdClass,
  thClass,
  trClass,
  tableClass,
} from "@/components/admin/models/model-ui";
import { useAdminLeafTitle } from "@/components/layout/admin-breadcrumb";

/**
 * A02-04 编辑开放范围（学校侧）。
 *
 * 本页只维护「模型 → 角色」的使用授权；学校启停放在模型详情页。
 */
export function ModelAccessView({
  modelId,
  onBack,
  onChanged,
}: {
  modelId: number;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [model, setModel] = useState<AiModelDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [grants, setGrants] = useState<ModelRoleGrantEntry[]>([]);
  const [grantsLoading, setGrantsLoading] = useState(true);
  const [grantsError, setGrantsError] = useState("");
  /** 正在操作的角色 ref；null = 空闲 */
  const [roleBusy, setRoleBusy] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ModelRoleGrantEntry | null>(null);

  useAdminLeafTitle(model ? `${model.name} · 编辑开放范围` : "编辑开放范围");

  const isEnterprise = model?.source === "enterprise";
  // 企业授权失效时不允许改动角色授权（与原型一致）
  const authorizationInvalid =
    isEnterprise && model?.authorization_status !== "authorized";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setModel(await getModelDetail(modelId));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载授权信息失败");
    } finally {
      setLoading(false);
    }
  }, [modelId]);

  const loadGrants = useCallback(async () => {
    setGrantsLoading(true);
    try {
      setGrants(await getModelRoleGrants(modelId));
      setGrantsError("");
    } catch (err) {
      setGrantsError(err instanceof ApiError ? err.message : "加载角色授权失败");
    } finally {
      setGrantsLoading(false);
    }
  }, [modelId]);

  useEffect(() => {
    void load();
    void loadGrants();
  }, [load, loadGrants]);

  async function handleGrantRole(entry: ModelRoleGrantEntry) {
    setRoleBusy(entry.ref);
    try {
      await grantModelRole(modelId, entry.ref);
      toast.success(`已向「${entry.name || entry.ref}」开放`);
      onChanged();
      await loadGrants();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "开放角色失败，请稍后重试");
    } finally {
      setRoleBusy(null);
    }
  }

  async function handleRevokeConfirmed() {
    if (!revokeTarget) return;
    const target = revokeTarget;
    setRoleBusy(target.ref);
    try {
      await revokeModelRole(modelId, target.ref);
      toast.success(`已撤回「${target.name || target.ref}」的授权`);
      setRevokeTarget(null);
      onChanged();
      await loadGrants();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "撤回授权失败，请稍后重试");
    } finally {
      setRoleBusy(null);
    }
  }

  if (loading && !model) {
    return (
      <div className="flex flex-col gap-4">
        <div className={cn("skeleton-block h-9 w-40 rounded-lg", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-32 rounded-xl", MODEL_SKELETON_CLASS)} />
      </div>
    );
  }

  if (error || !model) {
    return (
      <div className="flex flex-col gap-4">
        <button type="button" onClick={onBack} className={MODEL_BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          返回上一页
        </button>
        <Panel>
          <div
            className={cn(
              "flex items-start gap-2 p-4 text-[13px]",
              MODEL_ERROR_NOTE_CLASS,
            )}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error || "模型不存在或已被删除"}
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className={MODEL_BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden />
        返回上一页
      </button>

      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        {model.name}
      </h1>

      <Panel>
        <div className="px-[18px] py-[14px]">
          <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">
            角色使用授权
          </h2>
          <p className="mt-1 text-[12px] text-[#7A8B84] dark:text-stone-400">
            适用范围：本校。按校级角色授予此模型的使用权限。
          </p>
        </div>
        {grantsError ? (
          <div
            className={cn(
              "flex items-start gap-2 border-t border-[#EAEFEC] px-4 py-3 text-[13px] dark:border-white/10",
              MODEL_ERROR_NOTE_CLASS,
            )}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {grantsError}
          </div>
        ) : grantsLoading && grants.length === 0 ? (
          <div className="space-y-2 border-t border-[#EAEFEC] px-4 py-4 dark:border-white/10">
            {[0, 1].map((index) => (
              <div
                key={index}
                className={cn("skeleton-block h-10 rounded-lg", MODEL_SKELETON_CLASS)}
              />
            ))}
          </div>
        ) : grants.length === 0 ? (
          <div className="border-t border-[#EAEFEC] px-4 py-8 text-center dark:border-white/10">
            <p className="text-[13px] text-[#7A8B84] dark:text-stone-400">
              角色数据尚未接入，暂无法授权。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-[#EAEFEC] dark:border-white/10">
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
                  const granted = entry.granted;
                  const acting = roleBusy === entry.ref;
                  const disabled = authorizationInvalid || roleBusy !== null;
                  return (
                    <tr key={entry.ref} className={trClass}>
                      <td className={cn(tdClass, "text-[13px]")}>
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <span className="text-[#172A24] dark:text-stone-100">
                            {entry.name || entry.ref}
                          </span>
                          {entry.missing ? <Chip tone="gray">角色已不可用</Chip> : null}
                        </span>
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {granted ? (
                          <Chip tone="green">已授权</Chip>
                        ) : (
                          <Chip tone="gray">未授权</Chip>
                        )}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {acting ? (
                          <span className="inline-flex items-center gap-1 text-[13px] text-[#7A8B84] dark:text-stone-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            处理中
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() =>
                              granted
                                ? setRevokeTarget(entry)
                                : void handleGrantRole(entry)
                            }
                            className={cn(
                              "text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50",
                              granted
                                ? "text-[#92382F] hover:underline dark:text-[#E29A93]"
                                : MODEL_LINK_CLASS,
                            )}
                          >
                            {granted ? "撤回授权" : "开放给角色"}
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
      </Panel>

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
            ? `撤回后，${revokeTarget.name || revokeTarget.ref}成员下一次使用${model.name}时将被拒绝；其他角色的授权保持不变。`
            : ""
        }
        confirmText="撤回授权"
        destructive
        busy={roleBusy !== null}
        variant="admin"
        onConfirm={() => void handleRevokeConfirmed()}
      />
    </div>
  );
}
