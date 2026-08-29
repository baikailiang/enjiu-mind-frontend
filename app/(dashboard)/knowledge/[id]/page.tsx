"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Clock,
  FileText,
  Plus,
} from "lucide-react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { ImportTaskList } from "@/components/knowledge/import-task-list";
import { formatRelative } from "@/components/knowledge/kb-stats";
import { formatFileSize } from "@/components/knowledge/add-data-wizard/utils";
import { getKnowledgeBase, getKnowledgeBaseDocStats } from "@/lib/api";
import { getCachedKnowledgeBase, setCachedKnowledgeBase } from "@/lib/kb-cache";
import type { KnowledgeBase, KnowledgeBaseDocStats } from "@/types/knowledge";

const AddDataWizard = dynamic(
  () => import("@/components/knowledge/add-data-wizard").then((mod) => mod.AddDataWizard),
  { ssr: false, loading: () => null }
);

/** 有任务在途时的统计轮询间隔（毫秒） */
const STATS_POLL_INTERVAL = 3000;

/** 精确到分钟：只给年月日看不出「刚才那次导入有没有生效」 */
function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
    d.getMinutes()
  )}`;
}

export default function KnowledgeDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [kb, setKb] = useState<KnowledgeBase | null>(null);
  const [docStats, setDocStats] = useState<KnowledgeBaseDocStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [taskRefreshKey, setTaskRefreshKey] = useState(0);
  /** 在途任务存在时自增，驱动统计轮询 */
  const [statsTick, setStatsTick] = useState(0);

  const id = Number(params.id);

  useEffect(() => {
    if (Number.isNaN(id)) {
      setError("无效的知识库 ID");
      setLoading(false);
      return;
    }

    const cached = getCachedKnowledgeBase(id);
    if (cached) {
      setKb(cached);
      setLoading(false);
      return;
    }

    setLoading(true);
    getKnowledgeBase(id)
      .then((data) => {
        setCachedKnowledgeBase(id, data);
        setKb(data);
      })
      .catch(() => {
        setError("未找到该知识库");
      })
      .finally(() => setLoading(false));
  }, [id]);

  // 统计随导入进度变化：提交后立刻拉一次，之后由 statsTick 轮询直到没有在途任务。
  // 不能只依赖 taskRefreshKey——那只在提交的瞬间触发，解析完成是 worker 那边的事，
  // 页面收不到通知，数字就会一直停在提交时的样子。
  useEffect(() => {
    if (Number.isNaN(id)) return;
    let stale = false;
    getKnowledgeBaseDocStats(id)
      .then((data) => {
        if (!stale) setDocStats(data);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [id, taskRefreshKey, statsTick]);

  // 只在有任务没跑完时轮询，全部结束后自动停下
  const hasPendingImport = (docStats?.importing ?? 0) > 0;
  useEffect(() => {
    if (!hasPendingImport) return;
    const timer = setInterval(() => setStatsTick((t) => t + 1), STATS_POLL_INTERVAL);
    return () => clearInterval(timer);
  }, [hasPendingImport]);

  if (loading) {
    return <DetailSkeleton />;
  }

  if (error || !kb) {
    return (
      <div className="flex h-full flex-col">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/knowledge")}
          className="mb-4 w-fit -ml-2 text-slate-600"
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          返回知识库
        </Button>
        <div className="flex flex-1 items-center justify-center">
          <div className="rounded-2xl border border-slate-100 bg-white p-10 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-slate-50">
              <BookOpen className="h-7 w-7 text-slate-400" />
            </div>
            <p className="text-sm font-medium text-slate-700">{error ?? "加载失败"}</p>
            <p className="mt-1 text-xs text-slate-400">请检查知识库是否存在，或稍后重试</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/knowledge")}
            className="h-8 w-8 rounded-full p-0 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-xl font-bold text-slate-900">{kb.name}</h1>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => setWizardOpen(true)}
          className="bg-blue-600 text-white shadow-sm hover:bg-blue-700"
        >
          <Plus className="mr-1.5 h-4 w-4" />
          导入知识
        </Button>
      </div>

      {/* 统计卡片。四列要到 xl 才铺开：日期时间值比原来的纯年月日长得多，
          过早挤成四列会把标签压成一字一行。 */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<FileText className="h-5 w-5" />}
          iconBg="bg-blue-50 text-blue-600"
          label="文档数量"
          value={docStats?.doc_total ?? kb.doc_count}
          hint={docCountHint(docStats)}
          hintTone={
            (docStats?.importing ?? 0) > 0
              ? "busy"
              : (docStats?.failed ?? 0) > 0
                ? "bad"
                : "muted"
          }
        />
        <StatCard
          icon={<CalendarDays className="h-5 w-5" />}
          iconBg="bg-emerald-50 text-emerald-600"
          label="今日新增文档数"
          value={docStats?.doc_today ?? "—"}
        />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          iconBg="bg-amber-50 text-amber-600"
          label="最近更新"
          value={formatDateTime(docStats?.last_activity_at ?? kb.updated_at ?? null)}
          hint={formatRelative(docStats?.last_activity_at ?? kb.updated_at ?? null)}
        />
        <StatCard
          icon={<CalendarDays className="h-5 w-5" />}
          iconBg="bg-rose-50 text-rose-600"
          label="创建时间"
          value={formatDateTime(docStats?.created_at ?? kb.created_at ?? null)}
        />
      </div>

      <div className="flex-1 rounded-2xl border border-slate-100 bg-white p-6 shadow-sm">
        <ImportTaskList
          kbId={id}
          refreshKey={taskRefreshKey}
          emptyState={<EmptyDataState onImport={() => setWizardOpen(true)} />}
          onTasksChanged={() => setStatsTick((t) => t + 1)}
        />
      </div>

      <AddDataWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        kbId={id}
        onImported={() => setTaskRefreshKey((k) => k + 1)}
      />
    </div>
  );
}

/**
 * 文档数量卡片的副行。
 * 「已入库」只算解析成功的文档，所以刚提交导入时主数字不会动——在途和失败数放在这里，
 * 否则用户点了导入会觉得整页毫无反应。
 */
function docCountHint(stats: KnowledgeBaseDocStats | null): string | null {
  if (!stats) return null;
  if (stats.importing > 0) return `${stats.importing} 个导入中`;
  if (stats.failed > 0) return `${stats.failed} 个导入失败`;
  if (stats.doc_total > 0) return `共 ${formatFileSize(stats.total_size)}`;
  return null;
}

function StatCard({
  icon,
  iconBg,
  label,
  value,
  hint,
  hintTone = "muted",
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: React.ReactNode;
  hint?: string | null;
  hintTone?: "muted" | "busy" | "bad";
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-4 shadow-sm transition-all hover:border-blue-200 hover:shadow-md">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${iconBg}`}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-slate-500">{label}</p>
        <p
          className="truncate text-lg font-semibold text-slate-900"
          title={typeof value === "string" ? value : undefined}
        >
          {value}
        </p>
        {/* 高度固定，有没有副行都不改变卡片高度 */}
        <p
          className={
            "h-4 truncate text-xs " +
            (hintTone === "busy"
              ? "text-blue-600"
              : hintTone === "bad"
                ? "text-rose-500"
                : "text-slate-400")
          }
        >
          {hint ?? ""}
        </p>
      </div>
    </div>
  );
}

function EmptyDataState({ onImport }: { onImport: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center py-16 text-center">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-100 to-blue-50 shadow-sm">
        <BookOpen className="h-8 w-8 text-blue-500" />
      </div>
      <h3 className="text-base font-semibold text-slate-800">开始构建知识库</h3>
      <p className="mt-1 w-full text-center text-sm text-slate-500">
        支持多种格式文档和音视频数据导入，让 AI 基于真实资料回答问题。
      </p>
      <div className="mt-6">
        <Button
          type="button"
          onClick={onImport}
          className="bg-blue-600 text-white hover:bg-blue-700"
        >
          <Plus className="mr-1.5 h-4 w-4" />
          导入知识
        </Button>
      </div>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <div className="mb-6 h-32 animate-pulse rounded-2xl bg-slate-200" />
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-200" />
        ))}
      </div>
      <div className="flex-1 animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}
