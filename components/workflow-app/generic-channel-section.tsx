"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Loader2, QrCode, RefreshCw, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SecretInput } from "@/components/ui/secret-input";
import { Switch } from "@/components/ui/switch";
import { CredentialQrDialog } from "@/components/workflow-app/credential-qr-dialog";
import {
  ApiError,
  createGenericChannel,
  deleteGenericChannel,
  listChannelTypes,
  listGenericChannels,
  updateGenericChannel,
} from "@/lib/api";
import type { ChannelTypeOption, GenericChannel } from "@/types/app-channel";
import { cn } from "@/lib/utils";

/**
 * 企业微信机器人（通用渠道层）。
 *
 * 交互上与「钉钉」「飞书」两个区块一致：一个应用只配一个机器人，直接填写
 * 凭据保存，或扫码创建后回填。后端仍允许多个实例，这里只编辑第一个。
 */

const INPUT_CLASS =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5";
const LABEL_CLASS =
  "mb-1 block text-xs font-medium text-slate-600 dark:text-stone-300";

/** 与钉钉 / 飞书使用同一套状态词与配色。 */
export const GENERIC_STATUS_META: Record<string, { label: string; tone: string }> = {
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
    tone: "bg-slate-100 text-slate-400 dark:bg-white/10 dark:text-stone-400",
  },
};

function statusMeta(status: string) {
  return GENERIC_STATUS_META[status] ?? GENERIC_STATUS_META.pending;
}

function maskedValue(channel: GenericChannel, key: string, fallback: string) {
  const raw = (channel.config_masked ?? {})[key];
  if (typeof raw === "string" && raw.trim()) return raw;
  return fallback;
}

