"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SchoolRoleMembers } from "@/components/admin/school-role-members";
import { cachedOrgContext } from "@/lib/org-context";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  ApiError,
  getConnector,
  getConnectorRoleGrants,
  grantConnectorRole,
  revokeConnectorRole,
  setConnectorStatus,
} from "@/lib/school-market-admin";
import {
  Chip,
  MODEL_DANGER_BUTTON_CLASS,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_LINK_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type {
  ConnectorRoleGrantEntry,
} from "@/types/connector";
import type { ConnectorRecord } from "@/lib/school-market-admin";

/**
 * A03-04 连接器授权（编辑开放范围）。
 *
 * 学校启停、学校状态、角色使用授权三段；数据来自 /connectors 接口。
 */
export function ConnectorAuthView({
  connectorId,
  onBack,
}: {
  connectorId: string;
  onBack: () => void;
}) {
  const orgName = cachedOrgContext()?.tenant_name || "本校";
  const [connector, setConnector] = useState<ConnectorRecord | null>(null);
  const [grants, setGrants] = useState<ConnectorRoleGrantEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [busy, setBusy] = useState(false);
  /** 正在操作的角色 ref */
  const [roleBusy, setRoleBusy] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<ConnectorRoleGrantEntry | null>(
    null,
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [detail, rows] = await Promise.all([
        getConnector(connectorId),
        getConnectorRoleGrants(connectorId),
      ]);
      setConnector(detail);
      setGrants(rows);
      setPageError("");
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "加载连接器授权失败");
    } finally {
      setLoading(false);
    }
  }, [connectorId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleToggle(next: boolean) {
    if (!connector) return;
    setBusy(true);
    try {
      const updated = await setConnectorStatus(connector.id, next, connector.revision);
      setConnector(updated);
      setConfirmStop(false);
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "启停失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function handleGrant(entry: ConnectorRoleGrantEntry) {
    setRoleBusy(entry.ref);
    try {
      await grantConnectorRole(connectorId, entry.ref);
      await load();
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "开放角色失败，请稍后重试");
    } finally {
      setRoleBusy(null);
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    const target = revokeTarget;
    setRoleBusy(target.ref);
    try {
      await revokeConnectorRole(connectorId, target.ref);
      setRevokeTarget(null);
      await load();
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "撤回授权失败，请稍后重试");
    } finally {
      setRoleBusy(null);
    }
  }

  if (loading && !connector) {
    return (
      <div className="flex flex-col gap-4">
        <div className={cn("skeleton-block h-9 w-40 rounded-lg", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-56 rounded-xl", MODEL_SKELETON_CLASS)} />
      </div>
    );
  }

  if (!connector) {
    return (
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          返回连接器列表
        </button>
        <Panel>
          <div
            className={cn(
              "flex items-start gap-2 p-4 text-[13px]",
              MODEL_ERROR_NOTE_CLASS,
            )}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {pageError || "连接器不存在或已被删除"}
          </div>
        </Panel>
      </div>
    );
  }

  const enabled = connector.enabled;
  const accessLabel =
    connector.last_test_success == null
      ? "未测试"
      : connector.last_test_success
        ? "连接成功"
        : "连接失败";

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        返回连接器列表
      </button>

      <div>
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          {connector.name}
        </h1>
        <p className="mt-0.5 text-[12px] text-[#7A8B84] dark:text-stone-400">
          {connector.mode === "http" ? "只读连接器" : "MCP 连接器"} · {accessLabel}
        </p>
      </div>

      {pageError ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-[13px]",
            MODEL_ERROR_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{pageError}</span>
        </div>
      ) : null}

      <Panel>
        <div className="px-5 pb-[18px] pt-1">
          <Section title="学校启停">
            <FieldRow label="学校启停">
              <Button
                type="button"
                variant="outline"
                className={cn(
                  enabled ? MODEL_DANGER_BUTTON_CLASS : MODEL_PRIMARY_BUTTON_CLASS,
                  "h-[34px] rounded-[17px] px-4 text-[13px]",
                )}
                disabled={busy}
                onClick={() => {
                  if (enabled) setConfirmStop(true);
                  else void handleToggle(true);
                }}
              >
                {busy ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
                ) : null}
                {enabled ? "停用连接器" : "启用连接器"}
              </Button>
              {enabled && connector.pending && <Button type="button" className={cn(MODEL_PRIMARY_BUTTON_CLASS, "ml-2 h-[34px] rounded-[17px] px-4 text-[13px]")}
                disabled={busy} onClick={() => void handleToggle(true)}>发布更新</Button>}
            </FieldRow>
          </Section>

          <Section title="学校状态">
            <FieldRow
              label="学校状态"
              hint={
                enabled
                  ? "启用状态下，仅已授权角色可在本校使用此连接器。"
                  : "学校已停用此连接器。启用前可查看角色授权，开放与撤回暂不可用。"
              }
            >
              {enabled ? (
                <Chip tone="green">已启用</Chip>
              ) : (
                <Chip tone="gray">已停用</Chip>
              )}
            </FieldRow>
          </Section>

          <Section title="角色使用授权" last>
            <p className="mb-2 text-[12px] text-[#7A8B84] dark:text-stone-400">
              适用范围：{orgName}。按校级角色控制此连接器的使用。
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
          </Section>
        </div>
      </Panel>

      <SchoolRoleMembers onChanged={load} />

      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title={`停用${connector.name}？`}
        description="停用后，本校所有角色的下一次使用请求都会被拒绝。已保存的角色授权会保留。"
        confirmText="停用连接器"
        destructive
        busy={busy}
        variant="admin"
        onConfirm={() => void handleToggle(false)}
      />

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        title={
          revokeTarget
            ? `撤回${revokeTarget.name || revokeTarget.ref}的开放授权？`
            : "撤回角色授权？"
        }
        description={
          revokeTarget
            ? `撤回后，${revokeTarget.name || revokeTarget.ref}成员下一次使用该连接器时将被拒绝。其他角色授权保持原样。`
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

function Section({
  title,
  last = false,
  children,
}: {
  title: string;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "py-4",
        last ? "border-b-0" : "border-b border-[#EAEFEC] dark:border-white/10",
      )}
    >
      <h2 className="mb-2.5 text-[14px] font-bold text-[#172A24] dark:text-stone-100">
        {title}
      </h2>
      <div>{children}</div>
    </section>
  );
}

function FieldRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-4 py-2">
      <span className="w-24 shrink-0 text-[12px] leading-8 text-[#556861] dark:text-stone-400">
        {label}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-8 items-center">{children}</div>
        {hint ? (
          <p className="mt-0.5 text-[11px] leading-relaxed text-[#7A8B84] dark:text-stone-400">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
