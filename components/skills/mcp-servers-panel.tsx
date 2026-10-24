"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, RefreshCw, Search, Server, Sparkles, Wrench } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  deleteMcpServer,
  listMcpServers,
  listMcpTools,
  refreshMcpServer,
  testMcpServer,
  updateMcpServer,
} from "@/lib/api";
import type { McpServer, McpTool } from "@/types/mcp";
import { MCP_TRANSPORT_LABELS } from "@/types/mcp";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { McpServerDialog } from "@/components/skills/mcp-server-dialog";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  type ChipTone,
  EmptyState,
  Panel,
  PanelToolbar,
  RowMenu,
  Sheet,
  SheetField,
  SheetSection,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/settings/section-ui";

const STATUS_META: Record<McpServer["status"], { label: string; tone: ChipTone }> = {
  connected: { label: "已连接", tone: "green" },
  error: { label: "错误", tone: "rose" },
  unknown: { label: "未同步", tone: "gray" },
};

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}

/**
 * MCP 服务器面板（技能页的「MCP」标签页内容）。
 *
 * **所有人可看**：服务器列表、状态、工具清单（用于了解"有哪些工具可用"）。
 * **仅管理员可管**：新增 / 编辑 / 删除 / 测试连接 / 同步 / 启停 —— 由 `canManage`
 * 控制；后端对应的写接口同样只放行管理员，所以这里的隐藏是"少一个必然 403 的按钮"，
 * 而不是唯一的一道权限。
 * 「在工作流里使用这些工具」是另一处（工作流画布），不在本面板。
 */
