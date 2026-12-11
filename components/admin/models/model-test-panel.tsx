"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, FlaskConical, XCircle } from "lucide-react";
import { toast } from "sonner";

import { ApiError, listModelTestRecords, testModel } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { ModelTestRecord } from "@/types/model";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_MUTED_NOTE_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  formatTime,
} from "@/components/admin/models/model-ui";

/**
 * 接入测试面板。
 *
 * 测试是**真实发起一次最小请求**（后端 run_test），可能等待十几秒；
 * 这里只负责按钮态与结果展示，超时 / 鉴权由后端统一处理并脱敏。
 */
export function ModelTestPanel({
  modelId,
  canTest,
  showTitle = true,
}: {
  /** 未保存的新模型传 null：先保存再测试 */
  modelId: number | null;
  canTest: boolean;
  /** 卡片自己已经出了「接入测试」标题时传 false，改为「状态 + 按钮」一行 */
  showTitle?: boolean;
}) {
  const [records, setRecords] = useState<ModelTestRecord[]>([]);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!modelId) {
      setRecords([]);
      return;
    }
    try {
      setRecords(await listModelTestRecords(modelId));
    } catch {
      // 测试记录只是辅助信息，拉不到不影响主流程
    }
  }, [modelId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleTest() {
    if (!modelId) return;
    setTesting(true);
    setError("");
    try {
      const record = await testModel(modelId);
      if (record.success) {
        toast.success(`连接成功（${record.latency_ms} ms）`);
      } else {
        toast.error("接入测试失败，请检查地址与凭据");
      }
      await load();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "接入测试失败，请稍后重试";
      setError(message);
      toast.error(message);
    } finally {
      setTesting(false);
    }
  }

  const latest = records[0];
  const statusTitle = modelId ? "配置已登记" : "保存后可测试接入";
  const statusDesc = modelId
    ? "测试使用已保存的模型标识、服务地址和接入凭据。"
    : "先登记模型标识、服务地址和接入凭据。";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showTitle ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#EAF3EE] text-[#17654E] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]">
              <FlaskConical className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[#172A24] dark:text-stone-100">
                接入测试
              </p>
              <p className="text-[12px] text-[#7A8B84] dark:text-stone-400">
                {modelId
                  ? "使用已保存的地址、模型名与凭据发起一次最小请求"
                  : "保存配置后即可测试接入"}
              </p>
            </div>
          </div>
        ) : (
          <b className="text-[13px] font-semibold text-[#172A24] dark:text-stone-100">
            {statusTitle}
          </b>
        )}
        <Button
          type="button"
          className={cn(
            MODEL_PRIMARY_BUTTON_CLASS,
            "h-[34px] rounded-full px-[15px] text-[13px] disabled:opacity-50",
          )}
          onClick={() => void handleTest()}
          disabled={!modelId || !canTest || testing}
        >
          {testing ? "正在测试…" : "测试接入"}
        </Button>
      </div>

      {showTitle ? null : (
        <p className="text-[12px] leading-5 text-[#7A8B84] dark:text-stone-400">
          {statusDesc}
        </p>
      )}

      {!canTest && modelId ? (
        <p
          className={cn(
            "rounded-lg border px-3 py-2 text-[12.5px]",
            MODEL_MUTED_NOTE_CLASS,
          )}
        >
          当前角色没有接入测试权限（model.test）。
        </p>
      ) : null}

      {error ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-[12.5px]",
            MODEL_ERROR_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}

      {latest ? (
        <div
          className={
            latest.success
              ? "rounded-xl border border-[#DFE8E2] bg-[#EAF3EE] px-3.5 py-3 dark:border-[#2C6B56]/30 dark:bg-[#2C6B56]/15"
              : "rounded-xl border border-[#92382F]/20 bg-[#FBEDEC] px-3.5 py-3 dark:border-rose-500/25 dark:bg-rose-500/10"
          }
        >
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            {latest.success ? (
              <CheckCircle2 className="h-4 w-4 text-[#17654E] dark:text-[#BFD1CA]" aria-hidden />
            ) : (
              <XCircle className="h-4 w-4 text-[#92382F] dark:text-rose-300" aria-hidden />
            )}
            <b
              className={
                latest.success
                  ? "text-[#245A42] dark:text-[#BFD1CA]"
                  : "text-[#92382F] dark:text-rose-200"
              }
            >
              {latest.success ? "连接成功" : "连接失败"}
            </b>
            <span className="text-[#7A8B84] dark:text-stone-400">
              {latest.latency_ms} ms
            </span>
            {latest.http_status ? (
              <Chip tone={latest.success ? "green" : "rose"}>HTTP {latest.http_status}</Chip>
            ) : null}
            <span className="ml-auto text-[12px] text-[#9AA8A2] dark:text-stone-500">
              {formatTime(latest.created_at)}
            </span>
          </div>
          {latest.error ? (
            <p className="mt-2 break-words text-[12.5px] leading-5 text-[#92382F] dark:text-rose-200">
              {latest.error}
            </p>
          ) : null}
        </div>
      ) : modelId ? (
        <p className="text-[12.5px] text-[#9AA8A2] dark:text-stone-500">
          还没有测试记录。保存配置后点「测试接入」。
        </p>
      ) : null}

      {records.length > 1 ? (
        <details className="rounded-lg border border-[#EAEFEC] px-3 py-2 text-[12.5px] dark:border-white/10">
          <summary className="cursor-pointer select-none text-[#7A8B84] dark:text-stone-400">
            最近 {records.length} 次测试记录
          </summary>
          <ul className="mt-2 space-y-1.5">
            {records.slice(0, 8).map((record) => (
              <li key={record.id} className="flex flex-wrap items-center gap-2">
                <Chip tone={record.success ? "green" : "rose"}>
                  {record.success ? "成功" : "失败"}
                </Chip>
                <span className="text-[#7A8B84] dark:text-stone-400">
                  {formatTime(record.created_at)}
                </span>
                <span className="ml-auto tabular-nums text-[#9AA8A2] dark:text-stone-500">
                  {record.latency_ms} ms
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
