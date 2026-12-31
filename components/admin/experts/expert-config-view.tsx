"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, CircleHelp, Link2, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { EXPERT_CATEGORY_OPTIONS, ApiError, getExpert, updateExpert, uploadSchoolMarketItem } from "@/lib/school-market-admin";
import { ExpertBundledSkills } from "@/components/admin/experts/expert-bundled-skills";
import { EnterpriseUploadAction } from "@/components/admin/enterprise-upload-action";
import {
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  MODEL_WARN_NOTE_CLASS,
  Panel,
} from "@/components/admin/models/model-ui";
import type { ExpertRecord } from "@/lib/school-market-admin";

const FIELD_INPUT_CLASS = cn(
  MODEL_INPUT_CLASS,
  "h-9 rounded-[8px] px-[11px] text-[13px]",
);

const FIELD_TEXTAREA_CLASS = cn(
  "w-full min-h-[92px] resize-y rounded-[8px] border border-[#DFE8E2] bg-white px-[11px] py-2.5 text-[14px] leading-relaxed text-[#172A24] outline-none transition-colors placeholder:text-[#9AA8A2]",
  "focus:border-[#2C6B56] focus:ring-2 focus:ring-[#2C6B56]/15 disabled:cursor-not-allowed disabled:opacity-60",
  "dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-[#4A8A70] dark:focus:ring-[#4A8A70]/20",
);

