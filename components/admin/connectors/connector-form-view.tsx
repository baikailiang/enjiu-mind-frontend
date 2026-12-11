"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  ApiError,
  createConnector,
  getConnector,
  testConnector,
  updateConnector,
} from "@/lib/api";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INFO_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
} from "@/components/admin/models/model-ui";
import type { ConnectorRecord } from "@/types/connector";

/** 原型 `.conn-input`：34px 高、8px 圆角、13px 字号、最宽 560px */
const CONN_INPUT_CLASS = cn(
  MODEL_INPUT_CLASS,
  "h-[34px] max-w-[560px] rounded-[8px] px-3 text-[13px]",
);

/** 原型 `.conn-status`：24px 高的小状态胶囊 */
const CONN_STATUS_CLASS =
  "inline-flex h-6 items-center rounded-full bg-[#F2F4F3] px-2.5 text-[11px] text-[#7A8B84] dark:bg-white/10 dark:text-stone-400";

/**
 * A03-02 登记只读接口（新增 / 编辑）。
 *
 * 保存落库、接入测试真实发起；凭据只进不出。
 */
export function ConnectorFormView({
  connectorId,
  onBack,
  onCreated,
}: {
  /** 传入表示编辑已登记配置；不传表示新增 */
  connectorId?: number;
  onBack: () => void;
  onCreated: (id: number) => void;
}) {
  const [effectiveId, setEffectiveId] = useState<number | undefined>(connectorId);
  const [record, setRecord] = useState<ConnectorRecord | null>(null);
  const [loading, setLoading] = useState(Boolean(connectorId));
  const [form, setForm] = useState({ name: "", url: "", credential: "" });
  const [hasCredential, setHasCredential] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; url?: string }>({});
  const [pageError, setPageError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    latencyMs: number;
    httpStatus: number | null;
  } | null>(null);

  const isEdit = Boolean(effectiveId);
  const canTest = Boolean(effectiveId);

  const load = useCallback(async () => {
    if (!connectorId) return;
    setLoading(true);
    try {
      const data = await getConnector(connectorId);
      setRecord(data);
      setForm({ name: data.name, url: data.url, credential: "" });
      setHasCredential(data.has_credential);
      setTestResult(
        data.last_test_success == null
          ? null
          : {
              success: data.last_test_success,
              message: data.last_test_message,
              latencyMs: 0,
              httpStatus: null,
            },
      );
      setPageError("");
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "加载连接器失败");
    } finally {
      setLoading(false);
    }
  }, [connectorId]);

  useEffect(() => {
    void load();
  }, [load]);

  function updateField(key: "name" | "url" | "credential", value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setSaved(false);
  }

  async function handleSave() {
    const next: { name?: string; url?: string } = {};
    if (!form.name.trim()) next.name = "请输入接口名称。";
    if (!/^https?:\/\//i.test(form.url.trim())) {
      next.url = "请输入包含协议的完整地址，例如以 https:// 开头。";
    }
    setErrors(next);
    setPageError("");
    if (Object.keys(next).length > 0) {
      setSaved(false);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        url: form.url.trim(),
        ...(form.credential.trim() ? { credential: form.credential.trim() } : {}),
      };
      const data = effectiveId
        ? await updateConnector(effectiveId, payload)
        : await createConnector(payload);
      setRecord(data);
      setHasCredential(data.has_credential);
      setForm((current) => ({ ...current, credential: "" }));
      setSaved(true);
      setTestResult(null);
      if (!effectiveId) {
        setEffectiveId(data.id);
        onCreated(data.id);
      }
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function runTest() {
    if (!effectiveId || testing) return;
    setTesting(true);
    setPageError("");
    try {
      const result = await testConnector(effectiveId);
      setTestResult({
        success: result.success,
        message: result.message,
        latencyMs: result.latency_ms,
        httpStatus: result.http_status,
      });
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "接入测试失败");
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <div className={cn("skeleton-block h-9 w-40 rounded-lg", MODEL_SKELETON_CLASS)} />
        <div className={cn("skeleton-block h-56 rounded-xl", MODEL_SKELETON_CLASS)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 text-[12px] text-[#17654E] hover:underline dark:text-[#BFD1CA]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        返回连接器列表
      </button>

      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        {record?.name || "登记只读接口"}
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
            <FieldRow label="接口名称">
              <Input
                value={form.name}
                onChange={(event) => updateField("name", event.target.value)}
                placeholder="输入本校只读接口名称"
                className={CONN_INPUT_CLASS}
                aria-invalid={Boolean(errors.name)}
              />
              {errors.name ? (
                <p className="mt-1.5 text-[11px] text-[#92382F] dark:text-rose-300">
                  {errors.name}
                </p>
              ) : null}
            </FieldRow>
          </Section>

          <Section title="接入配置">
            <FieldRow label="登记地址" hint="填写本校只读接口的完整地址。">
              <Input
                value={form.url}
                onChange={(event) => updateField("url", event.target.value)}
                placeholder="例如 https://academic.example.invalid/api/v1/timetable"
                className={CONN_INPUT_CLASS}
                aria-invalid={Boolean(errors.url)}
              />
              {errors.url ? (
                <p className="mt-1.5 text-[11px] text-[#92382F] dark:text-rose-300">
                  {errors.url}
                </p>
              ) : null}
            </FieldRow>
            <FieldRow
              label="接入凭据"
              hint={
                hasCredential
                  ? "已配置。留空则保留已保存凭据。"
                  : "已保存的凭据仅显示配置状态。"
              }
            >
              <Input
                type="password"
                value={form.credential}
                onChange={(event) => updateField("credential", event.target.value)}
                placeholder={hasCredential ? "留空则保留已保存凭据" : "输入接入凭据"}
                autoComplete="new-password"
                className={CONN_INPUT_CLASS}
              />
            </FieldRow>
          </Section>

          <Section title="接入测试" last>
            <FieldRow
              label="测试接入"
              hint={
                !canTest
                  ? "测试仅访问本校已登记的只读接口。"
                  : testing
                    ? "正在使用已保存的登记地址与凭据核对接口…"
                    : testResult
                      ? testResult.success
                        ? `已成功访问（HTTP ${testResult.httpStatus ?? "—"}${
                            testResult.latencyMs > 0 ? `，${testResult.latencyMs} ms` : ""
                          }）。`
                        : `测试失败：${testResult.message}`
                      : "测试将使用已保存的登记地址与凭据。"
              }
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  className={cn(
                    MODEL_PRIMARY_BUTTON_CLASS,
                    "h-8 rounded-full px-4 text-[12.5px]",
                  )}
                  disabled={!canTest || testing}
                  onClick={() => void runTest()}
                >
                  {testing ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : null}
                  {testing ? "验证中…" : "测试接入"}
                </Button>
                {!canTest ? (
                  <span className={CONN_STATUS_CLASS}>保存后可测试接入</span>
                ) : testing ? (
                  <Chip tone="amber">验证中</Chip>
                ) : testResult ? (
                  testResult.success ? (
                    <Chip tone="green">连接成功</Chip>
                  ) : (
                    <Chip tone="rose">连接失败</Chip>
                  )
                ) : (
                  <Chip tone="gray">未测试</Chip>
                )}
              </div>
            </FieldRow>
          </Section>

          {saved ? (
            <div
              className={cn(
                "mb-3 mt-1 rounded-lg border px-3 py-2 text-[12.5px]",
                MODEL_INFO_NOTE_CLASS,
              )}
            >
              连接器已保存。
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
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
              ) : null}
              {saving ? "保存中…" : "保存"}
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
      <div>{children}</div>
    </section>
  );
}

/** 原型 `.conn-row`：左侧 96px 标签，右侧控件最宽 560px，提示在控件下方 */
function FieldRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-4 py-2">
      <span className="w-24 shrink-0 text-[12px] leading-8 text-[#556861] dark:text-stone-400">
        {label}
      </span>
      <div className="min-w-0 flex-1">
        {children}
        {hint ? (
          <p className="mt-1.5 text-[11px] leading-relaxed text-[#7A8B84] dark:text-stone-400">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
