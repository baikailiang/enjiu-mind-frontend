"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Eye,
  FileSearch,
  FileText,
  Flame,
  Heart,
  Loader2,
  MessageSquare,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Users,
  X,
} from "lucide-react";

import { KbIconDisplay } from "@/components/knowledge/kb-icon";
import { formatCompact } from "@/components/knowledge/kb-stats";
import { PlazaCover } from "@/components/knowledge/plaza-cover";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import {
  adminUnpublishKnowledgePlaza,
  ApiError,
  approveKnowledgePlazaReview,
  createKnowledgePlazaComment,
  deleteKnowledgePlazaComment,
  followKnowledgePlaza,
  listKnowledgeCategories,
  listKnowledgePlaza,
  listKnowledgePlazaAggregatedTopics,
  listKnowledgePlazaAudit,
  listKnowledgePlazaComments,
  listKnowledgePlazaDocuments,
  listKnowledgePlazaRecommendations,
  listKnowledgePlazaReviewQueue,
  recordKnowledgePlazaDocumentView,
  recordKnowledgePlazaView,
  rejectKnowledgePlazaReview,
  searchKnowledgePlazaDocuments,
  toggleKnowledgePlazaReaction,
  unfollowKnowledgePlaza,
} from "@/lib/api";
import { getUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import type {
  KnowledgeCategory,
  KnowledgePlazaAggregatedTopic,
  KnowledgePlazaComment,
  KnowledgePlazaDocSearchItem,
  KnowledgePlazaDocument,
  KnowledgePlazaItem,
  KnowledgePlazaReviewItem,
} from "@/types/knowledge";

const PAGE_SIZE = 12;
const SEARCH_DEBOUNCE = 300;

type PlazaTab = "recommended" | "latest" | "popular" | "following";

type AuditRow = {
  id: number;
  kb_id: number;
  action: string;
  actor_id?: number;
  reason: string;
  created_at?: string;
};

const ACTION_LABELS: Record<string, string> = {
  publish: "发布",
  unpublish: "下架",
  admin_unpublish: "强制下架",
  cover_update: "更新封面",
  cover_delete: "删除封面",
  submit_review: "提交审核",
  review_approve: "审核通过",
  review_reject: "审核驳回",
};

const TABS: { key: PlazaTab; label: string }[] = [
  { key: "recommended", label: "推荐" },
  { key: "latest", label: "最新" },
  { key: "popular", label: "热门" },
  { key: "following", label: "我关注的" },
];

function formatDate(iso?: string | null): string {
  if (!iso) return "暂无更新";
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "暂无更新";
  const days = Math.floor((Date.now() - value.getTime()) / 86400000);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(
    value.getDate(),
  ).padStart(2, "0")}`;
}

export default function KnowledgePlazaPage() {
  const [items, setItems] = useState<KnowledgePlazaItem[]>([]);
  const [featured, setFeatured] = useState<KnowledgePlazaItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [tab, setTab] = useState<PlazaTab>("recommended");
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [topics, setTopics] = useState<KnowledgePlazaAggregatedTopic[]>([]);
  const [hotDocs, setHotDocs] = useState<KnowledgePlazaDocument[]>([]);
  const [recommendations, setRecommendations] = useState<KnowledgePlazaItem[]>(
    [],
  );
  const [docResults, setDocResults] = useState<KnowledgePlazaDocSearchItem[]>(
    [],
  );
  const [docSearchLoading, setDocSearchLoading] = useState(false);
  const [docSearchError, setDocSearchError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKbId, setBusyKbId] = useState<number | null>(null);
  const [reactionBusy, setReactionBusy] = useState<string | null>(null);
  const [moderateTarget, setModerateTarget] =
    useState<KnowledgePlazaItem | null>(null);
  const [moderateReason, setModerateReason] = useState("");
  const [moderateBusy, setModerateBusy] = useState(false);
  const [moderateError, setModerateError] = useState("");
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [moderator, setModerator] = useState(false);
  const [commentsTarget, setCommentsTarget] =
    useState<KnowledgePlazaItem | null>(null);
  const [comments, setComments] = useState<KnowledgePlazaComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState("");
  const [commentText, setCommentText] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewRows, setReviewRows] = useState<KnowledgePlazaReviewItem[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [reviewBusyKbId, setReviewBusyKbId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] =
    useState<KnowledgePlazaReviewItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectBusy, setRejectBusy] = useState(false);

  const currentUserId = getUser()?.id ?? null;

  useEffect(() => {
    const timer = window.setTimeout(
      () => setKeyword(keywordInput.trim()),
      SEARCH_DEBOUNCE,
    );
    return () => window.clearTimeout(timer);
  }, [keywordInput]);

  useEffect(() => {
    setPage(1);
  }, [keyword, categoryId, tab]);

  useEffect(() => {
    let alive = true;
    void listKnowledgeCategories()
      .then((rows) => {
        if (alive) setCategories(rows.filter((item) => item.parent_id == null));
      })
      .catch(() => {
        if (alive) setCategories([]);
      });
    void listKnowledgePlazaAggregatedTopics(8)
      .then((response) => {
        if (alive) setTopics(response.items);
      })
      .catch(() => {
        if (alive) setTopics([]);
      });
    void listKnowledgePlazaDocuments(8)
      .then((response) => {
        if (alive) setHotDocs(response.items);
      })
      .catch(() => {
        if (alive) setHotDocs([]);
      });
    void listKnowledgePlazaRecommendations(6)
      .then((response) => {
        if (alive) setRecommendations(response.items);
      })
      .catch(() => {
        if (alive) setRecommendations([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!keyword) {
      setDocResults([]);
      setDocSearchError("");
      setDocSearchLoading(false);
      return;
    }
    let alive = true;
    setDocSearchLoading(true);
    setDocSearchError("");
    void searchKnowledgePlazaDocuments(keyword, 20)
      .then((response) => {
        if (alive) setDocResults(response.items);
      })
      .catch((err) => {
        if (!alive) return;
        setDocResults([]);
        setDocSearchError(
          err instanceof ApiError ? err.message : "文档搜索失败",
        );
      })
      .finally(() => {
        if (alive) setDocSearchLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [keyword]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await listKnowledgePlaza({
        keyword: keyword || undefined,
        category_id: categoryId ?? undefined,
        sort: tab === "following" ? "latest" : tab,
        following: tab === "following",
        page,
        page_size: PAGE_SIZE,
      });
      setItems(response.items);
      setFeatured(response.featured);
      setTotal(response.total);
      setModerator(Boolean(response.can_moderate));
    } catch (err) {
      setItems([]);
      setFeatured([]);
      setTotal(0);
      setError(err instanceof ApiError ? err.message : "知识广场加载失败");
    } finally {
      setLoading(false);
    }
  }, [categoryId, keyword, page, tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleFollow(item: KnowledgePlazaItem) {
    if (busyKbId != null) return;
    setBusyKbId(item.id);
    try {
      const result = item.is_following
        ? await unfollowKnowledgePlaza(item.id)
        : await followKnowledgePlaza(item.id);
      patchItem(item.id, {
        is_following: result.is_following,
        follow_count: result.follow_count,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "关注操作失败");
    } finally {
      setBusyKbId(null);
    }
  }

  function patchItem(id: number, patch: Partial<KnowledgePlazaItem>) {
    const apply = (current: KnowledgePlazaItem[]) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row));
    setItems(apply);
    setFeatured(apply);
    setRecommendations(apply);
  }

  async function toggleReaction(
    item: KnowledgePlazaItem,
    kind: "like" | "favorite",
  ) {
    const key = `${kind}-${item.id}`;
    if (reactionBusy) return;
    setReactionBusy(key);
    try {
      const result = await toggleKnowledgePlazaReaction(item.id, kind);
      patchItem(item.id, {
        like_count: result.like_count,
        favorite_count: result.favorite_count,
        liked: kind === "like" ? result.active : item.liked,
        favorited: kind === "favorite" ? result.active : item.favorited,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "互动操作失败");
    } finally {
      setReactionBusy(null);
    }
  }

  async function openComments(item: KnowledgePlazaItem) {
    setCommentsTarget(item);
    setComments([]);
    setCommentsError("");
    setCommentText("");
    setCommentsLoading(true);
    try {
      const response = await listKnowledgePlazaComments(item.id, 1, 30);
      setComments(response.items);
    } catch (err) {
      setCommentsError(
        err instanceof ApiError ? err.message : "评论加载失败",
      );
    } finally {
      setCommentsLoading(false);
    }
  }

  async function submitComment() {
    if (!commentsTarget || commentBusy) return;
    const text = commentText.trim();
    if (!text) return;
    setCommentBusy(true);
    setCommentsError("");
    try {
      const created = await createKnowledgePlazaComment(
        commentsTarget.id,
        text,
      );
      setComments((current) => [created, ...current]);
      setCommentText("");
      patchItem(commentsTarget.id, {
        comment_count: commentsTarget.comment_count + 1,
      });
      setCommentsTarget((current) =>
        current
          ? { ...current, comment_count: current.comment_count + 1 }
          : current,
      );
    } catch (err) {
      setCommentsError(err instanceof ApiError ? err.message : "评论发布失败");
    } finally {
      setCommentBusy(false);
    }
  }

  async function removeComment(comment: KnowledgePlazaComment) {
    if (!commentsTarget) return;
    setCommentsError("");
    try {
      await deleteKnowledgePlazaComment(commentsTarget.id, comment.id);
      setComments((current) => current.filter((row) => row.id !== comment.id));
      patchItem(commentsTarget.id, {
        comment_count: Math.max(0, commentsTarget.comment_count - 1),
      });
      setCommentsTarget((current) =>
        current
          ? { ...current, comment_count: Math.max(0, current.comment_count - 1) }
          : current,
      );
    } catch (err) {
      setCommentsError(err instanceof ApiError ? err.message : "评论删除失败");
    }
  }

  async function openReviewQueue() {
    setReviewOpen(true);
    setReviewTargetReset();
    setReviewLoading(true);
    setReviewError("");
    try {
      const response = await listKnowledgePlazaReviewQueue();
      setReviewRows(response.items);
    } catch (err) {
      setReviewRows([]);
      setReviewError(
        err instanceof ApiError ? err.message : "审核队列加载失败",
      );
    } finally {
      setReviewLoading(false);
    }
  }

  function setReviewTargetReset() {
    setRejectTarget(null);
    setRejectReason("");
  }

  async function approveReview(row: KnowledgePlazaReviewItem) {
    if (reviewBusyKbId != null) return;
    setReviewBusyKbId(row.kb_id);
    setReviewError("");
    try {
      await approveKnowledgePlazaReview(row.kb_id);
      setReviewRows((current) => current.filter((item) => item.kb_id !== row.kb_id));
      void load();
      void listKnowledgePlazaRecommendations(6)
        .then((response) => setRecommendations(response.items))
        .catch(() => undefined);
    } catch (err) {
      setReviewError(
        err instanceof ApiError ? err.message : "审核操作失败",
      );
    } finally {
      setReviewBusyKbId(null);
    }
  }

  async function submitReject() {
    if (!rejectTarget || rejectBusy) return;
    const reason = rejectReason.trim();
    if (!reason) {
      setReviewError("请填写驳回原因");
      return;
    }
    setRejectBusy(true);
    setReviewError("");
    try {
      await rejectKnowledgePlazaReview(rejectTarget.kb_id, reason);
      setReviewRows((current) =>
        current.filter((item) => item.kb_id !== rejectTarget.kb_id),
      );
      setRejectTarget(null);
      setRejectReason("");
    } catch (err) {
      setReviewError(err instanceof ApiError ? err.message : "驳回失败");
    } finally {
      setRejectBusy(false);
    }
  }

  function openHotDocument(doc: KnowledgePlazaDocument) {
    void recordKnowledgePlazaDocumentView(doc.kb_id, doc.task_id).catch(() => {
      // 热度统计失败不影响打开文档
    });
  }

  function openKnowledge(item: KnowledgePlazaItem) {
    void recordKnowledgePlazaView(item.id).catch(() => {
      // 浏览统计失败不影响进入知识库
    });
  }

  async function submitModerate() {
    if (!moderateTarget || moderateBusy) return;
    const reason = moderateReason.trim();
    if (!reason) {
      setModerateError("请填写下架原因");
      return;
    }
    setModerateBusy(true);
    setModerateError("");
    try {
      await adminUnpublishKnowledgePlaza(moderateTarget.id, reason);
      const removedId = moderateTarget.id;
      setItems((current) => current.filter((row) => row.id !== removedId));
      setFeatured((current) => current.filter((row) => row.id !== removedId));
      setTotal((current) => Math.max(0, current - 1));
      setModerateTarget(null);
      setModerateReason("");
    } catch (err) {
      setModerateError(
        err instanceof ApiError ? err.message : "强制下架失败，请稍后重试",
      );
    } finally {
      setModerateBusy(false);
    }
  }

  async function openAudit() {
    setAuditOpen(true);
    setAuditLoading(true);
    setAuditError("");
    try {
      const response = await listKnowledgePlazaAudit(100);
      setAuditRows(response.items);
    } catch (err) {
      setAuditRows([]);
      setAuditError(
        err instanceof ApiError ? err.message : "治理记录加载失败",
      );
    } finally {
      setAuditLoading(false);
    }
  }

  const canModerate = useMemo(
    () =>
      moderator || [...items, ...featured].some((item) => item.can_moderate),
    [featured, items, moderator],
  );

  const highlighted = useMemo(
    () => (tab === "following" ? [] : featured.slice(0, 2)),
    [featured, tab],
  );

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/knowledge"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:text-stone-500 dark:hover:bg-white/5 dark:hover:text-brand-300"
            aria-label="返回知识库"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-[0_6px_16px_-8px_rgba(40,83,162,0.75)] dark:bg-brand-700">
            <BookOpen className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-[22px] font-semibold leading-tight tracking-[-0.3px] text-brand-800 dark:text-brand-200">
              知识广场
            </h1>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-stone-400">
              发现组织内公开的知识库、专题和资料
            </p>
          </div>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          {canModerate ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void openReviewQueue()}
                className="shrink-0"
              >
                <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                审核队列
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void openAudit()}
                className="shrink-0"
              >
                <ShieldAlert className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                治理记录
              </Button>
            </>
          ) : null}
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-stone-500" />
            <input
              type="text"
              placeholder="搜索知识库、标签、文档内容…"
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
              className="h-9 w-full rounded-[10px] border border-brand-200/70 bg-white/80 pl-9 pr-9 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-brand-400 focus:bg-white focus:ring-2 focus:ring-brand-500/15 dark:border-brand-500/30 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500 dark:focus:bg-white/10"
            />
            {keywordInput ? (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => setKeywordInput("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 dark:hover:bg-white/10 dark:hover:text-brand-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200/70 bg-rose-50/70 px-4 py-3 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      {highlighted.length > 0 ? (
        <section className="grid gap-3 md:grid-cols-2">
          {highlighted.map((item) => (
            <PlazaFeatureCard
              key={`featured-${item.id}`}
              item={item}
              busy={busyKbId === item.id}
              busyLike={reactionBusy === `like-${item.id}`}
              busyFavorite={reactionBusy === `favorite-${item.id}`}
              onFollow={() => void toggleFollow(item)}
              onLike={() => void toggleReaction(item, "like")}
              onFavorite={() => void toggleReaction(item, "favorite")}
              onComments={() => void openComments(item)}
              onOpen={() => openKnowledge(item)}
              onModerate={() => setModerateTarget(item)}
            />
          ))}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-brand-100/70 bg-white/75 px-2.5 py-2 shadow-[0_1px_2px_rgba(20,30,50,0.04),0_10px_28px_-18px_rgba(20,30,50,0.30)] backdrop-blur-xl dark:border-white/10 dark:bg-[#131c28]/85">
        <button
          type="button"
          onClick={() => setCategoryId(null)}
          className={cn(
            "rounded-full border px-3 py-1 text-[13px] transition-colors",
            categoryId == null
              ? "border-brand-300/70 bg-brand-50 font-medium text-brand-800 dark:border-brand-500/40 dark:bg-brand-500/20 dark:text-brand-200"
              : "border-brand-100/80 bg-white/70 text-slate-600 hover:border-brand-200 dark:border-white/10 dark:bg-white/5 dark:text-stone-300",
          )}
        >
          全部
        </button>
        {categories.map((category) => (
          <button
            key={category.id}
            type="button"
            onClick={() => setCategoryId(category.id)}
            className={cn(
              "rounded-full border px-3 py-1 text-[13px] transition-colors",
              categoryId === category.id
                ? "border-brand-300/70 bg-brand-50 font-medium text-brand-800 dark:border-brand-500/40 dark:bg-brand-500/20 dark:text-brand-200"
                : "border-brand-100/80 bg-white/70 text-slate-600 hover:border-brand-200 dark:border-white/10 dark:bg-white/5 dark:text-stone-300",
            )}
          >
            {category.name}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-0.5 rounded-full border border-brand-100/80 bg-white/60 p-0.5 dark:border-white/10 dark:bg-white/5">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "rounded-full px-2.5 py-1 text-micro transition-colors",
                tab === item.key
                  ? "bg-brand-100 font-medium text-brand-800 dark:bg-brand-500/20 dark:text-brand-200"
                  : "text-slate-500 hover:text-brand-700 dark:text-stone-400 dark:hover:text-brand-300",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {topics.length > 0 ? (
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-caption font-medium text-slate-500 dark:text-stone-400">
              <Sparkles className="h-3.5 w-3.5 text-brand-500 dark:text-brand-300" aria-hidden />
              热门专题
              <span className="text-micro font-normal text-slate-400 dark:text-stone-500">
                跨知识库聚合
              </span>
            </div>
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr))]">
              {topics.map((topic) => (
                <Link
                  key={topic.name}
                  href={`/knowledge/${topic.kbs[0]?.id ?? ""}`}
                  className="group rounded-xl border border-brand-100/70 bg-white/60 px-3 py-2.5 transition-colors hover:border-brand-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-brand-500/40"
                >
                  <p className="truncate text-caption font-medium text-slate-700 group-hover:text-brand-700 dark:text-stone-200 dark:group-hover:text-brand-300">
                    {topic.name}
                  </p>
                  <p className="mt-1 truncate text-micro text-slate-400 dark:text-stone-500">
                    {topic.doc_count} 篇 · {topic.kb_count} 个知识库
                  </p>
                  {topic.kbs.length > 1 ? (
                    <p className="mt-0.5 truncate text-[10px] text-slate-400 dark:text-stone-600">
                      {topic.kbs.map((kb) => kb.name).join("、")}
                    </p>
                  ) : null}
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        {hotDocs.length > 0 ? (
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-caption font-medium text-slate-500 dark:text-stone-400">
              <Flame className="h-3.5 w-3.5 text-orange-500 dark:text-orange-400" aria-hidden />
              热门文档
              <span className="text-micro font-normal text-slate-400 dark:text-stone-500">
                来自已发布知识库
              </span>
            </div>
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr))]">
              {hotDocs.map((doc) => (
                <Link
                  key={`${doc.kb_id}-${doc.task_id}`}
                  href={`/knowledge/${doc.kb_id}`}
                  onClick={() => openHotDocument(doc)}
                  className="group flex items-start gap-2 rounded-xl border border-brand-100/70 bg-white/60 px-3 py-2.5 transition-colors hover:border-brand-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-brand-500/40"
                >
                  <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500/80 dark:text-brand-300/80" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-caption font-medium text-slate-700 group-hover:text-brand-700 dark:text-stone-200 dark:group-hover:text-brand-300">
                      {doc.filename}
                    </span>
                    <span className="mt-0.5 flex items-center gap-2 text-micro text-slate-400 dark:text-stone-500">
                      <span className="truncate">{doc.kb_name}</span>
                      <span className="ml-auto inline-flex shrink-0 items-center gap-0.5">
                        <Eye className="h-3 w-3" aria-hidden />
                        {formatCompact(doc.view_count)}
                      </span>
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      {keyword ? (
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-caption font-medium text-slate-500 dark:text-stone-400">
            <FileSearch className="h-3.5 w-3.5 text-brand-500 dark:text-brand-300" aria-hidden />
            文档命中
            <span className="text-micro font-normal text-slate-400 dark:text-stone-500">
              「{keyword}」
            </span>
          </div>
          {docSearchLoading ? (
            <div className="flex items-center gap-2 rounded-xl border border-brand-100/70 bg-white/60 px-3 py-3 text-caption text-slate-400 dark:border-white/10 dark:bg-white/[0.03]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              正在检索文档内容
            </div>
          ) : docSearchError ? (
            <p className="rounded-xl border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {docSearchError}
            </p>
          ) : docResults.length === 0 ? (
            <p className="rounded-xl border border-dashed border-brand-200/70 px-3 py-3 text-caption text-slate-400 dark:border-white/10 dark:text-stone-500">
              没有找到匹配的文档内容
            </p>
          ) : (
            <div className="space-y-2">
              {docResults.map((doc) => (
                <Link
                  key={`${doc.kb_id}-${doc.task_id}`}
                  href={`/knowledge/${doc.kb_id}`}
                  className="group block rounded-xl border border-brand-100/70 bg-white/60 px-3 py-2.5 transition-colors hover:border-brand-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-brand-500/40"
                >
                  <div className="flex items-center gap-2">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-brand-500/80 dark:text-brand-300/80" aria-hidden />
                    <span className="truncate text-caption font-medium text-slate-700 group-hover:text-brand-700 dark:text-stone-200 dark:group-hover:text-brand-300">
                      {doc.filename}
                    </span>
                    <span className="ml-auto shrink-0 text-micro text-slate-400 dark:text-stone-500">
                      {doc.kb_name} · 命中 {doc.match_count} 处
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-micro leading-relaxed text-slate-500 dark:text-stone-400">
                    {doc.snippet}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {!keyword &&
      categoryId == null &&
      tab === "recommended" &&
      recommendations.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-caption font-medium text-slate-500 dark:text-stone-400">
            <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" aria-hidden />
            为你推荐
            <span className="text-micro font-normal text-slate-400 dark:text-stone-500">
              根据你的关注、点赞、收藏与浏览
            </span>
          </div>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
            {recommendations.map((item) => (
              <Link
                key={`recommend-${item.id}`}
                href={`/knowledge/${item.id}`}
                onClick={() => openKnowledge(item)}
                className="group flex items-start gap-2 rounded-xl border border-amber-100/80 bg-amber-50/40 px-3 py-2.5 transition-colors hover:border-amber-300 hover:bg-amber-50 dark:border-amber-500/20 dark:bg-amber-500/[0.06] dark:hover:border-amber-400/40"
              >
                <KbIconDisplay
                  icon={item.icon ?? undefined}
                  name={item.name}
                  size="sm"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-caption font-medium text-slate-700 group-hover:text-amber-800 dark:text-stone-200 dark:group-hover:text-amber-300">
                    {item.name}
                  </span>
                  <span className="mt-0.5 line-clamp-1 text-micro text-slate-500 dark:text-stone-400">
                    {item.summary || item.description || "暂无简介"}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {loading ? (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))]">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="skeleton-block h-[190px] rounded-[14px]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-brand-200/80 px-6 py-16 text-center dark:border-white/10">
          <BookOpen className="mx-auto h-8 w-8 text-slate-300 dark:text-stone-600" />
          <p className="mt-3 text-caption font-medium text-slate-600 dark:text-stone-300">
            {tab === "following" ? "还没有关注的知识库" : "暂时没有可浏览的知识库"}
          </p>
          <p className="mt-1 text-micro text-slate-400 dark:text-stone-500">
            {tab === "following"
              ? "关注后，新的公开知识会出现在这里"
              : "知识库管理员发布到广场后会出现在这里"}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))]">
          {items.map((item) => (
            <PlazaCard
              key={item.id}
              item={item}
              busy={busyKbId === item.id}
              busyLike={reactionBusy === `like-${item.id}`}
              busyFavorite={reactionBusy === `favorite-${item.id}`}
              onFollow={() => void toggleFollow(item)}
              onLike={() => void toggleReaction(item, "like")}
              onFavorite={() => void toggleReaction(item, "favorite")}
              onComments={() => void openComments(item)}
              onOpen={() => openKnowledge(item)}
              onModerate={() => setModerateTarget(item)}
            />
          ))}
        </div>
      )}

      {total > PAGE_SIZE ? (
        <Pagination
          page={page}
          totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          onPageChange={setPage}
          summary={`共 ${total} 个知识库`}
        />
      ) : null}

      <Dialog
        open={moderateTarget != null}
        onOpenChange={(next) => {
          if (!next && !moderateBusy) {
            setModerateTarget(null);
            setModerateReason("");
            setModerateError("");
          }
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>强制下架</DialogTitle>
          </DialogHeader>
          <p className="text-caption leading-relaxed text-slate-500 dark:text-stone-400">
            将「{moderateTarget?.name ?? "该知识库"}」从知识广场下架，不会删除知识库或文档。下架原因会写入治理记录。
          </p>
          <textarea
            value={moderateReason}
            onChange={(event) => setModerateReason(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="请填写下架原因，例如：内容不适宜公开展示"
            className="w-full resize-none rounded-[10px] border border-brand-200/70 bg-white/80 px-3 py-2 text-caption text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-500/15 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500"
          />
          {moderateError ? (
            <p className="rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {moderateError}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setModerateTarget(null);
                setModerateReason("");
                setModerateError("");
              }}
              disabled={moderateBusy}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void submitModerate()}
              disabled={moderateBusy}
            >
              {moderateBusy ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : null}
              确认下架
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={auditOpen} onOpenChange={setAuditOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>治理记录</DialogTitle>
          </DialogHeader>
          {auditLoading ? (
            <div className="flex items-center justify-center py-10 text-caption text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载
            </div>
          ) : auditError ? (
            <p className="rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {auditError}
            </p>
          ) : auditRows.length === 0 ? (
            <p className="py-8 text-center text-caption text-slate-400">
              暂无治理记录
            </p>
          ) : (
            <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {auditRows.map((row) => (
                <div
                  key={row.id}
                  className="rounded-lg border border-brand-100/70 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <div className="flex items-center gap-2 text-caption">
                    <span className="rounded bg-brand-50 px-1.5 py-px text-micro text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                      {ACTION_LABELS[row.action] ?? row.action}
                    </span>
                    <span className="text-slate-600 dark:text-stone-300">
                      知识库 #{row.kb_id}
                    </span>
                    <span className="ml-auto text-micro text-slate-400 dark:text-stone-500">
                      {formatDate(row.created_at)}
                    </span>
                  </div>
                  {row.reason ? (
                    <p className="mt-1 text-micro leading-relaxed text-slate-500 dark:text-stone-400">
                      {row.reason}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={commentsTarget != null}
        onOpenChange={(next) => {
          if (!next && !commentBusy) {
            setCommentsTarget(null);
            setComments([]);
            setCommentsError("");
            setCommentText("");
          }
        }}
      >
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>
              评论 · {commentsTarget?.name ?? "知识库"}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
            {commentsLoading ? (
              <div className="flex items-center justify-center py-8 text-caption text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                正在加载评论
              </div>
            ) : comments.length === 0 ? (
              <p className="py-8 text-center text-caption text-slate-400">
                还没有评论，来说两句吧
              </p>
            ) : (
              comments.map((comment) => {
                const canDelete =
                  comment.user_id === currentUserId ||
                  Boolean(commentsTarget?.can_moderate) ||
                  Boolean(commentsTarget?.can_manage);
                return (
                  <div
                    key={comment.id}
                    className="rounded-lg border border-brand-100/70 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]"
                  >
                    <div className="flex items-center gap-2 text-micro">
                      <span className="font-medium text-slate-600 dark:text-stone-300">
                        {comment.username}
                      </span>
                      <span className="text-slate-400 dark:text-stone-500">
                        {formatDate(comment.created_at)}
                      </span>
                      {canDelete ? (
                        <button
                          type="button"
                          onClick={() => void removeComment(comment)}
                          className="ml-auto rounded px-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                          aria-label="删除评论"
                        >
                          删除
                        </button>
                      ) : null}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-caption leading-relaxed text-slate-600 dark:text-stone-300">
                      {comment.content}
                    </p>
                  </div>
                );
              })
            )}
          </div>
          {commentsError ? (
            <p className="rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {commentsError}
            </p>
          ) : null}
          <div className="space-y-2">
            <textarea
              value={commentText}
              onChange={(event) => setCommentText(event.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="写下你的看法…"
              className="w-full resize-none rounded-[10px] border border-brand-200/70 bg-white/80 px-3 py-2 text-caption text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-500/15 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500"
            />
            <div className="flex items-center gap-2">
              <span className="text-micro text-slate-400 dark:text-stone-500">
                {commentText.length}/2000
              </span>
              <Button
                type="button"
                size="sm"
                className="ml-auto"
                onClick={() => void submitComment()}
                disabled={commentBusy || !commentText.trim()}
              >
                {commentBusy ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : null}
                发表评论
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={reviewOpen}
        onOpenChange={(next) => {
          setReviewOpen(next);
          if (!next) setReviewTargetReset();
        }}
      >
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>发布审核队列</DialogTitle>
          </DialogHeader>
          {reviewLoading ? (
            <div className="flex items-center justify-center py-10 text-caption text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载
            </div>
          ) : reviewRows.length === 0 ? (
            <p className="py-8 text-center text-caption text-slate-400">
              暂无待审核的发布申请
            </p>
          ) : (
            <div className="max-h-[440px] space-y-2 overflow-y-auto pr-1">
              {reviewRows.map((row) => (
                <div
                  key={row.kb_id}
                  className="rounded-lg border border-brand-100/70 bg-white/60 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-caption font-medium text-slate-700 dark:text-stone-200">
                      {row.name}
                    </span>
                    <span className="ml-auto shrink-0 text-micro text-slate-400 dark:text-stone-500">
                      {row.submitted_by_name ?? "未知"} ·{" "}
                      {formatDate(row.submitted_at)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-micro leading-relaxed text-slate-500 dark:text-stone-400">
                    {row.summary || "暂无简介"}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {row.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-brand-50/70 px-1.5 py-px text-[10px] text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"
                      >
                        {tag}
                      </span>
                    ))}
                    <span className="ml-auto flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void approveReview(row)}
                        disabled={reviewBusyKbId != null}
                      >
                        通过
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-rose-600 hover:text-rose-700 dark:text-rose-300"
                        onClick={() => {
                          setRejectTarget(row);
                          setRejectReason("");
                          setReviewError("");
                        }}
                        disabled={reviewBusyKbId != null}
                      >
                        驳回
                      </Button>
                    </span>
                  </div>
                  {rejectTarget?.kb_id === row.kb_id ? (
                    <div className="mt-2 space-y-1.5 rounded-lg border border-rose-200/70 bg-rose-50/50 p-2 dark:border-rose-500/20 dark:bg-rose-500/10">
                      <textarea
                        value={rejectReason}
                        onChange={(event) => setRejectReason(event.target.value)}
                        maxLength={500}
                        rows={2}
                        placeholder="请填写驳回原因"
                        className="w-full resize-none rounded-lg border border-rose-200/70 bg-white/80 px-2.5 py-1.5 text-micro text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-rose-400 dark:border-rose-500/25 dark:bg-white/5 dark:text-stone-200"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setRejectTarget(null);
                            setRejectReason("");
                          }}
                          disabled={rejectBusy}
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => void submitReject()}
                          disabled={rejectBusy || !rejectReason.trim()}
                        >
                          {rejectBusy ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          确认驳回
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {reviewError ? (
            <p className="rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {reviewError}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PlazaFeatureCard({
  item,
  busy,
  busyLike,
  busyFavorite,
  onFollow,
  onLike,
  onFavorite,
  onComments,
  onOpen,
  onModerate,
}: {
  item: KnowledgePlazaItem;
  busy: boolean;
  busyLike: boolean;
  busyFavorite: boolean;
  onFollow: () => void;
  onLike: () => void;
  onFavorite: () => void;
  onComments: () => void;
  onOpen: () => void;
  onModerate: () => void;
}) {
  return (
    <Link
      href={`/knowledge/${item.id}`}
      onClick={onOpen}
      className="group relative overflow-hidden rounded-2xl border border-brand-200/70 bg-gradient-to-br from-brand-50 via-white to-brand-50/40 p-4 shadow-[0_10px_30px_-24px_rgba(40,83,162,0.6)] transition-transform hover:-translate-y-px dark:border-brand-500/20 dark:from-brand-500/10 dark:via-transparent dark:to-brand-500/5"
    >
      {item.cover_url ? (
        <div className="-mx-4 -mt-4 mb-3 h-28 overflow-hidden border-b border-brand-100/70 dark:border-white/10">
          <PlazaCover
            kbId={item.id}
            coverUrl={item.cover_url}
            alt={`${item.name} 封面`}
          />
        </div>
      ) : null}
      <div className="flex items-start gap-3">
        <KbIconDisplay icon={item.icon ?? undefined} name={item.name} size="sm" />
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-100/80 px-2 py-0.5 text-micro text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
            <Sparkles className="h-3 w-3" aria-hidden />
            精选
          </span>
          <h2 className="mt-2 truncate text-card-title font-semibold text-brand-900 dark:text-brand-100">
            {item.name}
          </h2>
          <p className="mt-1 line-clamp-2 text-caption leading-relaxed text-slate-500 dark:text-stone-400">
            {item.summary || item.description || "暂无简介"}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-micro text-slate-400 dark:text-stone-500">
        <span className="flex items-center gap-1">
          <FileText className="h-3 w-3" aria-hidden />
          {formatCompact(item.doc_count)} 个文档
        </span>
        <span className="flex items-center gap-1">
          <Users className="h-3 w-3" aria-hidden />
          {formatCompact(item.follow_count)} 关注
        </span>
        <span className="flex items-center gap-1">
          <Eye className="h-3 w-3" aria-hidden />
          {formatCompact(item.view_count)}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <PlazaReactionButton
            label={item.liked ? "取消点赞" : "点赞"}
            active={item.liked}
            busy={busyLike}
            count={item.like_count}
            onClick={onLike}
            icon={<Heart className={cn("h-3 w-3", item.liked && "fill-current")} aria-hidden />}
          />
          <PlazaReactionButton
            label={item.favorited ? "取消收藏" : "收藏"}
            active={item.favorited}
            busy={busyFavorite}
            count={item.favorite_count}
            onClick={onFavorite}
            icon={<Bookmark className={cn("h-3 w-3", item.favorited && "fill-current")} aria-hidden />}
          />
          <PlazaReactionButton
            label="查看评论"
            active={false}
            busy={false}
            count={item.comment_count}
            onClick={onComments}
            icon={<MessageSquare className="h-3 w-3" aria-hidden />}
          />
        </span>
        {item.can_moderate ? (
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onModerate();
            }}
            title="强制下架"
            className="inline-flex items-center gap-1 rounded-full border border-rose-200/70 bg-white/70 px-2.5 py-1 text-micro text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50 dark:border-rose-500/25 dark:bg-white/5 dark:text-rose-300 dark:hover:bg-rose-500/10"
          >
            <ShieldAlert className="h-3 w-3" aria-hidden />
            下架
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onFollow();
          }}
          className="inline-flex items-center gap-1 rounded-full border border-brand-200/80 bg-white/70 px-2.5 py-1 text-micro text-brand-700 transition-colors hover:border-brand-300 disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-brand-300"
        >
          <Star
            className={cn("h-3 w-3", item.is_following && "fill-current")}
            aria-hidden
          />
          {item.is_following ? "已关注" : "关注"}
        </button>
      </div>
    </Link>
  );
}

function PlazaCard({
  item,
  busy,
  busyLike,
  busyFavorite,
  onFollow,
  onLike,
  onFavorite,
  onComments,
  onOpen,
  onModerate,
}: {
  item: KnowledgePlazaItem;
  busy: boolean;
  busyLike: boolean;
  busyFavorite: boolean;
  onFollow: () => void;
  onLike: () => void;
  onFavorite: () => void;
  onComments: () => void;
  onOpen: () => void;
  onModerate: () => void;
}) {
  return (
    <Link
      href={`/knowledge/${item.id}`}
      onClick={onOpen}
      className="group flex flex-col gap-2.5 rounded-[14px] border border-brand-100/70 bg-[#fffdfa]/95 p-4 shadow-[0_1px_2px_rgba(20,30,50,0.04),0_10px_28px_-18px_rgba(20,30,50,0.25)] transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-brand-300/70 hover:shadow-[0_2px_4px_rgba(20,30,50,0.05),0_16px_34px_-20px_rgba(20,30,50,0.40)] dark:border-white/10 dark:bg-[#131c28]/90 dark:hover:border-brand-500/40"
    >
      {item.cover_url ? (
        <div className="-mx-4 -mt-4 h-28 overflow-hidden rounded-t-[14px] border-b border-brand-100/70 dark:border-white/10">
          <PlazaCover
            kbId={item.id}
            coverUrl={item.cover_url}
            alt={`${item.name} 封面`}
          />
        </div>
      ) : null}
      <div className="flex items-start gap-2.5">
        <KbIconDisplay icon={item.icon ?? undefined} name={item.name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px] font-semibold leading-snug text-slate-800 group-hover:text-brand-700 dark:text-stone-100 dark:group-hover:text-brand-300">
            {item.name}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {item.category ? (
              <span className="rounded border border-brand-100 px-1.5 py-px text-[10px] text-slate-500 dark:border-white/15 dark:text-stone-400">
                {item.category}
              </span>
            ) : null}
            {item.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded bg-brand-50/70 px-1.5 py-px text-[10px] text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      <p className="line-clamp-2 min-h-[38px] text-xs leading-relaxed text-slate-500 dark:text-stone-400">
        {item.summary || item.description || "暂无简介"}
      </p>

      <div className="mt-auto space-y-2 border-t border-brand-100/80 pt-2.5 dark:border-white/10">
        <div className="flex items-center gap-3 text-[11px] text-slate-400 dark:text-stone-500">
          <span className="flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5" aria-hidden />
            <span className="tabular-nums font-medium text-slate-500 dark:text-stone-400">
              {formatCompact(item.doc_count)}
            </span>
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {formatDate(item.updated_at)}
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5" aria-hidden />
            {formatCompact(item.view_count)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <PlazaReactionButton
            label={item.liked ? "取消点赞" : "点赞"}
            active={item.liked}
            busy={busyLike}
            count={item.like_count}
            onClick={onLike}
            icon={<Heart className={cn("h-3 w-3", item.liked && "fill-current")} aria-hidden />}
          />
          <PlazaReactionButton
            label={item.favorited ? "取消收藏" : "收藏"}
            active={item.favorited}
            busy={busyFavorite}
            count={item.favorite_count}
            onClick={onFavorite}
            icon={<Bookmark className={cn("h-3 w-3", item.favorited && "fill-current")} aria-hidden />}
          />
          <PlazaReactionButton
            label="查看评论"
            active={false}
            busy={false}
            count={item.comment_count}
            onClick={onComments}
            icon={<MessageSquare className="h-3 w-3" aria-hidden />}
          />
          {item.can_moderate ? (
            <button
              type="button"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onModerate();
              }}
              title="强制下架"
              aria-label="强制下架"
              className="inline-flex items-center rounded-full border border-rose-200/70 p-1.5 text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50 dark:border-rose-500/25 dark:text-rose-300 dark:hover:bg-rose-500/10"
            >
              <ShieldAlert className="h-3 w-3" aria-hidden />
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onFollow();
            }}
            className={cn(
              "ml-auto inline-flex items-center gap-1 rounded-full border px-2 py-1 text-micro transition-colors disabled:opacity-50",
              item.is_following
                ? "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-brand-300"
                : "border-brand-100/80 text-slate-500 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:text-stone-400 dark:hover:text-brand-300",
            )}
          >
            {busy ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
            ) : (
              <Star className={cn("h-3 w-3", item.is_following && "fill-current")} aria-hidden />
            )}
            {item.is_following ? "已关注" : "关注"}
          </button>
        </div>
      </div>
    </Link>
  );
}

function PlazaReactionButton({
  icon,
  count,
  active,
  busy,
  label,
  onClick,
}: {
  icon: ReactNode;
  count: number;
  active: boolean;
  busy: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 py-1 text-[11px] transition-colors disabled:opacity-50",
        active
          ? "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-brand-300"
          : "border-brand-100/80 text-slate-500 hover:border-brand-300 hover:text-brand-700 dark:border-white/10 dark:text-stone-400 dark:hover:text-brand-300",
      )}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : icon}
      <span className="tabular-nums">{formatCompact(count)}</span>
    </button>
  );
}
