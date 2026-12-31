"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, ChevronDown, FileArchive, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  ApiError,
  createConnector,
  getConnector,
  testConnector,
  updateConnector,
  uploadSchoolMarketPackage,
  uploadSchoolMarketItem,
} from "@/lib/school-market-admin";
import { EnterpriseUploadAction } from "@/components/admin/enterprise-upload-action";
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
import type { ConnectorRecord } from "@/lib/school-market-admin";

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
  connectorId?: string;
  onBack: () => void;
  onCreated: (id: string, name?: string) => void;
}) {
  const [effectiveId, setEffectiveId] = useState<string | undefined>(connectorId);
  const [record, setRecord] = useState<ConnectorRecord | null>(null);
  const [loading, setLoading] = useState(Boolean(connectorId));
  const [form, setForm] = useState({ name: "", url: "", credential: "", mode: "http" as "http" | "mcp", query_parameter: "", test_query: "" });
  const [tools, setTools] = useState<string[]>([]);
  const [discovered, setDiscovered] = useState<string[]>([]);
  const [clearCredential, setClearCredential] = useState(false);
  const [hasCredential, setHasCredential] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; url?: string }>({});
  const [pageError, setPageError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    latencyMs: number;
    httpStatus: number | null;
  } | null>(null);
  const packageInputRef = useRef<HTMLInputElement>(null);

  const isEdit = Boolean(effectiveId);
  const canTest = Boolean(effectiveId && record?.url);

  const load = useCallback(async () => {
    if (!connectorId) return;
    setLoading(true);
    try {
      const data = await getConnector(connectorId);
      setRecord(data);
      setForm({ name: data.name, url: data.url, credential: "", mode: data.mode,
        query_parameter: data.query_parameter, test_query: data.test_query });
      setTools(data.tools);
      setDiscovered(data.tools);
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
    if ((form.mode === "http" || form.url.trim()) && !/^https:\/\//i.test(form.url.trim())) {
      next.url = "请输入以 https:// 开头的完整地址。";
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
        mode: form.mode,
        tools: form.mode === "mcp" ? tools : [],
        query_parameter: form.mode === "http" ? form.query_parameter.trim() : "",
        test_query: form.mode === "http" ? form.test_query.trim() : "",
        ...(form.mode === "http" && form.credential.trim() ? { credential: form.credential.trim() } : {}),
        clear_credential: clearCredential,
      };
      const data = effectiveId
        ? await updateConnector(effectiveId, payload, record?.revision)
        : await createConnector(payload);
      setRecord(data);
      setHasCredential(data.has_credential);
      setForm((current) => ({ ...current, credential: "" }));
      setClearCredential(false);
      setSaved(true);
      setTestResult(null);
      if (!effectiveId) {
        setEffectiveId(data.id);
        onCreated(data.id, data.name);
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
      if (record?.mode === "mcp") setDiscovered(result.tools);
      setTestResult({
        success: result.success,
        message: result.message,
        latencyMs: result.latency_ms,
        httpStatus: result.http_status ?? null,
      });
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "接入测试失败");
    } finally {
      setTesting(false);
    }
  }

  async function uploadEnterprise() {
    if (!record || uploading) return;
    setUploading(true);
    setPageError("");
    try {
      const state = await uploadSchoolMarketItem(record.id);
      setRecord((current) => (current ? { ...current, ...state } : current));
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : "上传广场失败，请稍后重试");
    } finally {
      setUploading(false);
    }
  }

  async function upload(file?: File) {
    if (!record || !file) return;
    setSaving(true);
    setPageError("");
    try {
      await uploadSchoolMarketPackage(record.id, file, record.revision);
      setRecord(await getConnector(record.id));
      setSaved(true);
    } catch (error) {
      setPageError(error instanceof ApiError ? error.message : "连接器包上传失败");
    } finally { setSaving(false); }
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

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          {record?.name || (form.mode === "http" ? "登记只读接口" : "登记 MCP 连接器")}
        </h1>
        {record ? (
          <EnterpriseUploadAction
            enterprise={record}
            version={record.version}
            canUpload={record.enabled && !record.pending}
            busy={uploading}
            onUpload={() => void uploadEnterprise()}
          />
        ) : null}
      </div>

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
            <FieldRow label="连接方式">
              <select aria-label="连接方式" className={cn("w-full border bg-background", CONN_INPUT_CLASS)} value={form.mode}
                onChange={event => {
                  const mode = event.target.value === "mcp" ? "mcp" : "http";
                  setForm(current => ({ ...current, mode, credential: "" }));
                  setTools([]); setDiscovered([]); setClearCredential(false); setSaved(false);
                }}>
                <option value="http">HTTP 只读接口</option><option value="mcp">MCP 连接器</option>
              </select>
            </FieldRow>
            <FieldRow label="登记地址" hint={form.mode === "http" ? "填写本校只读接口的完整地址。" : "填写 MCP 地址，或保存后上传 MCP 连接器包。"}>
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
            {form.mode === "http" && <>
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
                onChange={(event) => { setClearCredential(false); updateField("credential", event.target.value); }}
                placeholder={hasCredential ? "留空则保留已保存凭据" : "输入接入凭据"}
                autoComplete="new-password"
                className={CONN_INPUT_CLASS}
              />
              {hasCredential && <label className="mt-2 flex items-center gap-2 text-[12px]"><input type="checkbox" checked={clearCredential}
                onChange={event => { setClearCredential(event.target.checked); setSaved(false); }} />清除已保存凭据</label>}
            </FieldRow>
            <FieldRow label="查询参数名">
              <Input aria-label="查询参数名" className={CONN_INPUT_CLASS} value={form.query_parameter} placeholder="例如 keyword，可留空"
                onChange={event => { const query_parameter = event.target.value; setForm(current => ({ ...current, query_parameter })); setSaved(false); }} />
            </FieldRow>
            <FieldRow label="测试查询值">
              <Input aria-label="测试查询值" className={CONN_INPUT_CLASS} value={form.test_query}
                onChange={event => { const test_query = event.target.value; setForm(current => ({ ...current, test_query })); setSaved(false); }} />
            </FieldRow>
            </>}
            {form.mode === "mcp" && isEdit && (
              <FieldRow
                label="连接器包"
                hint={
                  record?.has_package
                    ? "已上传 MCP 连接器包，重新选择会替换当前连接器包。"
                    : "ZIP 根目录需包含 plugin.json 与 mcp.json；使用登记地址时可不填写。"
                }
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={cn(
                        "inline-flex h-8 min-w-0 max-w-[320px] items-center gap-2 rounded-[8px] border px-3 text-[12px]",
                        record?.has_package && !saving
                          ? "border-[#CFE2D8] bg-[#EAF3EE] text-[#245A42] dark:border-[#2C6B56]/30 dark:bg-[#2C6B56]/15 dark:text-[#BFD1CA]"
                          : "border-[#DFE8E2] bg-[#F8FAF9] text-[#7A8B84] dark:border-white/10 dark:bg-white/[0.03] dark:text-stone-400",
                      )}
                    >
                      <FileArchive className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="truncate">
                        {saving
                          ? "正在上传连接器包…"
                          : record?.has_package
                            ? "已上传连接器包"
                            : "尚未选择连接器包"}
                      </span>
                    </span>
                    <input
                      ref={packageInputRef}
                      type="file"
                      aria-label="上传连接器包"
                      accept=".zip"
                      className="hidden"
                      disabled={saving}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        void upload(file);
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className={cn(
                        MODEL_OUTLINE_BUTTON_CLASS,
                        "h-8 rounded-full px-3.5 text-[12px]",
                      )}
                      disabled={saving}
                      onClick={() => packageInputRef.current?.click()}
                    >
                      {saving ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : null}
                      {saving ? "上传中…" : record?.has_package ? "重新选择" : "选择连接器包"}
                    </Button>
                  </div>
                  <details className="group max-w-[560px] rounded-[10px] border border-[#EAEFEC] bg-[#F8FAF9] dark:border-white/10 dark:bg-white/[0.03]">
                    <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3.5 py-2.5 text-[12px] font-medium text-[#17654E] marker:hidden dark:text-[#BFD1CA] [&::-webkit-details-marker]:hidden">
                      <ChevronDown
                        className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180"
                        aria-hidden
                      />
                      MCP 包格式要求与示例
                    </summary>
                    <div className="flex flex-col gap-3 border-t border-[#EAEFEC] px-3.5 pb-3.5 pt-3 text-[12px] leading-relaxed text-[#556861] dark:border-white/10 dark:text-stone-300">
                      <div>
                        <p className="font-medium text-[#172A24] dark:text-stone-100">
                          1. ZIP 根目录结构
                        </p>
                        <p className="mt-1">
                          ZIP 根目录必须直接包含 <code className="rounded bg-white px-1 py-0.5 text-[11.5px] text-[#245A42] dark:bg-white/10 dark:text-[#BFD1CA]">plugin.json</code> 和 <code className="rounded bg-white px-1 py-0.5 text-[11.5px] text-[#245A42] dark:bg-white/10 dark:text-[#BFD1CA]">mcp.json</code>，不要在外面再套一层文件夹。
                        </p>
                        <pre className="mt-2 overflow-x-auto rounded-[8px] border border-[#EAEFEC] bg-white/80 p-2.5 text-[11.5px] leading-relaxed text-[#34424A] dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300">{`connector.zip
├─ plugin.json
└─ mcp.json`}</pre>
                      </div>
                      <div>
                        <p className="font-medium text-[#172A24] dark:text-stone-100">
                          2. mcp.json：填写 MCP 服务地址
                        </p>
                        <pre className="mt-2 overflow-x-auto rounded-[8px] border border-[#EAEFEC] bg-white/80 p-2.5 text-[11.5px] leading-relaxed text-[#34424A] dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300">{`{
  "mcpServers": {
    "example": {
      "type": "streamable-http",
      "url": "https://mcp.example.com/mcp"
    }
  }
}`}</pre>
                        <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                          <li>地址必须是 HTTPS，不能包含账号密码、查询参数或锚点。</li>
                          <li>多个服务时只读取第一个 MCP 服务。</li>
                        </ul>
                      </div>
                      <div>
                        <p className="font-medium text-[#172A24] dark:text-stone-100">
                          3. plugin.json：填写连接器信息与开放工具
                        </p>
                        <pre className="mt-2 overflow-x-auto rounded-[8px] border border-[#EAEFEC] bg-white/80 p-2.5 text-[11.5px] leading-relaxed text-[#34424A] dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-300">{`{
  "name": "example-mcp",
  "version": "1.0.0",
  "description": "示例 MCP 连接器",
  "extensions": {
    "ai.enjiu": {
      "displayName": "示例 MCP 连接器",
      "category": "办公",
      "allowedTools": ["query_data"],
      "auth": { "type": "none" }
    }
  }
}`}</pre>
                        <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                          <li><code className="text-[11.5px]">name</code> 只能包含小写字母、数字和连字符，长度 3–49 位。</li>
                          <li><code className="text-[11.5px]">version</code> 必须是 <code className="text-[11.5px]">x.y.z</code> 形式。</li>
                          <li><code className="text-[11.5px]">extensions.ai.enjiu</code> 必填；<code className="text-[11.5px]">allowedTools</code> 为开放工具白名单，不填时默认使用 MCP 服务返回的工具。</li>
                          <li><code className="text-[11.5px]">auth</code> 支持 <code className="text-[11.5px]">none</code>、<code className="text-[11.5px]">api-key</code>、<code className="text-[11.5px]">oauth</code>，包内不能写入密钥或密码。</li>
                        </ul>
                      </div>
                    </div>
                  </details>
                </div>
              </FieldRow>
            )}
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
                        ? `已成功访问${testResult.httpStatus ? `（HTTP ${testResult.httpStatus}）` : ""}${
                            testResult.latencyMs > 0 ? `，${testResult.latencyMs} ms` : ""
                          }。`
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
                  disabled={!canTest || testing || saving}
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
            {form.mode === "mcp" && discovered.length > 0 && <FieldRow label="开放工具" hint="勾选后保存配置，再到开放范围中发布。">
              <div className="flex flex-wrap gap-3">{[...new Set([...discovered, ...tools])].map(tool =>
                <label key={tool} className="inline-flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={tools.includes(tool)} onChange={event => {
                    const checked = event.target.checked;
                    setTools(current => checked ? [...current, tool] : current.filter(name => name !== tool));
                    setSaved(false);
                  }} />{tool}
                </label>)}</div>
            </FieldRow>}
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
              disabled={saving || testing}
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
