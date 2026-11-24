"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Chrome, ExternalLink, Loader2, Puzzle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  ApiError,
  createCaptureConnectCode,
  getBrowserExtensionConfig,
  type BrowserExtensionConfig,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type ChromeLike = {
  runtime?: {
    lastError?: { message?: string };
    sendMessage: (
      extensionId: string,
      message: unknown,
      callback: (response?: unknown) => void,
    ) => void;
  };
};

type ExtensionPing = { installed?: boolean; loggedIn?: boolean; username?: string };
type ConnectResponse = { ok?: boolean; username?: string; error?: string };

function chromeApi(): ChromeLike | undefined {
  return (window as unknown as { chrome?: ChromeLike }).chrome;
}

function detectBrowser(): "edge" | "chrome" | "other" {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "edge";
  if (/Chrome\//.test(ua)) return "chrome";
  return "other";
}

function sendToExtension(
  extensionId: string,
  message: unknown,
  timeoutMs = 1200,
): Promise<unknown | null> {
  const chrome = chromeApi();
  const runtime = chrome?.runtime;
  if (!runtime?.sendMessage) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    try {
      runtime.sendMessage(extensionId, message, (response) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      settled = true;
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

export function BrowserExtensionPanel() {
  const [config, setConfig] = useState<BrowserExtensionConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [username, setUsername] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const browser = typeof navigator === "undefined" ? "other" : detectBrowser();
  const storeUrl =
    browser === "edge"
      ? config?.edge_store_url || ""
      : browser === "chrome"
        ? config?.chrome_store_url || ""
        : "";
  const extensionId = config?.extension_id || "";

  async function refreshStatus() {
    if (!extensionId) {
      setInstalled(null);
      setLoggedIn(false);
      return;
    }
    setChecking(true);
    try {
      const response = (await sendToExtension(extensionId, {
        type: "enjiu-ping",
      })) as ExtensionPing | null;
      setInstalled(Boolean(response?.installed));
      setLoggedIn(Boolean(response?.loggedIn));
      setUsername(String(response?.username || ""));
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    let alive = true;
    getBrowserExtensionConfig()
      .then((data) => {
        if (!alive) return;
        setConfig(data);
      })
      .catch((err) => {
        if (alive) {
          setError(
            err instanceof ApiError ? err.message : "读取插件配置失败",
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!extensionId) return;
    void refreshStatus();
    // 只在拿到配置后检测一次；后续由刷新按钮触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extensionId]);

  async function connectAccount() {
    if (!config || !extensionId) return;
    setConnecting(true);
    setError(null);
    setNotice(null);
    try {
      const { code } = await createCaptureConnectCode();
      const response = (await sendToExtension(
        extensionId,
        {
          type: "enjiu-connect",
          code,
          apiBase: config.api_base,
        },
        8000,
      )) as ConnectResponse | null;
      if (!response) {
        setInstalled(false);
        throw new Error("没有检测到插件，请先安装并刷新状态");
      }
      if (!response.ok) {
        throw new Error(response.error || "插件连接失败");
      }
      setInstalled(true);
      setLoggedIn(true);
      setUsername(String(response.username || ""));
      setNotice("插件已连接，可以直接保存网页到知识库");
    } catch (err) {
      setError(err instanceof Error ? err.message : "插件连接失败");
    } finally {
      setConnecting(false);
    }
  }

  function openInstall() {
    if (!storeUrl) {
      setError("当前环境还没有配置插件商店地址");
      return;
    }
    window.open(storeUrl, "_blank", "noopener,noreferrer");
    setNotice("安装完成后回到本页，点“刷新状态”连接账号");
  }

  const statusText = loading
    ? "读取中"
    : !extensionId
      ? "待配置"
      : installed === null
        ? "未检测"
        : !installed
          ? "未安装"
          : loggedIn
            ? "已连接"
            : "已安装，未连接";
  const statusOk = installed === true && loggedIn;

  return (
    <div className="glass-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
              <Puzzle className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-slate-800 dark:text-stone-100">
                浏览器插件
              </h2>
              <p className="mt-0.5 text-[12.5px] text-slate-400 dark:text-stone-500">
                保存网页、选中文字和图片到知识库
              </p>
            </div>
          </div>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px]",
            statusOk
              ? "border-emerald-200/70 bg-emerald-50/70 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "border-slate-200/80 bg-white/60 text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-400",
          )}
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              statusOk ? "bg-emerald-500" : "bg-slate-300 dark:bg-stone-600",
            )}
            aria-hidden
          />
          {statusText}
        </span>
      </div>

      <div className="mt-5 rounded-xl border border-brand-100/70 bg-white/55 p-4 dark:border-white/10 dark:bg-white/[0.04]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Chrome className="h-5 w-5 text-brand-600 dark:text-brand-300" aria-hidden />
            <div>
              <p className="text-[14px] font-medium text-slate-700 dark:text-stone-200">
                {browser === "edge" ? "Edge 加载项" : "Chrome 应用商店"}
              </p>
              <p className="mt-0.5 text-[12.5px] text-slate-400 dark:text-stone-500">
                {loggedIn && username
                  ? `已连接账号 ${username}`
                  : installed
                    ? "插件已安装，连接账号后即可保存"
                    : "安装后可在任意网页一键保存到知识库"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={openInstall} disabled={!storeUrl}>
              <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              安装插件
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void refreshStatus()}
              disabled={!extensionId || checking}
            >
              {checking ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              )}
              刷新状态
            </Button>
          </div>
        </div>

        {installed && !loggedIn && (
          <Button
            type="button"
            size="sm"
            className="mt-3"
            onClick={() => void connectAccount()}
            disabled={connecting}
          >
            {connecting ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            )}
            连接当前账号
          </Button>
        )}

        {notice && (
          <p className="mt-3 text-[12.5px] text-emerald-700 dark:text-emerald-300">
            {notice}
          </p>
        )}
        {error && (
          <p className="mt-3 text-[12.5px] text-rose-500">{error}</p>
        )}
        {!extensionId && !loading && (
          <p className="mt-3 text-[12.5px] leading-relaxed text-amber-700 dark:text-amber-300">
            当前环境还没有配置扩展 ID。开发态可在 chrome://extensions 加载
            extension/ 目录，并把扩展 ID 配到后端 BROWSER_EXTENSION_ID。
          </p>
        )}
        {!storeUrl && extensionId && (
          <p className="mt-3 text-[12.5px] leading-relaxed text-slate-400 dark:text-stone-500">
            插件尚未配置商店地址；开发态可以直接加载 extension/ 目录使用。
          </p>
        )}
      </div>

      <div className="mt-5 grid gap-2 sm:grid-cols-3">
        {[
          ["1", "安装插件", "点“安装插件”并在浏览器确认权限"],
          ["2", "刷新状态", "安装后回到本页检测是否已安装"],
          ["3", "连接账号", "一次性连接码自动完成登录"],
        ].map(([step, title, desc]) => (
          <div
            key={step}
            className="rounded-xl border border-brand-100/60 bg-white/40 px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-100/80 text-[11px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
              {step}
            </span>
            <p className="mt-2 text-[14px] font-medium text-slate-700 dark:text-stone-200">
              {title}
            </p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-400 dark:text-stone-500">
              {desc}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
