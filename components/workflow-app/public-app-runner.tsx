"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  RotateCcw,
  Send,
  Share2,
  Square,
  ThumbsDown,
  ThumbsUp,
  Upload,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import {
  ApiError,
  authPublicApp,
  createPublicConversationShare,
  fetchPublicMessages,
  getPublicWorkflowApp,
  invokePublicWorkflowApp,
  stopPublicRun,
  votePublicRecord,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  AgentAvatarMark,
  AgentLogoMark,
  UserAvatarMark,
} from "@/components/shared/agent-marks";
import type {
  WorkflowApp,
  WorkflowAppExecutionStep,
  WorkflowAppInputField,
  WorkflowAppKnowledgeSource,
} from "@/types/workflow-app";

type UiText = {
  loadingApp: string;
  unavailable: string;
  historyLoading: string;
  accessRequired: string;
  accessPlaceholder: string;
  accessInvalid: string;
  enter: string;
  startHint: string;
  thinking: string;
  generating: string;
  noContent: string;
  copy: string;
  copied: string;
  regenerate: string;
  sources: string;
  execution: string;
  share: string;
  shareCopied: string;
  shareFailed: string;
  newChat: string;
  send: string;
  stop: string;
  noTextInput: string;
  inputPlaceholder: string;
  run: string;
  runningNow: string;
  status: Record<string, string>;
};

const UI_TEXT: Record<"zh-CN" | "en-US", UiText> = {
  "zh-CN": {
    loadingApp: "加载应用…",
    unavailable: "应用暂时不可用",
    historyLoading: "加载历史…",
    accessRequired: "该应用需要访问口令，请输入后继续。",
    accessPlaceholder: "访问口令",
    accessInvalid: "访问口令校验失败",
    enter: "进入",
    startHint: "直接输入问题开始对话。",
    thinking: "思考过程",
    generating: "生成中…",
    noContent: "（无内容）",
    copy: "复制",
    copied: "已复制",
    regenerate: "重新生成",
    sources: "知识来源",
    execution: "执行详情",
    share: "分享对话",
    shareCopied: "分享链接已复制",
    shareFailed: "分享失败，请稍后重试",
    newChat: "新对话",
    send: "发送",
    stop: "停止生成",
    noTextInput: "这个应用没有文本输入，填好参数后直接运行。",
    inputPlaceholder: "输入内容，Enter 发送，Shift+Enter 换行",
    run: "运行",
    runningNow: "运行中…",
    status: {
      running: "生成中…",
      succeeded: "已完成",
      failed: "运行失败",
      stopped: "已停止",
    },
  },
  "en-US": {
    loadingApp: "Loading app…",
    unavailable: "App is temporarily unavailable",
    historyLoading: "Loading history…",
    accessRequired: "This app requires an access code.",
    accessPlaceholder: "Access code",
    accessInvalid: "Invalid access code",
    enter: "Enter",
    startHint: "Type a message to start the conversation.",
    thinking: "Thinking",
    generating: "Generating…",
    noContent: "(No content)",
    copy: "Copy",
    copied: "Copied",
    regenerate: "Regenerate",
    sources: "Sources",
    execution: "Execution details",
    share: "Share",
    shareCopied: "Share link copied",
    shareFailed: "Failed to share, please retry",
    newChat: "New chat",
    send: "Send",
    stop: "Stop",
    noTextInput: "This app has no text input; fill in the parameters and run.",
    inputPlaceholder: "Type a message. Enter to send, Shift+Enter for a new line.",
    run: "Run",
    runningNow: "Running…",
    status: {
      running: "Generating…",
      succeeded: "Completed",
      failed: "Failed",
      stopped: "Stopped",
    },
  },
};

function uiText(locale?: string): UiText {
  return locale === "en-US" ? UI_TEXT["en-US"] : UI_TEXT["zh-CN"];
}

const CONVERSATION_PREFIX = "wf-app-conversation:";
const GRANT_PREFIX = "wf-app-grant:";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  sources?: WorkflowAppKnowledgeSource[];
  steps?: WorkflowAppExecutionStep[];
  recordId?: string;
  status?: string;
};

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
  const keys = Object.keys(outputs || {});
  if (keys.length === 0) return "";
  return JSON.stringify(outputs, null, 2);
}