/** A04-02 专家配置。 */
export function ExpertConfigView({
  expertId,
  onBack,
  onTitleChange,
  onEditRefs,
}: {
  expertId: string;
  onBack: () => void;
  onTitleChange: (title: string) => void;
  onEditRefs: (kind: "skill" | "kb") => void;
}) {
  const [expert, setExpert] = useState<ExpertRecord | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    instructions?: string;
  }>({});

  const apply = useCallback(
    (data: ExpertRecord) => {
      setExpert(data);
      setName(data.name);
      setCategory(data.category || "");
      setDescription(data.description);
      setInstructions(data.instructions);
      onTitleChange(data.name);
    },
    [onTitleChange],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getExpert(expertId);
      apply(data);
      setPageError("");
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "加载专家配置失败");
    } finally {
      setLoading(false);
    }
  }, [expertId, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave() {
    const next: { name?: string; instructions?: string } = {};
    if (!name.trim()) next.name = "请输入专家名称。";
    if (!instructions.trim() && !expert?.has_package) {
      next.instructions = "指令不能为空，请写明专家角色、输出要求与边界。";
    }
    setFieldErrors(next);
    setPageError("");
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      const updated = await updateExpert(expertId, {
        name: name.trim(),
        category: category.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
      }, expert?.revision);
      apply(updated);
      onBack();
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function uploadEnterprise() {
    if (!expert || uploading) return;
    setUploading(true);
    setPageError("");
    try {
      const state = await uploadSchoolMarketItem(expertId);
      setExpert((current) => (current ? { ...current, ...state } : current));
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "上传广场失败，请稍后重试");
    } finally {
      setUploading(false);
    }
  }

  if (loading && !expert) {
    return (
      <div className="flex flex-col gap-4">
        <div className={cn("skeleton-block h-9 w-40 rounded-lg", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-64 rounded-xl", MODEL_SKELETON_CLASS)} />
      </div>
    );
  }

  if (!expert) {
    return (
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          返回专家列表
        </button>
        <Panel>
          <div
            className={cn(
              "flex items-start gap-2 p-4 text-[13px]",
              MODEL_ERROR_NOTE_CLASS,
            )}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {pageError || "专家不存在或已被删除"}
          </div>
        </Panel>
      </div>
    );
  }

  const skill = expert.skill;
  const kb = expert.knowledge_base;

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        返回专家列表
      </button>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          {expert.name}
        </h1>
        <EnterpriseUploadAction
          enterprise={expert}
          version={expert.version}
          canUpload={expert.enabled && !expert.pending}
          busy={uploading}
          onUpload={() => void uploadEnterprise()}
        />
      </div>

      {pageError ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-[13px]",
            MODEL_ERROR_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{pageError}</span>
        </div>
      ) : null}

      {!skill && expert.pendingSkillRefs?.length ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-[13px]",
            MODEL_WARN_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">
            该专家包引用了独立技能
            {expert.pendingSkillRefs.map((ref) => `「${ref.id}${ref.version ? ` v${ref.version}` : ""}」`).join("、")}
            。当前学校端仅支持关联一项学校技能，请点击“引用资源”的“编辑引用”绑定对应技能后再发布。
          </span>
        </div>
      ) : null}

      <Panel>
        <div className="px-5 pb-[18px] pt-1">
          <Section title="基础信息">
            <Field label="专家名称">
              <Input
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setFieldErrors((current) => ({ ...current, name: undefined }));
                }}
                className={FIELD_INPUT_CLASS}
              />
              {fieldErrors.name ? (
                <p className="mt-1.5 text-[11px] text-[#92382F] dark:text-rose-300">
                  {fieldErrors.name}
                </p>
              ) : null}
            </Field>
            <Field label="分类（选填）">
              <Input
                list="expert-config-category-options"
                value={category}
                maxLength={40}
                onChange={(event) => {
                  setCategory(event.target.value);
                }}
                placeholder="如：人才培养、课堂教学、质量管理"
                className={FIELD_INPUT_CLASS}
              />
              <datalist id="expert-config-category-options">
                {EXPERT_CATEGORY_OPTIONS.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
            </Field>
          </Section>

          <Section title="说明与指令">
            <Field label="说明">
              <textarea
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                }}
                placeholder="输入专家用途说明"
                className={FIELD_TEXTAREA_CLASS}
              />
            </Field>
            <Field label="指令">
              <textarea
                value={instructions}
                onChange={(event) => {
                  setInstructions(event.target.value);
                  setFieldErrors((current) => ({
                    ...current,
                    instructions: undefined,
                  }));
                }}
                placeholder="写明专家角色、输出要求与边界。"
                className={FIELD_TEXTAREA_CLASS}
              />
              {fieldErrors.instructions ? (
                <p className="mt-1.5 text-[11px] text-[#92382F] dark:text-rose-300">
                  {fieldErrors.instructions}
                </p>
              ) : null}
            </Field>
          </Section>

          <Section
            title="引用资源"
            extra={
              <TooltipProvider delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label="引用资源说明"
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[#7A8B84] transition-colors hover:bg-[#EAF3EE] hover:text-[#17654E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2C6B56]/30 dark:text-stone-400 dark:hover:bg-white/10 dark:hover:text-[#BFD1CA]"
                    >
                      <CircleHelp className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent
                    side="top"
                    align="start"
                    className="max-w-[240px] border border-[#DFE8E2] bg-white text-[12px] leading-relaxed text-[#172A24] shadow-lg dark:border-white/10 dark:bg-[#111a16] dark:text-stone-200"
                  >
                    专家可引用一个技能与一个知识库
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            }
          >
            <div className="mb-2 flex items-center justify-end">
              <Button
                type="button"
                variant="outline"
                className={cn(
                  MODEL_OUTLINE_BUTTON_CLASS,
                  "h-8 rounded-full px-3.5 text-[12px]",
                )}
                onClick={() => onEditRefs("skill")}
              >
                编辑引用
              </Button>
            </div>
            {!skill && !kb ? (
              <div className="flex items-center gap-2.5 rounded-[8px] border border-dashed border-[#DFE8E2] bg-[#F8FAF9] px-3.5 py-3 text-[12.5px] text-[#556861] dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400">
                <Link2 className="h-4 w-4 shrink-0 text-[#7A8B84] dark:text-stone-500" aria-hidden />
                <span>尚未引用技能与知识库</span>
              </div>
            ) : (
              <div className="flex flex-col gap-2 text-[13px] text-[#172A24] dark:text-stone-200">
                {skill ? (
                  <p className="flex flex-wrap items-center gap-2">
                    <span>
                      引用技能：{skill.name}
                      {skill.missing
                        ? "（已不可用）"
                        : skill.enabled
                          ? "（已启用）"
                          : "（已停用）"}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEditRefs("skill")}
                      className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                    >
                      编辑
                    </button>
                  </p>
                ) : null}
                {kb ? (
                  <p className="flex flex-wrap items-center gap-2">
                    <span>
                      引用知识库：{kb.name}
                      {kb.missing
                        ? "（已不可用）"
                        : `（${kb.visibility_label}）`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEditRefs("kb")}
                      className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                    >
                      编辑
                    </button>
                  </p>
                ) : null}
              </div>
            )}
          </Section>

          <Section title="随包技能" last>
            <ExpertBundledSkills
              expertId={expertId}
              revision={expert.revision}
              onRevisionChange={(nextRevision) =>
                setExpert((current) => (current ? { ...current, revision: nextRevision } : current))
              }
            />
          </Section>

          <div className="flex flex-wrap justify-end gap-[9px] pt-4">
            <Button
              type="button"
              variant="outline"
              className={cn(
                MODEL_OUTLINE_BUTTON_CLASS,
                "h-[34px] rounded-[17px] px-4 text-[13px]",
              )}
              onClick={onBack}
            >
              取消
            </Button>
            <Button
              type="button"
              className={cn(
                MODEL_PRIMARY_BUTTON_CLASS,
                "h-[34px] rounded-[17px] px-4 text-[13px]",
              )}
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
              ) : null}
              {saving ? "保存中…" : "保存配置"}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}

function Section({
  title,
  extra,
  last = false,
  children,
}: {
  title: string;
  extra?: React.ReactNode;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "py-4",
        last ? "border-b-0" : "border-b border-[#EAEFEC] dark:border-white/10",
      )}
    >
      <div className="mb-2.5 flex items-center gap-1.5">
        <h2 className="text-[14px] font-bold text-[#172A24] dark:text-stone-100">
          {title}
        </h2>
        {extra}
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[14px] font-medium leading-5 text-[#172A24] dark:text-stone-200">{label}</span>
      {children}
      {hint ? (
        <p className="text-[11px] leading-relaxed text-[#7A8B84] dark:text-stone-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
