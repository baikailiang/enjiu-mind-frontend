"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Brain, CheckCircle2, Loader2, Play, Upload, XCircle } from "lucide-react";

import {
  ApiError,
  getWorkflowApp,
  listWorkflowApps,
  listWorkflows,
  runWorkflowApp,
  uploadWorkflowAppInput,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { MemoryDialog } from "@/components/workflow-app/memory-dialog";
import type {
  WorkflowApp,
  WorkflowAppInputAsset,
  WorkflowAppInputField,
  WorkflowAppRunResult,
} from "@/types/workflow-app";

function initialValue(field: WorkflowAppInputField): unknown {
  if (field.default !== undefined && field.default !== null) return field.default;
  if (field.type === "object") return "{}";
  if (field.type === "number") return "";
  return "";
}

function outputText(outputs: Record<string, unknown>): string {
  for (const key of ["result", "answer", "text", "output"]) {
    const value = outputs[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return JSON.stringify(outputs, null, 2);
}

const CONVERSATION_PREFIX = "wf-app-conversation:";

function newConversationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** 详情页输入控件的统一外观：和配置面板、创建弹窗同一套描边与聚焦环 */
const FIELD_CLASS =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:text-stone-200 dark:placeholder:text-stone-500 dark:hover:border-white/20 dark:focus:ring-brand-400/30";

/** 「应用信息」里的一行：左边标签、右边值 */
function InfoRow({
  label,
  value,
  tone = "muted",
}: {
  label: string;
  value: string;
  tone?: "muted" | "strong" | "warn" | "ok";
}) {
  const valueClass =
    tone === "strong"
      ? "text-slate-800 dark:text-stone-100"
      : tone === "warn"
        ? "text-amber-700 dark:text-amber-300"
        : tone === "ok"
          ? "text-emerald-700 dark:text-emerald-300"
          : "text-slate-500 dark:text-stone-400";
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-xs text-slate-400 dark:text-stone-500">{label}</dt>
      <dd
        className={`min-w-0 break-words text-right text-sm font-medium leading-5 ${valueClass}`}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

export default function WorkflowAppPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? "";
  const [app, setApp] = useState<WorkflowApp | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [files, setFiles] = useState<Record<string, WorkflowAppInputAsset>>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<WorkflowAppRunResult | null>(null);
  const [conversationId, setConversationId] = useState("");
  const [memoryOpen, setMemoryOpen] = useState(false);

  useEffect(() => {
    if (!app?.slug) return;
    const key = `${CONVERSATION_PREFIX}${app.slug}`;
    let value = window.localStorage.getItem(key);
    if (!value) {
      value = newConversationId();
      window.localStorage.setItem(key, value);
    }
    setConversationId(value);
  }, [app?.slug]);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    getWorkflowApp(slug)
      .then((data) => {
        if (cancelled) return;
        setApp(data);
        setValues(
          Object.fromEntries(
            (data.inputs || []).map((field) => [field.name, initialValue(field)]),
          ),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "智能体不存在或加载失败");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // 详情接口在重启前的后端上没有 workflow_name：管理员用「应用列表 + 工作流列表」补齐来源名称。
  // 后端返回了 workflow_name 时直接跳过，不再多发这两个请求。
  const [fallbackWorkflowName, setFallbackWorkflowName] = useState<string | null>(null);
  useEffect(() => {
    if (!app || app.workflow_name) return;
    let cancelled = false;
    void (async () => {
      try {
        const apps = await listWorkflowApps(true);
        const mine = apps.find((item) => item.slug === app.slug);
        if (!mine?.workflow_id) return;
        const res = await listWorkflows({ page_size: 100 });
        const wf = res.items.find((item) => item.id === mine.workflow_id);
        if (!cancelled) setFallbackWorkflowName(wf?.name ?? null);
      } catch {
        /* 普通成员拿不到 workflow_id：不显示来源即可，不影响运行 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [app]);

  const sourceWorkflow = app?.workflow_name || fallbackWorkflowName || "";

  const fileInputs = useMemo(
    () => (app?.inputs ?? []).filter((field) => field.type === "document" || field.type === "image"),
    [app],
  );

  const uploadFile = async (field: WorkflowAppInputField, file: File | null) => {
    if (!file || !slug) return;
    setUploading(field.name);
    setError("");
    try {
      const asset = await uploadWorkflowAppInput(
        slug,
        field.type === "document" ? "document" : "image",
        file,
      );
      setFiles((prev) => ({ ...prev, [field.name]: asset }));
      setValues((prev) => ({ ...prev, [field.name]: asset.ref }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "文件上传失败");
    } finally {
      setUploading(null);
    }
  };

  const buildInputs = (): Record<string, unknown> => {
    if (!app) return {};
    const inputs: Record<string, unknown> = {};
    for (const field of app.inputs) {
      const value = values[field.name];
      if (field.type === "object") {
        const text = String(value ?? "").trim();
        if (!text) {
          if (field.required) throw new Error(`请填写 ${field.name}`);
          continue;
        }
        try {
          inputs[field.name] = JSON.parse(text);
        } catch {
          throw new Error(`${field.name} 不是合法的 JSON`);
        }
        continue;
      }
      if (field.type === "number") {
        const text = String(value ?? "").trim();
        if (!text) {
          if (field.required) throw new Error(`请填写 ${field.name}`);
          continue;
        }
        const number = Number(text);
        if (!Number.isFinite(number)) throw new Error(`${field.name} 必须是数字`);
        inputs[field.name] = number;
        continue;
      }
      if (field.type === "document" || field.type === "image") {
        if (!value) {
          if (field.required) throw new Error(`请上传 ${field.name}`);
          continue;
        }
        inputs[field.name] = value;
        continue;
      }
      const text = String(value ?? "");
      if (!text.trim() && field.required) throw new Error(`请填写 ${field.name}`);
      if (text.trim()) inputs[field.name] = text;
    }
    return inputs;
  };

  const startNewConversation = () => {
    if (!app || running) return;
    const next = newConversationId();
    window.localStorage.setItem(`${CONVERSATION_PREFIX}${app.slug}`, next);
    setConversationId(next);
    setResult(null);
    setError("");
  };

  const submit = async () => {
    if (!app || running) return;
    setError("");
    setResult(null);
    let inputs: Record<string, unknown>;
    try {
      inputs = buildInputs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "输入不完整");
      return;
    }
    setRunning(true);
    try {
      setResult(await runWorkflowApp(app.slug, inputs, conversationId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "运行失败，请稍后重试");
    } finally {
      setRunning(false);
    }
  };

  if (!app && !error) {
    return (
      <div className="flex h-[70vh] items-center justify-center text-sm text-slate-400 dark:text-stone-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 加载智能体…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 页头：返回 + 图标 + 标题/说明，右侧放状态胶囊 —— 与知识库详情页同一套「返回 + 标题」排法 */}
      <div className="flex flex-wrap items-start gap-3 sm:gap-4">
        <Button asChild variant="outline" size="sm" className="mt-0.5 h-9 w-9 shrink-0 px-0">
          <Link href="/apps" aria-label="返回智能体列表">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        {app ? <IconTile icon={app.icon} name={app.name} /> : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold text-brand-800 dark:text-brand-200">
            {app?.name ?? "智能体"}
          </h1>
          <p className="mt-1 line-clamp-2 text-sm leading-6 text-slate-500 dark:text-stone-400">
            {app?.description || (app ? "填写下方输入后即可运行。" : "")}
          </p>
        </div>
        {app && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMemoryOpen(true)}
            >
              <Brain className="mr-1.5 h-4 w-4" aria-hidden />
              我的记忆
            </Button>
            {!app.is_enabled && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-200/90 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                已停用
              </span>
            )}
            {app.is_enabled && app.access_mode === "token" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                可公开访问
              </span>
            )}
          </div>
        )}
      </div>

      {error && !app && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </div>
      )}

      {app && (
        <>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_288px]">
            <section className="glass-panel p-5 sm:p-6">
              <h2 className="text-base font-semibold text-slate-800 dark:text-stone-100">填写输入</h2>

              <div className="mt-5 space-y-5">
                {app.inputs.map((field) => (
                  <div key={field.name}>
                    <label className="mb-1.5 flex items-center gap-1 text-sm font-medium text-slate-700 dark:text-stone-200">
                      {field.name}
                      {field.required && <span className="text-red-500">*</span>}
                    </label>
                    {field.description && (
                      <p className="mb-1.5 text-xs leading-5 text-slate-400 dark:text-stone-500">
                        {field.description}
                      </p>
                    )}
                    {field.type === "string" && (
                      <textarea
                        rows={3}
                        value={String(values[field.name] ?? "")}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                        className={`${FIELD_CLASS} resize-y`}
                      />
                    )}
                    {field.type === "number" && (
                      <input
                        type="number"
                        value={String(values[field.name] ?? "")}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                        className={FIELD_CLASS}
                      />
                    )}
                    {field.type === "object" && (
                      <textarea
                        rows={5}
                        value={String(values[field.name] ?? "{}")}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                        placeholder="请输入 JSON 对象"
                        className={`${FIELD_CLASS} resize-y font-mono`}
                      />
                    )}
                    {(field.type === "document" || field.type === "image") && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 transition hover:border-brand-400 hover:bg-brand-50/60 hover:text-brand-700 dark:border-white/15 dark:text-stone-300 dark:hover:border-brand-400/50 dark:hover:bg-brand-500/10 dark:hover:text-brand-300">
                          {uploading === field.name ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          {files[field.name]?.name || "选择文件"}
                          <input
                            type="file"
                            className="hidden"
                            accept={
                              field.type === "document"
                                ? ".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.json"
                                : ".png,.jpg,.jpeg,.webp"
                            }
                            onChange={(e) =>
                              void uploadFile(field, e.target.files?.[0] ?? null)
                            }
                          />
                        </label>
                        <span className="text-xs text-slate-400 dark:text-stone-500">
                          {field.type === "document" ? "文档" : "图片"}，仅本次运行使用
                        </span>
                      </div>
                    )}
                  </div>
                ))}
                {app.inputs.length === 0 && (
                  <p className="text-sm text-slate-400 dark:text-stone-500">这个智能体不需要输入。</p>
                )}
              </div>

              {error && app && (
                <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-300">
                  {error}
                </p>
              )}

              <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-900/[0.07] pt-4 dark:border-white/[0.07]">
                {conversationId && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={running || Boolean(uploading)}
                    onClick={startNewConversation}
                    title="只开启新的短期对话，长期记忆不会清空"
                  >
                    新对话
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={running || Boolean(uploading)}
                  onClick={() => void submit()}
                >
                  {running ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="mr-1.5 h-4 w-4" />
                  )}
                  {running ? "运行中…" : "运行"}
                </Button>
              </div>
            </section>

            <aside className="lg:sticky lg:top-6 lg:self-start">
              <div className="glass-panel p-4 sm:p-5">
                <h2 className="text-xs font-semibold text-slate-400 dark:text-stone-500">智能体信息</h2>
                <dl className="mt-3 space-y-3">
                  {sourceWorkflow && (
                    <InfoRow label="来源工作流" value={sourceWorkflow} tone="strong" />
                  )}
                  <InfoRow label="固定版本" value={`v${app.version}`} />
                  <InfoRow
                    label="输入项"
                    value={app.inputs.length ? `${app.inputs.length} 个` : "无"}
                  />
                  <InfoRow
                    label="访问方式"
                    value={app.access_mode === "token" ? "公开链接" : "组织内成员"}
                  />
                  <InfoRow
                    label="状态"
                    value={app.is_enabled ? "已启用" : "已停用"}
                    tone={app.is_enabled ? "ok" : "warn"}
                  />
                </dl>
              </div>
            </aside>
          </div>

          {result && (
            <section className="glass-panel p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-800 dark:text-stone-100">运行结果</h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                    result.status === "succeeded"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300"
                  }`}
                >
                  {result.status === "succeeded" ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  {result.status}
                </span>
                <span className="text-xs text-slate-400 dark:text-stone-500">
                  {(result.elapsed_time * 1000).toFixed(0)}ms
                </span>
              </div>
              {result.error_code && (
                <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-300">
                  {result.error_code}
                  {result.error_message ? `：${result.error_message}` : ""}
                </p>
              )}
              {Object.keys(result.outputs || {}).length > 0 && (
                <pre className="mt-3 max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-4 text-sm leading-6 text-slate-100">
                  {outputText(result.outputs)}
                </pre>
              )}
            </section>
          )}
        </>
      )}

      {app && (
        <MemoryDialog
          appId={app.id}
          open={memoryOpen}
          onOpenChange={setMemoryOpen}
        />
      )}
    </div>
  );
}
