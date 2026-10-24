"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw, Waypoints } from "lucide-react";
import { toast } from "sonner";

import {
  getKgraphHealth,
  type KgraphHealth,
  type VectorCheckStatus,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Chip,
  Panel,
  StatStrip,
  StatTile,
  type ChipTone,
} from "@/components/settings/section-ui";

/**
 * 静态知识图谱 · 概念向量自检（平台运营，仅超管可见）。
 *
 * 这块卡片只管**静态本体层的本地对齐**，不是「所有图谱向量」也不是知识库检索：
 * 图里那批 `IndustrySkillConcept` 的概念向量是 seed 时写进去的、长期不再重算，
 * 而对齐时用的查询向量是拿知识点文本**现算**的。两边都固定用本地部署的 bge-m3
 * （`LOCAL_EMBEDDING_API_BASE` + `LOCAL_EMBEDDING_MODELS[0]`），与各知识库自己
 * 在模型中心登记的向量模型无关 —— 后者只影响那个库的文档索引与检索。
 *
 * 为什么需要这块卡片：概念向量**全平台共享一份**，换了本地向量模型（或改了
 * 服务地址）之后，存量向量与现算向量不再同源 —— 但维度都是 1024，
 * **所有接口都返回 200、日志里没有任何异常**，只有本地对齐的命中率悄悄崩掉，
 * 表现为「差距分析说你什么都缺」，而且影响的是所有组织。这种静默失效没有
 * 别的地方能看出来。
 *
 * 所以这里只做一件事：把 `/kgraph/health` 的 `vector_check` 摊开给平台管理员看，
 * `stale` 时直接给出该跑的命令。**只读** —— 重算（seed force）仍在「模型中心 /
 * 运维脚本」那条路上，卡片不代劳。
 */

const STATUS_META: Record<
  VectorCheckStatus,
  { label: string; tone: ChipTone; advice: string }
> = {
  ok: { label: "同源，正常", tone: "green", advice: "" },
  stale: {
    label: "本地向量模型已变，需重算",
    tone: "amber",
    advice:
      "静态本体里的存量概念向量不是当前本地向量服务算的，静态知识图谱的本地对齐正在产生噪声（维度仍是 1024，所以任何接口都不会报错）。重算一次即可恢复：",
  },
  empty: {
    label: "缺概念向量",
    tone: "amber",
    advice:
      "图里没有带向量的标准概念，本地对齐会退化成「名称完全相同才算命中」。先导入静态本体：",
  },
  unavailable: {
    label: "无法判定",
    tone: "gray",
    advice: "图库或本地向量服务不可用，此时静态知识图谱的本地对齐已在降级运行。",
  },
};

/** 需要动作的两种状态给同一份命令：force 重算概念向量 */
const RESEED_COMMAND = 'POST /api/v1/kgraph/ontology/seed\nbody: {"force": true}';

function formatScore(value: number | undefined): string {
  return typeof value === "number" ? value.toFixed(4) : "—";
}

export function KgraphHealthCard() {
  const [health, setHealth] = useState<KgraphHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setBusy(true);
    else setLoading(true);
    try {
      setHealth(await getKgraphHealth(refresh));
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "读取图谱健康状态失败";
      setError(message);
      if (refresh) toast.error(message);
    } finally {
      setLoading(false);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const check = health?.vector_check;
  const meta = check ? STATUS_META[check.status] : null;
  const needsAction = check?.status === "stale" || check?.status === "empty";

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100/80 px-4 py-3 dark:border-white/10">
        <Waypoints className="h-4 w-4 text-slate-400 dark:text-stone-500" aria-hidden />
        <span className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
          静态知识图谱 · 概念向量
        </span>
        {meta ? <Chip tone={meta.tone}>{meta.label}</Chip> : null}
        <span className="ml-auto flex items-center gap-2">
          <span className="hidden text-[13px] text-slate-400 dark:text-stone-500 sm:inline">
            静态本体存量概念向量与当前本地向量服务是否同源
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || busy}
            onClick={() => void load(true)}
          >
            <RefreshCw
              className={busy ? "mr-1.5 h-4 w-4 animate-spin" : "mr-1.5 h-4 w-4"}
              aria-hidden
            />
            重跑体检
          </Button>
        </span>
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 py-10 text-[13px] text-slate-500 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          正在体检
        </p>
      ) : error ? (
        <p className="px-4 py-6 text-[13px] text-slate-500 dark:text-stone-400">
          读取失败：{error}
        </p>
      ) : check ? (
        <div className="flex flex-col gap-3 px-4 py-4">
          <StatStrip className="lg:grid-cols-4">
            <StatTile
              label="最低余弦（抽样）"
              value={formatScore(check.min_cosine)}
              tone={check.status === "ok" ? "normal" : "warn"}
            />
            <StatTile label="平均余弦" value={formatScore(check.avg_cosine)} />
            <StatTile label="抽样条数" value={check.checked ?? "—"} />
            <StatTile label="本地对齐模型" value={check.model || "—"} />
          </StatStrip>

          {check.detail ? (
            <p className="text-[13px] leading-relaxed text-slate-600 dark:text-stone-300">
              {check.detail}
              {check.worst_concept ? (
                <span className="text-slate-400 dark:text-stone-500">
                  {" "}
                  （得分最低：{check.worst_concept}）
                </span>
              ) : null}
            </p>
          ) : null}

          {meta && meta.advice ? (
            needsAction ? (
              <div className="rounded-lg border border-amber-200/70 bg-amber-50/70 px-3 py-2.5 dark:border-amber-500/25 dark:bg-amber-500/10">
                <p className="flex items-start gap-2 text-[12.5px] leading-snug text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{meta.advice}</span>
                </p>
                <pre className="mt-2 overflow-x-auto rounded-md bg-white/70 px-2.5 py-2 text-[12px] leading-relaxed text-slate-700 dark:bg-black/25 dark:text-stone-200">
                  {RESEED_COMMAND}
                </pre>
              </div>
            ) : (
              // unavailable：不用人动手（先修服务），但要说清「现在对齐在降级」，
              // 否则管理员看到命中率低会去怀疑阈值
              <p className="rounded-lg border border-slate-200/70 bg-slate-50/70 px-3 py-2.5 text-[12.5px] leading-snug text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300">
                {meta.advice}
              </p>
            )
          ) : null}

          <p className="text-[12.5px] text-slate-400 dark:text-stone-500">
            图存储 {health?.driver || "—"}
            {health?.ok === false ? "（不可用）" : ""}
            {typeof health?.nodes === "number" ? ` · 节点 ${health.nodes}` : ""}
            {typeof health?.rels === "number" ? ` · 关系 ${health.rels}` : ""}
          </p>

          <p className="text-[12px] leading-relaxed text-slate-400 dark:text-stone-500">
            {"范围：只判定静态本体概念向量（全平台共享一份）与知识点文本之间的本地对齐，不涉及各知识库自行登记的向量模型与文档检索。这里的异常会影响所有组织的对齐结果与差距分析，修复需由平台侧重算概念向量。"}
          </p>
        </div>
      ) : null}
    </Panel>
  );
}
