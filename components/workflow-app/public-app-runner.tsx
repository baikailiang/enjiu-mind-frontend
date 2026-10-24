"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Play, Upload, XCircle } from "lucide-react";

import {
  ApiError,
  getPublicWorkflowApp,
  invokePublicWorkflowApp,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import type {
  WorkflowApp,
  WorkflowAppInputField,
  WorkflowAppRunResult,
} from "@/types/workflow-app";

const STATUS_LABEL: Record<string, string> = {
  running: "运行中…",
  succeeded: "已完成",
  failed: "运行失败",
  stopped: "已停止",
};

const CONVERSATION_PREFIX = "wf-app-conversation:";

function newConversationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function initialValue(field: WorkflowAppInputField): unknown {
  if (field.default !== undefined && field.default !== null) {
    return field.type === "object"
      ? JSON.stringify(field.default, null, 2)
      : field.default;
  }
  if (field.type === "object") return "{}";
  return "";
}

function outputText(outputs: Record<string, unknown>): string {
  for (const key of ["result", "answer", "text", "output"]) {
    const value = outputs[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return JSON.stringify(outputs, null, 2);
}

export function PublicAppRunner({
  token,
  embedded = false,
}: {
  token: string;
  embedded?: boolean;
}) {
  const [app, setApp] = useState<WorkflowApp | null>(null);
  const [loadError, setLoadError] = useState("");
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [streamText, setStreamText] = useState("");
  const [result, setResult] = useState<WorkflowAppRunResult | null>(null);
  const [error, setError] = useState("");
  const [conversationId, setConversationId] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!token) return;
    const key = `${CONVERSATION_PREFIX}${token}`;
    let value = window.localStorage.getItem(key);
    if (!value) {
      value = newConversationId();
      window.localStorage.setItem(key, value);
    }
    setConversationId(value);
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getPublicWorkflowApp(token)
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
          setLoadError(
            err instanceof ApiError ? err.message : "应用不存在或加载失败",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => () => abortRef.current?.abort(), []);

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
        continue;
      }
      const text = String(value ?? "");
      if (!text.trim() && field.required) throw new Error(`请填写 ${field.name}`);
      if (text.trim()) inputs[field.name] = text;
    }
    return inputs;
  };

  const buildFiles = (): Record<string, File[]> => {
    if (!app) return {};
    const payload: Record<string, File[]> = {};
    for (const field of app.inputs) {
      if (field.type !== "document" && field.type !== "image") continue;
      const selected = files[field.name] ?? [];
      if (!selected.length) {
        if (field.required) throw new Error(`请上传 ${field.name}`);
        continue;
      }
      payload[field.name] = selected;
    }
    return payload;
  };

  const startNewConversation = () => {
    if (running) return;
    const next = newConversationId();
    window.localStorage.setItem(`${CONVERSATION_PREFIX}${token}`, next);
    setConversationId(next);
    setStatus("");
    setStreamText("");
    setResult(null);
    setError("");
  };

  const submit = async () => {
    if (!app || running) return;
    setError("");
    setResult(null);
    setStatus("");
    let inputs: Record<string, unknown>;
    let filesPayload: Record<string, File[]>;
    try {
      inputs = buildInputs();
      filesPayload = buildFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : "输入不完整");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setStreamText("");
    try {
      const final = await invokePublicWorkflowApp(
        token,
        inputs,
        filesPayload,
        {
          onDelta: (chunk) => setStreamText((prev) => prev + chunk),
          onStatus: setStatus,
          signal: controller.signal,
          conversationId,
        },
      );
      setResult(final);
      setStatus(final.status);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      setError(err instanceof ApiError ? err.message : "运行失败，请稍后重试");
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  if (loadError && !app) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-5 text-xs sm:px-5 sm:py-6 sm:text-sm text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
        <p className="font-medium">应用暂时不可用</p>
        <p className="mt-1 leading-6">{loadError}</p>
      </div>
    );
  }

  if (!app) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-slate-400 dark:text-stone-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 加载应用…
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-3 sm:space-y-4">
      <header className="flex items-start gap-2.5 sm:gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-xl dark:bg-brand-500/15 sm:h-11 sm:w-11 sm:text-2xl">
          {app.icon || "🧩"}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-lg font-bold leading-tight text-slate-900 dark:text-stone-100 sm:text-xl">
            {app.name}
          </h1>
          {app.description && (
            <p className="mt-1 break-words text-xs leading-5 text-slate-500 dark:text-stone-400 sm:text-sm sm:leading-6">
              {app.description}
            </p>
          )}
          {!embedded && (
            <p className="mt-1 text-xs text-slate-400 dark:text-stone-500">
              固定版本 v{app.version}
            </p>
          )}
        </div>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-warm sm:p-5 dark:border-white/10 dark:bg-[#131c28]">
        <h2 className="text-sm font-semibold text-slate-800 dark:text-stone-100 sm:text-base">
          填写输入
        </h2>
        <div className="mt-3 space-y-3 sm:mt-4 sm:space-y-4">
          {app.inputs.map((field) => (
            <div key={field.name}>
              <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-stone-200">
                {field.name}
                {field.required && <span className="ml-1 text-red-500">*</span>}
              </label>
              {field.description && (
                <p className="mb-1.5 text-xs text-slate-400 dark:text-stone-500">
                  {field.description}
                </p>
              )}
              {field.type === "string" && (
                <textarea
                  rows={3}
                  value={String(values[field.name] ?? "")}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [field.name]: e.target.value,
                    }))
                  }
                  className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/30 sm:text-sm"
                />
              )}
              {field.type === "number" && (
                <input
                  type="number"
                  value={String(values[field.name] ?? "")}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [field.name]: e.target.value,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/30 sm:text-sm"
                />
              )}
              {field.type === "object" && (
                <textarea
                  rows={5}
                  value={String(values[field.name] ?? "{}")}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [field.name]: e.target.value,
                    }))
                  }
                  placeholder="请输入 JSON 对象"
                  className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2 font-mono text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/30 sm:text-sm"
                />
              )}
              {(field.type === "document" || field.type === "image") && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-stone-300 dark:hover:bg-white/5 sm:py-1.5">
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 truncate">
                      {files[field.name]?.map((file) => file.name).join("、") ||
                        "选择文件"}
                    </span>
                    <input
                      type="file"
                      className="hidden"
                      multiple={field.type === "image"}
                      accept={
                        field.type === "document"
                          ? ".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.json"
                          : ".png,.jpg,.jpeg,.webp"
                      }
                      onChange={(e) =>
                        setFiles((prev) => ({
                          ...prev,
                          [field.name]: Array.from(e.target.files ?? []),
                        }))
                      }
                    />
                  </label>
                  <span className="text-xs text-slate-400 dark:text-stone-500">
                    {field.type === "document" ? "文档" : "图片"}，选择后随运行一起提交
                  </span>
                </div>
              )}
            </div>
          ))}
          {app.inputs.length === 0 && (
            <p className="text-sm text-slate-400 dark:text-stone-500">
              这个应用不需要输入。
            </p>
          )}
        </div>

        {error && (
          <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </p>
        )}

        {running && (
          <p className="mt-4 flex items-center gap-2 break-words text-xs text-brand-700 dark:text-brand-300 sm:text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            {STATUS_LABEL[status] || "正在提交运行…"}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          {conversationId && (
            <Button
              type="button"
              variant="outline"
              className="h-11 sm:h-10"
              disabled={running}
              onClick={startNewConversation}
            >
              新对话
            </Button>
          )}
          <Button
            type="button"
            className="h-11 w-full sm:h-10 sm:w-auto"
            disabled={running}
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

      {running && streamText && (
        <section className="rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-warm sm:p-5 dark:border-white/10 dark:bg-[#131c28]">
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600 dark:text-brand-300" />
            <h2 className="text-sm font-semibold text-slate-800 dark:text-stone-100 sm:text-base">
              生成中…
            </h2>
          </div>
          <pre className="mt-3 max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 text-xs leading-5 text-slate-100 sm:max-h-[420px] sm:p-4 sm:text-sm sm:leading-6">
            {streamText}
          </pre>
        </section>
      )}

      {result && (
        <section className="rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-warm sm:p-5 dark:border-white/10 dark:bg-[#131c28]">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-stone-100 sm:text-base">
              运行结果
            </h2>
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
              {STATUS_LABEL[result.status] || result.status}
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
            <pre className="mt-3 max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 text-xs leading-5 text-slate-100 sm:max-h-[420px] sm:p-4 sm:text-sm sm:leading-6">
              {outputText(result.outputs)}
            </pre>
          )}
          {result.status === "succeeded" &&
            Object.keys(result.outputs || {}).length === 0 && (
              <p className="mt-3 text-sm text-slate-400 dark:text-stone-500">
                运行完成，没有输出。
              </p>
            )}
        </section>
      )}
    </div>
  );
}
