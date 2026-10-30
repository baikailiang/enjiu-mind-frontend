"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, Copy, ExternalLink, HelpCircle, KeyRound, Loader2, QrCode, RefreshCw, Share2, Terminal, Trash2, Users, XCircle } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  apiUrl,
  deleteWorkflowAppDingTalk,
  deleteWorkflowAppFeishu,
  getWorkflowAppDingTalk,
  getWorkflowAppFeishu,
  getWorkflowAppVotes,
  issueWorkflowAppToken,
  listTenantMembers,
  listWorkflowAppChannels,
  listWorkflowAppRuns,
  revokeWorkflowAppToken,
  saveWorkflowAppDingTalk,
  saveWorkflowAppFeishu,
  testWorkflowAppDingTalk,
  testWorkflowAppFeishu,
  updateWorkflowApp,
  type TenantMember,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { SecretInput } from "@/components/ui/secret-input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import { AppDisplaySettingsDialog } from "@/components/workflow-app/app-display-settings-dialog";
import { CredentialQrDialog } from "@/components/workflow-app/credential-qr-dialog";
import {
  GENERIC_STATUS_META,
  GenericChannelSection,
} from "@/components/workflow-app/generic-channel-section";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type {
  WorkflowApp,
  WorkflowAppChannel,
  WorkflowAppDingTalkChannel,
  WorkflowAppFeishuChannel,
  WorkflowAppRunSummary,
} from "@/types/workflow-app";

