"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { CheckCircle2, Loader2, RefreshCw, XCircle } from "lucide-react";

import {
  ApiError,
  cancelWorkflowAppCredentialSession,
  getWorkflowAppCredentialStatus,
  startWorkflowAppCredentialSession,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { WorkflowAppCredentialPlatform } from "@/types/workflow-app";

export interface CreatedAppCredentials {
  client_id: string;
  client_secret: string;
}

/** 轮询节奏：优先用服务端透传的平台建议间隔，缺省 2.5 秒。 */
const DEFAULT_POLL_MS = 2500;
const MIN_POLL_MS = 2000;
const MAX_POLL_MS = 30000;

const PLATFORM_META: Record<
  WorkflowAppCredentialPlatform,
  { name: string; hint: string }
> = {
  dingtalk: {
    name: "钉钉",
    hint: "使用钉钉扫码并确认授权，会自动创建应用并回填 Client ID / Secret；也可以关闭后手动填写。",
  },
  feishu: {
    name: "飞书",
    hint: "使用飞书扫码并确认授权，会自动创建应用并回填 App ID / Secret；也可以关闭后手动填写。",
  },
  wecom_bot: {
    name: "企业微信",
    hint: "使用企业微信扫码并确认授权，会自动创建机器人并回填 Bot ID / Secret；也可以关闭后手动填写。",
  },
};

export function CredentialQrDialog({
  open,
  onOpenChange,
  appId,
  platform,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: number;
  platform: WorkflowAppCredentialPlatform;
  onSuccess: (credentials: CreatedAppCredentials) => void;
}) {
  const meta = PLATFORM_META[platform];
  const [state, setState] = useState<"loading" | "waiting" | "success" | "error">(
    "loading",
  );
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const sessionRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const onSuccessRef = useRef(onSuccess);
  const onOpenChangeRef = useRef(onOpenChange);
  onSuccessRef.current = onSuccess;
  onOpenChangeRef.current = onOpenChange;

  const stopTimers = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const cancelSession = useCallback(async () => {
    const sessionId = sessionRef.current;
    sessionRef.current = null;
    if (!sessionId) return;
    try {
      await cancelWorkflowAppCredentialSession(appId, platform, sessionId);
    } catch {
      // 取消是尽力而为：会话本身也会按 TTL 过期。
    }
  }, [appId, platform]);

  const cleanup = useCallback(async () => {
    cancelledRef.current = true;
    stopTimers();
    await cancelSession();
  }, [stopTimers, cancelSession]);

  const start = useCallback(async () => {
    await cleanup();
    cancelledRef.current = false;
    setState("loading");
    setQrDataUrl("");
    setQrUrl("");
    setError("");
    setRemaining(0);

    try {
      const session = await startWorkflowAppCredentialSession(appId, platform);
      if (cancelledRef.current) {
        try {
          await cancelWorkflowAppCredentialSession(
            appId,
            platform,
            session.session_id,
          );
        } catch {
          // ignore
        }
        return;
      }
      sessionRef.current = session.session_id;
      setQrUrl(session.qr_url);
      setRemaining(
        Math.max(0, session.expire_at - Math.floor(Date.now() / 1000)),
      );
      setState("waiting");

      try {
        const dataUrl = await QRCode.toDataURL(session.qr_url, {
          width: 224,
          margin: 2,
        });
        if (!cancelledRef.current) setQrDataUrl(dataUrl);
      } catch {
        // 二维码渲染失败时保留链接兜底，不阻断轮询。
      }

      countdownTimerRef.current = window.setInterval(() => {
        setRemaining((prev) => {
          const next = Math.max(0, prev - 1);
          if (next === 0) {
            stopTimers();
            setState("error");
            setError("二维码已过期，请重新生成");
          }
          return next;
        });
      }, 1000);

      // 轮询间隔跟着服务端给的 interval 走（飞书 begin 会返回建议值，slow_down 时还会加长），
      // 未提供时用默认值。用递归 setTimeout 而不是 setInterval，才能逐次调整节奏。
      let nextDelayMs = DEFAULT_POLL_MS;
      const poll = async (): Promise<void> => {
        const sessionId = sessionRef.current;
        if (!sessionId || cancelledRef.current) return;
        try {
          const status = await getWorkflowAppCredentialStatus(
            appId,
            platform,
            sessionId,
          );
          if (cancelledRef.current) return;
          if (typeof status.interval === "number" && status.interval > 0) {
            nextDelayMs = Math.min(
              MAX_POLL_MS,
              Math.max(MIN_POLL_MS, Math.round(status.interval * 1000)),
            );
          }
          if (
            status.status === "success" &&
            status.client_id &&
            status.client_secret
          ) {
            stopTimers();
            sessionRef.current = null;
            setState("success");
            onSuccessRef.current({
              client_id: status.client_id,
              client_secret: status.client_secret,
            });
            window.setTimeout(() => onOpenChangeRef.current(false), 900);
            return;
          }
          if (status.status === "error") {
            stopTimers();
            setState("error");
            setError(status.error || "授权失败，请重新扫码");
            return;
          }
        } catch (err) {
          if (
            err instanceof ApiError &&
            (err.status === 404 || err.status === 502 || err.status === 503)
          ) {
            stopTimers();
            setState("error");
            setError(err.message);
            return;
          }
          // 其它瞬时错误继续轮询。
        }
        if (cancelledRef.current) return;
        pollTimerRef.current = window.setTimeout(() => void poll(), nextDelayMs);
      };
      pollTimerRef.current = window.setTimeout(
        () => void poll(),
        DEFAULT_POLL_MS,
      );
    } catch (err) {
      setState("error");
      setError(
        err instanceof ApiError
          ? err.message
          : "创建扫码会话失败，请稍后重试或手动填写",
      );
    }
  }, [appId, platform, cleanup, stopTimers]);

  useEffect(() => {
    if (!open) {
      void cleanup();
      return;
    }
    void start();
    return () => {
      void cleanup();
    };
  }, [open, start, cleanup]);

  const handleOpenChange = (next: boolean) => {
    if (!next) void cleanup();
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>扫码创建{meta.name}应用</DialogTitle>
          <DialogDescription>{meta.hint}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 py-2">
          {state === "loading" && (
            <>
              <Loader2 className="h-6 w-6 animate-spin text-brand-600 dark:text-brand-300" />
              <p className="text-xs text-slate-500 dark:text-stone-400">
                正在创建扫码会话…
              </p>
            </>
          )}

          {state === "waiting" && (
            <>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`${meta.name}授权二维码`}
                  className="h-56 w-56 rounded-xl border border-slate-200 bg-white p-2 dark:border-white/10"
                />
              ) : (
                <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400 dark:border-white/10 dark:text-stone-500">
                  二维码生成中…
                </div>
              )}
              {qrUrl && (
                <a
                  href={qrUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
                >
                  二维码无法显示？打开授权页面
                </a>
              )}
              <p className="text-xs text-slate-500 dark:text-stone-400">
                请使用{meta.name}扫码并确认授权
              </p>
              <p className="text-[11px] text-slate-400 dark:text-stone-500">
                有效期约 {Math.floor(remaining / 60)} 分 {remaining % 60} 秒
              </p>
            </>
          )}

          {state === "success" && (
            <>
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              <p className="text-sm font-medium text-slate-700 dark:text-stone-200">
                应用已创建，凭据已填入
              </p>
              <p className="text-xs text-slate-500 dark:text-stone-400">
                请确认参数映射后点击「保存配置」。
              </p>
            </>
          )}

          {state === "error" && (
            <>
              <XCircle className="h-8 w-8 text-red-500" />
              <p className="text-center text-xs leading-5 text-red-600 dark:text-red-300">
                {error}
              </p>
              <p className="text-center text-[11px] leading-5 text-slate-400 dark:text-stone-500">
                也可以关闭后手动填写 App ID / Secret。
              </p>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2">
          {(state === "error" || state === "waiting") && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void start()}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              重新生成
            </Button>
          )}
          <Button type="button" size="sm" onClick={() => handleOpenChange(false)}>
            关闭
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
