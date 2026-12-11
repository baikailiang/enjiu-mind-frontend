"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAdminLeafTitle } from "@/components/layout/admin-breadcrumb";
import { ApiError, listConnectors } from "@/lib/api";
import {
  Chip,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_INPUT_CLASS,
  MODEL_LINK_CLASS,
  MODEL_PRIMARY_BUTTON_CLASS,
  MODEL_SKELETON_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import { ConnectorFormView } from "@/components/admin/connectors/connector-form-view";
import { ConnectorAuthView } from "@/components/admin/connectors/connector-auth-view";
import type { ConnectorRecord } from "@/types/connector";

/**
 * A03-01 连接器列表。数据来自 /connectors。
 */
type View =
  | { name: "list" }
  | { name: "form"; connectorId?: number }
  | { name: "auth"; connectorId: number };

const TYPE_LABEL: Record<string, string> = { readonly: "只读接口" };

export function ConnectorListView() {
  const [view, setView] = useState<View>({ name: "list" });
  const [rows, setRows] = useState<ConnectorRecord[]>([]);
  const [keyword, setKeyword] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);

  useAdminLeafTitle(
    view.name === "auth"
      ? "连接器授权"
      : view.name === "form"
        ? view.connectorId
          ? "接入配置"
          : "登记只读接口"
        : "连接器列表",
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listConnectors(query || undefined));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载连接器列表失败");
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const refresh = () => setRefreshToken((token) => token + 1);

  if (view.name === "form") {
    return (
      <ConnectorFormView
        key={view.connectorId ?? "new"}
        connectorId={view.connectorId}
        onBack={() => {
          refresh();
          setView({ name: "list" });
        }}
        onCreated={(id) => {
          refresh();
          setView({ name: "form", connectorId: id });
        }}
      />
    );
  }

  if (view.name === "auth") {
    return (
      <ConnectorAuthView
        connectorId={view.connectorId}
        onBack={() => {
          refresh();
          setView({ name: "list" });
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
          连接器列表
        </h1>
        <Button
          type="button"
          className={cn(
            MODEL_PRIMARY_BUTTON_CLASS,
            "h-9 rounded-full px-4 text-[13px]",
          )}
          onClick={() => setView({ name: "form" })}
        >
          <Plus className="mr-1.5 h-4 w-4" aria-hidden />
          新增连接器
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-52">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A8B84] dark:text-stone-400"
            aria-hidden
          />
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") setQuery(keyword.trim());
            }}
            placeholder="搜索接口名称"
            aria-label="搜索接口名称"
            className={cn("h-[34px] rounded-full pl-9 text-[12px]", MODEL_INPUT_CLASS)}
          />
        </div>
        <Button
          type="button"
          className={cn(
            MODEL_PRIMARY_BUTTON_CLASS,
            "h-[34px] rounded-full px-4 text-[13px]",
          )}
          onClick={() => setQuery(keyword.trim())}
        >
          搜索
        </Button>
      </div>

      {error ? (
        <div
          className={cn(
            "flex items-start gap-2 rounded-xl border p-3 text-[13px]",
            MODEL_ERROR_NOTE_CLASS,
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}

      <Panel>
        {loading && rows.length === 0 ? (
          <div className="space-y-2 px-4 py-4">
            {[0, 1].map((index) => (
              <div
                key={index}
                className={cn("skeleton-block h-11 rounded-lg", MODEL_SKELETON_CLASS)}
              />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-[#172A24] dark:text-stone-100">
              {query ? "无匹配结果" : "暂无连接器"}
            </p>
            <p className="max-w-md text-[12.5px] leading-relaxed text-[#7A8B84] dark:text-stone-400">
              {query
                ? "可以修改接口名称，或清除筛选后查看全部连接器。"
                : "新增本校只读接口后，即可进行接入测试。"}
            </p>
            {!query ? (
              <div className="mt-2">
                <Button
                  type="button"
                  className={cn(
                    MODEL_PRIMARY_BUTTON_CLASS,
                    "h-[34px] rounded-full px-4 text-[13px]",
                  )}
                  onClick={() => setView({ name: "form" })}
                >
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                  新增连接器
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>接口名称</th>
                  <th className={thClass}>类型</th>
                  <th className={thClass}>接入状态</th>
                  <th className={thClass}>启用状态</th>
                  <th className={thClass}>开放角色</th>
                  <th className={thClass}>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className={trClass}>
                    <td className={tdClass}>
                      <button
                        type="button"
                        onClick={() => setView({ name: "form", connectorId: row.id })}
                        className={cn(
                          "max-w-[320px] truncate text-left text-[13.5px] font-medium",
                          MODEL_LINK_CLASS,
                        )}
                        title={row.name}
                      >
                        {row.name}
                      </button>
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                      {TYPE_LABEL[row.type] ?? row.type}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      {row.last_test_success == null ? (
                        <Chip tone="gray">未测试</Chip>
                      ) : row.last_test_success ? (
                        <Chip tone="green">连接成功</Chip>
                      ) : (
                        <Chip tone="rose">连接失败</Chip>
                      )}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      {row.enabled ? (
                        <Chip tone="green">已启用</Chip>
                      ) : (
                        <Chip tone="gray">已停用</Chip>
                      )}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                      {row.roles.length > 0 ? row.roles.join("、") : "—"}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      <span className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setView({ name: "form", connectorId: row.id })
                          }
                          className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                        >
                          接入配置
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setView({ name: "auth", connectorId: row.id })
                          }
                          className={cn("text-[13px] font-medium", MODEL_LINK_CLASS)}
                        >
                          编辑开放范围
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-[#EAEFEC] px-4 py-3 text-[12px] text-[#7A8B84] dark:border-white/10 dark:text-stone-400">
          共 {rows.length} 个连接器
        </div>
      </Panel>
    </div>
  );
}
