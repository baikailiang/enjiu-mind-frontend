"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ApiError, listAdminSkills, setAdminSkillStatus, uploadSchoolMarketItem } from "@/lib/school-market-admin";
import { EnterpriseUploadAction, EnterpriseUploadStatus } from "@/components/admin/enterprise-upload-action";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  AdminLoading,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { SkillAdminRecord } from "@/lib/school-market-admin";

type StatusTab = "all" | "enabled" | "disabled";
const TABS: { value: StatusTab; label: string }[] = [
  { value: "all", label: "全部状态" },
  { value: "enabled", label: "已启用" },
  { value: "disabled", label: "已停用" },
];

/** A05-01 技能列表。 */
export function SkillListView({
  refreshToken,
  onImport,
  onOpenDetail,
  onOpenAuth,
}: {
  refreshToken: number;
  onImport: () => void;
  onOpenDetail: (skill: SkillAdminRecord) => void;
  onOpenAuth: (skill: SkillAdminRecord) => void;
}) {
  const [rows, setRows] = useState<SkillAdminRecord[]>([]);
  const [tab, setTab] = useState<StatusTab>("all");
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [stopTarget, setStopTarget] = useState<SkillAdminRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(
        await listAdminSkills({
          q: query || undefined,
          status: tab === "all" ? undefined : tab,
        }),
      );
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载技能列表失败");
    } finally {
      setLoading(false);
    }
  }, [query, tab]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  async function uploadEnterprise(skill: SkillAdminRecord) {
    if (uploadingId) return;
    setUploadingId(skill.id);
    setError("");
    try {
      const state = await uploadSchoolMarketItem(skill.id);
      setRows((current) =>
        current.map((item) => (item.id === skill.id ? { ...item, ...state } : item)),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "上传广场失败，请稍后重试");
    } finally {
      setUploadingId(null);
    }
  }

  async function toggle(skill: SkillAdminRecord, enabled: boolean) {
    setBusyId(skill.id);
    setError("");
    try {
      const updated = await setAdminSkillStatus(skill.id, enabled, skill.revision);
      setStopTarget(null);
      setRows((current) => {
        const activeTab = enabled ? "disabled" : "enabled";
        return tab === activeTab
          ? current.filter((item) => item.id !== updated.id)
          : current.map((item) => (item.id === updated.id ? updated : item));
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : enabled ? "启用失败，请稍后重试" : "停用失败，请稍后重试");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          技能列表
        </h1>
        <Button
          type="button"
          className={cn(
            MODEL_PRIMARY_BUTTON_CLASS,
            "h-9 rounded-full px-4 text-[13px]",
          )}
          onClick={onImport}
        >
          <Plus className="mr-1.5 h-4 w-4" aria-hidden />
          导入技能
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-2">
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
              placeholder="搜索技能名称"
              aria-label="搜索技能名称"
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
        <div className="flex items-center gap-1">
          {TABS.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setTab(item.value)}
              aria-pressed={tab === item.value}
              className={cn(
                "border-b-2 px-3 py-[9px] text-[13px] transition-colors",
                tab === item.value
                  ? "border-[#17654E] font-semibold text-[#17654E] dark:border-[#BFD1CA] dark:text-[#BFD1CA]"
                  : "border-transparent text-[#556861] hover:bg-[#F5F8F6] hover:text-[#172A24] dark:text-stone-400 dark:hover:bg-white/[0.06] dark:hover:text-stone-100",
              )}
            >
              {item.label}
            </button>
          ))}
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
        {loading && rows.length === 0 ? (
          <AdminLoading label="正在加载技能…" className="min-h-[200px]" />
        ) : rows.length === 0 ? (
          <div className="flex min-h-[180px] flex-col items-center justify-center gap-1 px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-[#172A24] dark:text-stone-100">
              {query || tab !== "all" ? "无匹配结果" : "暂无技能"}
            </p>
            <p className="text-[12.5px] text-[#7A8B84] dark:text-stone-400">
              {query || tab !== "all"
                ? "可以调整关键词或状态筛选后重试。"
                : "导入技能包后，即可在此查看版本、启停与开放。"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>技能名称</th>
                  <th className={thClass}>分类</th>
                  <th className={thClass}>版本</th>
                  <th className={thClass}>导入状态</th>
                  <th className={thClass}>启用状态</th>
                  <th className={thClass}>开放角色</th>
                  <th className={thClass}>广场状态</th>
                  <th className={thClass}>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((skill) => (
                  <tr key={skill.id} className={trClass}>
                    <td className={tdClass}>
                      <button
                        type="button"
                        onClick={() => onOpenDetail(skill)}
                        className={cn(
                          "max-w-[320px] truncate text-left text-[13.5px] font-medium",
                          MODEL_LINK_CLASS,
                        )}
                        title={skill.name}
                      >
                        {skill.name}
                      </button>
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                      {skill.category || "—"}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                      {skill.version ? `v${skill.version.replace(/^v/i, "")}` : "未发布"}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      <Chip tone="green">{skill.import_label}</Chip>
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      {skill.enabled ? (
                        <Chip tone="green">已启用</Chip>
                      ) : (
                        <Chip tone="gray">已停用</Chip>
                      )}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                      {skill.roles.length > 0 ? skill.roles.join("、") : "未开放"}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      <EnterpriseUploadStatus enterprise={skill} version={skill.version} />
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      <span className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenAuth(skill)}
                          className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                        >
                          编辑开放范围
                        </button>
                        <EnterpriseUploadAction
                          enterprise={skill}
                          version={skill.version}
                          canUpload={skill.enabled && !skill.pending}
                          busy={uploadingId === skill.id}
                          hideWhenUploaded
                          onUpload={() => void uploadEnterprise(skill)}
                        />
                        {!skill.enabled ? (
                          <button
                            type="button"
                            onClick={() => void toggle(skill, true)}
                            disabled={busyId !== null || !skill.has_package}
                            title={!skill.has_package ? "请先导入技能包" : undefined}
                            className={cn(
                              "inline-flex items-center gap-1 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50",
                              MODEL_LINK_CLASS,
                            )}
                          >
                            {busyId === skill.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            ) : null}
                            启用
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setStopTarget(skill)}
                            disabled={busyId !== null}
                            className="inline-flex items-center gap-1 text-[13px] font-medium text-[#92382F] hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#E29A93]"
                          >
                            {busyId === skill.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            ) : null}
                            停用
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-[#EAEFEC] px-4 py-3 text-[12px] text-[#7A8B84] dark:border-white/10 dark:text-stone-400">
          共 {rows.length} 个技能版本
        </div>
      </Panel>

      <ConfirmDialog
        open={stopTarget !== null}
        onOpenChange={(open) => {
          if (!open) setStopTarget(null);
        }}
        title={stopTarget ? `停用「${stopTarget.name}」？` : "停用技能？"}
        description="停用后，本校所有角色的下一次调用都会被拒绝。已保存的角色授权与版本记录会保留。"
        confirmText="停用"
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
