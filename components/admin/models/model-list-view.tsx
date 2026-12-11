"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Plus, Search } from "lucide-react";

import { ApiError, listModelsFiltered } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminLeafTitle } from "@/components/layout/admin-breadcrumb";
import type { AiModel, ModelSource } from "@/types/model";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  SOURCE_LABEL,
  SOURCE_OPTIONS,
  Panel,
  authStatusChip,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";

type SourceFilter = ModelSource | "all";

/** 本地模型的「授权／接入状态」：停用优先，其次看最近一次接入测试结果 */
function localAccessChip(model: AiModel) {
  if (!model.enabled) return <Chip tone="gray">已停用</Chip>;
  if (model.last_test_success === true) return <Chip tone="green">连接成功</Chip>;
  if (model.last_test_success === false) return <Chip tone="rose">连接失败</Chip>;
  return <Chip tone="gray">未测试</Chip>;
}

/**
 * A02-01 模型目录。
 *
 * 管理端只分两类来源：企业模型（平台同步并按校授权）与本地模型（学校自有）。
 * 数据走后端 `/models` 的筛选参数（来源 / 关键词），不在前端拿全量再过滤：
 * 可见性本身由授权决定，前端再折叠一次会掩盖「后端到底返回了什么」。
 *
 * 行内跳转按来源区分：本地模型由学校自建，名称与操作都直接进配置（编辑）；
 * 企业模型只读，名称与操作都进详情。
 */
export function ModelListView({
  canCreate,
  refreshToken,
  onOpenDetail,
  onOpenConfig,
  onCreateLocal,
}: {
  canCreate: boolean;
  refreshToken: number;
  onOpenDetail: (id: number) => void;
  /** 本地模型直接进配置页（编辑） */
  onOpenConfig: (id: number) => void;
  onCreateLocal: () => void;
}) {
  const [models, setModels] = useState<AiModel[]>([]);
  const [total, setTotal] = useState(0);
  const [source, setSource] = useState<SourceFilter>("all");
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useAdminLeafTitle("模型目录");

  // 关键词防抖：输入每个字符都打接口既浪费也会让列表在输入过程中反复跳
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(keyword.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [keyword]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listModelsFiltered({
        source: source === "all" ? undefined : source,
        q: query || undefined,
      });
      setModels(res.items);
      setTotal(res.total);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载模型列表失败，请刷新重试");
    } finally {
      setLoading(false);
    }
  }, [source, query]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          模型目录
        </h1>
        {canCreate ? (
          <Button type="button" className={MODEL_PRIMARY_BUTTON_CLASS} onClick={onCreateLocal}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            新增本地模型
          </Button>
        ) : null}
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

      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 rounded-[10px] border border-[#DFE8E2] bg-white px-3 py-1.5 dark:border-white/10 dark:bg-[#111a16]">
        <span className="mr-1 text-[12px] font-bold text-[#172A24] dark:text-stone-100">
          模型来源
        </span>
        {SOURCE_OPTIONS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setSource(tab.value)}
            aria-pressed={source === tab.value}
            className={cn(
              "border-b-2 px-3.5 py-[9px] text-[13px] transition-colors",
              source === tab.value
                ? "border-[#17654E] font-semibold text-[#17654E] dark:border-[#BFD1CA] dark:text-[#BFD1CA]"
                : "border-transparent text-[#556861] hover:bg-[#F5F8F6] hover:text-[#172A24] dark:text-stone-400 dark:hover:bg-white/[0.06] dark:hover:text-stone-100",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex min-h-[38px] flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-60">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A8B84] dark:text-stone-400"
            aria-hidden
          />
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索模型名称"
            aria-label="搜索模型名称"
            className={cn(
              "h-[34px] rounded-full pl-9 text-[12px]",
              MODEL_INPUT_CLASS,
            )}
          />
        </div>
      </div>

      <Panel>
        {loading && models.length === 0 ? (
          <div className="space-y-2 px-4 py-4">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className={cn("skeleton-block h-11 rounded-lg", MODEL_SKELETON_CLASS)}
              />
            ))}
          </div>
        ) : models.length === 0 ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <p className="text-[14px] font-semibold text-[#172A24] dark:text-stone-100">
              未找到模型
            </p>
            <p className="max-w-md text-balance text-[13px] leading-relaxed text-[#7A8B84] dark:text-stone-400">
              {source === "enterprise"
                ? "当前没有已授权给本校的企业模型，请联系平台管理员开通授权。"
                : query
                  ? "请调整来源筛选或清除搜索条件。"
                  : source === "local"
                    ? "本校还没有登记本地模型。可先新增一个本地模型。"
                    : "还没有登记模型。可先新增一个本地模型。"}
            </p>
            {canCreate ? (
              <div className="mt-2">
                <Button
                  type="button"
                  variant="outline"
                  className={MODEL_OUTLINE_BUTTON_CLASS}
                  onClick={onCreateLocal}
                >
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                  新增本地模型
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>模型名称</th>
                  <th className={thClass}>来源</th>
                  <th className={thClass}>授权／接入状态</th>
                  <th className={thClass}>学校状态</th>
                  <th className={thClass}>操作</th>
                </tr>
              </thead>
              <tbody>
                {models.map((model) => {
                  // 本地模型由学校自建，名称与操作都直接进配置（编辑）；企业模型只看详情
                  const isLocal = model.source === "local";
                  // 企业模型的「学校状态」看本校启用（与平台全局启停独立）
                  const schoolOn = isLocal
                    ? model.enabled
                    : model.school_enabled ?? true;
                  const open = () =>
                    isLocal ? onOpenConfig(model.id) : onOpenDetail(model.id);
                  return (
                    <tr key={model.id} className={trClass}>
                      <td className={tdClass}>
                        <button
                          type="button"
                          onClick={open}
                          className={cn(
                            "max-w-[320px] truncate text-left text-[13.5px] font-medium",
                            MODEL_LINK_CLASS,
                          )}
                          title={model.name}
                        >
                          {model.name}
                        </button>
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                        {SOURCE_LABEL[model.source]}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {isLocal ? localAccessChip(model) : authStatusChip(model)}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        {schoolOn ? (
                          <Chip tone="green">已启用</Chip>
                        ) : (
                          <Chip tone="gray">已停用</Chip>
                        )}
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap")}>
                        <button
                          type="button"
                          onClick={open}
                          className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                        >
                          {isLocal ? "配置" : "查看详情"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading || models.length > 0 ? (
          <div className="border-t border-[#EAEFEC] px-4 py-3 text-[12px] text-[#7A8B84] dark:border-white/10 dark:text-stone-400">
            共 {total} 个模型
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
