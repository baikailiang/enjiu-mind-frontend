"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileAudio, HelpCircle, Loader2, Sparkles, Upload } from "lucide-react";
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const inputClass =
  "w-full rounded-xl border border-brand-200/70 bg-white/70 px-3 py-2 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-500/25 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:focus:bg-white/10";

function HelpIcon({
  ariaLabel,
  children,
  side = "top",
  align = "center",
  contentClassName = "max-w-xs",
}: {
  ariaLabel: string;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  contentClassName?: string;
}) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={ariaLabel}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-brand-50 hover:text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500/30 dark:text-stone-500 dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
          >
            <HelpCircle className="h-4 w-4" aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side={side}
          align={align}
          className={`${contentClassName} px-3 py-2 text-sm leading-relaxed`}
        >
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function EditorHelp({ isEdit }: { isEdit: boolean }) {
  return (
    <HelpIcon
      ariaLabel="查看技能包保存说明"
      side="bottom"
      align="start"
      contentClassName="max-w-sm"
    >
      <div className="space-y-1.5">
        <p>
          保存时会生成一份符合 Agent Skills 标准的{" "}
          <code className="font-mono">SKILL.md</code> 包，与导入的包同构。
        </p>
        <p>
          {isEdit
            ? "包名创建后不可修改。"
            : "也可以先用下方的「从文字 / 录音反推」起草。"}
        </p>
      </div>
    </HelpIcon>
  );
}

function FieldLabel({
  label,
  ariaLabel,
  required = false,
  children,
}: {
  label: string;
  ariaLabel: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <Label>
        {label}
        {required ? (
          <span className="ml-0.5 text-rose-500" aria-hidden>
            *
          </span>
        ) : null}
      </Label>
      <HelpIcon ariaLabel={ariaLabel}>{children}</HelpIcon>
    </div>
  );
}

/**
 * 自建技能包编辑器。
 *
 * 保存时**由后端生成标准 SKILL.md 包**（与导入的包同构），所以这里只填"人写的那部分"，
 * 不引入第二套格式。
 *
 * 支持「从文字 / 录音反推」：把一段过程说明（或一段录音）交给大模型，草拟出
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
  const [compatibility, setCompatibility] = useState("");
  const [allowedTools, setAllowedTools] = useState("");
  const [example, setExample] = useState("");
  const [hints, setHints] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const audioRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(pack?.name ?? "");
    setDisplayName(pack?.display_name ?? "");
    setDescription(pack?.description ?? "");
    setBody(pack?.body ?? "");
    setLicense(pack?.license ?? "");
    setCompatibility(pack?.compatibility ?? "");
    setAllowedTools(pack?.allowed_tools ?? "");
    setExample("");
    setHints("");
    setError(null);
    setBusy(false);
    setDrafting(false);
    // 导入包如果自带这些元数据，编辑时默认展开，避免用户看不到旧值
    setAdvancedOpen(Boolean(pack?.license || pack?.compatibility || pack?.allowed_tools));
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
      // 一律提交字符串（不用 null）：空串表示「显式清空」，
      // 未提交的字段后端会沿用旧值，避免编辑一次就把 license / compatibility 抹掉
      const payload = {
        name: trimmedName,
        description: description.trim(),
        body,
        display_name: displayName.trim(),
        license: license.trim(),
        compatibility: compatibility.trim(),
        allowed_tools: allowedTools.trim(),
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
          <div className="flex items-center gap-1.5">
            <DialogTitle>{isEdit ? "编辑技能包" : "新建技能包"}</DialogTitle>
            <EditorHelp isEdit={isEdit} />
          </div>
          <DialogDescription>
            {isEdit
              ? "修改技能信息；带 * 为必填项。"
              : "填写技能信息；带 * 为必填项。"}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
          {/* 反推区 */}
          <div className="rounded-xl border border-brand-100/80 bg-brand-50/40 p-3 dark:border-brand-500/20 dark:bg-brand-500/5">
            <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-brand-800 dark:text-brand-200">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              从文字 / 录音反推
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
              <FieldLabel
                label="包名"
                ariaLabel="查看包名说明"
                required
              >
                <div className="space-y-1.5">
                  <p>必填，最多 64 个字符。</p>
                  <p>
                    只能使用小写字母、数字和单个连字符（-）；不能以连字符开头或结尾，也不能连续使用连字符。
                  </p>
                  <p>包名同时是技能包目录名，创建后不可修改。</p>
                  <p className="text-xs opacity-80">示例：course-outline</p>
                </div>
              </FieldLabel>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isEdit}
                maxLength={64}
                aria-required="true"
                placeholder="course-outline"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel
                label="显示名"
                ariaLabel="查看显示名说明"
              >
                <p>可选。用于界面展示，可以使用中文。</p>
              </FieldLabel>
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="课程大纲生成"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <FieldLabel
              label="用途说明"
              ariaLabel="查看用途说明字段说明"
              required
            >
              <div className="space-y-1">
                <p>必填。</p>
                <p>给 AI 看：说明这个技能做什么、什么时候使用。</p>
              </div>
            </FieldLabel>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              aria-required="true"
              placeholder="把教材或知识点整理成课程大纲。当用户要求生成或调整课程大纲时使用。"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <FieldLabel
              label="说明书"
              ariaLabel="查看说明书字段说明"
            >
              <div className="space-y-1">
                <p>可选。</p>
                <p>技能的 Markdown 正文，用来说明具体执行步骤；建议填写。</p>
              </div>
            </FieldLabel>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={10}
              placeholder={"## 步骤\n1. 先检索该课程的岗位技能要求\n2. 按「周次 / 主题 / 实训 / 考核」四列输出表格"}
              className={`${inputClass} font-mono text-[13px] leading-relaxed`}
            />
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-white/10">
            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
            >
              <span>
                <span className="block text-[13px] font-medium text-slate-700 dark:text-stone-200">
                  高级选项
                </span>
                <span className="mt-0.5 block text-[12px] text-slate-400 dark:text-stone-500">
                  许可证、兼容性、预授权工具（均为可选）
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-slate-400 transition-transform dark:text-stone-500 ${
                  advancedOpen ? "rotate-180" : ""
                }`}
                aria-hidden
              />
            </button>

            {advancedOpen ? (
              <div className="space-y-4 border-t border-slate-200/70 px-3 py-3 dark:border-white/10">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>许可证（可选）</Label>
                    <Input value={license} onChange={(e) => setLicense(e.target.value)} placeholder="Apache-2.0" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>兼容性（可选）</Label>
                    <Input
                      value={compatibility}
                      onChange={(e) => setCompatibility(e.target.value)}
                      placeholder="python>=3.10"
                      className="font-mono text-[13px]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>预授权工具（可选，写入 SKILL.md 的 allowed-tools）</Label>
                  <Input
                    value={allowedTools}
                    onChange={(e) => setAllowedTools(e.target.value)}
                    placeholder="read_file write_file（空格分隔）"
                    className="font-mono text-[13px]"
                  />
                </div>
              </div>
            ) : null}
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