function MarkdownBody({ text }: { text: string }) {
  return (
    <div className="rag-markdown text-sm leading-6 text-slate-800 dark:text-stone-100">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}

export function PublicAppRunner({
  token,
  embedded = false,
  floating = false,
}: {
  token: string;
  embedded?: boolean;
  floating?: boolean;
}) {
  const [app, setApp] = useState<WorkflowApp | null>(null);
  const [loadError, setLoadError] = useState("");
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState("");
  const [votingId, setVotingId] = useState("");
  const [sharingId, setSharingId] = useState("");
  const [shareNotice, setShareNotice] = useState("");
  const [guideVisible, setGuideVisible] = useState(true);
  const [myVotes, setMyVotes] = useState<Record<string, "like" | "dislike">>({});
  const [voteCounts, setVoteCounts] = useState<Record<string, Record<string, number>>>({});
  const [error, setError] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [grant, setGrant] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const primaryField = useMemo(() => {
    if (!app) return null;
    const preferred = app.inputs.find(
      (field) => ["question", "q"].includes(field.name) && field.type === "string",
    );
    return preferred ?? app.inputs.find((field) => field.type === "string") ?? null;
  }, [app]);
  const otherFields = useMemo(() => {
    if (!app) return [];
    return app.inputs.filter((field) => field.name !== primaryField?.name);
  }, [app, primaryField]);

  const themeColor = (app?.theme_color || "").trim();
  const headerTextColor = (app?.header_text_color || "").trim();
  const showReasoning = app?.show_reasoning !== false;
  const showSource = app?.show_source !== false;
  const showHistory = app?.show_history !== false;
  const showExecutionDetail = app?.show_execution_detail === true;
  const showUserAvatar = app?.show_user_avatar !== false;
  const showAssistantAvatar = app?.show_assistant_avatar !== false;
  const T = uiText(app?.locale);

  useEffect(() => {
    if (!token) return;
    const key = `${CONVERSATION_PREFIX}${token}`;
    let value = window.localStorage.getItem(key);
    if (!value) {
      value = newConversationId();
      window.localStorage.setItem(key, value);
    }
    setConversationId(value);
    setGrant(window.localStorage.getItem(`${GRANT_PREFIX}${token}`) || "");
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

  useEffect(() => {
    if (!token || !app || !conversationId) return;
    if (app.requires_access_code && !grant) {
      setMessages([]);
      setHistoryLoading(false);
      return;
    }
    if (!showHistory) {
      setMessages([]);
      setHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    fetchPublicMessages(token, conversationId, grant)
      .then((data) => {
        if (cancelled) return;
        setMessages(
          (data.messages || []).map((item, index) => ({
            id: `history-${index}-${item.role}`,
            role: item.role,
            content: item.content || "",
            reasoning: item.reasoning_content || "",
            sources: item.knowledge_sources || [],
            steps: item.execution_steps || [],
            recordId: item.record_id,
            status: item.status,
          })),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          setAuthError("访问口令已失效，请重新输入");
          clearGrant();
          return;
        }
        setMessages([]);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, app, conversationId, grant, showHistory]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, running]);

  const clearGrant = () => {
    window.localStorage.removeItem(`${GRANT_PREFIX}${token}`);
    setGrant("");
  };

  const submitCode = async () => {
    if (!codeInput.trim() || authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      const data = await authPublicApp(token, codeInput.trim());
      window.localStorage.setItem(`${GRANT_PREFIX}${token}`, data.grant);
      setGrant(data.grant);
      setCodeInput("");
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : T.accessInvalid);
    } finally {
      setAuthBusy(false);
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

  const updateAssistant = (id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const performRun = async (options: {
    text: string;
    appendUser: boolean;
    regenerateRecordId?: string;
    assistantId?: string;
  }) => {
    if (!app || running) return;
    let inputs: Record<string, unknown>;
    let filesPayload: Record<string, File[]>;
    try {
      inputs = buildInputs();
      filesPayload = buildFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : "输入不完整");
      return;
    }
    if (primaryField) inputs[primaryField.name] = options.text;

    let targetId = options.assistantId || "";
    if (options.appendUser) {
      targetId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          content: options.text,
        },
        { id: targetId, role: "assistant", content: "", status: "running" },
      ]);
      if (primaryField) {
        setValues((prev) => ({ ...prev, [primaryField.name]: "" }));
      }
    } else if (targetId) {
      updateAssistant(targetId, {
        content: "",
        reasoning: "",
        sources: [],
        status: "running",
      });
    } else {
      targetId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setMessages((prev) => [
        ...prev,
        { id: targetId, role: "assistant", content: "", status: "running" },
      ]);
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setActiveRunId(null);
    setStatus("");
    setError("");

    try {
      const final = await invokePublicWorkflowApp(token, inputs, filesPayload, {
        onDelta: (chunk) => {
          if (!targetId) return;
          setMessages((prev) =>
            prev.map((item) =>
              item.id === targetId
                ? { ...item, content: item.content + chunk }
                : item,
            ),
          );
        },
        onReasoning: (chunk) => {
          if (!targetId) return;
          setMessages((prev) =>
            prev.map((item) =>
              item.id === targetId
                ? { ...item, reasoning: `${item.reasoning || ""}${chunk}` }
                : item,
            ),
          );
        },
        onRunStarted: setActiveRunId,
        onStatus: setStatus,
        signal: controller.signal,
        conversationId,
        reChatRecordId: options.regenerateRecordId,
        accessGrant: grant,
      });
      if (targetId) {
        const fallback =
          final.status === "succeeded" ? outputText(final.outputs || {}) : "";
        setMessages((prev) =>
          prev.map((item) =>
            item.id === targetId
              ? {
                  ...item,
                  content: item.content || fallback,
                  reasoning: item.reasoning || final.reasoning_content || "",
                  sources: final.knowledge_sources || item.sources || [],
                  steps: final.execution_steps || item.steps || [],
                  recordId: final.record_id || item.recordId,
                  status: final.status,
                }
              : item,
          ),
        );
      }
      setStatus(final.status);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        if (targetId) updateAssistant(targetId, { status: "stopped" });
        return;
      }
      if (err instanceof ApiError && err.status === 401) {
        setAuthError("访问口令已失效，请重新输入");
        clearGrant();
        return;
      }
      setError(err instanceof ApiError ? err.message : "运行失败，请稍后重试");
      if (targetId) updateAssistant(targetId, { status: "failed" });
    } finally {
      setRunning(false);
      setActiveRunId(null);
      abortRef.current = null;
    }
  };

  const sendMessage = async () => {
    if (!app || running) return;
    if (!primaryField) {
      await performRun({ text: "", appendUser: false });
      return;
    }
    const text = String(values[primaryField.name] ?? "").trim();
    if (!text) {
      setError("请输入内容");
      return;
    }
    await performRun({ text, appendUser: true });
  };

  const regenerate = async (message: ChatMessage) => {
    if (!message.recordId || running) return;
    const index = messages.findIndex((item) => item.id === message.id);
    const previousUser = [...messages.slice(0, index)]
      .reverse()
      .find((item) => item.role === "user");
    if (!previousUser) return;
    await performRun({
      text: previousUser.content,
      appendUser: false,
      regenerateRecordId: message.recordId,
      assistantId: message.id,
    });
  };

  const stop = async () => {
    if (activeRunId) {
      try {
        await stopPublicRun(token, activeRunId, grant);
      } catch {
        // 停止失败也先把前端流断开
      }
    }
    abortRef.current?.abort();
    setRunning(false);
    setMessages((prev) =>
      prev.map((item) =>
        item.status === "running" ? { ...item, status: "stopped" } : item,
      ),
    );
  };

  const copyMessage = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(""), 1500);
    } catch {
      // ignore
    }
  };

  const vote = async (message: ChatMessage, value: "like" | "dislike") => {
    if (!message.recordId || votingId) return;
    setVotingId(message.recordId);
    try {
      const data = await votePublicRecord(
        token,
        message.recordId,
        value,
        grant,
      );
      setMyVotes((prev) => ({ ...prev, [message.recordId!]: value }));
      setVoteCounts((prev) => ({
        ...prev,
        [message.recordId!]: data.counts || {},
      }));
    } catch {
      // 反馈失败不打断对话
    } finally {
      setVotingId("");
    }
  };

  const shareConversation = async (message: ChatMessage) => {
    if (!message.recordId || sharingId || !conversationId) return;
    setSharingId(message.recordId);
    setShareNotice("");
    try {
      const data = await createPublicConversationShare(
        token,
        conversationId,
        grant,
      );
      const link = `${window.location.origin}${data.share_url}`;
      try {
        await navigator.clipboard.writeText(link);
      } catch {
        // 剪贴板不可用时仍然提示已生成链接
      }
      setShareNotice(T.shareCopied);
      window.setTimeout(() => setShareNotice(""), 2500);
    } catch {
      setShareNotice(T.shareFailed);
    } finally {
      setSharingId("");
    }
  };

  const startNewConversation = () => {    if (running) return;
    const next = newConversationId();
    window.localStorage.setItem(`${CONVERSATION_PREFIX}${token}`, next);
    setConversationId(next);
    setMessages([]);
    setStatus("");
    setError("");
  };

  const renderField = (field: WorkflowAppInputField) => (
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
          rows={2}
          value={String(values[field.name] ?? "")}
          onChange={(e) =>
            setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
          }
          className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/30 sm:text-sm"
        />
      )}
      {field.type === "number" && (
        <input
          type="number"
          value={String(values[field.name] ?? "")}
          onChange={(e) =>
            setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
          }
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/30 sm:text-sm"
        />
      )}
      {field.type === "object" && (
        <textarea
          rows={4}
          value={String(values[field.name] ?? "{}")}
          onChange={(e) =>
            setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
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
              multiple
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
        </div>
      )}
    </div>
  );

  if (loadError && !app) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-5 text-xs text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 sm:px-5 sm:py-6 sm:text-sm">
        <p className="font-medium">{T.unavailable}</p>
        <p className="mt-1 leading-6">{loadError}</p>
      </div>
    );
  }

  if (!app) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-slate-400 dark:text-stone-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {T.loadingApp}
      </div>
    );
  }

  if (app.requires_access_code && !grant) {
    return (
      <div className="mx-auto mt-10 w-full max-w-sm rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-warm dark:border-white/10 dark:bg-[#131c28]">
        <h2 className="text-base font-semibold text-slate-800 dark:text-stone-100">
          {app.name}
        </h2>
        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
          {T.accessRequired}
        </p>
        <input
          type="password"
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submitCode();
          }}
          placeholder={T.accessPlaceholder}
          className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/30"
        />
        {authError && (
          <p className="mt-2 text-xs text-rose-500 dark:text-rose-300">{authError}</p>
        )}
        <Button
          type="button"
          className="mt-3 h-10 w-full"
          disabled={authBusy || !codeInput.trim()}
          onClick={() => void submitCode()}
        >
          {authBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : T.enter}
        </Button>
      </div>
    );
  }

  const lastAssistant = [...messages]
    .reverse()
    .find((item) => item.role === "assistant");
  const prologue = (app.prologue || "").trim();

  return (
    <div className="relative flex w-full min-w-0 flex-col gap-3 sm:gap-4">
      {app.background_url && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 rounded-2xl bg-cover bg-center opacity-20"
          style={{ backgroundImage: `url(${app.background_url})` }}
        />
      )}
      <header className="flex items-start gap-2.5 sm:gap-3">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-50 text-xl dark:bg-brand-500/15 sm:h-11 sm:w-11 sm:text-2xl"
          style={themeColor ? { backgroundColor: themeColor, color: "#fff" } : undefined}
        >
          {app.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={app.logo_url} alt="" className="h-full w-full object-cover" />
          ) : app.icon && app.icon !== "🧩" ? (
            app.icon
          ) : (
            <AgentLogoMark className="h-full w-full" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h1
            className="break-words text-lg font-bold leading-tight text-slate-900 dark:text-stone-100 sm:text-xl"
            style={headerTextColor ? { color: headerTextColor } : undefined}
          >
            {app.name}
          </h1>
          {app.description && (
            <p className="mt-1 break-words text-xs leading-5 text-slate-500 dark:text-stone-400 sm:text-sm sm:leading-6">
              {app.description}
            </p>
          )}
        </div>
      </header>

      <div className="min-h-[200px] space-y-3">
        {historyLoading && (
          <p className="flex items-center gap-2 text-xs text-slate-400 dark:text-stone-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {T.historyLoading}
          </p>
        )}
        {!historyLoading && messages.length === 0 && (
          <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-md border border-slate-200 bg-white/80 px-3.5 py-2.5 text-sm leading-6 text-slate-700 shadow-warm dark:border-white/10 dark:bg-[#131c28] dark:text-stone-200">
            {prologue || T.startHint}
          </div>
        )}
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="flex justify-end gap-2">
              <div
                className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-brand-600 px-3.5 py-2.5 text-sm leading-6 text-white dark:bg-brand-500"
                style={themeColor ? { backgroundColor: themeColor } : undefined}
              >
                {message.content}
              </div>
              {showUserAvatar &&
                (app.user_avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={app.user_avatar_url}
                    alt=""
                    className="mt-0.5 h-7 w-7 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <UserAvatarMark className="mt-0.5 h-7 w-7 shrink-0" />
                ))}
            </div>
          ) : (
            <div key={message.id} className="flex justify-start gap-2">
              {showAssistantAvatar &&
                (app.assistant_avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={app.assistant_avatar_url}
                    alt=""
                    className="mt-0.5 h-7 w-7 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <AgentAvatarMark className="mt-0.5 h-7 w-7 shrink-0" />
                ))}
              <div className="max-w-[92%] rounded-2xl rounded-tl-md border border-slate-200 bg-white/90 px-3.5 py-2.5 shadow-warm dark:border-white/10 dark:bg-[#131c28]">
                {showReasoning && message.reasoning && (
                  <details
                    className="mb-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/5"
                    open={message.status === "running"}
                  >
                    <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 dark:text-stone-400">
                      {T.thinking}（{message.reasoning.length}）
                    </summary>
                    <pre className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                      {message.reasoning}
                    </pre>
                  </details>
                )}
                {message.content ? (
                  <MarkdownBody text={message.content} />
                ) : message.status === "running" ? (
                  <p className="flex items-center gap-2 text-xs text-slate-400 dark:text-stone-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> {T.generating}
                  </p>
                ) : (
                  <p className="text-xs text-slate-400 dark:text-stone-500">{T.noContent}</p>
                )}
                {showSource && message.sources && message.sources.length > 0 && (
                  <details className="mt-2 rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/5">
                    <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 dark:text-stone-400">
                      {T.sources}（{message.sources.length}）
                    </summary>
                    <div className="mt-1.5 space-y-2">
                      {message.sources.map((source, index) => (
                        <div key={`${source.filename || "source"}-${index}`}>
                          <p className="text-[11px] font-medium text-slate-600 dark:text-stone-300">
                            {source.filename || `来源 ${index + 1}`}
                            {typeof source.score === "number"
                              ? ` · ${source.score.toFixed(3)}`
                              : ""}
                          </p>
                          <p className="mt-0.5 line-clamp-4 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                            {source.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {showExecutionDetail &&
                  message.steps &&
                  message.steps.length > 0 && (
                    <details className="mt-2 rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/5">
                      <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 dark:text-stone-400">
                        {T.execution}（{message.steps.length}）
                      </summary>
                      <ol className="mt-1.5 space-y-1">
                        {message.steps.map((step, index) => (
                          <li
                            key={`${step.title}-${index}`}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="min-w-0 truncate text-slate-600 dark:text-stone-300">
                              {step.title}
                            </span>
                            <span className="shrink-0 text-slate-400 dark:text-stone-500">
                              {T.status[step.status] || step.status} · {step.elapsed_ms}ms
                            </span>
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                {(message.status === "failed" || message.status === "stopped") && (
                  <p className="mt-1.5 text-[11px] text-rose-500 dark:text-rose-300">
                    {T.status[message.status || ""] || T.status.failed}
                  </p>
                )}
                {message.content && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                      onClick={() => void copyMessage(message)}
                    >
                      {copiedId === message.id ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedId === message.id ? T.copied : T.copy}
                    </button>
                    {message.recordId &&
                      message.id === lastAssistant?.id &&
                      !running && (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                          onClick={() => void regenerate(message)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          {T.regenerate}
                        </button>
                      )}
                    {app.allow_share_conversation &&
                      message.recordId &&
                      conversationId && (
                        <button
                          type="button"
                          disabled={sharingId === message.recordId}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                          onClick={() => void shareConversation(message)}
                        >
                          <Share2 className="h-3 w-3" />
                          {T.share}
                        </button>
                      )}
                    {message.recordId && (
                      <>
                        <button
                          type="button"
                          aria-label="点赞"
                          disabled={votingId === message.recordId}
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition hover:bg-slate-100 dark:hover:bg-white/10 ${
                            myVotes[message.recordId] === "like"
                              ? "text-emerald-600 dark:text-emerald-300"
                              : "text-slate-400 dark:text-stone-500"
                          }`}
                          onClick={() => void vote(message, "like")}
                        >
                          <ThumbsUp className="h-3 w-3" />
                          {voteCounts[message.recordId]?.like || ""}
                        </button>
                        <button
                          type="button"
                          aria-label="点踩"
                          disabled={votingId === message.recordId}
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition hover:bg-slate-100 dark:hover:bg-white/10 ${
                            myVotes[message.recordId] === "dislike"
                              ? "text-rose-600 dark:text-rose-300"
                              : "text-slate-400 dark:text-stone-500"
                          }`}
                          onClick={() => void vote(message, "dislike")}
                        >
                          <ThumbsDown className="h-3 w-3" />
                          {voteCounts[message.recordId]?.dislike || ""}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          ),
        )}
        <div ref={bottomRef} />
      </div>

      {otherFields.length > 0 && (
        <details className="rounded-2xl border border-slate-200 bg-white/80 px-4 py-3 dark:border-white/10 dark:bg-[#131c28]">
          <summary className="cursor-pointer select-none text-xs font-medium text-slate-500 dark:text-stone-400">
            参数与文件（{otherFields.length}
            {otherFields.some((field) => field.required) ? " · 含必填" : ""}）
          </summary>
          <div className="mt-3 space-y-3">
            {otherFields.map((field) => renderField(field))}
          </div>
        </details>
      )}

      {!primaryField && (
        <div className="rounded-2xl border border-slate-200 bg-white/80 p-4 dark:border-white/10 dark:bg-[#131c28]">
          <p className="text-xs text-slate-500 dark:text-stone-400">
            {T.noTextInput}
          </p>
          <Button
            type="button"
            className="mt-3 h-10 w-full sm:w-auto"
            disabled={running}
            onClick={() => void performRun({ text: "", appendUser: false })}
          >
            {running ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-4 w-4" />
            )}
            {running ? T.runningNow : T.run}
          </Button>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </p>
      )}

      {floating &&
        app.show_guide_image &&
        app.guide_image_url &&
        guideVisible && (
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white/80 dark:border-white/10 dark:bg-[#131c28]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={app.guide_image_url}
              alt=""
              className="max-h-32 w-full object-cover"
            />
            <button
              type="button"
              aria-label="关闭引导图"
              className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/40 text-sm text-white"
              onClick={() => setGuideVisible(false)}
            >
              ×
            </button>
          </div>
        )}

      <div className="sticky bottom-2 rounded-2xl border border-slate-200 bg-white/95 p-2.5 shadow-warm backdrop-blur dark:border-white/10 dark:bg-[#131c28]/95 sm:p-3">
        {shareNotice && (
          <p className="px-1 pb-1 text-[11px] text-slate-400 dark:text-stone-500">
            {shareNotice}
          </p>
        )}
        {primaryField ? (
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={String(values[primaryField.name] ?? "")}
              placeholder={T.inputPlaceholder}
              onChange={(e) =>
                setValues((prev) => ({
                  ...prev,
                  [primaryField.name]: e.target.value,
                }))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 dark:border-white/10 dark:bg-white/5 dark:focus:ring-brand-400/30 sm:text-sm"
            />
            {running ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 w-11 shrink-0 px-0"
                aria-label="停止生成"
                onClick={() => void stop()}
              >
                <Square className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                className="h-11 w-11 shrink-0 px-0"
                aria-label="发送"
                style={themeColor ? { backgroundColor: themeColor } : undefined}
                onClick={() => void sendMessage()}
              >
                <Send className="h-4 w-4" />
              </Button>
            )}
          </div>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-stone-500">
          <button
            type="button"
            className="rounded-md px-1.5 py-0.5 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 dark:hover:bg-white/10 dark:hover:text-stone-300"
            disabled={running}
            onClick={startNewConversation}
          >
            {T.newChat}
          </button>
          <span>{running ? T.status[status] || T.generating : ""}</span>
        </div>
      </div>

      {app.disclaimer_text && (
        <p className="px-2 text-center text-[11px] leading-5 text-slate-400 dark:text-stone-500">
          {app.disclaimer_text}
        </p>
      )}
    </div>
  );
}
