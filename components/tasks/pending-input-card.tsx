"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronDown, Loader2, MessageCircleQuestion, ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { AgentTaskPendingInput } from "@/lib/api";
import { cn } from "@/lib/utils";

type AskOption = {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
};

function parseOptions(raw?: string): AskOption[] {
  const text = (raw ?? "").trim();
  if (!text) return [];
  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
          .map((item, index) => ({
            id: String(item.id ?? item.value ?? index + 1),
            label: String(item.label ?? item.name ?? item.id ?? `选项 ${index + 1}`),
            description:
              typeof item.description === "string" ? item.description : undefined,
            recommended: Boolean(item.recommended),
          }));
      }
    } catch {
      // 不是合法 JSON 时继续按普通文本解析
    }
  }
  const parts = text.split(/\r?\n|\|/).map((item) => item.trim()).filter(Boolean);
  return parts.map((part, index) => {
    const match = part.match(/^([A-Za-z0-9]+)\s*[:：.)、]\s*(.*)$/);
    const id = match?.[1] ?? String(index + 1);
    const label = match?.[2] ?? part;
    const [head, ...rest] = label.split(/\s+[-—]\s+|\s*：\s*/);
    return {
      id,
      label: head || label,
      description: rest.length > 0 ? rest.join("：") : undefined,
    };
  });
}

function riskTone(risk?: string) {
  const value = (risk ?? "").toLowerCase();
  if (value === "high" || risk === "高") return "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300";
  if (value === "medium" || risk === "中") return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300";
  return "border-slate-200 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400";
}

function riskLabel(risk?: string): string {
  const value = (risk ?? "").trim();
  const key = value.toLowerCase();
  if (key === "high" || value === "高") return "高";
  if (key === "medium" || value === "中") return "中";
  if (key === "low" || value === "低") return "低";
  return value;
}

function looksLikeCommand(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (/\r?\n/.test(value) || value.length > 160) return true;
  return /^(pwsh|powershell|cmd|bash|sh|python|pip|npm|npx|node|icacls|takeown|reg|sc|net|sudo|chmod|chown|rm|del|remove-item|set-|new-|start-)\b/i.test(
    value,
  );
}

/**
 * 智能体运行中询问/审批卡片。
 *
 * 卡片与正文保持同一内容宽度；询问选项优先按结构化数据渲染，审批命令默认折叠。
 */
