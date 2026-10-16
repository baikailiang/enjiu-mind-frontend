"use client";

import { useEffect, useRef, useState } from "react";
import { FileAudio, Loader2, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  createSkillPack,
  draftSkillPack,
  draftSkillPackFromAudio,
  updateSkillPack,
} from "@/lib/api";
import type { SkillPackDetail } from "@/types/skill-pack";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const inputClass =
  "w-full rounded-xl border border-brand-200/70 bg-white/70 px-3 py-2 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-500/25 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:focus:bg-white/10";

/**
 * 自建技能包编辑器。
 *
 * 保存时**由后端生成标准 SKILL.md 包**（与导入的包同构），所以这里只填"人写的那部分"，
 * 不引入第二套格式。
 *
 * 支持「从示例 / 录音反推」：把一段过程说明（或一段录音）交给大模型，草拟出
 * name / description / 说明书正文，用户确认后再保存。
 */
export function SkillPackEditor({
  open,
  onOpenChange,
  pack,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = 新建 */
  pack: SkillPackDetail | null;
  onSaved: () => void;
}) {
  const isEdit = pack !== null;
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [license, setLicense] = useState("");
  const [allowedTools, setAllowedTools] = useState("");
  const [example, setExample] = useState("");
  const [hints, setHints] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const audioRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(pack?.name ?? "");
    setDisplayName(pack?.display_name ?? "");
    setDescription(pack?.description ?? "");
    setBody(pack?.body ?? "");
    setLicense(pack?.license ?? "");
    setAllowedTools(pack?.allowed_tools ?? "");
    setExample("");
    setHints("");
    setError(null);
    setBusy(false);
    setDrafting(false);
  }, [open, pack]);

  function applyDraft(result: { name: string; description: string; body: string }) {
    if (!isEdit && result.name) setName(result.name);
    if (result.description) setDescription(result.description);
    if (result.body) setBody(result.body);
  }

  async function draftFromText() {
    if (!example.trim()) {
      setError("请先粘贴一段过程说明或对话记录");
      return;
    }
    setDrafting(true);
    setError(null);
    try {
      applyDraft(await draftSkillPack({ source_text: example, hints }));
      toast.success("已根据示例生成草稿，确认后保存");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "反推失败，请重试");
    } finally {
      setDrafting(false);
    }
  }

  async function draftFromAudio(file: File) {
    setDrafting(true);
    setError(null);
    try {
      const result = await draftSkillPackFromAudio(file, hints);
      applyDraft(result);
      setExample(result.source_text);
      toast.success("已根据录音生成草稿，确认后保存");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "录音反推失败，请重试");
    } finally {
      setDrafting(false);
      if (audioRef.current) audioRef.current.value = "";
    }
  }

  async function submit() {
    const trimmedName = name.trim();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(trimmedName)) {
      setError("技能包名只能用小写字母、数字和单个连字符（如 course-outline）");
      return;
    }
    if (!description.trim()) {
      setError("请填写用途说明（做什么 + 什么时候用）");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = {
        name: trimmedName,
        description: description.trim(),
        body,
        display_name: displayName.trim() || null,
        license: license.trim() || null,
        allowed_tools: allowedTools.trim() || null,
      };
      if (pack) await updateSkillPack(pack.id, payload);
      else await createSkillPack(payload);
      toast.success(isEdit ? "已保存" : "已创建技能包");
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑技能包" : "新建技能包"}</DialogTitle>
          <DialogDescription>
            保存时会生成一份符合 Agent Skills 标准的 <code>SKILL.md</code> 包（与导入的包同构）。
            {isEdit ? " 包名不可修改。" : " 也可以先用下面的「从示例 / 录音反推」起草。"}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
          {/* 反推区 */}
          <div className="rounded-xl border border-brand-100/80 bg-brand-50/40 p-3 dark:border-brand-500/20 dark:bg-brand-500/5">
            <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-brand-800 dark:text-brand-200">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              从示例 / 录音反推
            </p>
            <textarea
              value={example}
              onChange={(e) => setExample(e.target.value)}
              rows={3}
              placeholder="粘贴一段「你平时是怎么做这件事的」说明、对话记录，或已有的操作步骤…"
              className={inputClass}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Input
                value={hints}
                onChange={(e) => setHints(e.target.value)}
                placeholder="补充说明（可选）：给谁用、有什么约束…"
                className="h-9 max-w-xs text-[13px]"
              />
              <Button type="button" size="sm" variant="outline" disabled={drafting} onClick={draftFromText}>
                {drafting ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden />}
                从文字反推
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={drafting}
                onClick={() => audioRef.current?.click()}
              >
                <FileAudio className="mr-1 h-3.5 w-3.5" aria-hidden />
                从录音反推
              </Button>
              <input
                ref={audioRef}
                type="file"
                accept="audio/*,video/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void draftFromAudio(file);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>包名（= 目录名，创建后不可改）</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isEdit}
                placeholder="course-outline"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>显示名（可选，中文）</Label>
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="课程大纲生成"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>用途说明（给 AI 看：做什么 + 什么时候用）</Label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="把教材或知识点整理成课程大纲。当用户要求生成或调整课程大纲时使用。"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <Label>说明书（Markdown，技能的正文）</Label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={10}
              placeholder={"## 步骤\n1. 先检索该课程的岗位技能要求\n2. 按「周次 / 主题 / 实训 / 考核」四列输出表格"}
              className={`${inputClass} font-mono text-[13px] leading-relaxed`}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>许可证（可选）</Label>
              <Input value={license} onChange={(e) => setLicense(e.target.value)} placeholder="Apache-2.0" />
            </div>
            <div className="space-y-1.5">
              <Label>预授权工具（可选）</Label>
              <Input
                value={allowedTools}
                onChange={(e) => setAllowedTools(e.target.value)}
                placeholder="生产环境MCP__search_web"
                className="font-mono text-[13px]"
              />
            </div>
          </div>

          {error ? (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          ) : null}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[12px] text-slate-400 dark:text-stone-500">
            <Upload className="h-3.5 w-3.5" aria-hidden />
            附件（references / assets）可在保存后，从详情里继续上传
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={submit}>
              {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {isEdit ? "保存" : "创建"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
