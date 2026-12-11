"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ApiError, getExpert, updateExpert } from "@/lib/api";
import {
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INFO_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
} from "@/components/admin/models/model-ui";
import type { ExpertRecord } from "@/types/expert";

const FIELD_INPUT_CLASS = cn(
  MODEL_INPUT_CLASS,
  "h-9 rounded-[8px] px-[11px] text-[13px]",
);

const FIELD_TEXTAREA_CLASS = cn(
  MODEL_INPUT_CLASS,
  "min-h-[76px] rounded-[8px] px-[11px] py-2 text-[13px] leading-relaxed",
);

/** A04-02 专家配置。 */
export function ExpertConfigView({
  expertId,
  onBack,
  onTitleChange,
  onEditRefs,
}: {
  expertId: number;
  onBack: () => void;
  onTitleChange: (title: string) => void;
  onEditRefs: (kind: "skill" | "kb") => void;
}) {
  const [expert, setExpert] = useState<ExpertRecord | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    instructions?: string;
  }>({});
  const [saved, setSaved] = useState(false);

  const apply = useCallback(
    (data: ExpertRecord) => {
      setExpert(data);
      setName(data.name);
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
    if (!instructions.trim()) {
      next.instructions = "指令不能为空，请写明专家角色、输出要求与边界。";
    }
    setFieldErrors(next);
    setPageError("");
    if (Object.keys(next).length > 0) {
      setSaved(false);
      return;
    }
    setSaving(true);
    try {
      const updated = await updateExpert(expertId, {
        name: name.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
      });
      apply(updated);
      onTitleChange(updated.name);
      setSaved(true);
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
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

      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        {expert.name}
      </h1>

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

      <Panel>
        <div className="px-5 pb-[18px] pt-1">
          <Section title="基础信息">
            <Field label="专家名称">
              <Input
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setFieldErrors((current) => ({ ...current, name: undefined }));
                  setSaved(false);
                }}
                className={FIELD_INPUT_CLASS}
              />
              {fieldErrors.name ? (
                <p className="mt-1.5 text-[11px] text-[#92382F] dark:text-rose-300">
                  {fieldErrors.name}
                </p>
              ) : null}
            </Field>
          </Section>

          <Section title="说明与指令">
            <Field label="说明" hint="说明用于本校成员浏览专家时了解用途。">
              <textarea
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setSaved(false);
                }}
                placeholder="输入专家用途说明"
                className={FIELD_TEXTAREA_CLASS}
              />
            </Field>
            <Field
              label="指令"
              hint="指令决定专家调用时的行为，保存后立即生效。"
            >
              <textarea
                value={instructions}
                onChange={(event) => {
                  setInstructions(event.target.value);
                  setFieldErrors((current) => ({
                    ...current,
                    instructions: undefined,
                  }));
                  setSaved(false);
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

          <Section title="引用资源" last>
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-[12px] text-[#7A8B84] dark:text-stone-400">
                专家可引用一个技能与一个知识库
              </span>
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
              <p className="py-2 text-[13px] text-[#7A8B84] dark:text-stone-400">
                尚未引用技能与知识库
              </p>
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

          {saved ? (
            <div
              className={cn(
                "mb-3 mt-1 rounded-lg border px-3 py-2 text-[12.5px]",
                MODEL_INFO_NOTE_CLASS,
              )}
            >
              专家配置已保存。
            </div>
          ) : null}

          <div className="flex flex-wrap justify-end gap-[9px] border-t border-[#EAEFEC] pt-4 dark:border-white/10">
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
  last = false,
  children,
}: {
  title: string;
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
      <h2 className="mb-2.5 text-[14px] font-bold text-[#172A24] dark:text-stone-100">
        {title}
      </h2>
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
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] text-[#7A8B84] dark:text-stone-400">{label}</span>
      {children}
      {hint ? (
        <p className="text-[11px] leading-relaxed text-[#7A8B84] dark:text-stone-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
