"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeft, BookOpen, Globe, History, Users } from "lucide-react";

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
import { UrlSourcePanel } from "@/components/knowledge/url-source-panel";
import { KnowledgeWorkspace } from "@/components/knowledge/knowledge-workspace";
import { getKnowledgeBase } from "@/lib/api";
import { getCachedKnowledgeBase, setCachedKnowledgeBase } from "@/lib/kb-cache";
import type { KnowledgeBase } from "@/types/knowledge";

const AddDataWizard = dynamic(
  () => import("@/components/knowledge/add-data-wizard").then((mod) => mod.AddDataWizard),
  { ssr: false, loading: () => null },
);

export default function KnowledgeDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [kb, setKb] = useState<KnowledgeBase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<"file" | "qa" | "url">("file");
  const [memberOpen, setMemberOpen] = useState(false);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [taskRefreshKey, setTaskRefreshKey] = useState(0);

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

  if (loading) {
    return <p className="p-8 text-sm text-slate-400">正在加载知识库…</p>;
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

  const canManage = Boolean(kb.can_manage);

  const iconButton =
    "h-8 w-8 shrink-0 rounded-lg p-0 text-slate-400 hover:bg-white/70 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-white/15 dark:hover:text-brand-300";

  const sidebarHeader = (
    <div className="flex items-center gap-1.5">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => router.push("/knowledge")}
        className={iconButton}
        aria-label="返回知识库"
        title="返回知识库"
      >
        <ArrowLeft className="h-4 w-4" />
      </Button>
      <h1
        className="min-w-0 flex-1 truncate text-card-title font-semibold leading-tight text-brand-800 dark:text-brand-200"
        title={kb.name}
      >
        {kb.name}
      </h1>
      <Button variant="ghost" size="sm" className={iconButton} onClick={() => setUrlOpen(true)} aria-label="网页来源" title="网页来源">
        <Globe className="h-4 w-4" aria-hidden />
      </Button>
      <Button variant="ghost" size="sm" className={iconButton} onClick={() => setRecordsOpen(true)} aria-label="处理记录" title="处理记录">
        <History className="h-4 w-4" aria-hidden />
      </Button>
      {canManage && (
        <Button variant="ghost" size="sm" className={iconButton} onClick={() => setMemberOpen(true)} aria-label="成员管理" title="成员管理">
          <Users className="h-4 w-4" aria-hidden />
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <KnowledgeWorkspace
          kbId={id}
          canWrite={Boolean(kb.can_write)}
          refreshKey={taskRefreshKey}
          onImport={(mode = "file") => {
            setWizardMode(mode);
            setWizardOpen(true);
          }}
          onOpenRecords={() => setRecordsOpen(true)}
          sidebarHeader={sidebarHeader}
        />
      </div>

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

      <Dialog open={recordsOpen} onOpenChange={setRecordsOpen}>
        <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>处理记录</DialogTitle>
            <DialogDescription>查看该知识库的导入任务、处理状态与失败原因。</DialogDescription>
          </DialogHeader>
          <ImportTaskList
            kbId={id}
            refreshKey={taskRefreshKey}
            emptyState={<p className="py-8 text-center text-sm text-slate-400">暂无处理记录</p>}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={urlOpen} onOpenChange={setUrlOpen}>
        <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>网页来源</DialogTitle>
            <DialogDescription>查看网页抓取来源、同步状态与页面快照。</DialogDescription>
          </DialogHeader>
          <UrlSourcePanel kbId={id} canWrite={Boolean(kb.can_write)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
