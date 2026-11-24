"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";

import { PlazaCover } from "@/components/knowledge/plaza-cover";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  ApiError,
  deleteKnowledgePlazaCover,
  getKnowledgePlazaEntry,
  publishKnowledgeToPlaza,
  submitKnowledgePlazaReview,
  unpublishKnowledgeFromPlaza,
  uploadKnowledgePlazaCover,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type { KnowledgeBase } from "@/types/knowledge";

export function PlazaPublishDialog({
  kb,
  open,
  onOpenChange,
  onSaved,
}: {
  kb: KnowledgeBase | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState("");
  const [tags, setTags] = useState("");
  const [featuredWeight, setFeaturedWeight] = useState(0);
  const [published, setPublished] = useState(false);
  const [status, setStatus] = useState("hidden");
  const [error, setError] = useState("");
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverVersion, setCoverVersion] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !kb) return;
    let alive = true;
    setLoading(true);
    setError("");
    setSummary(kb.description ?? "");
    setTags("");
    setFeaturedWeight(0);
    setPublished(kb.plaza_status === "published");
    setStatus(kb.plaza_status || "hidden");
    setCoverUrl(null);
    setCoverPreview(null);
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    void getKnowledgePlazaEntry(kb.id)
      .then((entry) => {
        if (!alive) return;
        setPublished(entry.status === "published");
        setStatus(entry.status);
        setSummary(entry.summary || kb.description || "");
        setTags(entry.tags.join(", "));
        setFeaturedWeight(entry.featured_weight || 0);
        setCoverUrl(entry.cover_url ?? null);
      })
      .catch(() => {
        if (alive) setError("加载广场信息失败，可直接填写后发布");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      if (previewRef.current) {
        URL.revokeObjectURL(previewRef.current);
        previewRef.current = null;
      }
    };
  }, [kb, open]);

  function clearPreview() {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    setCoverPreview(null);
  }

  async function pickCover(file: File | undefined) {
    if (!kb || !file || coverBusy) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("封面只支持 JPG、PNG、WebP");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("封面不能超过 5MB");
      return;
    }
    clearPreview();
    const localUrl = URL.createObjectURL(file);
    previewRef.current = localUrl;
    setCoverPreview(localUrl);
    setCoverBusy(true);
    setError("");
    try {
      const result = await uploadKnowledgePlazaCover(kb.id, file);
      setCoverUrl(result.cover_url);
      setCoverVersion((value) => value + 1);
      clearPreview();
    } catch (err) {
      clearPreview();
      setError(err instanceof ApiError ? err.message : "封面上传失败");
    } finally {
      setCoverBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function removeCover() {
    if (!kb || coverBusy) return;
    setCoverBusy(true);
    setError("");
    try {
      await deleteKnowledgePlazaCover(kb.id);
      setCoverUrl(null);
      setCoverVersion((value) => value + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "封面删除失败");
    } finally {
      setCoverBusy(false);
    }
  }

  function parsedTags(): string[] {
    return Array.from(
      new Set(
        tags
          .split(/[,，]/)
          .map((tag) => tag.trim())
          .filter(Boolean),
      ),
    ).slice(0, 10);
  }

  async function save() {
    if (!kb || saving) return;
    setSaving(true);
    setError("");
    try {
      await publishKnowledgeToPlaza(kb.id, {
        summary: summary.trim(),
        tags: parsedTags(),
        featured_weight: Math.max(0, Math.min(100, featuredWeight || 0)),
      });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "发布失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function submitForReview() {
    if (!kb || saving) return;
    setSaving(true);
    setError("");
    try {
      await submitKnowledgePlazaReview(kb.id, {
        summary: summary.trim(),
        tags: parsedTags(),
        featured_weight: Math.max(0, Math.min(100, featuredWeight || 0)),
      });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "提交审核失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function unpublish() {
    if (!kb || saving) return;
    setSaving(true);
    setError("");
    try {
      await unpublishKnowledgeFromPlaza(kb.id);
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "下架失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>
            {published ? "更新知识广场信息" : "发布到知识广场"}
          </DialogTitle>
          <DialogDescription>
            仅组织内公开的知识库可以发布。发布后会出现在知识广场，不会改变知识库本身的可见范围。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="rounded-lg border border-brand-100/70 bg-brand-50/40 px-3 py-2 text-caption text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-300">
            {kb?.name ?? "知识库"}
          </div>

          {status === "pending" ? (
            <p className="rounded-lg border border-amber-200/70 bg-amber-50/70 px-3 py-2 text-caption text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
              已提交组织管理员审核，审核通过后会出现在知识广场。
            </p>
          ) : null}

          <div className="space-y-1.5">
            <span className="text-caption font-medium text-slate-600 dark:text-stone-300">
              封面
            </span>
            <div
              className={cn(
                "relative flex h-32 items-center justify-center overflow-hidden rounded-lg border border-brand-100/80 bg-brand-50/40 dark:border-white/10 dark:bg-white/[0.03]",
                !coverPreview && !coverUrl && "border-dashed",
              )}
            >
              {coverPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverPreview}
                  alt="封面预览"
                  className="h-full w-full object-cover"
                />
              ) : coverUrl && kb ? (
                <PlazaCover
                  key={`${kb.id}-${coverVersion}`}
                  kbId={kb.id}
                  coverUrl={coverUrl}
                  alt="知识广场封面"
                />
              ) : (
                <span className="flex items-center gap-1.5 text-micro text-slate-400 dark:text-stone-500">
                  <ImagePlus className="h-4 w-4" aria-hidden />
                  建议 16:9，JPG / PNG / WebP，不超过 5MB
                </span>
              )}
              {coverBusy ? (
                <span className="absolute inset-0 flex items-center justify-center bg-white/60 dark:bg-black/40">
                  <Loader2 className="h-5 w-5 animate-spin text-brand-600 dark:text-brand-300" />
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) =>
                  void pickCover(event.target.files?.[0])
                }
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={coverBusy || loading}
              >
                选择封面
              </Button>
              {coverUrl ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void removeCover()}
                  disabled={coverBusy}
                  className="text-rose-600 hover:text-rose-700 dark:text-rose-300"
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden />
                  删除封面
                </Button>
              ) : null}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-caption font-medium text-slate-600 dark:text-stone-300">
              广场简介
            </span>
            <textarea
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              maxLength={1000}
              rows={4}
              placeholder="用一两句话说明这个知识库适合谁看、包含什么内容"
              className="w-full resize-none rounded-[10px] border border-brand-200/70 bg-white/80 px-3 py-2 text-caption text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-500/15 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-caption font-medium text-slate-600 dark:text-stone-300">
              标签
            </span>
            <Input
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="例如：制度, 流程, 产品规范（用逗号分隔）"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-caption font-medium text-slate-600 dark:text-stone-300">
              精选权重
            </span>
            <Input
              type="number"
              min={0}
              max={100}
              value={featuredWeight}
              onChange={(event) =>
                setFeaturedWeight(Number(event.target.value) || 0)
              }
            />
            <span className="text-micro text-slate-400 dark:text-stone-500">
              0 表示普通展示，大于 0 会优先进入精选区。
            </span>
          </label>

          {error ? (
            <p className="rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-caption text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            取消
          </Button>
          {!published ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void submitForReview()}
              disabled={saving || loading}
            >
              {status === "pending" ? "重新提交审核" : "提交审核"}
            </Button>
          ) : null}
          {published ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void unpublish()}
              disabled={saving || loading}
              className="text-rose-600 hover:text-rose-700 dark:text-rose-300"
            >
              {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              从广场下架
            </Button>
          ) : null}
          {status !== "pending" ? (
            <Button
              type="button"
              onClick={() => void save()}
              disabled={saving || loading}
            >
              {saving ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : null}
              {published ? "保存更新" : "发布"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
