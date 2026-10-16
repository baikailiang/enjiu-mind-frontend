"use client";

/**
 * 模型中心的模型选择器：LLM / 分类器 / 提取器 / 迭代子图里的 LLM 步骤共用。
 *
 * 从 panels.tsx 抽出来独立成文件：迭代子图编辑器（subgraph-editor.tsx）也要用，
 * 放在 panels 里会让两个文件互相 import 成环。
 *
 * 只列出模型中心里启用的深度理解模型（llm）与视觉模型（vlm），按用途分组为
 * 下拉框。选中后写入 provider（厂商）+ model（模型名）+ model_type（后端按它
 * 去模型中心解析凭据），并清空节点上可能残留的 api_key / api_base。
 *
 * 匹配口径是三元严格匹配（vendor + model_name + model_type）。对不上时**只显示一行引导**
 * （「请在下面的下拉框中选择模型。」），不再区分「残留了老配置」和「全新节点」——
 * 2026-10-16 按需求去掉了原来的琥珀警告框：它把内部字段名（provider/model）直接摊给用户看，
 * 而用户要做的事两种情况下完全一样，都是「重新选一个」。
 *
 * 界面结构：每个用途（深度思考 / 视觉理解）一张卡片 —— 卡片头是用途名 + 「默认」徽标，
 * 中间是下拉框，底下用青色提示行给出「模型名 · 厂商」。
 */
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import type { AiModel } from "@/types/model";
import { HINT_FONT, HINT_TONE } from "@/components/workflow/controls";
import { ModelSelect } from "@/components/workflow/model-select";

/** 模型中心目录缺失时的兜底标签（正常时用后端 /models/vendors 下发的 label） */
const LLM_MODEL_TYPE_FALLBACK_LABELS: Record<string, string> = {
  llm: "大语言模型",
  vlm: "视觉模型",
};

export function LlmModelPicker({ data, onChange }: {
  data: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const [models, setModels] = useState<AiModel[]>([]);
  const [typeLabels, setTypeLabels] = useState<Record<string, string>>({});
  const [vendorLabels, setVendorLabels] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    let cancelled = false;
    import("@/lib/api").then(async (api) => {
      try {
        const [list, catalog] = await Promise.all([api.listModels(), api.getModelCatalog()]);
        if (cancelled) return;
        setModels(list.items || []);
        const types: Record<string, string> = {};
        const vendors: Record<string, string> = {};
        for (const t of catalog.model_types || []) {
          types[t.value] = t.label;
          for (const v of t.vendors || []) vendors[v.value] = v.label;
        }
        setTypeLabels(types);
        setVendorLabels(vendors);
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof api.ApiError ? err.message : "模型中心加载失败，请刷新重试");
      } finally {
        if (!cancelled) setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const usable = models.filter((m) => m.enabled && (m.model_type === "llm" || m.model_type === "vlm"));
  const groups = (["llm", "vlm"] as const)
    .map((type) => ({ type, items: usable.filter((m) => m.model_type === type) }))
    .filter((g) => g.items.length > 0);

  const provider = String(data.provider || "");
  const model = String(data.model || "");
  // 现有配置能在模型中心对上号才算「已选」；对不上（老工作流手填的配置）就当作没选，
  // 由下面那行引导文案统一提示重选
  const current = usable.find(
    (m) =>
      m.vendor === provider &&
      m.model_name === model &&
      (!data.model_type || data.model_type === m.model_type),
  );
  const typeLabel = (t: string) => typeLabels[t] || LLM_MODEL_TYPE_FALLBACK_LABELS[t] || t;

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 text-[13px] text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        正在从模型中心加载可选模型…
      </div>
    );
  }
  if (loadError) {
    return (
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
        {loadError}
      </p>
    );
  }
  if (groups.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 px-3 py-3 text-[13px] leading-5 text-slate-500 dark:border-white/15 dark:text-stone-400">
        模型中心还没有可用的模型：请先在「模型中心」添加大语言模型或视觉模型，再回到这里选择。
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {!current && (
        <p className={`rounded-xl bg-brand-50 px-3 py-2 leading-5 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300 ${HINT_FONT}`}>
          请在下面的下拉框中选择模型。
        </p>
      )}
      {groups.map((g) => {
        const groupCurrent = current && current.model_type === g.type ? current : null;
        const vendor = groupCurrent
          ? vendorLabels[groupCurrent.vendor] || groupCurrent.vendor
          : "";
        return (
          <div
            key={g.type}
            className="rounded-xl border border-slate-200 bg-white p-3 transition focus-within:border-brand-300 dark:border-white/10 dark:bg-white/[0.03] dark:focus-within:border-brand-400/50"
          >
            {/* 分组头：类型名 + 右侧「默认」徽标（选中项就是模型中心里该用途的默认模型时才出现） */}
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-700 dark:text-stone-200">{typeLabel(g.type)}</span>
              {groupCurrent?.is_default && (
                <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25">
                  默认
                </span>
              )}
            </div>

            <ModelSelect
              value={groupCurrent ? String(groupCurrent.id) : ""}
              placeholder={`请选择${typeLabel(g.type)}`}
              options={g.items.map((m) => ({
                value: String(m.id),
                label: m.name,
                meta: m.model_name,
                badge: m.is_default ? "默认" : undefined,
              }))}
              onChange={(id) => {
                const picked = g.items.find((m) => String(m.id) === id);
                if (picked)
                  onChange({ provider: picked.vendor, model: picked.model_name, model_type: picked.model_type, api_key: "", api_base: "" });
              }}
            />

            {/* 已选模型的补充信息：模型名 · 厂商（没选时不占位，下拉框的 placeholder 已经说明） */}
            {groupCurrent && (
              <p className={`mt-2 ${HINT_FONT} ${HINT_TONE.hint}`}>
                {groupCurrent.model_name} · {vendor}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
