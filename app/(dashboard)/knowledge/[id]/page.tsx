"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Clock,
  FileText,
  ClipboardCheck,
  Network,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ImportTaskList } from "@/components/knowledge/import-task-list";
import { KbMemberDialog } from "@/components/knowledge/kb-member-dialog";
import { KbGraphPreviewDialog } from "@/components/knowledge/task-graph-preview";
import { AlignmentReviewDialog } from "@/components/knowledge/alignment-review-dialog";
import { UrlSourcePanel } from "@/components/knowledge/url-source-panel";
import { formatFileSize } from "@/components/knowledge/add-data-wizard/utils";
import {
  ApiError,
  getKnowledgeBase,
  getKnowledgeBaseDocStats,
  getReindexStatus,
  reindexKnowledgeBase,
} from "@/lib/api";
import { getCachedKnowledgeBase, setCachedKnowledgeBase } from "@/lib/kb-cache";
import type {
  KnowledgeBase,
  KnowledgeBaseDocStats,
  ReindexStatus,
} from "@/types/knowledge";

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
  /** 成员管理弹窗 */
  const [memberOpen, setMemberOpen] = useState(false);
  const [taskRefreshKey, setTaskRefreshKey] = useState(0);
  /** 在途任务存在时自增，驱动统计轮询 */
  const [statsTick, setStatsTick] = useState(0);
  /** 本次重建批次（发起后才有，用于轮询进度） */
  const [reindex, setReindex] = useState<{
    batchId: string;
    total: number;
    skippedMedia: number;
  } | null>(null);
  const [reindexStatus, setReindexStatus] = useState<ReindexStatus | null>(null);
  const [reindexError, setReindexError] = useState<string | null>(null);
  const [reindexStarting, setReindexStarting] = useState(false);
  const [reindexConfirmOpen, setReindexConfirmOpen] = useState(false);
  // 整库图谱弹窗：只读入口，数据来自 GET /knowledge/{kb}/graph
  const [graphOpen, setGraphOpen] = useState(false);
  // 对齐待复核队列弹窗：只读，复核动作后期待开发
  const [reviewOpen, setReviewOpen] = useState(false);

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

  // 重建批次：轮询到终态为止。重建期间该库检索结果不完整，
  // 界面上必须一直挂着进度，别让用户以为「点了没反应」。
  useEffect(() => {
    if (!reindex) return;
    let stale = false;
    const poll = () => {
      getReindexStatus(id, reindex.batchId)
        .then((s) => {
          if (!stale) setReindexStatus(s);
        })
        .catch(() => {
          /* 轮询失败不打扰用户，下一轮继续 */
        });
    };
    poll();
    const timer = setInterval(poll, STATS_POLL_INTERVAL);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [id, reindex]);

  const reindexRunning =
    reindex !== null &&
    reindexStatus !== null &&
    (reindexStatus.status === "pending" || reindexStatus.status === "processing");

  // 跑完刷新一次任务列表：重建任务与导入任务在同一张表里，列表要能立刻反映结果
  useEffect(() => {
    if (reindex && reindexStatus && !reindexRunning) {
      setTaskRefreshKey((k) => k + 1);
    }
  }, [reindex, reindexStatus, reindexRunning]);

  async function handleStartReindex() {
    setReindexStarting(true);
    setReindexError(null);
    try {
      const res = await reindexKnowledgeBase(id);
      setReindex({
        batchId: res.batch_id,
        total: res.total,
        skippedMedia: res.skipped_media,
      });
      setReindexStatus(null);
    } catch (err) {
      setReindexError(
        err instanceof ApiError ? err.message : "发起重建失败，请稍后重试"
      );
    } finally {
      setReindexStarting(false);
    }
  }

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
          className="mb-4 w-fit -ml-2 text-slate-600 dark:text-stone-300"
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          返回知识库
        </Button>
        <div className="flex flex-1 items-center justify-center">
          <div className="glass-panel p-10 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 dark:bg-brand-500/15">
              <BookOpen className="h-7 w-7 text-brand-400 dark:text-brand-300" />
            </div>
            <p className="text-sm font-medium text-slate-700 dark:text-stone-200">{error ?? "加载失败"}</p>
            <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">请检查知识库是否存在，或稍后重试</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* 页头收进玻璃卡片，和列表页的工具栏、参考稿里的筛选面板保持同一种壳 */}
      <div className="glass-panel mb-6 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/knowledge")}
            className="h-8 w-8 shrink-0 rounded-full p-0 text-slate-400 dark:text-stone-500 hover:bg-white/70 dark:hover:bg-white/15 hover:text-brand-700 dark:hover:text-brand-300"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="min-w-0 truncate text-xl font-bold text-brand-800 dark:text-brand-200">{kb.name}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* 整库图谱：把这个库下所有任务抽出的实体与关系画在一张图上。
              只读入口，与任务详情里的单任务预览共用同一套渲染 */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setGraphOpen(true)}
          >
            <Network className="mr-1.5 h-4 w-4" />
            整库图谱
          </Button>
          {/* 成员管理：后端接口早就有了，这里补上入口。
              只有库管理权限（owner / 超管）才看得到 —— 与后端
              can_manage_kb 的判定一致，避免「点进去才发现没权限」 */}
          {kb.can_manage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMemberOpen(true)}
            >
              <Users className="mr-1.5 h-4 w-4" />
              成员管理
            </Button>
          )}
          {/* 对齐待复核：没对齐上、但有候选的知识点，进这里等人工复核。
              只读入口，复核动作后期待开发 */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setReviewOpen(true)}
          >
            <ClipboardCheck className="mr-1.5 h-4 w-4" />
            对齐待复核
          </Button>
          {/* 重建索引：换过向量模型后用它把存量文档按新模型重算一遍。
              只有库管理权限可见 —— 与后端 can_manage_kb 的判定一致 */}
          {kb.can_manage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reindexStarting || reindexRunning}
              onClick={() => setReindexConfirmOpen(true)}
            >
              <RefreshCw className="mr-1.5 h-4 w-4" />
              {reindexRunning ? "重建中…" : "重建索引"}
            </Button>
          )}
          {/* 导入知识：内容写入口，看 can_write 而不是 can_manage ——
              editor 成员能上传但不管库，只看 can_manage 会把他的入口也藏掉；
              而没有内容写权限的成员，入口必须隐藏（否则点进去、填完表单才 403）。 */}
          {kb.can_write && (
            <Button type="button" size="sm" onClick={() => setWizardOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              导入知识
            </Button>
          )}
        </div>
      </div>

      {/* 重建索引进度：重建期间该库的检索结果不完整，必须让用户看得见 */}
      {reindex && (
        <div className="mb-6 space-y-1.5 rounded-xl border border-amber-300/70 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="text-sm font-medium">
            {reindexRunning
              ? `正在重建索引…${reindexStatus ? ` ${reindexStatus.progress}%` : ""}`
              : reindexStatus?.status === "failed"
                ? "重建索引已结束，但有失败的任务"
                : "重建索引已完成"}
          </p>
          {reindexStatus && (
            <p>
              进度 {reindexStatus.success_tasks} / {reindexStatus.total_tasks}
              {reindexStatus.failed_tasks > 0
                ? `，失败 ${reindexStatus.failed_tasks} 个（可在下方任务列表查看原因）`
                : ""}
            </p>
          )}
          {reindexRunning && (
            <p>重建期间该知识库的检索结果不完整，全部完成后自动恢复。</p>
          )}
          {reindex.skippedMedia > 0 && (
            <p>
              有 {reindex.skippedMedia} 个音视频文件未纳入重建：音视频资料需重新上传或等待二期支持。
            </p>
          )}
          {reindexStatus?.error_message && (
            <p className="text-red-600 dark:text-red-400">
              {reindexStatus.error_message}
            </p>
          )}
          {reindexError && (
            <p className="text-red-600 dark:text-red-400">{reindexError}</p>
          )}
          {!reindexRunning && (
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => {
                setReindex(null);
                setReindexStatus(null);
                setReindexError(null);
              }}
            >
              收起
            </button>
          )}
        </div>
      )}

      {/* 统计卡片。四列要到 xl 才铺开：日期时间值比原来的纯年月日长得多，
          过早挤成四列会把标签压成一字一行。 */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<FileText className="h-5 w-5" />}
          iconBg="bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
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
          iconBg="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
          label="今日新增文档数"
          value={docStats?.doc_today ?? "—"}
        />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          iconBg="bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
          label="最近更新"
          value={formatDateTime(docStats?.last_activity_at ?? kb.updated_at ?? null)}
        />
        <StatCard
          icon={<CalendarDays className="h-5 w-5" />}
          iconBg="bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400"
          label="创建时间"
          value={formatDateTime(docStats?.created_at ?? kb.created_at ?? null)}
        />
      </div>

      {/* 网页来源：同步状态、溯源快照开关与页面级快照查看/下载入口。
          快照开关会 PATCH 抓取配置，所以把内容写权限透传下去 —— 只读成员
          能看列表与快照，但改不了配置 */}
      <UrlSourcePanel kbId={id} canWrite={Boolean(kb.can_write)} />

      <div className="glass-panel flex-1 p-4 sm:p-6">
        <ImportTaskList
          kbId={id}
          refreshKey={taskRefreshKey}
          canWrite={Boolean(kb.can_write)}
          emptyState={
            <EmptyDataState
              onImport={() => setWizardOpen(true)}
              canImport={Boolean(kb.can_write)}
            />
          }
          onTasksChanged={() => setStatsTick((t) => t + 1)}
        />
      </div>

      <AddDataWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        kbId={id}
        onImported={() => setTaskRefreshKey((k) => k + 1)}
      />

      <KbMemberDialog
        kbId={Number(id)}
        kbName={kb.name}
        ownerId={kb.owner_id}
        open={memberOpen}
        onOpenChange={setMemberOpen}
        canManage={Boolean(kb.can_manage)}
      />

      <KbGraphPreviewDialog
        kbId={Number(id)}
        kbName={kb.name}
        open={graphOpen}
        onOpenChange={setGraphOpen}
      />

      <AlignmentReviewDialog
        kbId={Number(id)}
        kbName={kb.name}
        open={reviewOpen}
        onOpenChange={setReviewOpen}
      />

      <Dialog open={reindexConfirmOpen} onOpenChange={setReindexConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>重建索引</DialogTitle>
            <DialogDescription>
              将按原文档重新切分并重新生成向量，操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-lg border border-rose-200/80 bg-rose-50/70 px-3.5 py-3 text-xs leading-relaxed text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
              <p className="font-medium">请确认后再操作：</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>通常仅在更换向量模型或向量数据异常时需要重建。</li>
                <li>会覆盖所有手动编辑和手动新增的切片；已禁用切片会重新生成并恢复启用。</li>
                <li>重建期间该知识库的检索结果不完整，完成后恢复。</li>
                <li>音视频资料不在重建范围内，需重新上传。</li>
              </ul>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setReindexConfirmOpen(false)}
                disabled={reindexStarting}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={reindexStarting}
                onClick={() => {
                  setReindexConfirmOpen(false);
                  void handleStartReindex();
                }}
              >
                {reindexStarting ? "正在受理…" : "确认重建"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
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
    <div className="glass-panel glass-panel-hover flex items-center gap-3 p-4">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${iconBg}`}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-slate-500 dark:text-stone-400">{label}</p>
        <p
          className="truncate text-lg font-semibold text-brand-800 dark:text-brand-200"
          title={typeof value === "string" ? value : undefined}
        >
          {value}
        </p>
        {/* 高度固定，有没有副行都不改变卡片高度 */}
        <p
          className={
            "h-4 truncate text-xs " +
            (hintTone === "busy"
              ? "text-brand-600 dark:text-brand-300"
              : hintTone === "bad"
                ? "text-rose-500 dark:text-rose-400"
                : "text-slate-400 dark:text-stone-500")
          }
        >
          {hint ?? ""}
        </p>
      </div>
    </div>
  );
}

function EmptyDataState({
  onImport,
  canImport,
}: {
  onImport: () => void;
  /**
   * 有没有内容写权限（后端的 `can_write`）。为假时不摆导入按钮，改为说明原因。
   *
   * 注意这个分支**不只对"成员"生效**：可见范围内但没被授成员角色的同租户用户、
   * 只带 `kb.read` 的自定义角色、被移除写权限的老成员，都会走到这里 ——
   * 所以文案不能说"你是本库的成员"，那样会让人以为自己在成员名单里。
   */
  canImport: boolean;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center py-16 text-center">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-200 to-brand-50 shadow-sm">
        <BookOpen className="h-8 w-8 text-brand-600 dark:text-brand-300" />
      </div>
      <h3 className="text-base font-semibold text-slate-800 dark:text-stone-200">开始构建知识库</h3>
      <p className="mt-1 w-full text-center text-sm text-slate-500 dark:text-stone-400">
        支持多种格式文档和音视频数据导入，让 AI 基于真实资料回答问题。
      </p>
      {canImport ? (
        <div className="mt-6">
          <Button type="button" onClick={onImport}>
            <Plus className="mr-1.5 h-4 w-4" />
            导入知识
          </Button>
        </div>
      ) : (
        <>
          <p className="mt-6 text-xs text-slate-400 dark:text-stone-500">
            你在本库没有编辑权限，导入知识需要被授予「可编辑」角色
          </p>
        </>
      )}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <div className="skeleton-block mb-6 h-32" />
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton-block h-20 rounded-xl" />
        ))}
      </div>
      <div className="skeleton-block flex-1" />
    </div>
  );
}
