"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Plus, Search, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { ApiError, importExpertPackage, listExperts, setExpertStatus, uploadSchoolMarketItem } from "@/lib/school-market-admin";
import { EnterpriseUploadAction, EnterpriseUploadStatus } from "@/components/admin/enterprise-upload-action";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  AdminLoading,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { ExpertRecord } from "@/lib/school-market-admin";

const SOURCE_LABEL: Record<string, string> = {
  local: "本校自建",
  preset: "企业预置",
};

/** A04-01 专家列表。 */
export function ExpertListView({
  refreshToken,
  onCreate,
  onConfigure,
  onOpenAuth,
  onImported,
}: {
  refreshToken: number;
  onCreate: () => void;
  onConfigure: (expert: ExpertRecord) => void;
  onOpenAuth: (expert: ExpertRecord) => void;
  onImported: (expert: ExpertRecord) => void;
}) {
  const [experts, setExperts] = useState<ExpertRecord[]>([]);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stopTarget, setStopTarget] = useState<ExpertRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const packageInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setExperts(await listExperts(query || undefined));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载专家列表失败");
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  async function importPackage(file?: File) {
    if (!file || importing) return;
    setImporting(true);
    setError("");
    try {
      const imported = await importExpertPackage(file);
      setKeyword("");
      setQuery("");
      onImported(imported);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "导入专家包失败，请检查文件后重试");
    } finally {
      setImporting(false);
    }
  }

  async function toggle(expert: ExpertRecord, enabled: boolean) {
    setBusyId(expert.id);
    try {
      const updated = await setExpertStatus(expert.id, enabled, expert.revision);
      setExperts((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setStopTarget(null);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "启停失败，请稍后重试");
    } finally {
      setBusyId(null);
    }
  }

  async function uploadEnterprise(expert: ExpertRecord) {
    if (uploadingId) return;
    setUploadingId(expert.id);
    setError("");
    try {
      const state = await uploadSchoolMarketItem(expert.id);
      setExperts((current) =>
        current.map((item) => (item.id === expert.id ? { ...item, ...state } : item)),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "上传广场失败，请稍后重试");
    } finally {
      setUploadingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          专家列表
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={packageInputRef}
            type="file"
            accept=".gz,.tgz,application/gzip"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void importPackage(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            className={cn(MODEL_OUTLINE_BUTTON_CLASS, "h-9 rounded-full px-4 text-[13px]")}
            disabled={importing}
            onClick={() => packageInputRef.current?.click()}
          >
            {importing ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Upload className="mr-1.5 h-4 w-4" aria-hidden />
            )}
            {importing ? "导入中…" : "导入已有专家"}
          </Button>
          <Button
            type="button"
            className={cn(
              MODEL_PRIMARY_BUTTON_CLASS,
              "h-9 rounded-full px-4 text-[13px]",
            )}
            onClick={onCreate}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            新增专家
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-52">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A8B84] dark:text-stone-400"
            aria-hidden
          />
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") setQuery(keyword.trim());
            }}
            placeholder="搜索专家名称"
            aria-label="搜索专家名称"
            className={cn("h-[34px] rounded-full pl-9 text-[12px]", MODEL_INPUT_CLASS)}
          />
        </div>
        <Button
          type="button"
          className={cn(
            MODEL_PRIMARY_BUTTON_CLASS,
            "h-[34px] rounded-full px-4 text-[13px]",
          )}
          onClick={() => setQuery(keyword.trim())}
        >
          搜索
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

      <Panel>
        {loading && experts.length === 0 ? (
          <AdminLoading label="正在加载专家…" className="min-h-[220px]" />
        ) : experts.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-[#172A24] dark:text-stone-100">
              {query ? "无匹配结果" : "暂无专家"}
            </p>
            <p className="max-w-md text-[12.5px] leading-relaxed text-[#7A8B84] dark:text-stone-400">
              {query
                ? "可以修改专家名称，或清除筛选后查看全部专家。"
                : "创建本校专家并配置指令与引用后，即可在此查看、停用与开放。"}
            </p>
            {!query ? (
              <div className="mt-2">
                <Button
                  type="button"
                  className={cn(
                    MODEL_PRIMARY_BUTTON_CLASS,
                    "h-[34px] rounded-full px-4 text-[13px]",
                  )}
                  onClick={onCreate}
                >
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                  新增专家
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>专家名称</th>
                  <th className={thClass}>来源</th>
                  <th className={thClass}>引用资源</th>
                  <th className={thClass}>启用状态</th>
                  <th className={thClass}>开放角色</th>
                  <th className={thClass}>广场状态</th>
                  <th className={thClass}>操作</th>
                </tr>
              </thead>
              <tbody>
                {experts.map((expert) => {
                  const busy = busyId === expert.id;
                  return (
                    <tr key={expert.id} className={trClass}>
                      <td className={tdClass}>
                        <button
                          type="button"
                          onClick={() => onConfigure(expert)}
                          className={cn(
                            "max-w-[320px] truncate text-left text-[13.5px] font-medium",
                            MODEL_LINK_CLASS,
                          )}
                          title={expert.name}
                        >
                          {expert.name}
                        </button>
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                        {SOURCE_LABEL[expert.source] ?? expert.source}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                        {expert.reference_count} 项
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {expert.enabled ? (
                          <Chip tone="green">已启用</Chip>
                        ) : (
                          <Chip tone="gray">已停用</Chip>
                        )}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                        {expert.roles.length > 0 ? expert.roles.join("、") : "未开放"}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        <EnterpriseUploadStatus enterprise={expert} version={expert.version} />
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {busy ? (
                          <span className="inline-flex items-center gap-1 text-[13px] text-[#7A8B84] dark:text-stone-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            处理中
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onConfigure(expert)}
                              className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                            >
                              配置
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenAuth(expert)}
                              className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                            >
                              编辑开放范围
                            </button>
                            <EnterpriseUploadAction
                              enterprise={expert}
                              version={expert.version}
                              canUpload={expert.enabled && !expert.pending}
                              busy={uploadingId === expert.id}
                              hideWhenUploaded
                              onUpload={() => void uploadEnterprise(expert)}
                            />
                            {expert.enabled ? (
                              <>
                              {expert.pending && <button type="button" onClick={() => void toggle(expert, true)}
                                className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}>发布更新</button>}
                              <button
                                type="button"
                                onClick={() => setStopTarget(expert)}
                                className="text-[13px] font-medium text-[#92382F] hover:underline dark:text-[#E29A93]"
                              >
                                停用
                              </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void toggle(expert, true)}
                                className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                              >
                                启用
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-[#EAEFEC] px-4 py-3 text-[12px] text-[#7A8B84] dark:border-white/10 dark:text-stone-400">
          共 {experts.length} 位专家
        </div>
      </Panel>

      <ConfirmDialog
        open={stopTarget !== null}
        onOpenChange={(open) => {
          if (!open) setStopTarget(null);
        }}
        title={stopTarget ? `停用「${stopTarget.name}」？` : "停用专家？"}
        description="停用后，本校所有角色的下一次调用都会被拒绝。已保存的指令、引用与授权记录会保留。"
        confirmText="停用专家"
        destructive
        busy={busyId !== null}
        variant="admin"
        onConfirm={() => {
          if (stopTarget) void toggle(stopTarget, false);
        }}
      />
    </div>
  );
}