export function PendingInputCard({
  input,
  submitting,
  onSubmit,
}: {
  input: AgentTaskPendingInput;
  submitting: boolean;
  onSubmit: (payload: {
    answer?: string;
    approved?: boolean;
    comment?: string;
  }) => void;
}) {
  const approval = input.kind === "approval";
  const Icon = approval ? ShieldAlert : MessageCircleQuestion;
  const options = useMemo(() => parseOptions(input.options), [input.options]);
  const defaultOption =
    input.default_option ||
    options.find((option) => option.recommended)?.id ||
    options[0]?.id ||
    "";
  const defaultLabel =
    options.find((option) => option.id === defaultOption)?.label ?? "";
  const [selectedId, setSelectedId] = useState(defaultOption);
  const [answer, setAnswer] = useState("");
  const [comment, setComment] = useState("");

  useEffect(() => {
    setSelectedId(defaultOption);
    setAnswer("");
    setComment("");
  }, [defaultOption, input.kind, input.question]);

  const question = (input.question ?? "").trim();
  const heading = approval
    ? input.title?.trim() || "需要确认的操作"
    : input.title?.trim() || question || "请补充信息";
  const detail = !approval && question && question !== heading ? question : "";
  const rawAction = (input.action || "").trim();
  const rawSummary = (input.summary || "").trim();
  const actionIsCommand = looksLikeCommand(rawAction);
  const summaryIsCommand = looksLikeCommand(rawSummary);
  const approvalSummary = summaryIsCommand
    ? rawAction && !actionIsCommand
      ? rawAction
      : "执行一个需要确认的操作"
    : rawSummary || (actionIsCommand ? "执行一个需要确认的操作" : rawAction) || "需要执行一个有影响的操作";
  const command = (input.command || "").trim();
  const fallbackCommand =
    command ||
    (actionIsCommand ? rawAction : "") ||
    (summaryIsCommand ? rawSummary : "");
  const submittedAnswer = answer.trim() || selectedId;
  const freeTextAllowed = input.allow_free_text !== false;

  return (
    <div className="shrink-0 px-4 pb-2 dark:border-white/10 lg:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <div className="rounded-2xl border border-amber-200/70 bg-amber-50/70 p-3.5 shadow-sm dark:border-amber-500/20 dark:bg-amber-500/[0.06]">
          <div className="flex gap-3">
            <span
              className={cn(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                approval
                  ? "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300"
                  : "bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body-sm font-semibold text-slate-700 dark:text-stone-200">
                {heading}
              </p>
              {detail ? (
                <p className="mt-1 whitespace-pre-wrap text-body-sm leading-relaxed text-slate-600 dark:text-stone-300">
                  {detail}
                </p>
              ) : null}

              {approval ? (
                <>
                  <p className="mt-1 whitespace-pre-wrap text-body-sm leading-relaxed text-slate-600 dark:text-stone-300">
                    <span className="text-slate-400 dark:text-stone-500">摘要：</span>
                    {approvalSummary}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {input.risk ? (
                      <span className={cn("rounded-full border px-2 py-0.5 text-micro", riskTone(input.risk))}>
                        风险：{riskLabel(input.risk)}
                      </span>
                    ) : null}
                    {input.scope ? (
                      <span className="rounded-full border border-brand-100/80 bg-white/60 px-2 py-0.5 text-micro text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
                        范围：{input.scope}
                      </span>
                    ) : null}
                  </div>
                  {input.justification ? (
                    <p className="mt-2 text-caption text-slate-500 dark:text-stone-400">
                      原因：{input.justification}
                    </p>
                  ) : null}
                  {command || fallbackCommand ? (
                    <details className="group mt-2 rounded-lg border border-brand-100/70 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
                      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-caption text-slate-500 dark:text-stone-400">
                        查看命令详情
                        <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" aria-hidden />
                      </summary>
                      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-slate-900/90 p-2.5 text-[11px] leading-relaxed text-slate-100">
                        {command || fallbackCommand}
                      </pre>
                    </details>
                  ) : null}
                  {input.rollback ? (
                    <p className="mt-2 whitespace-pre-wrap text-caption text-slate-500 dark:text-stone-400">
                      恢复方式：{input.rollback}
                    </p>
                  ) : null}
                  {input.timeout_s ? (
                    <p className="mt-2 flex items-center gap-1 text-micro text-amber-700 dark:text-amber-300">
                      <AlertCircle className="h-3 w-3" aria-hidden />
                      超过 {Math.round(input.timeout_s)} 秒未确认将按拒绝处理，命令不会执行
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      placeholder="备注（可选）"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-brand-100/80 bg-white/80 px-3 text-caption text-slate-600 outline-none placeholder:text-slate-400 focus:border-brand-300 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                    />
                    <div className="flex shrink-0 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={submitting}
                        onClick={() => onSubmit({ approved: false, comment })}
                      >
                        拒绝
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitting}
                        onClick={() => onSubmit({ approved: true, comment })}
                        className="bg-rose-600 text-white hover:bg-rose-700"
                      >
                        {submitting ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                        ) : null}
                        允许
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {options.length > 0 ? (
                    <div className="mt-2.5 grid gap-2">
                      {options.map((option) => {
                        const selected = selectedId === option.id;
                        const recommended = option.recommended || option.id === input.default_option;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setSelectedId(option.id)}
                            className={cn(
                              "flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                              selected
                                ? "border-brand-400 bg-white/80 dark:border-brand-400/60 dark:bg-brand-500/10"
                                : "border-brand-100/70 bg-white/45 hover:border-brand-300 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-brand-500/40",
                            )}
                          >
                            <span
                              className={cn(
                                "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                                selected
                                  ? "border-brand-600 bg-brand-600 text-white dark:border-brand-400 dark:bg-brand-400 dark:text-slate-900"
                                  : "border-slate-300 dark:border-stone-600",
                              )}
                            >
                              {selected ? <Check className="h-2.5 w-2.5" aria-hidden /> : null}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5 text-body-sm font-medium text-slate-700 dark:text-stone-200">
                                <span className="text-slate-400 dark:text-stone-500">{option.id}</span>
                                {option.label}
                                {recommended ? (
                                  <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-normal text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                                    推荐
                                  </span>
                                ) : null}
                              </span>
                              {option.description ? (
                                <span className="mt-0.5 block text-caption leading-relaxed text-slate-500 dark:text-stone-400">
                                  {option.description}
                                </span>
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {freeTextAllowed || options.length === 0 ? (
                    <textarea
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      rows={2}
                      placeholder={options.length > 0 ? "也可以输入自定义回答…" : "输入你的回答…"}
                      className="mt-2.5 min-h-[38px] w-full resize-none rounded-lg border border-brand-100/80 bg-white/80 px-3 py-2 text-caption leading-5 text-slate-600 outline-none placeholder:text-slate-400 focus:border-brand-300 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                    />
                  ) : null}

                  {input.timeout_s ? (
                    <p className="mt-2 flex items-center gap-1 text-micro text-amber-700 dark:text-amber-300">
                      <AlertCircle className="h-3 w-3" aria-hidden />
                      {defaultOption
                        ? `超过 ${Math.round(input.timeout_s)} 秒未回答，将按默认项 ${defaultOption}${defaultLabel ? `「${defaultLabel}」` : ""}继续`
                        : `超过 ${Math.round(input.timeout_s)} 秒未回答，将按保守策略继续并说明限制`}
                    </p>
                  ) : null}
                  <div className="mt-3 flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      disabled={submitting || !submittedAnswer}
                      onClick={() => onSubmit({ answer: submittedAnswer })}
                    >
                      {submitting ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : null}
                      提交回答
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
