"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ApiError, listAdminSkills } from "@/lib/api";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { SkillAdminRecord } from "@/types/skill-admin";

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
  onOpenVersions,
  onOpenAuth,
}: {
  refreshToken: number;
  onImport: () => void;
  onOpenDetail: (skill: SkillAdminRecord) => void;
  onOpenVersions: (skill: SkillAdminRecord) => void;
  onOpenAuth: (skill: SkillAdminRecord) => void;
}) {
  const [rows, setRows] = useState<SkillAdminRecord[]>([]);
  const [tab, setTab] = useState<StatusTab>("all");
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
          <div className="space-y-2 px-4 py-4">
            {[0, 1].map((index) => (
              <div
                key={index}
                className={cn("skeleton-block h-11 rounded-lg", MODEL_SKELETON_CLASS)}
              />
            ))}
          </div>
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
                  <th className={thClass}>版本</th>
                  <th className={thClass}>导入状态</th>
                  <th className={thClass}>启用状态</th>
                  <th className={thClass}>开放角色</th>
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
                      v{skill.version.replace(/^v/i, "")}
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
                      <span className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenVersions(skill)}
                          className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                        >
                          查看版本
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAuth(skill)}
                          className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                        >
                          编辑开放范围
                        </button>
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
    </div>
  );
}
