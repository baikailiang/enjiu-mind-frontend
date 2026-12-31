"use client";

import { useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { EXPERT_CATEGORY_OPTIONS, ApiError, createExpert } from "@/lib/school-market-admin";
import {
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  Panel,
} from "@/components/admin/models/model-ui";
import type { ExpertRecord } from "@/lib/school-market-admin";

const FIELD_INPUT_CLASS = cn(
  MODEL_INPUT_CLASS,
  "h-9 rounded-[8px] px-[11px] text-[13px]",
);

/** A04-01 新增专家：只填名称，创建后进入配置。 */
export function ExpertNewView({
  onBack,
  onCreated,
}: {
  onBack: () => void;
  onCreated: (expert: ExpertRecord) => void;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleCreate() {
    const clean = name.trim();
    if (!clean) {
      setError("请输入专家名称。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      onCreated(await createExpert(clean, category));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "创建失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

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
        新增专家
      </h1>

      {error ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-[13px]",
            MODEL_ERROR_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}

      <Panel>
        <div className="p-5">
          <h2 className="text-[15px] font-bold text-[#172A24] dark:text-stone-100">
            专家基础信息
          </h2>
          <p className="mt-1 text-[12px] text-[#556861] dark:text-stone-400">
            填写专家名称后进入配置，设置分类、说明、指令并引用技能与知识库。名称在本校唯一。
          </p>
          <label className="mt-4 flex flex-col gap-1.5">
            <span className="text-[12px] text-[#7A8B84] dark:text-stone-400">
              专家名称
            </span>
            <Input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleCreate();
              }}
              placeholder="尚未填写名称"
              className={FIELD_INPUT_CLASS}
            />
          </label>
          <label className="mt-4 flex flex-col gap-1.5">
            <span className="text-[12px] text-[#7A8B84] dark:text-stone-400">
              分类（选填）
            </span>
            <Input
              list="expert-new-category-options"
              value={category}
              maxLength={40}
              onChange={(event) => {
                setCategory(event.target.value);
                setError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleCreate();
              }}
              placeholder="如：人才培养、课堂教学、质量管理"
              className={FIELD_INPUT_CLASS}
            />
            <datalist id="expert-new-category-options">
              {EXPERT_CATEGORY_OPTIONS.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </label>
          <div className="mt-4">
            <Button
              type="button"
              className={cn(
                MODEL_PRIMARY_BUTTON_CLASS,
                "h-[34px] rounded-[17px] px-4 text-[13px]",
              )}
              disabled={saving}
              onClick={() => void handleCreate()}
            >
              {saving ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
              ) : null}
              {saving ? "创建中…" : "创建并配置"}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