function expandHexColor(value?: string): string | null {
  const text = (value || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text;
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    const [, r, g, b] = text;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

const TRIGGER_LABEL: Record<string, string> = {
  app: "应用内",
  app_share: "分享链接",
  webhook: "Webhook",
  api: "API",
  dingtalk: "钉钉",
  feishu: "飞书",
};

const DINGTALK_STATUS_META: Record<string, { label: string; tone: string }> = {
  not_configured: {
    label: "未配置",
    tone: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400",
  },
  pending: {
    label: "等待通道进程",
    tone: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  },
  connecting: {
    label: "连接中",
    tone: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
  },
  connected: {
    label: "已连接",
    tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  error: {
    label: "异常",
    tone: "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300",
  },
  disabled: {
    label: "已停用",
    tone: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400",
  },
  offline: {
    label: "通道进程未运行",
    tone: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  },
};

const FEISHU_STATUS_META = DINGTALK_STATUS_META;

function channelStatusText(channel: WorkflowAppChannel): string {
  if (channel.key === "dingtalk") {
    return DINGTALK_STATUS_META[channel.status]?.label ?? channel.status;
  }
  if (channel.key === "feishu") {
    return FEISHU_STATUS_META[channel.status]?.label ?? channel.status;
  }
  if (channel.key === "wecom_bot") {
    return GENERIC_STATUS_META[channel.status]?.label ?? channel.status;
  }
  if (channel.status === "ready") return "已开启";
  if (channel.status === "not_configured") return "未开启";
  return channel.status;
}

function feishuChannelDetail(channel: WorkflowAppFeishuChannel): string {
  if (!channel.configured) return "未配置";
  if (!channel.is_enabled) return "已停用";
  if (channel.status === "connected") return "已连接";
  if (channel.status === "connecting") return "连接中";
  if (channel.status === "error") return channel.last_error || "通道异常";
  if (channel.status === "offline") return "通道进程未运行";
  return "等待通道进程";
}

function SectionToggle({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:text-stone-400 dark:hover:bg-white/10"
    >
      {collapsed ? "展开" : "收起"}
      <ChevronDown
        className={`h-3.5 w-3.5 transition-transform ${collapsed ? "" : "rotate-180"}`}
      />
    </button>
  );
}

function dingtalkChannelDetail(channel: WorkflowAppDingTalkChannel): string {
  if (!channel.configured) return "未配置";
  if (!channel.is_enabled) return "已停用";
  if (channel.status === "connected") return "已连接";
  if (channel.status === "connecting") return "连接中";
  if (channel.status === "error") return channel.last_error || "通道异常";
  if (channel.status === "offline") return "通道进程未运行";
  return "等待通道进程";
}

const INPUT_TYPE_LABEL: Record<string, string> = {
  string: "string",
  number: "number",
  object: "object",
  document: "document（文件）",
  image: "image（图片）",
};

function sampleInputValue(field: WorkflowApp["inputs"][number]): unknown {
  if (field.default !== undefined && field.default !== null) return field.default;
  if (field.type === "number") return 1;
  if (field.type === "object") return {};
  return "示例文本";
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function statusTone(status: string): string {
  if (status === "succeeded") {
    return "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300";
  }
  if (status === "running") {
    return "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300";
  }
  return "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300";
}

export function AppShareDialog({
  app,
  open,
  onOpenChange,
  onChanged,
}: {
  app: WorkflowApp | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: (updated?: WorkflowApp) => void | Promise<void>;
}) {
  const [origin, setOrigin] = useState("");
  const [accessMode, setAccessMode] = useState("tenant");
  const [tokenPrefix, setTokenPrefix] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"" | "issue" | "revoke" | "runAs">("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"" | "issue" | "revoke">("");
  const [members, setMembers] = useState<TenantMember[] | null>(null);
  const [runAs, setRunAs] = useState("");
  const [savedRunAs, setSavedRunAs] = useState("");
  const [dailyLimit, setDailyLimit] = useState("0");
  const [savedDailyLimit, setSavedDailyLimit] = useState("0");
  const [apiMode, setApiMode] = useState<"native" | "maxkb">("native");
  const [displayOpen, setDisplayOpen] = useState(false);
  const [votes, setVotes] = useState<{
    counts: Record<string, number>;
    items: { record_id: string; vote: string; reason: string; created_at: string }[];
  } | null>(null);
  const [runs, setRuns] = useState<WorkflowAppRunSummary[] | null>(null);
  const [runsLoading, setRunsLoading] = useState(false);
  const [dingtalk, setDingtalk] = useState<WorkflowAppDingTalkChannel | null>(null);
  const [dingtalkLoading, setDingtalkLoading] = useState(false);
  const [dingtalkBusy, setDingtalkBusy] = useState<
    "" | "save" | "test" | "delete"
  >("");
  const [dingtalkError, setDingtalkError] = useState("");
  const [dingtalkTestResult, setDingtalkTestResult] = useState("");
  const [dingtalkClientId, setDingtalkClientId] = useState("");
  const [dingtalkSecret, setDingtalkSecret] = useState("");
  const [dingtalkInputField, setDingtalkInputField] = useState<string | null>(null);
  const [dingtalkImageField, setDingtalkImageField] = useState<string | null>(null);
  const [dingtalkDocumentField, setDingtalkDocumentField] = useState<string | null>(null);
  const [dingtalkReplyFormat, setDingtalkReplyFormat] = useState<
    "text" | "markdown" | "card"
  >("text");
  const [dingtalkEnabled, setDingtalkEnabled] = useState(true);
  const [confirmDingTalk, setConfirmDingTalk] = useState(false);
  const [feishu, setFeishu] = useState<WorkflowAppFeishuChannel | null>(null);
  const [feishuLoading, setFeishuLoading] = useState(false);
  const [feishuBusy, setFeishuBusy] = useState<
    "" | "save" | "test" | "delete"
  >("");
  const [feishuError, setFeishuError] = useState("");
  const [feishuTestResult, setFeishuTestResult] = useState("");
  const [feishuAppId, setFeishuAppId] = useState("");
  const [feishuSecret, setFeishuSecret] = useState("");
  const [feishuInputField, setFeishuInputField] = useState<string | null>(null);
  const [feishuImageField, setFeishuImageField] = useState<string | null>(null);
  const [feishuDocumentField, setFeishuDocumentField] = useState<string | null>(
    null,
  );
  const [feishuReplyFormat, setFeishuReplyFormat] = useState<
    "text" | "markdown" | "card"
  >("text");
  const [feishuEnabled, setFeishuEnabled] = useState(true);
  const [confirmFeishu, setConfirmFeishu] = useState(false);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [qrPlatform, setQrPlatform] = useState<"dingtalk" | "feishu">("dingtalk");
  const [collapsedSections, setCollapsedSections] = useState({
    publicAccess: true,
    runSettings: true,
    dingtalk: true,
    feishu: true,
    generic: true,
    runRecords: true,
    pageSettings: true,
    feedback: true,
  });
  const [channels, setChannels] = useState<WorkflowAppChannel[] | null>(null);
  const [channelsLoading, setChannelsLoading] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const loadRuns = useCallback(async (appId: number) => {
    setRunsLoading(true);
    try {
      setRuns(await listWorkflowAppRuns(appId, 20));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载运行记录失败");
    } finally {
      setRunsLoading(false);
    }
  }, []);

  const loadChannels = useCallback(async (appId: number) => {
    setChannelsLoading(true);
    try {
      setChannels(await listWorkflowAppChannels(appId));
    } catch {
      // 旧后端没有渠道总览接口时不影响分享/运行主流程。
      setChannels([]);
    } finally {
      setChannelsLoading(false);
    }
  }, []);

  const refreshDingTalkStatus = useCallback(async (appId: number) => {
    try {
      // 只刷新状态，不覆盖用户正在编辑的 Client ID/Secret/映射。
      setDingtalk(await getWorkflowAppDingTalk(appId));
    } catch {
      // 状态轮询失败不影响配置表单
    }
  }, []);

  const loadDingTalk = useCallback(async (appId: number) => {
    setDingtalkLoading(true);
    setDingtalkError("");
    setDingtalkTestResult("");
    try {
      const data = await getWorkflowAppDingTalk(appId);
      setDingtalk(data);
      setDingtalkClientId(data.client_id ?? "");
      setDingtalkSecret("");
      setDingtalkInputField(
        data.configured ? (data.input_field ?? "") : null,
      );
      setDingtalkImageField(
        data.configured ? (data.image_field ?? "") : null,
      );
      setDingtalkDocumentField(
        data.configured ? (data.document_field ?? "") : null,
      );
      setDingtalkReplyFormat(data.reply_format);
      setDingtalkEnabled(data.configured ? data.is_enabled : true);
    } catch (err) {
      setDingtalkError(
        err instanceof ApiError ? err.message : "加载钉钉接入配置失败",
      );
    } finally {
      setDingtalkLoading(false);
    }
  }, []);

  const refreshFeishuStatus = useCallback(async (appId: number) => {
    try {
      // 只刷新状态，不覆盖用户正在编辑的 App ID/Secret/映射。
      setFeishu(await getWorkflowAppFeishu(appId));
    } catch {
      // 状态轮询失败不影响配置表单
    }
  }, []);

  const loadFeishu = useCallback(async (appId: number) => {
    setFeishuLoading(true);
    setFeishuError("");
    setFeishuTestResult("");
    try {
      const data = await getWorkflowAppFeishu(appId);
      setFeishu(data);
      setFeishuAppId(data.feishu_app_id ?? "");
      setFeishuSecret("");
      setFeishuInputField(
        data.configured ? (data.input_field ?? "") : null,
      );
      setFeishuImageField(
        data.configured ? (data.image_field ?? "") : null,
      );
      setFeishuDocumentField(
        data.configured ? (data.document_field ?? "") : null,
      );
      setFeishuReplyFormat(data.reply_format);
      setFeishuEnabled(data.configured ? data.is_enabled : true);
    } catch (err) {
      setFeishuError(
        err instanceof ApiError ? err.message : "加载飞书接入配置失败",
      );
    } finally {
      setFeishuLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !app) return;
    setAccessMode(app.access_mode);
    setTokenPrefix(app.access_token_prefix ?? null);
    // 令牌明文由后端保存，重新打开弹窗时直接回填上次生成的内容
    setToken(app.access_token ?? "");
    setError("");
    setConfirm("");
    setBusy("");
    setRuns(null);
    const initialRunAs = String(app.run_as_user_id ?? app.created_by ?? "");
    const initialLimit = String(app.daily_run_limit ?? 0);
    setRunAs(initialRunAs);
    setSavedRunAs(initialRunAs);
    setDailyLimit(initialLimit);
    setSavedDailyLimit(initialLimit);
    setVotes(null);
    getWorkflowAppVotes(app.id).then(setVotes).catch(() => setVotes(null));
    setDingtalkBusy("");
    setConfirmDingTalk(false);
    setFeishuBusy("");
    setConfirmFeishu(false);
    void loadRuns(app.id);
    void loadDingTalk(app.id);
    void loadFeishu(app.id);
    void loadChannels(app.id);
    listTenantMembers()
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [open, app, loadRuns, loadDingTalk, loadFeishu, loadChannels]);

  useEffect(() => {
    if (!open || !app || !dingtalk?.configured) return;
    const timer = window.setInterval(() => {
      void refreshDingTalkStatus(app.id);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [open, app, dingtalk?.configured, refreshDingTalkStatus]);

  useEffect(() => {
    if (!open || !app || !feishu?.configured) return;
    const timer = window.setInterval(() => {
      void refreshFeishuStatus(app.id);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [open, app, feishu?.configured, refreshFeishuStatus]);

  if (!app) return null;

  const publicMode = accessMode === "token";
  const shareUrl = token && origin ? `${origin}/share/${token}` : "";
  const embedUrl = token && origin ? `${origin}/embed/${token}` : "";
  const embedCode = embedUrl
    ? `<iframe src="${embedUrl}" title="${app.name}" loading="lazy" style="width:100%;max-width:100%;height:min(720px,90dvh);border:0;border-radius:16px"></iframe>`
    : "";
  const mobileEmbedCode = embedUrl
    ? `<iframe src="${embedUrl}" title="${app.name}" loading="lazy" style="width:100%;height:100dvh;border:0"></iframe>`
    : "";
  const floatingEmbedCode = embedUrl
    ? `<script src="${origin}/embed.js" data-token="${token}" data-title="${app.name.replace(/"/g, "&quot;")}" data-position="${app.float_position?.side === "left" ? "left" : "right"}" data-color="${expandHexColor(app.theme_color) || "#2853a2"}"></script>`
    : "";
  const invokeEndpoint = token
    ? apiUrl(`/public/apps/${encodeURIComponent(token)}/invoke`)
    : "";
  const maxkbBaseUrl = `https://<后端地址>/chat/api`;
  const maxkbCurlExample = [
    `curl -s "${maxkbBaseUrl}/open" \\`,
    `  -H "Authorization: Bearer <API Key>"`,
    ``,
    `curl -N -X POST "${maxkbBaseUrl}/chat_message/<chat_id>" \\`,
    `  -H "Authorization: Bearer <API Key>" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"message":"你好","stream":true}'`,
  ].join("\n");
  const jsonInputs = Object.fromEntries(
    app.inputs
      .filter((field) => field.type !== "document" && field.type !== "image")
      .map((field) => [field.name, sampleInputValue(field)]),
  );
  const jsonExample = JSON.stringify({ inputs: jsonInputs }, null, 2);
  const streamNodesKnown = Array.isArray(app.stream_nodes);
  const streamNodes = app.stream_nodes ?? [];
  const canStream = streamNodes.length > 0;
  const modeQuery = canStream
    ? "?mode=stream"
    : streamNodesKnown
      ? "?mode=json"
      : "?mode=auto";
  // 完整请求示例也展示会话参数；调用方可换成自己的稳定会话 id。
  const exampleQuery = `${modeQuery}&conversation_id=my-session-1`;
  const requestUrl = `${invokeEndpoint}${exampleQuery}`;
  const jsonCurlExample = [
    `curl -N -X POST "${requestUrl}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d ${shellQuote(jsonExample)}`,
  ].join("\n");
  const fileFields = app.inputs.filter(
    (field) => field.type === "document" || field.type === "image",
  );
  const fileLimitDocText =
    fileFields.length > 0
      ? [
          "## 文件参数限制",
          "- 单文件 ≤ 20MB，单次请求 ≤ 22MB；每个文件字段最多 10 个文档或 4 张图片",
          "- 文档支持 PDF / DOCX / PPTX / XLSX / TXT / MD / CSV / JSON；图片支持 PNG / JPEG / WEBP",
          "- multipart 只放 inputs 与文件字段；多传其它字段返回 400「未知的表单字段」",
          "",
          "",
        ].join("\n")
      : "";
  const multipartExample =
    fileFields.length > 0
      ? [
          `curl -N -X POST "${requestUrl}" \\`,
          `  -H "Accept: text/event-stream, application/json" \\`,
          `  -F ${shellQuote(`inputs=${JSON.stringify(jsonInputs)}`)} \\`,
          ...fileFields.map(
            (field) =>
              `  -F '${field.name}=@file${
                field.type === "image" ? ".png" : ".pdf"
              }'${field === fileFields[fileFields.length - 1] ? "" : " \\"}`,
          ),
        ].join("\n")
      : "";
  const requestExampleText =
    fileFields.length > 0 ? multipartExample : jsonCurlExample;
  const responseExampleText = `{
  "run_id": 123,
  "status": "succeeded",
  "outputs": {"answer": "……"},
  "elapsed_time": 4.49,
  "total_tokens": 917,
  "error_code": null,
  "error_message": null,
  "error_node_id": null,
  "created_at": "2026-10-29T14:26:13",
  "record_id": "0f3c1a7e-8b2d-4c5e-9a61-2d7b8c9e4f10",
  "knowledge_sources": [
    {"node_id": "kb_1", "title": "知识库检索", "kb_id": 12, "filename": "招生简章.pdf", "score": 0.83, "content": "……"}
  ],
  "reasoning_content": "",
  "execution_steps": [
    {"title": "开始", "node_type": "start", "status": "succeeded", "elapsed_ms": 12}
  ]
}`;
  const responseFailedExampleText = `{
  "run_id": 718,
  "status": "failed",
  "outputs": {},
  "elapsed_time": 0.25,
  "total_tokens": 0,
  "error_code": "VARIABLE_NOT_FOUND",
  "error_message": "节点「AI 对话」执行失败：变量引用不存在：{{#start-node.question#}}",
  "error_node_id": "0b65899f-e028-409c-8575-f1423c7da97b",
  "created_at": "2026-10-29T14:26:13",
  "record_id": null,
  "knowledge_sources": [],
  "reasoning_content": "",
  "execution_steps": []
}`;
  const streamExampleText = `event: run.started
data: {"run_id": 123, "mode": "stream", "stream_target": "auto"}

event: reasoning.delta
data: {"node_id": "llm_1", "chunk": "用户在问……"}

event: answer.started
data: {"node_id": "llm_1", "node_title": "AI 对话"}

event: answer.delta
data: {"node_id": "llm_1", "chunk": "你好"}

event: run.completed
data: {"run_id": 123, "status": "succeeded", "outputs": {"answer": "你好"}, "elapsed_time": 4.49, "total_tokens": 917, "error_code": null, "error_message": null, "error_node_id": null, "created_at": "2026-10-29T14:26:13", "record_id": "0f3c1a7e-8b2d-4c5e-9a61-2d7b8c9e4f10", "knowledge_sources": [], "reasoning_content": "", "execution_steps": [], "mode": "stream", "stream_target": "auto", "answer_node_id": "llm_1", "answer_node_title": "AI 对话"}`;
  const inputDocText = app.inputs.length
    ? app.inputs
        .map((field) => {
          const defaultValue =
            field.default !== undefined && field.default !== null
              ? `，默认 ${JSON.stringify(field.default)}`
              : "";
          const description = field.description ? `：${field.description}` : "";
          return `- ${field.name} (${field.type}，${
            field.required ? "必填" : "可选"
          }${defaultValue})${description}`;
        })
        .join("\n")
    : "- 无输入参数";
  const streamNodeDocText = !streamNodesKnown
    ? "未能读取流式节点信息（请刷新页面或重启后端）"
    : streamNodes.length > 0
      ? `自动跟随实际执行分支；候选：${streamNodes
          .map((node) => `${node.id}（${node.title}）`)
          .join("、")}`
      : "没有开启流式输出的最终节点";
  const apiDocText = `# 工作流应用 API

接口：POST ${invokeEndpoint}
鉴权：访问令牌已包含在 URL 路径中，无需 Authorization。
URL Query 示例：${exampleQuery}

## Query 参数
- mode：auto（默认）/ json / stream
  - auto：有最终结果节点且开启流式时返回 SSE；多个分支会自动跟随实际执行的分支
  - json：强制返回最终 JSON
  - stream：强制返回 SSE，没有开启流式输出的最终节点时报 400
- stream_node_id：可选，仅用于调试或强制指定某个节点；开启「最终结果」后无需填写
  - 候选节点：${streamNodeDocText}
- conversation_id：可选，同一会话的多轮上下文；不传则本次调用无记忆

## Header
- 无文件：Content-Type: application/json
- 有文件：Content-Type: multipart/form-data

${fileLimitDocText}## Body
inputs（工作流开始节点参数）：
${inputDocText}

## 完整请求示例
~~~bash
${requestExampleText}
~~~

## 返回
- 非流式：application/json
  注意：HTTP 200 只代表请求已被受理；运行成败以 status 判定；status 与 error_code 在非流式 JSON 与流式终态事件（run.completed / run.failed / run.stopped）中含义相同
  status：succeeded 运行成功，结果在 outputs；failed 运行失败，原因见 error_code / error_message / error_node_id；stopped 运行被停止
  常见 error_code：

| error_code | 含义 |
| --- | --- |
| LLM_API_ERROR | 模型接口报错，如余额不足 |
| SANDBOX_UNAVAILABLE | 代码沙箱不可用 |
| HTTP_CONNECTION_ERROR | 节点外部请求失败 |
| VARIABLE_NOT_FOUND | 节点引用的变量不存在 |
| API_STREAM_TIMEOUT | 流式超时 |
| 其他 | 错误码会继续扩展，请按字符串处理 |

  字段：run_id、status、outputs（结束节点聚合的工作流输出，答案在 outputs.answer）、elapsed_time、total_tokens、error_code、error_message、error_node_id、created_at
  record_id：会话记录 ID；请求带 conversation_id 时返回
  knowledge_sources：本次命中的知识片段（node_id / title / kb_id / filename / score / content）；最多 20 条，每条正文截断 1000 字，未命中时为空数组
  reasoning_content：节点的思考过程
  execution_steps：执行详情（title / node_type / status / elapsed_ms）；最多 50 条，应用开启「展示执行详情」时才有内容

  示例：
~~~json
${responseExampleText}
~~~

  失败示例（HTTP 200，status=failed）：
~~~json
${responseFailedExampleText}
~~~
- 流式：text/event-stream
  事件：run.started、answer.started、answer.delta、reasoning.delta、run.completed、run.failed、run.stopped
  reasoning.delta 是节点的思考过程，与答案分流，条数可能很多
  answer.started 表示本次实际选中的最终节点
  run.completed：status=succeeded，字段同非流式 JSON，并额外带 answer_node_id / answer_node_title / mode / stream_target
  run.failed：status=failed，带 error_code / error_message
  run.stopped：status=stopped

  流式示例：
~~~text
${streamExampleText}
~~~

## 错误码
400 参数错误；401 需要访问口令（应用开启口令时）；403 当前 IP 不在访问白名单内；
404 应用或令牌不存在；409 应用当前不可运行（已停用 / 执行身份不可用 / 固定发布版本失效）；
413 文件或请求体过大；415 Content-Type 不支持；429 限流或每日配额；
500 服务内部错误，可重试；503 文件存储不可用。`;
  const settingsChanged =
    runAs !== savedRunAs ||
    Number(dailyLimit || 0) !== Number(savedDailyLimit || 0);
  const stringInputs = app.inputs.filter((field) => field.type === "string");
  const imageInputs = app.inputs.filter((field) => field.type === "image");
  const documentInputs = app.inputs.filter((field) => field.type === "document");
  const commonTextNames = [
    "query",
    "question",
    "input",
    "text",
    "content",
    "message",
  ];
  const autoTextName =
    commonTextNames.find((name) =>
      stringInputs.some((field) => field.name === name),
    ) ??
    stringInputs[0]?.name ??
    "";
  const autoMediaField = (inputs: WorkflowApp["inputs"]) => {
    if (inputs.length === 1) return inputs[0].name;
    const required = inputs.filter((field) => field.required);
    return required.length === 1 ? required[0].name : "";
  };
  const selectedDingTalkInput =
    dingtalkInputField === null ? autoTextName : dingtalkInputField;
  const selectedDingTalkImage =
    dingtalkImageField === null ? autoMediaField(imageInputs) : dingtalkImageField;
  const selectedDingTalkDocument =
    dingtalkDocumentField === null
      ? autoMediaField(documentInputs)
      : dingtalkDocumentField;
  const dingtalkMappedFields = [
    selectedDingTalkInput,
    selectedDingTalkImage,
    selectedDingTalkDocument,
  ].filter(Boolean);
  const dingtalkStatusMeta =
    DINGTALK_STATUS_META[dingtalk?.status ?? "not_configured"] ??
    DINGTALK_STATUS_META.not_configured;
  const selectedFeishuInput =
    feishuInputField === null ? autoTextName : feishuInputField;
  const selectedFeishuImage =
    feishuImageField === null ? autoMediaField(imageInputs) : feishuImageField;
  const selectedFeishuDocument =
    feishuDocumentField === null
      ? autoMediaField(documentInputs)
      : feishuDocumentField;
  const feishuMappedFields = [
    selectedFeishuInput,
    selectedFeishuImage,
    selectedFeishuDocument,
  ].filter(Boolean);
  const feishuStatusMeta =
    FEISHU_STATUS_META[feishu?.status ?? "not_configured"] ??
    FEISHU_STATUS_META.not_configured;
  // 接入渠道里的机器人卡片直接复用下方同一份状态，避免两处快照不同步。
  const channelItems =
    channels?.map((channel) => {
      if (channel.key === "dingtalk" && dingtalk) {
        return {
          ...channel,
          enabled: Boolean(dingtalk.configured && dingtalk.is_enabled),
          status: dingtalk.status,
          detail: dingtalkChannelDetail(dingtalk),
        };
      }
      if (channel.key === "feishu" && feishu) {
        return {
          ...channel,
          enabled: Boolean(feishu.configured && feishu.is_enabled),
          status: feishu.status,
          detail: feishuChannelDetail(feishu),
        };
      }
      return channel;
    }) ?? null;
  const blockedDingTalkFields = app.inputs.filter(
    (field) =>
      !dingtalkMappedFields.includes(field.name) &&
      field.required &&
      field.default == null,
  );
  const dingtalkNeedsSecret =
    !dingtalk?.configured ||
    dingtalkClientId.trim() !== (dingtalk?.client_id ?? "");
  const dingtalkSaveDisabled =
    dingtalkMappedFields.length === 0 ||
    !dingtalkClientId.trim() ||
    blockedDingTalkFields.length > 0 ||
    (dingtalkNeedsSecret && !dingtalkSecret.trim());
  const blockedFeishuFields = app.inputs.filter(
    (field) =>
      !feishuMappedFields.includes(field.name) &&
      field.required &&
      field.default == null,
  );
  const feishuNeedsSecret =
    !feishu?.configured ||
    feishuAppId.trim() !== (feishu?.feishu_app_id ?? "");
  const feishuSaveDisabled =
    feishuMappedFields.length === 0 ||
    !feishuAppId.trim() ||
    blockedFeishuFields.length > 0 ||
    (feishuNeedsSecret && !feishuSecret.trim());

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label}已复制`);
    } catch {
      toast.error("复制失败，请手动选择文本");
    }
  };

  const scrollToSection = (id: string) => {
    // 等折叠状态先落到 DOM 再滚动：企业微信区块从「收起」切到「展开」时，
    // 目标元素在下一帧才具备完整高度，立即滚动容易停在旧位置。
    window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  const toggleSection = (key: keyof typeof collapsedSections) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleChannelAction = (channel: WorkflowAppChannel) => {
    if (channel.key === "dingtalk") {
      setCollapsedSections((prev) => ({ ...prev, dingtalk: false }));
      scrollToSection("dingtalk-section");
      return;
    }
    if (channel.key === "feishu") {
      setCollapsedSections((prev) => ({ ...prev, feishu: false }));
      scrollToSection("feishu-section");
      return;
    }
    if (channel.key === "wecom_bot") {
      setCollapsedSections((prev) => ({ ...prev, generic: false }));
      scrollToSection("generic-channel-section");
      return;
    }
    if (channel.key === "share" && shareUrl) {
      void copy("分享链接", shareUrl);
      return;
    }
    if (channel.key === "embed" && embedCode) {
      void copy("嵌入代码", embedCode);
      return;
    }
    if (channel.key === "api" && invokeEndpoint) {
      void copy("API 地址", invokeEndpoint);
      return;
    }
    setCollapsedSections((prev) => ({ ...prev, publicAccess: false }));
    scrollToSection("public-access-section");
  };

  const issueToken = async () => {
    setConfirm("");
    setBusy("issue");
    setError("");
    try {
      const issued = await issueWorkflowAppToken(app.id);
      setToken(issued.token);
      setTokenPrefix(issued.token_prefix);
      setAccessMode(issued.access_mode);
      await onChanged();
      await loadChannels(app.id);
      toast.success("访问令牌已生成");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "生成访问令牌失败");
    } finally {
      setBusy("");
    }
  };

  const revokeToken = async () => {
    setConfirm("");
    setBusy("revoke");
    setError("");
    try {
      const updated = await revokeWorkflowAppToken(app.id);
      setToken("");
      setTokenPrefix(null);
      setAccessMode(updated.access_mode);
      await onChanged();
      await loadChannels(app.id);
      toast.success("已撤销公开访问");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "撤销访问令牌失败");
    } finally {
      setBusy("");
    }
  };

  const saveSettings = async () => {
    if (!settingsChanged || busy) return;
    const limit = Math.max(0, Math.floor(Number(dailyLimit) || 0));
    setBusy("runAs");
    setError("");
    try {
      const updated = await updateWorkflowApp(app.id, {
        run_as_user_id: Number(runAs),
        daily_run_limit: limit,
      });
      const nextRunAs = String(updated.run_as_user_id ?? runAs);
      const nextLimit = String(updated.daily_run_limit ?? limit);
      setRunAs(nextRunAs);
      setSavedRunAs(nextRunAs);
      setDailyLimit(nextLimit);
      setSavedDailyLimit(nextLimit);
      await onChanged();
      toast.success("运行设置已更新");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新运行设置失败");
    } finally {
      setBusy("");
    }
  };

  const saveDingTalk = async () => {
    if (dingtalkBusy || dingtalkSaveDisabled) return;
    setDingtalkBusy("save");
    setDingtalkError("");
    setDingtalkTestResult("");
    try {
      const next = await saveWorkflowAppDingTalk(app.id, {
        client_id: dingtalkClientId.trim(),
        client_secret: dingtalkSecret.trim() || undefined,
        input_field: selectedDingTalkInput,
        image_field: selectedDingTalkImage,
        document_field: selectedDingTalkDocument,
        reply_format: dingtalkReplyFormat,
        is_enabled: dingtalkEnabled,
      });
      setDingtalk(next);
      setDingtalkClientId(next.client_id ?? "");
      setDingtalkSecret("");
      setDingtalkInputField(next.input_field ?? "");
      setDingtalkImageField(next.image_field ?? "");
      setDingtalkDocumentField(next.document_field ?? "");
      setDingtalkReplyFormat(next.reply_format);
      setDingtalkEnabled(next.is_enabled);
      await loadChannels(app.id);
      toast.success("钉钉接入已保存");
    } catch (err) {
      setDingtalkError(
        err instanceof ApiError ? err.message : "保存钉钉接入失败",
      );
    } finally {
      setDingtalkBusy("");
    }
  };

  const testDingTalk = async () => {
    if (dingtalkBusy || !dingtalk?.configured) return;
    setDingtalkBusy("test");
    setDingtalkError("");
    setDingtalkTestResult("");
    try {
      const result = await testWorkflowAppDingTalk(app.id);
      setDingtalkTestResult(result.message);
      if (!result.ok) setDingtalkError(result.message);
    } catch (err) {
      setDingtalkError(
        err instanceof ApiError ? err.message : "测试钉钉凭证失败",
      );
    } finally {
      setDingtalkBusy("");
    }
  };

  const removeDingTalk = async () => {
    setConfirmDingTalk(false);
    setDingtalkBusy("delete");
    setDingtalkError("");
    try {
      await deleteWorkflowAppDingTalk(app.id);
      await loadDingTalk(app.id);
      await loadChannels(app.id);
      toast.success("已解除钉钉接入");
    } catch (err) {
      setDingtalkError(
        err instanceof ApiError ? err.message : "解除钉钉接入失败",
      );
    } finally {
      setDingtalkBusy("");
    }
  };

  const saveFeishu = async () => {
    if (feishuBusy || feishuSaveDisabled) return;
    setFeishuBusy("save");
    setFeishuError("");
    setFeishuTestResult("");
    try {
      const next = await saveWorkflowAppFeishu(app.id, {
        feishu_app_id: feishuAppId.trim(),
        feishu_app_secret: feishuSecret.trim() || undefined,
        input_field: selectedFeishuInput,
        image_field: selectedFeishuImage,
        document_field: selectedFeishuDocument,
        reply_format: feishuReplyFormat,
        is_enabled: feishuEnabled,
      });
      setFeishu(next);
      setFeishuAppId(next.feishu_app_id ?? "");
      setFeishuSecret("");
      setFeishuInputField(next.input_field ?? "");
      setFeishuImageField(next.image_field ?? "");
      setFeishuDocumentField(next.document_field ?? "");
      setFeishuReplyFormat(next.reply_format);
      setFeishuEnabled(next.is_enabled);
      await loadChannels(app.id);
      toast.success("飞书接入已保存");
    } catch (err) {
      setFeishuError(
        err instanceof ApiError ? err.message : "保存飞书接入失败",
      );
    } finally {
      setFeishuBusy("");
    }
  };

  const testFeishu = async () => {
    if (feishuBusy || !feishu?.configured) return;
    setFeishuBusy("test");
    setFeishuError("");
    setFeishuTestResult("");
    try {
      const result = await testWorkflowAppFeishu(app.id);
      setFeishuTestResult(result.message);
      if (!result.ok) setFeishuError(result.message);
    } catch (err) {
      setFeishuError(
        err instanceof ApiError ? err.message : "测试飞书凭证失败",
      );
    } finally {
      setFeishuBusy("");
    }
  };

  const removeFeishu = async () => {
    setConfirmFeishu(false);
    setFeishuBusy("delete");
    setFeishuError("");
    try {
      await deleteWorkflowAppFeishu(app.id);
      await loadFeishu(app.id);
      await loadChannels(app.id);
      toast.success("已解除飞书接入");
    } catch (err) {
      setFeishuError(
        err instanceof ApiError ? err.message : "解除飞书接入失败",
      );
    } finally {
      setFeishuBusy("");
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
        <DialogContent className="max-w-2xl" aria-describedby={undefined}>
          <DialogHeader className="mb-4">
            <DialogTitle>分享与接入 · {app.name}</DialogTitle>
          </DialogHeader>

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          )}

          {channelItems !== null && channelItems.length > 0 && (
            <section className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                  接入渠道
                </h3>
                {channelsLoading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                )}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {channelItems.map((channel) => {
                  const tone =
                    channel.status === "error"
                      ? "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300"
                      : channel.status === "ready" ||
                          channel.status === "connected"
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : channel.status === "not_configured" ||
                            channel.status === "disabled"
                          ? "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300";
                  return (
                    <button
                      key={channel.key}
                      type="button"
                      onClick={() => handleChannelAction(channel)}
                      className="rounded-lg border border-slate-200/80 bg-white p-3 text-left transition hover:border-brand-300 hover:bg-brand-50/40 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-brand-400/40 dark:hover:bg-white/[0.07]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 dark:text-stone-200">
                          {channel.name}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>
                          {channelStatusText(channel)}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                        {channel.detail}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section id="public-access-section" className="rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <Share2 className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                公开访问
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  publicMode
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-stone-400"
                }`}
              >
                {publicMode ? "已开启" : "仅组织内"}
              </span>
              {publicMode && tokenPrefix && (
                <span className="text-xs text-slate-400 dark:text-stone-500">
                  令牌前缀 {tokenPrefix}…
                </span>
              )}
              <SectionToggle
                collapsed={collapsedSections.publicAccess}
                onToggle={() => toggleSection("publicAccess")}
              />
            </div>

            <div className={collapsedSections.publicAccess ? "hidden" : ""}>
            {token ? (
              <div className="mt-4 space-y-4">
                {/* 三份「拿去用」的内容统一成：12→13px 的等宽正文 + 同高的复制按钮。
                    原来每行都是 text-xs 挤在浅底里，长 URL 和令牌几乎没法看清。 */}
                <div>
                  <p className="mb-1.5 text-[13px] font-medium text-slate-600 dark:text-stone-300">
                    访问令牌
                  </p>
                  <div className="flex items-start gap-2">
                    <code className="min-w-0 flex-1 select-all break-all rounded-xl bg-slate-900 px-3.5 py-2.5 font-mono text-[13px] leading-6 text-slate-50 dark:bg-black/40">
                      {token}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-[42px] w-11 shrink-0 px-0"
                      onClick={() => void copy("访问令牌", token)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div>
                  <p className="mb-1.5 text-[13px] font-medium text-slate-600 dark:text-stone-300">
                    分享链接
                  </p>
                  <div className="flex items-start gap-2">
                    <input
                      readOnly
                      value={shareUrl}
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-[13px] leading-6 text-slate-700 outline-none dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-[42px] w-11 shrink-0 px-0"
                      onClick={() => void copy("分享链接", shareUrl)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                    {(
                      [
                        {
                          key: "fullscreen",
                          label: "全屏嵌入",
                          value: embedCode,
                          toast: "嵌入代码",
                          rows: 3,
                          preview: (
                            <span className="flex h-11 w-16 flex-col justify-between rounded-md border border-slate-300 bg-white p-1.5 dark:border-white/20 dark:bg-[#0f1720]">
                              <span className="h-1.5 w-full rounded-sm bg-gradient-to-r from-brand-400 to-brand-600" />
                              <span className="h-1 w-3/4 rounded-sm bg-slate-200 dark:bg-white/20" />
                              <span className="h-1 w-1/2 rounded-sm bg-slate-200 dark:bg-white/20" />
                            </span>
                          ),
                        },
                        {
                          key: "mobile",
                          label: "移动端嵌入",
                          value: mobileEmbedCode,
                          toast: "移动端嵌入代码",
                          rows: 2,
                          preview: (
                            <span className="flex h-16 w-9 flex-col justify-between rounded-lg border border-slate-300 bg-white p-1 dark:border-white/20 dark:bg-[#0f1720]">
                              <span className="h-1 w-full rounded-sm bg-gradient-to-r from-brand-400 to-brand-600" />
                              <span className="h-0.5 w-4/5 rounded-sm bg-slate-200 dark:bg-white/20" />
                              <span className="h-0.5 w-3/5 rounded-sm bg-slate-200 dark:bg-white/20" />
                            </span>
                          ),
                        },
                        {
                          key: "float",
                          label: "浮窗嵌入",
                          value: floatingEmbedCode,
                          toast: "浮窗嵌入代码",
                          rows: 2,
                          preview: (
                            <span className="relative flex h-11 w-16 items-center rounded-md border border-slate-300 bg-white p-1.5 dark:border-white/20 dark:bg-[#0f1720]">
                              <span className="h-1 w-1/2 rounded-sm bg-slate-200 dark:bg-white/20" />
                              <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-gradient-to-br from-brand-400 to-brand-600 ring-1 ring-white dark:ring-[#0f1720]" />
                            </span>
                          ),
                        },
                      ] as const
                    ).map((item) => (
                      <div
                        key={item.key}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-200/70 bg-white p-2.5 dark:border-white/10 dark:bg-white/[0.03]"
                      >
                        <span className="mt-0.5 flex h-20 w-24 shrink-0 items-center justify-center rounded-lg bg-slate-50 dark:bg-white/5">
                          {item.preview}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="mb-1 text-xs font-medium text-slate-600 dark:text-stone-300">
                            {item.label}
                          </p>
                          <div className="flex items-start gap-2">
                            <textarea
                              readOnly
                              rows={item.rows}
                              value={item.value}
                              className="min-w-0 flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-[12px] leading-5 text-slate-700 outline-none dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-[38px] w-11 shrink-0 px-0"
                              onClick={() => void copy(item.toast, item.value)}
                            >
                              <Copy className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                <details className="group rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                  <summary className="flex cursor-pointer select-none items-center gap-2 text-[13px] font-semibold text-slate-700 dark:text-stone-200">
                    调用 API
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180 dark:text-stone-500" />
                  </summary>

                  <div className="mt-3 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-white/10 dark:bg-white/5">
                        <button
                          type="button"
                          onClick={() => setApiMode("native")}
                          className={
                            apiMode === "native"
                              ? "rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white dark:bg-white dark:text-slate-900"
                              : "rounded-md px-2.5 py-1 text-[11px] text-slate-500 transition hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200"
                          }
                        >
                          原生 API
                        </button>
                        <button
                          type="button"
                          onClick={() => setApiMode("maxkb")}
                          className={
                            apiMode === "maxkb"
                              ? "rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white dark:bg-emerald-500 dark:text-emerald-950"
                              : "rounded-md px-2.5 py-1 text-[11px] text-slate-500 transition hover:text-slate-700 dark:text-stone-400 dark:hover:text-stone-200"
                          }
                        >
                          MaxKB 兼容
                        </button>
                      </div>
                      {apiMode === "native" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8"
                          onClick={() => void copy("接口文档", apiDocText)}
                        >
                          <Copy className="mr-1.5 h-3.5 w-3.5" />
                          复制给 AI
                        </Button>
                      )}
                    </div>
                    {apiMode === "native" && (
                      <>
                    <section className="rounded-lg border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-white/[0.04]">
                      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-300">
                        <Terminal className="h-3.5 w-3.5" />
                        接口地址
                      </h4>
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                          POST
                        </span>
                        <code className="min-w-0 flex-1 break-all rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[11px] leading-5 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200">
                          {invokeEndpoint}
                        </code>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 shrink-0 px-2"
                          onClick={() => void copy("接口地址", invokeEndpoint)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <p className="mt-2 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                        访问令牌已包含在 URL 路径中，不需要额外的 Authorization 头。
                      </p>
                    </section>

                    <section>
                      <div className="mb-2">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-stone-400">
                          请求结构
                        </h4>
                      </div>
                      <div className="overflow-hidden rounded-xl border border-slate-200/80 dark:border-white/10">
                        <div className="grid gap-1.5 p-3 sm:grid-cols-[104px_1fr] sm:gap-3">
                          <div>
                            <p className="text-[11px] font-semibold text-slate-600 dark:text-stone-300">Query</p>
                            <p className="mt-0.5 text-[10px] text-slate-400 dark:text-stone-500">URL 参数 · 可选</p>
                          </div>
                          <div className="min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-5 text-slate-600 dark:text-stone-300">
                              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-brand-700 dark:bg-white/10 dark:text-brand-300">
                                mode
                              </code>
                              <span className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[10px] leading-4 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
                                string
                              </span>
                              <span>auto（默认）/ json / stream</span>
                              <TooltipProvider delayDuration={150}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label="mode 说明"
                                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 outline-none transition hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                                    >
                                      <HelpCircle className="h-3.5 w-3.5" />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent
                                    side="top"
                                    align="start"
                                    className="max-w-xs space-y-1 bg-slate-900 text-[11px] leading-5 text-slate-100"
                                  >
                                    <p>auto：有最终结果节点且开启流式时返回 SSE；多个分支自动跟随实际执行的分支。</p>
                                    <p>json：强制最终 JSON。</p>
                                    <p>stream：强制 SSE，没有开启流式输出的最终节点时报 400。</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-5 text-slate-600 dark:text-stone-300">
                              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-brand-700 dark:bg-white/10 dark:text-brand-300">
                                conversation_id
                              </code>
                              <span className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[10px] leading-4 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400">
                                string
                              </span>
                              <TooltipProvider delayDuration={150}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label="conversation_id 说明"
                                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 outline-none transition hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                                    >
                                      <HelpCircle className="h-3.5 w-3.5" />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent
                                    side="top"
                                    align="start"
                                    className="max-w-xs bg-slate-900 text-[11px] leading-5 text-slate-100"
                                  >
                                    <p>
                                      可选。同一会话请复用同一个值，系统据此带上多轮上下文；不传则本次调用无记忆。
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] leading-5">
                              <span className="text-slate-400 dark:text-stone-500">示例</span>
                              <code className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-stone-300">
                                ?mode=json
                              </code>
                              {canStream && (
                                <code className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-stone-300">
                                  ?mode=stream
                                </code>
                              )}
                              <code className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-stone-300">
                                ?conversation_id=my-session-1
                              </code>
                            </div>
                          </div>
                        </div>
                        <div className="h-px bg-slate-200/70 dark:bg-white/10" />
                        <div className="grid gap-1.5 p-3 sm:grid-cols-[104px_1fr] sm:gap-3">
                          <div>
                            <p className="text-[11px] font-semibold text-slate-600 dark:text-stone-300">Header</p>
                            <p className="mt-0.5 text-[10px] text-slate-400 dark:text-stone-500">请求头</p>
                          </div>
                          <div className="min-w-0 space-y-1 text-[11px] leading-5">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-brand-700 dark:bg-white/10 dark:text-brand-300">
                                Content-Type
                              </code>
                              <span className="text-slate-600 dark:text-stone-300">application/json</span>
                            </div>
                            <p className="text-slate-500 dark:text-stone-400">
                              有文件参数时，改为{" "}
                              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600 dark:bg-white/10 dark:text-stone-300">
                                multipart/form-data
                              </code>
                            </p>
                          </div>
                        </div>
                        <div className="h-px bg-slate-200/70 dark:bg-white/10" />
                        <div className="grid gap-1.5 p-3 sm:grid-cols-[104px_1fr] sm:gap-3">
                          <div>
                            <p className="text-[11px] font-semibold text-slate-600 dark:text-stone-300">Body</p>
                            <p className="mt-0.5 text-[10px] text-slate-400 dark:text-stone-500">请求体</p>
                          </div>
                          <div className="min-w-0">
                            <div className="overflow-hidden rounded-lg border border-slate-200/80 dark:border-white/10">
                              {app.inputs.length > 0 ? (
                                <table className="w-full table-fixed text-left text-[11px]">
                                  <thead className="text-slate-500 dark:text-stone-400">
                                    <tr className="bg-slate-50 dark:bg-white/[0.04]">
                                      <th
                                        colSpan={4}
                                        className="border-b border-slate-200/70 px-2.5 py-2 text-left dark:border-white/10"
                                      >
                                        <span className="font-mono text-[11px] font-semibold text-brand-700 dark:text-brand-300">
                                          inputs
                                        </span>
                                        <span className="ml-1.5 text-[10px] font-normal text-slate-400 dark:text-stone-500">
                                          请求体参数
                                        </span>
                                      </th>
                                    </tr>
                                    <tr className="bg-slate-50/70 dark:bg-white/[0.02]">
                                      <th className="w-[24%] px-2.5 py-1.5 font-medium">字段</th>
                                      <th className="w-[22%] px-2.5 py-1.5 font-medium">类型</th>
                                      <th className="w-[12%] px-2.5 py-1.5 font-medium">必填</th>
                                      <th className="px-2.5 py-1.5 font-medium">说明</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 text-slate-600 dark:divide-white/5 dark:text-stone-300">
                                    {app.inputs.map((field) => (
                                      <tr key={field.name}>
                                        <td className="break-all px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">
                                          {field.name}
                                        </td>
                                        <td className="px-2.5 py-2 font-mono">
                                          {INPUT_TYPE_LABEL[field.type] || field.type}
                                        </td>
                                        <td className="px-2.5 py-2">
                                          {field.required ? (
                                            <span className="text-rose-600 dark:text-rose-300">是</span>
                                          ) : (
                                            <span className="text-slate-400 dark:text-stone-500">否</span>
                                          )}
                                        </td>
                                        <td className="px-2.5 py-2 leading-5">
                                          {field.description || "—"}
                                          {field.default !== undefined &&
                                            field.default !== null && (
                                              <span className="ml-1 text-slate-400 dark:text-stone-500">
                                                默认：{JSON.stringify(field.default)}
                                              </span>
                                            )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              ) : (
                                <p className="px-3 py-3 text-[11px] text-slate-500 dark:text-stone-400">
                                  inputs 为空：这个应用没有输入参数，请求体传 {"{}"} 即可。
                                </p>
                              )}
                            </div>
                            {fileFields.length > 0 && (
                              <p className="mt-2 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                                有文件参数时，上传文件的表单字段名与上表字段名保持一致。
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </section>

                    <section>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-stone-400">
                          完整请求示例
                        </h4>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          onClick={() =>
                            void copy("请求示例", requestExampleText)
                          }
                        >
                          <Copy className="mr-1 h-3 w-3" />
                          复制示例
                        </Button>
                      </div>
                      {fileFields.length > 0 ? (
                        <>
                          <p className="mb-2 rounded-md bg-amber-50 px-2.5 py-2 text-[11px] leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                            该应用包含文件参数，必须使用 multipart/form-data；
                            文件字段不能放进 inputs JSON。
                          </p>
                          <p className="mb-2 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                            单文件不超过 20MB，单次请求不超过 22MB；每个文件字段最多 10 个文档或 4 张图片。文档支持 PDF / DOCX / PPTX / XLSX / TXT / MD / CSV / JSON，图片支持 PNG / JPEG / WEBP。multipart 里只放 inputs 和文件字段，多传其它字段会返回 400「未知的表单字段」。
                          </p>
                          <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                            {multipartExample}
                          </pre>
                        </>
                      ) : (
                        <>
                          <p className="mb-1.5 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                            该应用没有文件参数，使用 application/json：
                          </p>
                          <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                            {jsonCurlExample}
                          </pre>
                        </>
                      )}
                    </section>

                    <section>
                      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-stone-400">
                        返回参数
                      </h4>
                      <p className="mb-1.5 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                        HTTP 200 只代表请求已被受理；运行成败以 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-600 dark:bg-white/10 dark:text-stone-300">status</code> 判定。<code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-600 dark:bg-white/10 dark:text-stone-300">status</code> 与 <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-600 dark:bg-white/10 dark:text-stone-300">error_code</code> 在非流式 JSON 与流式终态事件中含义相同。
                      </p>
                      <div className="overflow-hidden rounded-lg border border-slate-200/80 dark:border-white/10">
                        <table className="w-full table-fixed text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500 dark:bg-white/[0.04] dark:text-stone-400">
                            <tr>
                              <th className="w-[24%] px-2.5 py-2 font-medium">status</th>
                              <th className="px-2.5 py-2 font-medium">含义</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-600 dark:divide-white/5 dark:text-stone-300">
                            {[
                              ["succeeded", "运行成功，结果在 outputs"],
                              ["failed", "运行失败，原因见 error_code / error_message / error_node_id"],
                              ["stopped", "运行被停止"],
                            ].map(([name, desc]) => (
                              <tr key={name}>
                                <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">{name}</td>
                                <td className="px-2.5 py-2 leading-5">{desc}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="mt-2 overflow-hidden rounded-lg border border-slate-200/80 dark:border-white/10">
                        <table className="w-full table-fixed text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500 dark:bg-white/[0.04] dark:text-stone-400">
                            <tr>
                              <th className="w-[32%] px-2.5 py-2 font-medium">error_code</th>
                              <th className="px-2.5 py-2 font-medium">含义</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-600 dark:divide-white/5 dark:text-stone-300">
                            {[
                              ["LLM_API_ERROR", "模型接口报错，如余额不足"],
                              ["SANDBOX_UNAVAILABLE", "代码沙箱不可用"],
                              ["HTTP_CONNECTION_ERROR", "节点外部请求失败"],
                              ["VARIABLE_NOT_FOUND", "节点引用的变量不存在"],
                              ["API_STREAM_TIMEOUT", "流式超时"],
                            ].map(([name, desc]) => (
                              <tr key={name}>
                                <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">{name}</td>
                                <td className="px-2.5 py-2 leading-5">{desc}</td>
                              </tr>
                            ))}
                            <tr>
                              <td colSpan={2} className="px-2.5 py-2 leading-5 text-slate-500 dark:text-stone-400">
                                错误码会继续扩展，请按字符串处理。
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <p className="mb-1.5 mt-3 text-[11px] font-medium text-slate-500 dark:text-stone-400">
                        非流式：application/json
                      </p>
                      <div className="overflow-hidden rounded-lg border border-slate-200/80 dark:border-white/10">
                        <table className="w-full table-fixed text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500 dark:bg-white/[0.04] dark:text-stone-400">
                            <tr>
                              <th className="w-[24%] px-2.5 py-2 font-medium">字段</th>
                              <th className="w-[18%] px-2.5 py-2 font-medium">类型</th>
                              <th className="px-2.5 py-2 font-medium">说明</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-600 dark:divide-white/5 dark:text-stone-300">
                            {[
                              ["run_id", "number", "运行记录 ID"],
                              ["status", "string", "succeeded / failed / stopped"],
                              ["outputs", "object", "结束节点聚合的工作流输出；答案在 outputs.answer"],
                              ["elapsed_time", "number", "运行耗时，单位秒"],
                              ["total_tokens", "number", "本次运行消耗的 token 数"],
                              ["error_code", "string | null", "失败时的错误分类"],
                              ["error_message", "string | null", "失败原因"],
                              ["error_node_id", "string | null", "首个失败节点 ID"],
                              ["created_at", "string", "运行创建时间"],
                              ["record_id", "string | null", "会话记录 ID；请求带 conversation_id 时返回"],
                              ["knowledge_sources", "array", "本次命中的知识片段：node_id / title / kb_id / filename / score / content；最多 20 条，每条正文截断 1000 字，未命中时为 []"],
                              ["reasoning_content", "string", "节点的思考过程；没有思考过程时为空串"],
                              ["execution_steps", "array", "执行详情：title / node_type / status / elapsed_ms；最多 50 条，应用开启「展示执行详情」时才有内容"],
                            ].map(([name, type, desc]) => (
                              <tr key={name}>
                                <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">{name}</td>
                                <td className="px-2.5 py-2 font-mono">{type}</td>
                                <td className="px-2.5 py-2 leading-5">{desc}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="mb-1.5 mt-3 text-[11px] font-medium text-slate-500 dark:text-stone-400">
                        返回示例
                      </p>
                      <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                        {responseExampleText}
                      </pre>
                      <p className="mb-1.5 mt-3 text-[11px] font-medium text-slate-500 dark:text-stone-400">
                        失败示例（HTTP 200，status=failed）
                      </p>
                      <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                        {responseFailedExampleText}
                      </pre>
                      <div className="mb-1.5 mt-3 flex items-center gap-1.5">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-stone-400">
                          流式：text/event-stream
                        </p>
                        <TooltipProvider delayDuration={150}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label="流式事件说明"
                                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 outline-none transition hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                              >
                                <HelpCircle className="h-3.5 w-3.5" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent
                              side="top"
                              align="start"
                              className="max-w-xs bg-slate-900 text-[11px] leading-5 text-slate-100"
                            >
                              约 15 秒没有事件时会推一行 : ping 注释保活；未在本表列出的事件与注释行请忽略，不要当作错误。
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                      <div className="overflow-hidden rounded-lg border border-slate-200/80 dark:border-white/10">
                        <table className="w-full table-fixed text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500 dark:bg-white/[0.04] dark:text-stone-400">
                            <tr>
                              <th className="w-[24%] px-2.5 py-2 font-medium">event</th>
                              <th className="px-2.5 py-2 font-medium">data</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-600 dark:divide-white/5 dark:text-stone-300">
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">run.started</td>
                              <td className="px-2.5 py-2 leading-5"><code>{'{"run_id": 123, "mode": "stream"}'}</code></td>
                            </tr>
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">answer.started</td>
                              <td className="px-2.5 py-2 leading-5"><code>{'{"node_id": "llm_1", "node_title": "深度思考"}'}</code></td>
                            </tr>
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">answer.delta</td>
                              <td className="px-2.5 py-2 leading-5"><code>{'{"node_id": "llm_1", "chunk": "..."}'}</code></td>
                            </tr>
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">reasoning.delta</td>
                              <td className="px-2.5 py-2 leading-5">
                                <code>{'{"node_id": "llm_1", "chunk": "..."}'}</code>
                                <span className="block">节点的思考过程，与答案分流，条数可能很多</span>
                              </td>
                            </tr>
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">run.completed</td>
                              <td className="px-2.5 py-2 leading-5">
                                <code>{'{"run_id": 123, "status": "succeeded", "outputs": {"answer": "..."}}'}</code>
                                <span className="block">最终结果，字段同非流式 JSON，并带 answer_node_id / answer_node_title / mode / stream_target</span>
                              </td>
                            </tr>
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">run.failed</td>
                              <td className="px-2.5 py-2 leading-5">
                                <code>{'{"run_id": 123, "status": "failed", "error_code": "..."}'}</code>
                                <span className="block">运行失败或流式超时，带 error_code / error_message</span>
                              </td>
                            </tr>
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-brand-700 dark:text-brand-300">run.stopped</td>
                              <td className="px-2.5 py-2 leading-5">
                                <code>{'{"run_id": 123, "status": "stopped"}'}</code>
                                <span className="block">运行被停止</span>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <p className="mb-1.5 mt-3 text-[11px] font-medium text-slate-500 dark:text-stone-400">
                        流式示例
                      </p>
                      <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                        {streamExampleText}
                      </pre>
                    </section>

                    <section>
                      <div className="mb-2 flex items-center gap-1.5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-stone-400">
                          错误码
                        </h4>
                        <TooltipProvider delayDuration={150}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label="错误码说明"
                                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 outline-none transition hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-300/60 dark:text-stone-500 dark:hover:bg-white/10 dark:hover:text-stone-300"
                              >
                                <HelpCircle className="h-3.5 w-3.5" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent
                              side="top"
                              align="start"
                              className="max-w-xs bg-slate-900 text-[11px] leading-5 text-slate-100"
                            >
                              业务失败不体现在 HTTP 状态码：HTTP 200 + status=failed 表示请求已受理但运行失败，原因见 error_code / error_message。
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                      <div className="overflow-hidden rounded-lg border border-slate-200/80 dark:border-white/10">
                        <table className="w-full table-fixed text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500 dark:bg-white/[0.04] dark:text-stone-400">
                            <tr>
                              <th className="w-[14%] px-2.5 py-2 font-medium">HTTP</th>
                              <th className="px-2.5 py-2 font-medium">含义</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-600 dark:divide-white/5 dark:text-stone-300">
                            {[
                              ["400", "输入参数、文件字段或 mode 不正确"],
                              ["401", "需要访问口令（应用开启口令时）"],
                              ["403", "当前 IP 不在应用的访问白名单内"],
                              ["404", "应用不存在或令牌已失效"],
                              ["409", "应用当前不可运行：已停用 / 执行身份不可用 / 固定发布版本失效"],
                              ["413", "文件或请求体超过大小限制"],
                              ["415", "Content-Type 不是 JSON 或 multipart"],
                              ["429", "触发频率限制或每日运行上限"],
                              ["500", "服务内部错误，可重试；持续出现请联系管理员"],
                              ["503", "文件存储暂不可用"],
                            ].map(([code, desc]) => (
                              <tr key={code}>
                                <td className="px-2.5 py-2 font-mono text-rose-600 dark:text-rose-300">{code}</td>
                                <td className="px-2.5 py-2 leading-5">{desc}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>

                    </>
                    )}
                    {apiMode === "maxkb" && (
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="flex items-center gap-1.5 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                            <Terminal className="h-4 w-4" />
                            MaxKB 兼容
                          </h4>
                          <span className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                            原有 MaxKB 接入：只换 Base URL 和 API Key
                          </span>
                        </div>
                        <div className="mt-3 space-y-2">
                          <div className="flex items-center gap-2 rounded-lg bg-white/80 px-2.5 py-2 dark:bg-white/5">
                            <span className="w-16 shrink-0 text-[11px] font-medium text-slate-500 dark:text-stone-400">
                              Base URL
                            </span>
                            <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-slate-700 dark:text-stone-200">
                              {maxkbBaseUrl}
                            </code>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 shrink-0 px-2"
                              onClick={() => void copy("Base URL", maxkbBaseUrl)}
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                          </div>
                          <div className="flex items-center gap-2 rounded-lg bg-white/80 px-2.5 py-2 dark:bg-white/5">
                            <span className="w-16 shrink-0 text-[11px] font-medium text-slate-500 dark:text-stone-400">
                              API Key
                            </span>
                            <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-slate-700 dark:text-stone-200">
                              {token}
                            </code>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 shrink-0 px-2"
                              onClick={() => void copy("API Key", token)}
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          <div className="rounded-lg bg-white/80 p-2.5 dark:bg-white/5">
                            <p className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              1 · GET /chat/api/open
                            </p>
                            <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                              返回的 data 就是 chat_id
                            </p>
                          </div>
                          <div className="rounded-lg bg-white/80 p-2.5 dark:bg-white/5">
                            <p className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              2 · POST /chat/api/chat_message/&#123;chat_id&#125;
                            </p>
                            <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                              body 传 message、stream；stream=true 返回 SSE
                            </p>
                          </div>
                        </div>
                        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                          {maxkbCurlExample}
                        </pre>
                        <details className="mt-3 rounded-lg border border-emerald-200/70 bg-white/70 dark:border-emerald-500/20 dark:bg-white/5">
                          <summary className="cursor-pointer select-none px-2.5 py-2 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                            更多接口（可选）
                          </summary>
                          <div className="space-y-1.5 border-t border-emerald-200/50 px-2.5 py-2 dark:border-emerald-500/20">
                            {[
                              ["GET", "/chat/api/application/profile", "应用信息与输入字段"],
                              ["POST", "/chat/api/chat/completions", "OpenAI 兼容，支持流式"],
                              ["GET", "/chat/api/historical_conversation/{chat_id}/record/{record_id}", "单条记录、知识来源、思考过程"],
                              ["GET", "/chat/api/historical_conversation_record/{chat_id}", "记录列表（分页）"],
                              ["POST", "/chat/api/chat_message/{chat_id}", "带 re_chat=true + chat_record_id 重新生成"],
                            ].map(([method, path, desc]) => (
                              <div
                                key={path + method}
                                className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] leading-5"
                              >
                                <span className="w-9 shrink-0 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  {method}
                                </span>
                                <code className="break-all font-mono text-slate-600 dark:text-stone-300">
                                  {path}
                                </code>
                                <span className="text-slate-400 dark:text-stone-500">{desc}</span>
                              </div>
                            ))}
                            <p className="pt-1 text-[10px] leading-4 text-slate-400 dark:text-stone-500">
                              兼容 MaxKB 的 Base URL 写法：把 Base URL 设为
                              <code className="mx-1 font-mono">/chat/api/{"{app_id}"}</code>
                              也能用（例如 /chat/api/{app.slug}），接口路径不变，鉴权仍按 API Key。
                            </p>
                          </div>
                        </details>
                      </div>
                    )}
                  </div>
                </details>
              </div>
            ) : publicMode ? (
              <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-stone-400">
                这条令牌是旧版本生成的，明文没有留存；点下方「重新生成令牌」
                即可再次查看分享链接与嵌入代码（旧链接会立即失效）。
              </p>
            ) : (
              <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-stone-400">
                开启后会生成一个访问令牌；持有令牌的人无需登录即可使用分享页、
                嵌入页和 API。撤销后立即失效。
              </p>
            )}

            {!app.is_enabled && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                应用已停用。停用期间已知的分享链接、嵌入页和 API 都不能运行；
                先在应用列表启用，再生成或重新生成令牌。
              </p>
            )}

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {publicMode && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={Boolean(busy)}
                  onClick={() => setConfirm("revoke")}
                >
                  撤销公开访问
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={Boolean(busy) || !app.is_enabled}
                onClick={() =>
                  publicMode ? setConfirm("issue") : void issueToken()
                }
              >
                {busy === "issue" && (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                )}
                <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                {publicMode ? "重新生成令牌" : "生成访问令牌"}
              </Button>
            </div>
            </div>
          </section>

          <section className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                执行身份与运行配额
              </h3>
              <SectionToggle
                collapsed={collapsedSections.runSettings}
                onToggle={() => toggleSection("runSettings")}
              />
            </div>
            <div className={collapsedSections.runSettings ? "hidden" : ""}>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
              公开运行读取知识库、文件和模型时，按这个用户的权限判断，而不是匿名权限。
            </p>
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={runAs}
                  onChange={(e) => setRunAs(e.target.value)}
                  disabled={members === null || Boolean(busy)}
                  className="min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                >
                  {(members ?? []).map((member) => (
                    <option key={member.user_id} value={String(member.user_id)}>
                      {member.username}（{member.role}）
                    </option>
                  ))}
                  {members !== null && members.length === 0 && (
                    <option value="">暂无可选成员</option>
                  )}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-w-[220px] flex-1 items-center gap-2 text-sm text-slate-600 dark:text-stone-300">
                  <span className="shrink-0">每日运行上限</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(e.target.value)}
                    disabled={Boolean(busy)}
                    className="w-28 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!settingsChanged || Boolean(busy)}
                  onClick={() => void saveSettings()}
                >
                  {busy === "runAs" && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  保存
                </Button>
              </div>
              <p className="text-xs leading-5 text-slate-400 dark:text-stone-500">
                0 表示不限制。应用内运行、分享页、嵌入页和 API 都计入当天次数。
              </p>
            </div>
            </div>
          </section>

          <section className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex items-center gap-2">
              <Share2 className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                分享页外观与访问控制
              </h3>
              <SectionToggle
                collapsed={collapsedSections.pageSettings}
                onToggle={() => toggleSection("pageSettings")}
              />
            </div>
            <div className={collapsedSections.pageSettings ? "hidden" : ""}>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-stone-400">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 dark:bg-white/5">
                  <span
                    className="h-3 w-3 rounded-full border border-black/10"
                    style={{
                      backgroundColor: expandHexColor(app.theme_color) || "#2853a2",
                    }}
                  />
                  主题色
                </span>
                {(
                  [
                    ["LOGO", Boolean(app.logo_url)],
                    ["知识来源", app.show_source !== false],
                    ["执行详情", app.show_execution_detail === true],
                    ["历史对话", app.show_history !== false],
                    ["分享对话", app.allow_share_conversation === true],
                    ["访问口令", Boolean(app.access_code)],
                    ["IP 白名单", app.whitelist_enabled === true],
                  ] as const
                ).map(([label, on]) => (
                  <span
                    key={label}
                    className="rounded-full bg-slate-100 px-2 py-0.5 dark:bg-white/5"
                  >
                    {label} {on ? "开" : "关"}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setDisplayOpen(true)}
                >
                  显示设置
                </Button>
              </div>
            </div>
          </section>

          <section className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                回答反馈
              </h3>
              <SectionToggle
                collapsed={collapsedSections.feedback}
                onToggle={() => toggleSection("feedback")}
              />
            </div>
            <div className={collapsedSections.feedback ? "hidden" : ""}>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
                点赞 {votes?.counts.like ?? 0} · 点踩 {votes?.counts.dislike ?? 0}
              </p>
              <div className="mt-2 space-y-1.5">
                {(votes?.items ?? []).slice(0, 5).map((item, index) => (
                  <div
                    key={`${item.record_id}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 dark:bg-white/5 dark:text-stone-300"
                  >
                    <span>{item.vote === "like" ? "点赞" : "点踩"}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-400 dark:text-stone-500">
                      {item.reason || "—"}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-400 dark:text-stone-500">
                      {item.created_at.replace("T", " ").slice(0, 16)}
                    </span>
                  </div>
                ))}
                {(votes?.items ?? []).length === 0 && (
                  <p className="text-xs text-slate-400 dark:text-stone-500">
                    还没有反馈。
                  </p>
                )}
              </div>
            </div>
          </section>

          <section id="dingtalk-section" className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <span
                aria-hidden="true"
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-brand-600 text-[11px] font-semibold leading-none text-white dark:bg-brand-500"
              >
                钉
              </span>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                钉钉
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${dingtalkStatusMeta.tone}`}
              >
                {dingtalkStatusMeta.label}
              </span>
              {dingtalk?.configured && (
                <button
                  type="button"
                  disabled={dingtalkLoading || Boolean(dingtalkBusy)}
                  onClick={() => void loadDingTalk(app.id)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-white/10"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${dingtalkLoading ? "animate-spin" : ""}`}
                  />
                  刷新状态
                </button>
              )}
              <SectionToggle
                collapsed={collapsedSections.dingtalk}
                onToggle={() => toggleSection("dingtalk")}
              />
            </div>
            <div className={collapsedSections.dingtalk ? "hidden" : ""}>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
              员工在钉钉发送文字、图片或文件，工作流运行后回复原会话。支持纯文本、Markdown、
              互动卡片；使用自建应用 Stream 模式，无需公网回调。
            </p>
            <a
              href="https://open-dingtalk.github.io/developerpedia/docs/explore/tutorials/stream/bot/python/create-bot"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
            >
              还没有钉钉应用？查看创建步骤
              <ExternalLink className="h-3 w-3" />
            </a>

            <button
              type="button"
              onClick={() => {
                setQrPlatform("dingtalk");
                setQrDialogOpen(true);
              }}
              className="mt-3 flex w-full items-center gap-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-3 text-left transition hover:border-brand-400 hover:bg-brand-50 dark:border-brand-400/30 dark:bg-brand-500/5 dark:hover:bg-brand-500/10"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white dark:bg-brand-500">
                <QrCode className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 dark:text-stone-200">
                  扫码创建钉钉应用
                  <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-medium text-white dark:bg-brand-500">
                    推荐
                  </span>
                </span>
                <span className="mt-0.5 block text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                  用钉钉扫码授权，自动创建应用并回填 Client ID / Secret；也可以继续手动填写。
                </span>
              </span>
            </button>
            <p className="mt-1.5 text-[11px] leading-5 text-slate-400 dark:text-stone-500">
              扫码只负责创建应用和凭据；事件订阅、权限仍需在钉钉开放平台开启。
            </p>

            <div className="mt-3 space-y-3">
              {dingtalkError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-600 dark:bg-red-500/10 dark:text-red-300">
                  {dingtalkError}
                </p>
              )}
              {dingtalkLoading && !dingtalk ? (
                <p className="text-xs text-slate-400 dark:text-stone-500">
                  加载钉钉配置…
                </p>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="dingtalk-client-id"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        Client ID <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="dingtalk-client-id"
                        value={dingtalkClientId}
                        onChange={(e) => setDingtalkClientId(e.target.value)}
                        placeholder="钉钉应用的 Client ID / AppKey"
                        autoComplete="off"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="dingtalk-client-secret"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        Client Secret{" "}
                        {!dingtalk?.configured && (
                          <span className="text-rose-500">*</span>
                        )}
                      </label>
                      <SecretInput
                        id="dingtalk-client-secret"
                        value={dingtalkSecret}
                        onChange={(e) => setDingtalkSecret(e.target.value)}
                        placeholder={
                          dingtalk?.configured
                            ? `已保存 ${dingtalk.client_secret_masked ?? "****"}，留空表示不修改`
                            : "钉钉应用的 Client Secret"
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="dingtalk-input-field"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        接收消息的输入参数
                      </label>
                      <select
                        id="dingtalk-input-field"
                        value={selectedDingTalkInput}
                        onChange={(e) => setDingtalkInputField(e.target.value)}
                        disabled={stringInputs.length === 0}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 disabled:opacity-50 dark:border-white/10 dark:bg-white/5"
                      >
                        {stringInputs.length === 0 ? (
                          <option value="">工作流没有文本输入参数</option>
                        ) : (
                          <>
                            <option value="">不使用文本输入</option>
                            {stringInputs.map((field) => (
                              <option key={field.name} value={field.name}>
                                {field.name}
                                {field.required ? "（必填）" : ""}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="dingtalk-image-field"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        图片输入参数 <span className="text-slate-400">（可选）</span>
                      </label>
                      <select
                        id="dingtalk-image-field"
                        value={selectedDingTalkImage}
                        onChange={(e) => setDingtalkImageField(e.target.value)}
                        disabled={imageInputs.length === 0}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 disabled:opacity-50 dark:border-white/10 dark:bg-white/5"
                      >
                        <option value="">不使用图片输入</option>
                        {imageInputs.map((field) => (
                          <option key={field.name} value={field.name}>
                            {field.name}
                            {field.required ? "（必填）" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="dingtalk-document-field"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        文件输入参数 <span className="text-slate-400">（可选）</span>
                      </label>
                      <select
                        id="dingtalk-document-field"
                        value={selectedDingTalkDocument}
                        onChange={(e) => setDingtalkDocumentField(e.target.value)}
                        disabled={documentInputs.length === 0}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 disabled:opacity-50 dark:border-white/10 dark:bg-white/5"
                      >
                        <option value="">不使用文件输入</option>
                        {documentInputs.map((field) => (
                          <option key={field.name} value={field.name}>
                            {field.name}
                            {field.required ? "（必填）" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="dingtalk-reply-format"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        回复格式
                      </label>
                      <select
                        id="dingtalk-reply-format"
                        value={dingtalkReplyFormat}
                        onChange={(e) =>
                          setDingtalkReplyFormat(
                            e.target.value === "markdown"
                              ? "markdown"
                              : e.target.value === "card"
                                ? "card"
                                : "text",
                          )
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                      >
                        <option value="text">纯文本</option>
                        <option value="markdown">Markdown</option>
                        <option value="card">互动卡片（AI 流式）</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-[11px] leading-5 text-slate-400 dark:text-stone-500">
                    只有一个同类参数时会自动匹配；有多个同类参数时请确认下面的选择。
                  </p>
                  {dingtalkMappedFields.length === 0 && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      这个工作流没有文本、图片或文件输入，钉钉消息无法映射。请先在开始节点添加输入参数。
                    </p>
                  )}
                  {stringInputs.length === 0 && dingtalkMappedFields.length > 0 && (
                    <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500 dark:bg-white/5 dark:text-stone-400">
                      该工作流只接收图片/文件消息。
                    </p>
                  )}
                  {blockedDingTalkFields.length > 0 && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      这些必填参数还没有对应的钉钉输入：
                      {blockedDingTalkFields.map((field) => field.name).join("、")}
                      。请在上方选择映射，或给参数设置默认值。
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <Switch
                      id="dingtalk-enabled"
                      checked={dingtalkEnabled}
                      onCheckedChange={setDingtalkEnabled}
                      disabled={Boolean(dingtalkBusy)}
                    />
                    <label
                      htmlFor="dingtalk-enabled"
                      className="text-xs text-slate-600 dark:text-stone-300"
                    >
                      启用钉钉
                    </label>
                    {dingtalk?.configured && dingtalk.last_message_at && (
                      <span className="ml-auto text-[11px] text-slate-400 dark:text-stone-500">
                        最近消息：{new Date(dingtalk.last_message_at).toLocaleString("zh-CN")}
                      </span>
                    )}
                  </div>

                  {dingtalk?.last_error && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      通道状态：{dingtalk.last_error}
                    </p>
                  )}
                  {dingtalkTestResult && !dingtalkError && (
                    <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                      {dingtalkTestResult}
                    </p>
                  )}

                  <div className="flex flex-wrap justify-end gap-2">
                    {dingtalk?.configured && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={Boolean(dingtalkBusy)}
                        onClick={() => setConfirmDingTalk(true)}
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        解除接入
                      </Button>
                    )}
                    {dingtalk?.configured && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(dingtalkBusy)}
                        onClick={() => void testDingTalk()}
                      >
                        {dingtalkBusy === "test" && (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        )}
                        测试已保存凭据
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        Boolean(dingtalkBusy) || dingtalkSaveDisabled
                      }
                      onClick={() => void saveDingTalk()}
                    >
                      {dingtalkBusy === "save" && (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      )}
                      保存配置
                    </Button>
                  </div>

                  <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-[11px] leading-5 text-slate-500 dark:bg-white/5 dark:text-stone-400">
                    <p className="font-semibold text-slate-600 dark:text-stone-300">
                      运行说明
                    </p>
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      <li>
                        启动：
                        <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-black/20 dark:text-stone-300">
                          python -m app.channels.dingtalk_worker
                        </code>
                      </li>
                      <li>只运行一个实例；修改 Client ID / Secret 后需重启。</li>
                      <li>群聊回复对所有群成员可见，请只加入允许的会话。</li>
                    </ul>
                  </div>
                </>
              )}
            </div>
            </div>
          </section>

          <section id="feishu-section" className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <span
                aria-hidden="true"
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-brand-600 text-[11px] font-semibold leading-none text-white dark:bg-brand-500"
              >
                飞
              </span>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                飞书
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${feishuStatusMeta.tone}`}
              >
                {feishuStatusMeta.label}
              </span>
              {feishu?.configured && (
                <button
                  type="button"
                  disabled={feishuLoading || Boolean(feishuBusy)}
                  onClick={() => void loadFeishu(app.id)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-white/10"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${feishuLoading ? "animate-spin" : ""}`}
                  />
                  刷新状态
                </button>
              )}
              <SectionToggle
                collapsed={collapsedSections.feishu}
                onToggle={() => toggleSection("feishu")}
              />
            </div>
            <div className={collapsedSections.feishu ? "hidden" : ""}>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
              员工在飞书发送文字、图片或文件，工作流运行后回复原会话。支持纯文本、Markdown、
              CardKit 流式卡片；使用自建应用长连接（WebSocket），无需公网回调。
            </p>
            <a
              href="https://open.feishu.cn/document/develop-process/self-built-application-development-process"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
            >
              还没有飞书应用？查看接入步骤
              <ExternalLink className="h-3 w-3" />
            </a>

            <button
              type="button"
              onClick={() => {
                setQrPlatform("feishu");
                setQrDialogOpen(true);
              }}
              className="mt-3 flex w-full items-center gap-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-3 text-left transition hover:border-brand-400 hover:bg-brand-50 dark:border-brand-400/30 dark:bg-brand-500/5 dark:hover:bg-brand-500/10"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white dark:bg-brand-500">
                <QrCode className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 dark:text-stone-200">
                  扫码创建飞书应用
                  <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-medium text-white dark:bg-brand-500">
                    推荐
                  </span>
                </span>
                <span className="mt-0.5 block text-[11px] leading-5 text-slate-500 dark:text-stone-400">
                  用飞书扫码授权，自动创建应用并回填 App ID / Secret；也可以继续手动填写。
                </span>
              </span>
            </button>
            <p className="mt-1.5 text-[11px] leading-5 text-slate-400 dark:text-stone-500">
              扫码只负责创建应用和凭据；事件订阅、权限仍需在飞书开放平台开启。
            </p>

            <div className="mt-3 space-y-3">
              {feishuError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-600 dark:bg-red-500/10 dark:text-red-300">
                  {feishuError}
                </p>
              )}
              {feishuLoading && !feishu ? (
                <p className="text-xs text-slate-400 dark:text-stone-500">
                  加载飞书配置…
                </p>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="feishu-app-id"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        App ID <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="feishu-app-id"
                        value={feishuAppId}
                        onChange={(e) => setFeishuAppId(e.target.value)}
                        placeholder="飞书应用的 App ID（cli_ 开头）"
                        autoComplete="off"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="feishu-app-secret"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        App Secret{" "}
                        {!feishu?.configured && (
                          <span className="text-rose-500">*</span>
                        )}
                      </label>
                      <SecretInput
                        id="feishu-app-secret"
                        value={feishuSecret}
                        onChange={(e) => setFeishuSecret(e.target.value)}
                        placeholder={
                          feishu?.configured
                            ? `已保存 ${feishu.feishu_app_secret_masked ?? "****"}，留空表示不修改`
                            : "飞书应用的 App Secret"
                        }
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="feishu-input-field"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        接收消息的输入参数
                      </label>
                      <select
                        id="feishu-input-field"
                        value={selectedFeishuInput}
                        onChange={(e) => setFeishuInputField(e.target.value)}
                        disabled={stringInputs.length === 0}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 disabled:opacity-50 dark:border-white/10 dark:bg-white/5"
                      >
                        {stringInputs.length === 0 ? (
                          <option value="">工作流没有文本输入参数</option>
                        ) : (
                          <>
                            <option value="">不使用文本输入</option>
                            {stringInputs.map((field) => (
                              <option key={field.name} value={field.name}>
                                {field.name}
                                {field.required ? "（必填）" : ""}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="feishu-image-field"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        图片输入参数 <span className="text-slate-400">（可选）</span>
                      </label>
                      <select
                        id="feishu-image-field"
                        value={selectedFeishuImage}
                        onChange={(e) => setFeishuImageField(e.target.value)}
                        disabled={imageInputs.length === 0}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 disabled:opacity-50 dark:border-white/10 dark:bg-white/5"
                      >
                        <option value="">不使用图片输入</option>
                        {imageInputs.map((field) => (
                          <option key={field.name} value={field.name}>
                            {field.name}
                            {field.required ? "（必填）" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="feishu-document-field"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        文件输入参数 <span className="text-slate-400">（可选）</span>
                      </label>
                      <select
                        id="feishu-document-field"
                        value={selectedFeishuDocument}
                        onChange={(e) => setFeishuDocumentField(e.target.value)}
                        disabled={documentInputs.length === 0}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 disabled:opacity-50 dark:border-white/10 dark:bg-white/5"
                      >
                        <option value="">不使用文件输入</option>
                        {documentInputs.map((field) => (
                          <option key={field.name} value={field.name}>
                            {field.name}
                            {field.required ? "（必填）" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="feishu-reply-format"
                        className="mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300"
                      >
                        回复格式
                      </label>
                      <select
                        id="feishu-reply-format"
                        value={feishuReplyFormat}
                        onChange={(e) =>
                          setFeishuReplyFormat(
                            e.target.value === "markdown"
                              ? "markdown"
                              : e.target.value === "card"
                                ? "card"
                                : "text",
                          )
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
                      >
                        <option value="text">纯文本</option>
                        <option value="markdown">Markdown</option>
                        <option value="card">互动卡片（CardKit 流式）</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-[11px] leading-5 text-slate-400 dark:text-stone-500">
                    只有一个同类参数时会自动匹配；有多个同类参数时请确认下面的选择。
                  </p>
                  {feishuMappedFields.length === 0 && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      这个工作流没有文本、图片或文件输入，飞书消息无法映射。请先在开始节点添加输入参数。
                    </p>
                  )}
                  {stringInputs.length === 0 && feishuMappedFields.length > 0 && (
                    <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500 dark:bg-white/5 dark:text-stone-400">
                      该工作流只接收图片/文件消息。
                    </p>
                  )}
                  {blockedFeishuFields.length > 0 && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      这些必填参数还没有对应的飞书输入：
                      {blockedFeishuFields.map((field) => field.name).join("、")}
                      。请在上方选择映射，或给参数设置默认值。
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <Switch
                      id="feishu-enabled"
                      checked={feishuEnabled}
                      onCheckedChange={setFeishuEnabled}
                      disabled={Boolean(feishuBusy)}
                    />
                    <label
                      htmlFor="feishu-enabled"
                      className="text-xs text-slate-600 dark:text-stone-300"
                    >
                      启用飞书
                    </label>
                    {feishu?.configured && feishu.last_message_at && (
                      <span className="ml-auto text-[11px] text-slate-400 dark:text-stone-500">
                        最近消息：{new Date(feishu.last_message_at).toLocaleString("zh-CN")}
                      </span>
                    )}
                  </div>

                  {feishu?.last_error && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      通道状态：{feishu.last_error}
                    </p>
                  )}
                  {feishuTestResult && !feishuError && (
                    <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                      {feishuTestResult}
                    </p>
                  )}

                  <div className="flex flex-wrap justify-end gap-2">
                    {feishu?.configured && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={Boolean(feishuBusy)}
                        onClick={() => setConfirmFeishu(true)}
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        解除接入
                      </Button>
                    )}
                    {feishu?.configured && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(feishuBusy)}
                        onClick={() => void testFeishu()}
                      >
                        {feishuBusy === "test" && (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        )}
                        测试已保存凭据
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(feishuBusy) || feishuSaveDisabled}
                      onClick={() => void saveFeishu()}
                    >
                      {feishuBusy === "save" && (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      )}
                      保存配置
                    </Button>
                  </div>

                  <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-[11px] leading-5 text-slate-500 dark:bg-white/5 dark:text-stone-400">
                    <p className="font-semibold text-slate-600 dark:text-stone-300">
                      运行说明
                    </p>
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      <li>
                        启动：
                        <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-black/20 dark:text-stone-300">
                          python -m app.channels.feishu_worker
                        </code>
                      </li>
                      <li>只运行一个实例；修改 App ID / Secret 后需重启。</li>
                      <li>群聊默认只有 @ 机器人 才会响应；单聊直接响应。</li>
                      <li>需在飞书开放平台开通长连接事件订阅，并授予消息收发与卡片权限。</li>
                    </ul>
                  </div>
                </>
              )}
            </div>
            </div>
          </section>

          <GenericChannelSection
            appId={app.id}
            onChanged={() => void loadChannels(app.id)}
            collapsed={collapsedSections.generic}
            onCollapsedChange={(collapsed) =>
              setCollapsedSections((prev) => ({ ...prev, generic: collapsed }))
            }
          />

          <section className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
                运行记录
              </h3>
              <button
                type="button"
                disabled={runsLoading}
                onClick={() => void loadRuns(app.id)}
                className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-white/10"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${runsLoading ? "animate-spin" : ""}`}
                />
                刷新
              </button>
              <SectionToggle
                collapsed={collapsedSections.runRecords}
                onToggle={() => toggleSection("runRecords")}
              />
            </div>
            <div className={collapsedSections.runRecords ? "hidden" : ""}>
            {runs === null ? (
              <p className="mt-3 text-xs text-slate-400 dark:text-stone-500">
                {runsLoading ? "加载中…" : "暂无记录"}
              </p>
            ) : runs.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400 dark:text-stone-500">
                还没有公开运行记录。
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {runs.map((run) => (
                  <li
                    key={run.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-white/5"
                  >
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${statusTone(run.status)}`}
                    >
                      {run.status === "succeeded" ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : run.status === "running" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <XCircle className="h-3 w-3" />
                      )}
                      {run.status}
                    </span>
                    <span className="text-slate-500 dark:text-stone-400">
                      {TRIGGER_LABEL[run.trigger] || run.trigger}
                    </span>
                    <span className="text-slate-400 dark:text-stone-500">
                      #{run.id} · {new Date(run.created_at).toLocaleString("zh-CN")}
                    </span>
                    <span className="text-slate-400 dark:text-stone-500">
                      {(run.elapsed_time * 1000).toFixed(0)}ms · {run.total_tokens} tokens
                    </span>
                    {run.error_code && (
                      <span className="w-full truncate text-red-500 dark:text-red-300">
                        {run.error_code}
                        {run.error_message ? `：${run.error_message}` : ""}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            </div>
          </section>
        </DialogContent>
      </Dialog>

      <AppDisplaySettingsDialog
        app={app}
        open={displayOpen}
        onOpenChange={setDisplayOpen}
        onSaved={onChanged}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(next) => !next && setConfirm("")}
        title={confirm === "revoke" ? "撤销公开访问？" : "重新生成访问令牌？"}
        description={
          confirm === "revoke"
            ? "撤销后，已经分享出去的链接、嵌入页和 API 都会立即失效。"
            : "重新生成后，旧的分享链接、嵌入页和 API 都会立即失效，需要把新链接发给使用者。"
        }
        confirmText={confirm === "revoke" ? "撤销" : "重新生成"}
        destructive={confirm === "revoke"}
        busy={Boolean(busy)}
        onConfirm={() =>
          confirm === "revoke" ? void revokeToken() : void issueToken()
        }
      />

      <ConfirmDialog
        open={confirmDingTalk}
        onOpenChange={(next) => !next && setConfirmDingTalk(false)}
        title="解除钉钉接入？"
        description="解除后，通道进程收到这个机器人的消息会直接忽略；建议同时停用钉钉后台的机器人并重启通道进程。"
        confirmText="解除"
        destructive
        busy={dingtalkBusy === "delete"}
        onConfirm={() => void removeDingTalk()}
      />

      <ConfirmDialog
        open={confirmFeishu}
        onOpenChange={(next) => !next && setConfirmFeishu(false)}
        title="解除飞书接入？"
        description="解除后，通道进程收到这个机器人的消息会直接忽略；建议同时在飞书开放平台停用机器人并重启通道进程。"
        confirmText="解除"
        destructive
        busy={feishuBusy === "delete"}
        onConfirm={() => void removeFeishu()}
      />

      <CredentialQrDialog
        open={qrDialogOpen}
        onOpenChange={setQrDialogOpen}
        appId={app.id}
        platform={qrPlatform}
        onSuccess={(credentials) => {
          if (qrPlatform === "feishu") {
            setFeishuAppId(credentials.client_id);
            setFeishuSecret(credentials.client_secret);
            setFeishuError("");
            setFeishuTestResult("");
            toast.success("飞书应用已创建，凭据已填入，请确认参数映射后保存配置");
          } else {
            setDingtalkClientId(credentials.client_id);
            setDingtalkSecret(credentials.client_secret);
            setDingtalkError("");
            setDingtalkTestResult("");
            toast.success("钉钉应用已创建，凭据已填入，请确认参数映射后保存配置");
          }
        }}
      />
    </>
  );
}
