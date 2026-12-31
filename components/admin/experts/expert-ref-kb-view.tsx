"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  ApiError,
  getExpert,
  listExpertKbOptions,
  updateExpert,
} from "@/lib/school-market-admin";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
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
import type { ExpertReferenceOption } from "@/types/expert";
import type { ExpertRecord } from "@/lib/school-market-admin";

/** A04-02 引用知识库：引用/取消引用一个知识库。 */
export function ExpertRefKbView({
  expertId,
  onBack,
  onSwitchToSkill,
}: {
  expertId: string;
  onBack: () => void;
  onSwitchToSkill: () => void;
}) {
  const [expert, setExpert] = useState<ExpertRecord | null>(null);
  const [rows, setRows] = useState<ExpertReferenceOption[]>([]);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actingId, setActingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [detail, options] = await Promise.all([
        getExpert(expertId),
        listExpertKbOptions(expertId, query || undefined),
      ]);
      setExpert(detail);
      setRows(options);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载可引用知识库失败");
    } finally {
      setLoading(false);
    }
  }, [expertId, query]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleReference(row: ExpertReferenceOption) {
    if (!expert) return;
    setActingId(row.id);
    setError("");
    try {
      const updated = await updateExpert(expertId, {
        skill_pack_id: expert.skill?.id ?? null,
        knowledge_base_id: row.referenced ? null : row.id,
      }, expert.revision);
      setExpert(updated);
      setRows((current) =>
        current.map((item) => ({
          ...item,
          referenced: row.referenced ? false : item.id === row.id,
        })),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新引用失败，请稍后重试");
    } finally {
      setActingId(null);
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
        返回专家配置
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          引用知识库
        </h1>
        <Button
          type="button"
          variant="outline"
          className={cn(
            MODEL_OUTLINE_BUTTON_CLASS,
            "h-9 rounded-full px-4 text-[13px]",
          )}
          onClick={onSwitchToSkill}
        >
          引用技能
        </Button>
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
            placeholder="搜索知识库名称"
            aria-label="搜索知识库名称"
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
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-1 px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-[#172A24] dark:text-stone-100">
              {query ? "无匹配结果" : "暂无可引用知识库"}
            </p>
            <p className="text-[12.5px] text-[#7A8B84] dark:text-stone-400">
              {query
                ? "可以修改知识库名称，或清除筛选后查看全部知识库。"
                : "先在资料库中准备可引用的知识库。"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>知识库名称</th>
                  <th className={thClass}>绑定组织</th>
                  <th className={thClass}>资料数</th>
                  <th className={thClass}>启用状态</th>
                  <th className={thClass}>引用</th>
                  <th className={thClass}>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const acting = actingId === row.id;
                  return (
                    <tr key={row.id} className={trClass}>
                      <td className={cn(tdClass, "text-[13px]")}>{row.name}</td>
                      <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                        {row.org_label ?? "—"}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                        {row.doc_count ?? 0} 份资料
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                        {row.status_label ?? "已启用"}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {row.referenced ? (
                          <Chip tone="green">已引用</Chip>
                        ) : (
                          <Chip tone="gray">未引用</Chip>
                        )}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {acting ? (
                          <span className="inline-flex items-center gap-1 text-[13px] text-[#7A8B84] dark:text-stone-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            处理中
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-3">
                            <a
                              href={`/knowledge/${row.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                            >
                              查看详情
                            </a>
                            <button
                              type="button"
                              disabled={actingId !== null}
                              onClick={() => void toggleReference(row)}
                              className={cn(
                                "text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50",
                                MODEL_LINK_CLASS,
                              )}
                            >
                              {row.referenced ? "取消引用" : "引用"}
                            </button>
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
          共 {rows.length} 个可引用知识库
        </div>
      </Panel>
    </div>
  );
}