export function McpServersPanel({
  isSuperuser,
  canManage,
}: {
  /** stdio 传输只对平台超管开放（弹窗里用到） */
  isSuperuser: boolean;
  /** 能否管理（增删改 / 测试 / 同步 / 启停）；false 时本面板为只读 */
  canManage: boolean;
}) {
  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<McpServer | null>(null);

  const [preview, setPreview] = useState<McpServer | null>(null);
  const [tools, setTools] = useState<McpTool[] | null>(null);

  const [pendingDelete, setPendingDelete] = useState<McpServer | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await listMcpServers();
      setServers(res.items);
      setLoadError(null);
    } catch (err) {
      setServers([]);
      setLoadError(err instanceof ApiError ? err.message : "加载失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const list = servers ?? [];
    const kw = keyword.trim().toLowerCase();
    if (!kw) return list;
    return list.filter(
      (s) => s.name.toLowerCase().includes(kw) || s.transport.toLowerCase().includes(kw),
    );
  }, [servers, keyword]);

  async function runAction(id: number, fn: () => Promise<string>) {
    setBusyId(id);
    try {
      const message = await fn();
      if (message) toast.success(message);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "操作失败，请重试");
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function toggleEnabled(server: McpServer, next: boolean) {
    setBusyId(server.id);
    try {
      await updateMcpServer(server.id, { is_enabled: next });
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "操作失败，请重试");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setBusyId(target.id);
    try {
      await deleteMcpServer(target.id);
      toast.success("已删除服务器");
      setPendingDelete(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "删除失败，请重试");
    } finally {
      setBusyId(null);
    }
  }

  async function openPreview(server: McpServer) {
    setPreview(server);
    setTools(null);
    try {
      const res = await listMcpTools(server.id);
      setTools(res.items);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "加载工具失败");
      setTools([]);
    }
  }

  const loading = servers === null;

  return (
    <div className="flex flex-col gap-4">
      {loadError ? (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {loadError}
        </p>
      ) : null}

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 items-center gap-2">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-stone-500" aria-hidden />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索服务器"
                className="w-full rounded-lg border border-brand-200/70 bg-white/70 py-1.5 pl-8 pr-3 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span title="暂不可用，待开发" className="inline-flex">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled
                aria-label="智能查找 MCP（暂不可用，待开发）"
                className="cursor-not-allowed"
              >
                <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden />
                智能查找 MCP
                <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 dark:bg-white/10 dark:text-stone-400">
                  待开发
                </span>
              </Button>
            </span>
            {canManage ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(true);
                }}
              >
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                新增服务器
              </Button>
            ) : null}
          </div>
        </PanelToolbar>

        {loading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Server className="h-5 w-5" aria-hidden />}
              title={keyword ? "没有匹配的服务器" : "还没有 MCP 服务器"}
              description={
                keyword
                  ? "换个关键词试试。"
                  : canManage
                    ? "接入一个外部 MCP 服务器，同步它的工具后即可在智能体与工作流中使用。"
                    : "还没有接入 MCP 服务器。需要接入时请联系组织管理员。"
              }
              action={
                keyword || !canManage ? null : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setEditing(null);
                      setDialogOpen(true);
                    }}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                    新增服务器
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>名称</th>
                  <th className={thClass}>传输</th>
                  <th className={thClass}>状态</th>
                  <th className={thClass}>工具数</th>
                  <th className={thClass}>启用</th>
                  <th className={thClass}>最近同步</th>
                  <th className={thClass}></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((server) => {
                  const meta = STATUS_META[server.status] ?? STATUS_META.unknown;
                  const busy = busyId === server.id;
                  return (
                    <tr
                      key={server.id}
                      className={`${trClass} cursor-pointer`}
                      onClick={() => void openPreview(server)}
                    >
                      <td className={tdClass}>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void openPreview(server);
                          }}
                          className="text-left font-medium text-slate-800 hover:text-brand-700 dark:text-stone-100 dark:hover:text-brand-300"
                        >
                          {server.name}
                        </button>
                        {server.last_error ? (
                          <span
                            title={server.last_error}
                            className="ml-2 text-[12px] text-rose-600 dark:text-rose-400"
                          >
                            连接失败
                          </span>
                        ) : null}
                      </td>
                      <td className={`${tdClass} font-mono text-[12px]`}>
                        {MCP_TRANSPORT_LABELS[server.transport] ?? server.transport}
                      </td>
                      <td className={tdClass}>
                        <Chip tone={meta.tone}>{meta.label}</Chip>
                      </td>
                      <td className={tdClass}>{server.tool_count}</td>
                      <td className={tdClass} onClick={(event) => event.stopPropagation()}>
                        <Switch
                          checked={server.is_enabled}
                          disabled={busy || !canManage}
                          onCheckedChange={(next) => {
                            if (!canManage) return;
                            void toggleEnabled(server, next);
                          }}
                          aria-label="启用"
                        />
                      </td>
                      <td className={`${tdClass} text-[12px] text-slate-500 dark:text-stone-400`}>
                        {formatTime(server.last_sync_at)}
                      </td>
                      <td className={tdClass} onClick={(event) => event.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden />
                          ) : null}
                          <RowMenu
                            items={
                              // 只读用户（非管理员）只保留「查看工具」——
                              // 其余动作后端会 403，不给必然失败的按钮
                              canManage
                                ? [
                                    {
                                      label: "编辑",
                                      onSelect: () => {
                                        setEditing(server);
                                        setDialogOpen(true);
                                      },
                                    },
                                    {
                                      label: "查看工具",
                                      onSelect: () => void openPreview(server),
                                    },
                                    {
                                      label: "测试连接",
                                      onSelect: () =>
                                        void runAction(server.id, async () => {
                                          const res = await testMcpServer(server.id);
                                          return res.message;
                                        }),
                                    },
                                    {
                                      label: "立即同步",
                                      onSelect: () =>
                                        void runAction(server.id, async () => {
                                          const res = await refreshMcpServer(server.id);
                                          return res.message;
                                        }),
                                    },
                                    {
                                      label: "删除",
                                      tone: "danger",
                                      onSelect: () => setPendingDelete(server),
                                    },
                                  ]
                                : [
                                    {
                                      label: "查看工具",
                                      onSelect: () => void openPreview(server),
                                    },
                                  ]
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <McpServerDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        server={editing}
        isSuperuser={isSuperuser}
        onSaved={load}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(next) => (!next ? setPendingDelete(null) : undefined)}
        title="删除 MCP 服务器"
        description={
          pendingDelete
            ? `确定删除「${pendingDelete.name}」吗？它的工具会被标记为失效（不物理删除），历史工作流的引用不受影响。`
            : undefined
        }
        confirmText="删除"
        destructive
        busy={busyId === pendingDelete?.id}
        onConfirm={() => void confirmDelete()}
      />

      <Sheet
        open={preview !== null}
        onOpenChange={(next) => {
          if (!next) {
            setPreview(null);
            setTools(null);
          }
        }}
        className="sm:w-[560px]"
        title={preview?.name ?? "工具清单"}
        subtitle={preview ? `${MCP_TRANSPORT_LABELS[preview.transport] ?? preview.transport}` : undefined}
      >
        <div className="space-y-5 [&_h3]:text-[13px] [&_h3]:text-slate-600 dark:[&_h3]:text-stone-300">
          {tools === null ? (
            <div className="flex items-center gap-2 py-6 text-[13px] text-slate-500 dark:text-stone-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              加载中
            </div>
          ) : tools.length === 0 ? (
            <p className="py-4 text-[13.5px] leading-6 text-slate-600 dark:text-stone-300">
              还没有同步出任何工具。先「测试连接」，再「立即同步」。
            </p>
          ) : (
            <SheetSection title={`已同步工具（${tools.length}）`}>
              <div className="space-y-2.5">
                {tools.map((tool) => (
                  <div
                    key={tool.id}
                    className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.05]"
                  >
                    <div className="flex items-start gap-2">
                      <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-all font-mono text-[13.5px] font-medium text-slate-800 dark:text-stone-100">
                            {tool.name}
                          </span>
                          {!tool.is_active ? <Chip tone="gray">已失效</Chip> : null}
                        </div>
                        {tool.description ? (
                          <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-6 text-slate-600 dark:text-stone-300">
                            {tool.description}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </SheetSection>
          )}

          {preview ? (
            <SheetSection title="连接信息">
              <SheetField label="地址">
                <span className="break-all font-mono text-[13px] leading-6">
                  {preview.url ?? preview.command ?? "—"}
                </span>
              </SheetField>
              <SheetField label="最近同步">{formatTime(preview.last_sync_at)}</SheetField>
            </SheetSection>
          ) : null}
        </div>
      </Sheet>

      <RefreshHint />
    </div>
  );
}

/** 底部一行提示：同步是手动触发的，避免用户以为会自动拉取 */
function RefreshHint() {
  return (
    <p className="flex items-center gap-1.5 text-[12px] text-slate-400 dark:text-stone-500">
      <RefreshCw className="h-3.5 w-3.5" aria-hidden />
      工具清单在「立即同步」时更新；远端新增或改动了工具后，记得同步一次。
    </p>
  );
}
