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
 * 匹配口径是三元严格匹配（vendor + model_name + model_type）。节点上残留的
 * 配置对不上时的表现分两种：
 * - 节点上有残留值（如老节点手填的 qwen/qwen-plus）→ 琥珀警告提示重选；
 * - 全新节点（无残留）→ 顶部显示引导文案「请从下面的下拉框选择模型」。
 */
import { useEffect, useState } from "react";

import type { AiModel } from "@/types/model";
import { Label, Select } from "@/components/workflow/controls";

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
  // 现有配置能在模型中心对上号才算已选；对不上（老工作流手填的配置）时提示重选
  const current = usable.find(
    (m) =>
      m.vendor === provider &&
      m.model_name === model &&
      (!data.model_type || data.model_type === m.model_type),
  );
  const typeLabel = (t: string) => typeLabels[t] || LLM_MODEL_TYPE_FALLBACK_LABELS[t] || t;

  if (loading) {
    return <p className="text-sm text-slate-400 dark:text-stone-500">正在从模型中心加载可选模型…</p>;
  }
  if (loadError) {
    return (
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
        {loadError}
      </p>
    );
  }
  if (groups.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 px-3 py-3 text-sm leading-5 text-slate-500 dark:border-white/15 dark:text-stone-400">
        模型中心还没有可用的模型：请先在「模型中心」添加大语言模型或视觉模型，再回到这里选择。
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {!current && (provider || model) && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
          当前配置的模型（{provider || "未设置厂商"} · {model || "未设置模型"}）不在模型中心，请从下面重新选择。
        </p>
      )}
      {!current && !(provider || model) && (
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm leading-5 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
          请在下面的下拉框中选择模型。
        </p>
      )}
      {groups.map((g) => {
        const groupCurrent = current && current.model_type === g.type ? current : null;
        return (
          <div key={g.type}>
            <Label hint={g.type === "llm" ? "节点运行时调用的模型" : undefined}>{typeLabel(g.type)}</Label>
            <Select
              value={groupCurrent ? String(groupCurrent.id) : ""}
              onChange={(id) => {
                const picked = g.items.find((m) => String(m.id) === id);
                if (picked)
                  onChange({ provider: picked.vendor, model: picked.model_name, model_type: picked.model_type, api_key: "", api_base: "" });
              }}
              options={g.items.map((m) => ({
                value: String(m.id),
                label: `${m.name}（${m.model_name}）${m.is_default ? " · 默认" : ""}`,
              }))}
              placeholder={`请选择${typeLabel(g.type)}`}
            />
            {groupCurrent ? (
              <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
                厂商：{vendorLabels[groupCurrent.vendor] || groupCurrent.vendor}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
