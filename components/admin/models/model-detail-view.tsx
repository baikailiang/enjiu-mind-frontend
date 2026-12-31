"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  getModelDetail,
  getModelRoleGrants,
  setSchoolModelStatus,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import type { AiModelDetail, ModelRoleGrantEntry } from "@/types/model";
import {
  AUTHORIZATION_LABEL,
  Chip,
  MODEL_BACK_LINK_CLASS,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  SOURCE_LABEL,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import { useAdminBreadcrumbTitle } from "@/components/layout/admin-breadcrumb";

/**
 * A02-02 模型详情。
 *
 * 这个项目只有学校端：企业模型是平台已授权给本校的模型，详情只回答
 * 「本校能不能用」。启停（本校）在详情页或「编辑开放范围」里完成，
 * 不涉及平台侧管理。
 */
export function ModelDetailView({
  modelId,
  canUpdate,
  onBack,
  onOpenAccess,
  onOpenConfig,
}: {
  modelId: number;
  canUpdate: boolean;
  onBack: () => void;
  onOpenAccess: (id: number) => void;
  onOpenConfig: (id: number) => void;
}) {
  const [model, setModel] = useState<AiModelDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [roleGrants, setRoleGrants] = useState<ModelRoleGrantEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);

  useAdminBreadcrumbTitle(["模型详情", model?.name]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setModel(await getModelDetail(modelId));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载模型详情失败");
    } finally {
      setLoading(false);
    }
  }, [modelId]);

  useEffect(() => {
    void load();
  }, [load]);

  // 已授权角色：独立功能的数据，失败不影响详情本身
  useEffect(() => {
    let alive = true;
    void getModelRoleGrants(modelId)
      .then((rows) => {
        if (alive) setRoleGrants(rows.filter((row) => row.granted));
      })
      .catch(() => {
        if (alive) setRoleGrants([]);
      });
    return () => {
      alive = false;
    };
  }, [modelId]);

  if (loading && !model) {
    return (
      <div className="flex flex-col gap-4">
        <div className={cn("skeleton-block h-9 w-40 rounded-lg", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-40 rounded-xl", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-48 rounded-xl", MODEL_SKELETON_CLASS)} />
      </div>
    );
  }

  if (error || !model) {
    return (
      <div className="flex flex-col gap-4">
        <button type="button" onClick={onBack} className={MODEL_BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          返回模型目录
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

  const isEnterprise = model.source === "enterprise";
  const schoolEnabled = isEnterprise ? Boolean(model.school_enabled) : model.enabled;

  async function handleToggleSchool() {
    if (!model) return;
    const next = !schoolEnabled;
    setBusy(true);
    try {
      await setSchoolModelStatus(model.id, next);
      toast.success(next ? "模型已启用" : "模型已停用");
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "操作失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  /** 停用前二次确认：停用会立刻拒绝本校成员的下一次使用请求 */
  async function handleStopConfirmed() {
    if (!model) return;
    setBusy(true);
    try {
      await setSchoolModelStatus(model.id, false);
      toast.success("模型已停用");
      setConfirmStop(false);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "停用失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className={MODEL_BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden />
        返回模型目录
      </button>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          {model.name}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {isEnterprise ? (
            model.can_govern ? (
              <Button
                type="button"
                variant="outline"
                className={MODEL_OUTLINE_BUTTON_CLASS}
                onClick={() =>
                  schoolEnabled ? setConfirmStop(true) : void handleToggleSchool()
                }
                disabled={busy}
              >
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
                {schoolEnabled ? "停用模型" : "启用模型"}
              </Button>
            ) : null
          ) : model.deploy_type === "local" && canUpdate ? (
            <Button
              type="button"
              variant="outline"
              className={MODEL_OUTLINE_BUTTON_CLASS}
              onClick={() => onOpenConfig(model.id)}
            >
              编辑配置
            </Button>
          ) : null}
          {model.can_govern ? (
            <Button
              type="button"
              variant="outline"
              className={MODEL_OUTLINE_BUTTON_CLASS}
              onClick={() => onOpenAccess(model.id)}
            >
              {isEnterprise ? "编辑开放范围" : "管理启停"}
            </Button>
          ) : null}
        </div>
      </div>

      <Panel>
        <div className="p-[18px]">
          <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">
            模型状态
          </h2>
          <div className="mt-3 grid gap-x-10 sm:grid-cols-2">
            <StatusText
              label="模型来源"
              value={SOURCE_LABEL[model.source]}
              className="border-b border-[#EAEFEC] pb-4 dark:border-white/10"
            />
            <StatusText
              label={isEnterprise ? "企业授权" : "授权状态"}
              value={AUTHORIZATION_LABEL[model.authorization_status]}
              className="border-b border-[#EAEFEC] pb-4 dark:border-white/10"
            />
            <StatusText
              label="学校启用"
              value={schoolEnabled ? "已启用" : "已停用"}
              className="pt-4"
            />
            <StatusText
              label="当前使用状态"
              value={model.effective_enabled ? "可使用" : "不可使用"}
              className="pt-4"
            />
          </div>
        </div>
      </Panel>

      {isEnterprise ? (
        <Panel>
          <div className="px-[18px] py-[14px]">
            <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">
              已授权角色
            </h2>
            <p className="mt-1 text-[12px] text-[#7A8B84] dark:text-stone-400">
              成员须具备已授权的角色，且企业授权与学校启用均有效。
            </p>
          </div>
          {roleGrants.length === 0 ? (
            <div className="border-t border-[#EAEFEC] px-4 py-8 text-center dark:border-white/10">
              <p className="text-[13px] text-[#7A8B84] dark:text-stone-400">
                尚未向任何角色开放。可在「编辑开放范围」中配置。
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-[#EAEFEC] dark:border-white/10">
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th className={thClass}>角色</th>
                    <th className={thClass}>角色使用授权</th>
                    <th className={thClass}>当前使用状态</th>
                  </tr>
                </thead>
                <tbody>
                  {roleGrants.map((entry) => (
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
                        <Chip tone="green">已授权</Chip>
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {model.effective_enabled ? (
                          <Chip tone="green">可使用</Chip>
                        ) : (
                          <Chip tone="gray">不可使用</Chip>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : null}

      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title={model ? `停用${model.name}？` : "停用模型？"}
        description="模型停用后，本校所有成员的下一次使用请求都会被拒绝；企业授权保持不变。"
        confirmText="停用模型"
        destructive
        busy={busy}
        variant="admin"
        onConfirm={() => void handleStopConfirmed()}
      />
    </div>
  );
}

/** 模型状态里的一格：标签在上、纯文本值在下（对照原型 .info-field） */
function StatusText({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-[11px] text-[#7A8B84] dark:text-stone-400">{label}</div>
      <div className="mt-1.5 text-[13.5px] font-medium text-[#172A24] dark:text-stone-100">
        {value}
      </div>
    </div>
  );
}