export function GenericChannelSection({
  appId,
  onChanged,
  collapsed: controlledCollapsed,
  onCollapsedChange,
}: {
  appId: number;
  onChanged?: () => void;
  /** 由分享页统一控制时传入；不传则沿用组件内部状态 */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
}) {
  const [types, setTypes] = useState<ChannelTypeOption[]>([]);
  const [channels, setChannels] = useState<GenericChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [innerCollapsed, setInnerCollapsed] = useState(false);
  const collapsed = controlledCollapsed ?? innerCollapsed;
  const setCollapsed = (next: boolean | ((value: boolean) => boolean)) => {
    const value =
      typeof next === "function" ? next(collapsed) : next;
    if (onCollapsedChange) onCollapsedChange(value);
    else setInnerCollapsed(value);
  };

  const [botId, setBotId] = useState("");
  const [secret, setSecret] = useState("");
  const [inputField, setInputField] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [savedBotId, setSavedBotId] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const channelType = types.length > 0 ? types[0].channel_type : "";
  const channel = channels.length > 0 ? channels[0] : null;
  const extras = channels.slice(1);

  const syncForm = useCallback((list: GenericChannel[]) => {
    const first = list.length > 0 ? list[0] : null;
    setBotId(first ? maskedValue(first, "bot_id", "") : "");
    setSecret("");
    setInputField(first?.input_field ?? "");
    setEnabled(first?.is_enabled ?? true);
    setSavedBotId(first ? maskedValue(first, "bot_id", "") : "");
  }, []);

  const reload = useCallback(
    async (signal?: { cancelled: boolean }) => {
      setLoading(true);
      try {
        const [typeList, channelList] = await Promise.all([
          listChannelTypes(),
          listGenericChannels(appId),
        ]);
        if (signal?.cancelled) return;
        setTypes(typeList);
        setChannels(channelList);
        syncForm(channelList);
        setError(null);
      } catch (err) {
        if (signal?.cancelled) return;
        setError(err instanceof ApiError ? err.message : "加载渠道失败");
      } finally {
        if (!signal?.cancelled) setLoading(false);
      }
    },
    [appId, syncForm],
  );

  useEffect(() => {
    const signal = { cancelled: false };
    void reload(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [reload]);

  const save = async () => {
    if (!channelType) {
      setError("后端尚未安装企业微信适配器");
      return;
    }
    if (!inputField.trim()) {
      setError("请填写接收文本的工作流输入参数");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (!channel) {
        if (!botId.trim() || !secret.trim()) {
          setError("请填写 Bot ID 与 Secret");
          return;
        }
        await createGenericChannel(appId, {
          channel_type: channelType,
          display_name: types[0].display_name,
          config: { bot_id: botId.trim(), secret: secret.trim() },
          input_field: inputField.trim(),
          is_enabled: enabled,
        });
        setNotice("渠道已创建，连接进程会在下一次轮询时建立连接。");
      } else {
        const payload: Parameters<typeof updateGenericChannel>[1] = {
          input_field: inputField.trim(),
          is_enabled: enabled,
        };
        // 与钉钉一致：Secret 留空表示不修改；更换 Bot ID 时必须重新填写。
        if (secret.trim() || botId.trim() !== savedBotId) {
          if (!botId.trim() || !secret.trim()) {
            setError("更换 Bot ID 时必须重新填写 Secret");
            return;
          }
          payload.config = { bot_id: botId.trim(), secret: secret.trim() };
        }
        await updateGenericChannel(channel.id, payload);
        setNotice("配置已保存，连接进程会在下一次轮询时生效。");
      }
      setConfirmDelete(false);
      await reload();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存渠道失败");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!channel) return;
    setSaving(true);
    try {
      await deleteGenericChannel(channel.id);
      setConfirmDelete(false);
      setNotice("已解除企业微信接入。");
      await reload();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除渠道失败");
    } finally {
      setSaving(false);
    }
  };

  const meta = statusMeta(channel?.status ?? "not_configured");
  const sectionTitle =
    types.length === 1 ? types[0].display_name : "企业微信";

  return (
    <section
      id="generic-channel-section"
      className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-white/10"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          aria-hidden="true"
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-brand-600 text-[11px] font-semibold leading-none text-white dark:bg-brand-500"
        >
          企
        </span>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-stone-100">
          {sectionTitle}
        </h3>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.tone}`}
        >
          {meta.label}
        </span>
        {channel && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void reload()}
            className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新状态
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          aria-expanded={!collapsed}
          className={cn(
            "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:text-stone-400 dark:hover:bg-white/10",
            channel ? "" : "ml-auto",
          )}
        >
          {collapsed ? "展开" : "收起"}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${collapsed ? "" : "rotate-180"}`}
          />
        </button>
      </div>

      <div className={collapsed ? "hidden" : ""}>
        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-stone-400">
          员工在企业微信里发送消息，工作流运行后回复原会话。支持流式输出；
          使用智能机器人长连接，无需公网回调地址。
        </p>

        <button
          type="button"
          onClick={() => setQrOpen(true)}
          className="mt-3 flex w-full items-center gap-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-3 text-left transition hover:border-brand-400 hover:bg-brand-50 dark:border-brand-400/30 dark:bg-brand-500/5 dark:hover:bg-brand-500/10"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white dark:bg-brand-500">
            <QrCode className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 dark:text-stone-200">
              扫码创建企业微信机器人
              <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-medium text-white dark:bg-brand-500">
                推荐
              </span>
            </span>
            <span className="mt-0.5 block text-[11px] leading-5 text-slate-500 dark:text-stone-400">
              用企业微信扫码并确认授权，会自动创建机器人并回填 Bot ID / Secret；也可以继续手动填写。
            </span>
          </span>
        </button>
        <p className="mt-1.5 text-[11px] leading-5 text-slate-400 dark:text-stone-500">
          扫码只负责创建机器人和凭据；机器人名称与可见范围仍需在企业微信管理后台设置。
        </p>

        <div className="mt-3 space-y-3">
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-600 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          )}
          {notice && !error && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
              {notice}
            </p>
          )}
          {loading ? (
            <p className="text-xs text-slate-400 dark:text-stone-500">
              加载企业微信配置…
            </p>
          ) : types.length === 0 ? (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500 dark:bg-white/5 dark:text-stone-400">
              后端尚未安装企业微信适配器。
            </p>
          ) : (
            <>
              {extras.length > 0 && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                  检测到 {channels.length} 个企业微信渠道，本页面只编辑第一个（
                  {channel?.display_name}）。其余渠道请先解除后再继续配置：
                  {extras.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        void deleteGenericChannel(item.id).then(() => {
                          void reload();
                          onChanged?.();
                        });
                      }}
                      className="ml-1 underline underline-offset-2 hover:text-amber-900 disabled:opacity-50 dark:hover:text-amber-200"
                    >
                      删除「{item.display_name}」
                    </button>
                  ))}
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wecom-bot-id" className={LABEL_CLASS}>
                    Bot ID <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="wecom-bot-id"
                    value={botId}
                    onChange={(e) => setBotId(e.target.value)}
                    placeholder="企业微信智能机器人的 Bot ID"
                    autoComplete="off"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="wecom-bot-secret" className={LABEL_CLASS}>
                    Secret{" "}
                    {!channel && <span className="text-rose-500">*</span>}
                  </label>
                  <SecretInput
                    id="wecom-bot-secret"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder={
                      channel
                        ? "已保存，留空表示不修改（更换 Bot ID 时必须填写）"
                        : "智能机器人的 Secret"
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <label htmlFor="wecom-bot-input" className={LABEL_CLASS}>
                    接收文本的工作流输入参数{" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="wecom-bot-input"
                    value={inputField}
                    onChange={(e) => setInputField(e.target.value)}
                    placeholder="例如：q"
                    autoComplete="off"
                    className={INPUT_CLASS}
                  />
                  <p className="mt-1 text-[11px] leading-5 text-slate-400 dark:text-stone-500">
                    必须与开始节点里字符串类型变量的名称一致。
                  </p>
                </div>
                <div className="flex items-end">
                  <div className="flex flex-wrap items-center gap-2">
                    <Switch
                      id="wecom-bot-enabled"
                      checked={enabled}
                      onCheckedChange={setEnabled}
                      disabled={saving}
                    />
                    <label
                      htmlFor="wecom-bot-enabled"
                      className="text-xs text-slate-600 dark:text-stone-300"
                    >
                      启用企业微信
                    </label>
                    {channel?.last_message_at && (
                      <span className="ml-auto text-[11px] text-slate-400 dark:text-stone-500">
                        最近消息：
                        {new Date(channel.last_message_at).toLocaleString("zh-CN")}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {channel?.last_error && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                  通道状态：{channel.last_error}
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                {channel && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => {
                      if (confirmDelete) {
                        void remove();
                      } else {
                        setConfirmDelete(true);
                      }
                    }}
                  >
                    {confirmDelete ? (
                      <>
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        确认解除
                      </>
                    ) : (
                      <>
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        解除接入
                      </>
                    )}
                  </Button>
                )}
                {confirmDelete && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => setConfirmDelete(false)}
                  >
                    取消
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => void save()}
                >
                  {saving && (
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
                      python -m app.channels.generic.worker
                    </code>
                  </li>
                  <li>只运行一个实例；修改凭据后约 15 秒自动重连，无需重启。</li>
                  <li>群聊回复对所有群成员可见，请只把机器人加入允许的会话。</li>
                </ul>
              </div>
            </>
          )}
        </div>
      </div>

      {qrOpen && types.length > 0 && (
        <CredentialQrDialog
          open={qrOpen}
          onOpenChange={setQrOpen}
          appId={appId}
          platform="wecom_bot"
          onSuccess={(credentials) => {
            setBotId(credentials.client_id);
            setSecret(credentials.client_secret);
            setNotice("扫码创建成功，凭据已回填，点「保存配置」生效。");
          }}
        />
      )}
    </section>
  );
}
