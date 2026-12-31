"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  ApiError,
  activateSkillVersion,
  getAdminSkill,
  listSkillVersions,
} from "@/lib/school-market-admin";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import type { SkillAdminRecord, SkillVersionRecord } from "@/lib/school-market-admin";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** A05-03 版本记录。 */
export function SkillVersionsView({
  skillId,
  title,
  onBack,
}: {
  skillId: string;
  title: string;
  onBack: () => void;
}) {
  const [skill, setSkill] = useState<SkillAdminRecord | null>(null);
  const [versions, setVersions] = useState<SkillVersionRecord[]>([]);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activating, setActivating] = useState<string | null>(null);
  const [preview, setPreview] = useState<SkillVersionRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [detail, rows] = await Promise.all([
        getAdminSkill(skillId),
        listSkillVersions(skillId, query || undefined),
      ]);
      setSkill(detail);
      setVersions(rows);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载版本记录失败");
    } finally {
      setLoading(false);
    }
  }, [skillId, query]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleActivate(row: SkillVersionRecord) {
    if (!skill) return;
    setActivating(row.id);
    setError("");
    try {
      await activateSkillVersion(skillId, row.id, skill.revision);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "切换版本失败，请稍后重试");
    } finally {
      setActivating(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        返回技能详情
      </button>

      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        版本记录 · {title}
      </h1>
      <p className="-mt-2 text-[12px] text-[#7A8B84] dark:text-stone-400">
        {skill?.version ? `当前版本 v${skill.version.replace(/^v/i, "")}` : "暂无已发布版本"}。历史版本可设为当前版本。
      </p>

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
          placeholder="搜索版本"
          aria-label="搜索版本"
          className={cn("h-[34px] rounded-full pl-9 text-[12px]", MODEL_INPUT_CLASS)}
        />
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
        {loading && versions.length === 0 ? (
          <div className="space-y-2 px-4 py-4">
            {[0, 1].map((index) => (
              <div
                key={index}
                className={cn("skeleton-block h-11 rounded-lg", MODEL_SKELETON_CLASS)}
              />
            ))}
          </div>
        ) : versions.length === 0 ? (
          <div className="flex min-h-[160px] items-center justify-center px-6 py-10 text-[13px] text-[#7A8B84] dark:text-stone-400">
            {query ? "无匹配版本" : "暂无版本记录"}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>版本</th>
                  <th className={thClass}>导入时间</th>
                  <th className={thClass}>状态</th>
                  <th className={thClass}>操作</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((row) => (
                  <tr key={row.id} className={trClass}>
                    <td className={cn(tdClass, "align-middle text-[13px]")}>
                      v{row.version.replace(/^v/i, "")}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap align-middle text-[13px]")}>
                      {formatTime(row.imported_at)}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap align-middle")}>
                      {row.is_active ? (
                        <Chip tone={skill?.enabled ? "green" : "gray"}>{skill?.enabled ? "当前启用" : "当前版本"}</Chip>
                      ) : (
                        <Chip tone="gray">已停用</Chip>
                      )}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap align-middle")}>
                      {activating === row.id ? (
                        <span className="inline-flex h-5 items-center gap-1 text-[13px] leading-5 text-[#7A8B84] dark:text-stone-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                          切换中
                        </span>
                      ) : (
                        <span className="inline-flex h-5 items-center gap-3 align-middle">
                          <span className="inline-flex h-5 w-[84px] shrink-0 items-center">
                            {row.is_active ? (
                              <span className="inline-flex h-5 items-center text-[13px] font-medium leading-5 text-[#17654E] dark:text-[#BFD1CA]">
                                当前版本
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleActivate(row)}
                                className={cn(
                                  "inline-flex h-5 items-center text-[13px] font-medium leading-5",
                                  MODEL_LINK_CLASS,
                                )}
                              >
                                设为当前版本
                              </button>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPreview(row)}
                            className={cn(
                              "inline-flex h-5 items-center text-[13px] font-medium leading-5",
                              MODEL_LINK_CLASS,
                            )}
                          >
                            查看版本
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-[#EAEFEC] px-4 py-3 text-[12px] text-[#7A8B84] dark:border-white/10 dark:text-stone-400">
          共 {versions.length} 个版本
        </div>
      </Panel>

      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              版本 v{(preview?.version ?? "").replace(/^v/i, "")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-[13px] text-[#556861] dark:text-stone-300">
            <p>导入时间：{formatTime(preview?.imported_at ?? null)}</p>
            <p>文件数量：{preview?.file_count ?? 0} 个</p>
            <p>状态：{preview?.is_active ? "当前启用" : "历史版本"}</p>
          </div>
          <div className="mt-5 flex justify-end">
            <Button
              type="button"
              variant="outline"
              className={cn(
                MODEL_LINK_CLASS,
                "h-[34px] rounded-[17px] border-[#DFE8E2] bg-white px-4 text-[13px] text-[#172A24] hover:bg-[#F5F8F6]",
              )}
              onClick={() => setPreview(null)}
            >
              关闭
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
