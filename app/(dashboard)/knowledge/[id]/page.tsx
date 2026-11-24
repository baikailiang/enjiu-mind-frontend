"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
  FileText,
  Globe,
  History,
  Network,
  RefreshCw,
  Users,
  Wrench,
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
import { KnowledgeWorkspace } from "@/components/knowledge/knowledge-workspace";
import {
  ApiError,
  getKnowledgeBase,
  getReindexStatus,
  reindexKnowledgeBase,
} from "@/lib/api";
import { getCachedKnowledgeBase, setCachedKnowledgeBase } from "@/lib/kb-cache";
import { cn } from "@/lib/utils";
import type { KnowledgeBase, ReindexStatus } from "@/types/knowledge";

const AddDataWizard = dynamic(
  () => import("@/components/knowledge/add-data-wizard").then((mod) => mod.AddDataWizard),
  { ssr: false, loading: () => null },
);

const REINDEX_POLL_INTERVAL = 3000;

export default function KnowledgeDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [kb, setKb] = useState<KnowledgeBase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<"file" | "qa" | "url">("file");
  const [memberOpen, setMemberOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsMounted, setToolsMounted] = useState(false);
  const [toolsPosition, setToolsPosition] = useState({
    top: 0,
    left: 0,
    width: 320,
  });
  const toolsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const toolsCloseTimer = useRef<number | null>(null);
  const [taskRefreshKey, setTaskRefreshKey] = useState(0);
  const [reindex, setReindex] = useState<{
    batchId: string;
    total: number;
    skippedMedia: number;
  } | null>(null);
  const [reindexStatus, setReindexStatus] = useState<ReindexStatus | null>(null);
  const [reindexError, setReindexError] = useState<string | null>(null);
  const [reindexStarting, setReindexStarting] = useState(false);
  const [reindexConfirmOpen, setReindexConfirmOpen] = useState(false);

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
      .catch(() => setError("未找到该知识库"))
      .finally(() => setLoading(false));
  }, [id]);

  // 重建批次：轮询到终态为止
  useEffect(() => {
    if (!reindex) return;
    let stale = false;
    const poll = () => {
      getReindexStatus(id, reindex.batchId)
        .then((status) => {
          if (!stale) setReindexStatus(status);
        })
        .catch(() => {
          /* 下一轮继续 */
        });
    };
    poll();
    const timer = setInterval(poll, REINDEX_POLL_INTERVAL);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [id, reindex]);

  const reindexRunning =
    reindex !== null &&
    reindexStatus !== null &&
    (reindexStatus.status === "pending" || reindexStatus.status === "processing");

  // 重建结束刷新一次目录树与文档内容
  useEffect(() => {
    if (reindex && reindexStatus && !reindexRunning) {
      setTaskRefreshKey((key) => key + 1);
    }
  }, [reindex, reindexStatus, reindexRunning]);

  // 工具浮层打开时处理 Esc / 点击外部 / 滚动；关闭后清掉全局监听
  useEffect(() => {
    if (!toolsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setToolsOpen(false);
        toolsTriggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        toolsTriggerRef.current?.contains(target) ||
        toolsMenuRef.current?.contains(target)
      ) {
        return;
      }
      setToolsOpen(false);
    };
    const closeOnViewportChange = () => setToolsOpen(false);
    const onScroll = (event: Event) => {
      // 菜单内部滚动不算页面滚动，否则滚工具列表会把自己关掉
      if (toolsMenuRef.current?.contains(event.target as Node)) return;
      setToolsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", closeOnViewportChange);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", closeOnViewportChange);
    };
  }, [toolsOpen]);

  useEffect(
    () => () => {
      if (toolsCloseTimer.current !== null) {
        window.clearTimeout(toolsCloseTimer.current);
      }
    },
    []
  );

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
      setReindexError(err instanceof ApiError ? err.message : "发起重建失败，请稍后重试");
    } finally {
      setReindexStarting(false);
    }
  }

  if (loading) {
    return <WorkspaceSkeleton />;
  }

  if (error || !kb) {
    return (
      <div className="flex h-full flex-col">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/knowledge")}
          className="mb-4 -ml-2 w-fit text-slate-600 dark:text-stone-300"
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          返回知识库
        </Button>
        <div className="flex flex-1 items-center justify-center">
          <div className="glass-panel p-10 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 dark:bg-brand-500/15">
              <BookOpen className="h-7 w-7 text-brand-400 dark:text-brand-300" />
            </div>
            <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
              {error ?? "加载失败"}
            </p>
            <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
              请检查知识库是否存在，或稍后重试
            </p>
          </div>
        </div>
      </div>
    );
  }

  const canWrite = Boolean(kb.can_write);
  const canManage = Boolean(kb.can_manage);

  function clearToolsCloseTimer() {
    if (toolsCloseTimer.current !== null) {
      window.clearTimeout(toolsCloseTimer.current);
      toolsCloseTimer.current = null;
    }
  }

  function openTools() {
    clearToolsCloseTimer();
    const trigger = toolsTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    setToolsPosition({
      top: rect.bottom + 8,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
      width,
    });
    if (!toolsMenuRef.current) {
      // 第一次挂载先渲染隐藏态，下一帧再打开，进场动效才会生效
      setToolsMounted(true);
      requestAnimationFrame(() => setToolsOpen(true));
      return;
    }
    setToolsOpen(true);
  }

  function scheduleCloseTools() {
    clearToolsCloseTimer();
    toolsCloseTimer.current = window.setTimeout(() => {
      setToolsOpen(false);
      toolsCloseTimer.current = null;
    }, 140);
  }

  function selectTool(open: () => void) {
    setToolsOpen(false);
    open();
  }

  // 左栏顶部：名称、返回与工具入口都收进目录栏，页面不再单独占一行
  const sidebarHeader = (
    <div className="flex items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => router.push("/knowledge")}
        className="h-8 w-8 shrink-0 rounded-full p-0 text-slate-400 opacity-0 transition-opacity duration-150 hover:bg-white/70 hover:text-brand-700 hover:opacity-100 focus-visible:opacity-100 max-lg:opacity-100 dark:text-stone-500 dark:hover:bg-white/15 dark:hover:text-brand-300"
        aria-label="返回知识库"
      >
        <ArrowLeft className="h-4 w-4" />
      </Button>
      <h1
        className="min-w-0 flex-1 truncate text-card-title font-semibold leading-tight text-brand-800 dark:text-brand-200"
        title={kb.name}
      >
        {kb.name}
      </h1>
      <Button
        ref={toolsTriggerRef}
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 w-8 shrink-0 rounded-lg p-0 text-slate-400 hover:bg-white/70 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-white/15 dark:hover:text-brand-300"
        onClick={openTools}
        onMouseEnter={openTools}
        onMouseLeave={scheduleCloseTools}
        aria-label="知识库工具"
        title="知识库工具"
        aria-haspopup="menu"
        aria-expanded={toolsOpen}
      >
        <Wrench className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {reindex && (
        <div className="mb-3 shrink-0 space-y-1 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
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
                ? `，失败 ${reindexStatus.failed_tasks} 个（可在处理记录中查看原因）`
                : ""}
            </p>
          )}
          {reindex.skippedMedia > 0 && (
            <p>有 {reindex.skippedMedia} 个音视频文件未纳入重建：需重新上传或等待二期支持。</p>
          )}
          {reindexStatus?.error_message && (
            <p className="text-red-600 dark:text-red-400">{reindexStatus.error_message}</p>
          )}
          {reindexError && <p className="text-red-600 dark:text-red-400">{reindexError}</p>}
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

      <div className="min-h-0 flex-1">
        <KnowledgeWorkspace
          kbId={id}
          canWrite={canWrite}
          refreshKey={taskRefreshKey}
          onImport={(mode = "file") => {
            setWizardMode(mode);
            setWizardOpen(true);
          }}
          onOpenRecords={() => setRecordsOpen(true)}
          sidebarHeader={sidebarHeader}
        />
      </div>

      {toolsMounted &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={toolsMenuRef}
            role="menu"
            aria-label="知识库工具"
            onMouseEnter={clearToolsCloseTimer}
            onMouseLeave={scheduleCloseTools}
            style={{
              top: toolsPosition.top,
              left: toolsPosition.left,
              width: toolsPosition.width,
            }}
            className={cn(
              "fixed z-[60] max-h-[70vh] origin-top-left overflow-y-auto rounded-2xl border border-brand-100/80 bg-white p-2 shadow-warm-lg backdrop-blur-xl transition-all duration-150 ease-out dark:border-white/10 dark:bg-[#1b2735]",
              toolsOpen
                ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                : "pointer-events-none -translate-y-1.5 scale-95 opacity-0"
            )}
          >
            <p
              role="presentation"
              className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-stone-500"
            >
              内容
            </p>
            <ToolRow
              icon={<Globe className="h-4 w-4" aria-hidden />}
              title="网页来源"
              description="查看网页抓取来源、同步状态与页面快照"
              onClick={() => selectTool(() => setUrlOpen(true))}
            />
            <ToolRow
              icon={<History className="h-4 w-4" aria-hidden />}
              title="处理记录"
              description="查看导入任务、处理状态与失败原因"
              onClick={() => selectTool(() => setRecordsOpen(true))}
            />
            <div className="mx-2 my-1 border-t border-brand-100/70 dark:border-white/10" />
            <p
              role="presentation"
              className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-stone-500"
            >
              知识图谱
            </p>
            <ToolRow
              icon={<Network className="h-4 w-4" aria-hidden />}
              title="整库图谱"
              description="预览整个知识库的跨文档知识图谱"
              onClick={() => selectTool(() => setGraphOpen(true))}
            />
            <ToolRow
              icon={<ClipboardCheck className="h-4 w-4" aria-hidden />}
              title="对齐待复核"
              description="处理本库知识点与标准概念未对齐的候选"
              onClick={() => selectTool(() => setReviewOpen(true))}
            />
            {/* 开发测试入口：验收解析效果用，页面与这一项后续一起删除 */}
            <div className="mx-2 my-1 border-t border-brand-100/70 dark:border-white/10" />
            <p
              role="presentation"
              className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-stone-500"
            >
              开发测试
            </p>
            <ToolRow
              icon={<FileText className="h-4 w-4" aria-hidden />}
              title="解析 Markdown"
              description="查看导入任务解析后的 Markdown（验收用，后续删除）"
              onClick={() =>
                selectTool(() =>
                  window.open(
                    `/preview-markdown?kb=${id}`,
                    "_blank",
                    "noopener,noreferrer",
                  ),
                )
              }
            />
            {canManage && (
              <>
                <div className="mx-2 my-1 border-t border-brand-100/70 dark:border-white/10" />
                <p
                  role="presentation"
                  className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-stone-500"
                >
                  管理
                </p>
                <ToolRow
                  icon={<Users className="h-4 w-4" aria-hidden />}
                  title="成员管理"
                  description="管理知识库成员与权限"
                  onClick={() => selectTool(() => setMemberOpen(true))}
                />
                <ToolRow
                  icon={<RefreshCw className="h-4 w-4" aria-hidden />}
                  title={reindexRunning ? "重建索引（进行中）" : "重建索引"}
                  description="按原文档重新切分并生成向量，操作不可撤销"
                  danger
                  disabled={reindexStarting || reindexRunning}
                  onClick={() => selectTool(() => setReindexConfirmOpen(true))}
                />
              </>
            )}
          </div>,
          document.body
        )}

      <AddDataWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        kbId={id}
        initialMode={wizardMode}
        hideModeSwitch
        onImported={() => setTaskRefreshKey((key) => key + 1)}
      />

      <KbMemberDialog
        kbId={Number(id)}
        kbName={kb.name}
        ownerId={kb.owner_id}
        open={memberOpen}
        onOpenChange={setMemberOpen}
        canManage={canManage}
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

      <Dialog open={recordsOpen} onOpenChange={setRecordsOpen}>
        <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>处理记录</DialogTitle>
            <DialogDescription>
              查看该知识库的导入任务、处理状态与失败原因。
            </DialogDescription>
          </DialogHeader>
          <ImportTaskList
            kbId={id}
            refreshKey={taskRefreshKey}
            emptyState={<p className="py-10 text-center text-sm text-slate-400">暂无处理记录</p>}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={urlOpen} onOpenChange={setUrlOpen}>
        <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>网页来源</DialogTitle>
            <DialogDescription>
              查看网页抓取来源、同步状态与页面快照。
            </DialogDescription>
          </DialogHeader>
          <UrlSourcePanel kbId={id} canWrite={canWrite} />
        </DialogContent>
      </Dialog>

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

/** 工具菜单的一行：图标 + 名称 + 一句说明，点击后关闭菜单并打开对应弹窗 */
function ToolRow({
  icon,
  title,
  description,
  onClick,
  danger = false,
  disabled = false,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onClick: () => void;
  /** 重建索引这类有破坏性的操作使用警示色 */
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/10"
    >
      <span
        className={
          danger
            ? "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300"
            : "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"
        }
        aria-hidden
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-slate-700 dark:text-stone-200">
          {title}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-slate-400 dark:text-stone-500">
          {description}
        </span>
      </span>
    </button>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="flex h-full min-h-0 gap-3">
      <div className="skeleton-block hidden w-64 shrink-0 rounded-none xl:block" />
      <div className="skeleton-block min-h-0 flex-1 rounded-none" />
      <div className="skeleton-block hidden w-80 shrink-0 rounded-none xl:block" />
    </div>
  );
}
