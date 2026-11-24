"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Boxes, Loader2, Plus, RefreshCw, Search, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  deleteSkillPack,
  getSkillDeliveryStatus,
  listSkillPacks,
  syncSkillPacksToEngines,
  type SkillDeliveryStatus,
} from "@/lib/api";
import type { SkillPack, SkillPackDetail } from "@/types/skill-pack";
import { SKILL_RISK_LABELS, SKILL_SOURCE_LABELS, SKILL_STATUS_LABELS } from "@/types/skill-pack";
import { Button } from "@/components/ui/button";
import { SkillPackDetailSheet } from "@/components/skills/skill-pack-detail";
import { SkillPackEditor } from "@/components/skills/skill-pack-editor";
import { SkillPackImportDialog } from "@/components/skills/skill-pack-import-dialog";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import {
  Chip,
  type ChipTone,
  EmptyState,
  Panel,
  PanelToolbar,
  RowMenu,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/settings/section-ui";

const STATUS_TONE: Record<string, ChipTone> = { enabled: "green", pending: "amber", disabled: "gray" };
const RISK_TONE: Record<string, ChipTone> = { low: "green", medium: "amber", high: "rose" };

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

/**
 * 技能包列表面板（技能页的「技能包」标签）。
 *
 * **所有人可看**（列表 / 详情 / 导出）；**仅管理员可管**（导入 / 新建 / 编辑 /
 * 删除 / 启停 / 脚本开关）—— 后端对应的写接口同样只放行管理员。
 */
export function SkillPacksPanel({ canManage }: { canManage: boolean }) {
  const [packs, setPacks] = useState<SkillPack[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [detailId, setDetailId] = useState<number | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<SkillPackDetail | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SkillPack | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [delivery, setDelivery] = useState<SkillDeliveryStatus | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await listSkillPacks();
      setPacks(res.items);
      setLoadError(null);
    } catch (err) {
      setPacks([]);
      setLoadError(err instanceof ApiError ? err.message : "加载失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadDelivery = useCallback(async () => {
    try {
      setDelivery(await getSkillDeliveryStatus());
    } catch {
      setDelivery(null);
    }
  }, []);

  useEffect(() => {
    void loadDelivery();
  }, [loadDelivery]);

  async function syncToEngines() {
    setSyncing(true);
    try {
      await syncSkillPacksToEngines();
      toast.success("已提交同步，启用中的技能包会下发到任务/Team 引擎");
      window.setTimeout(() => void loadDelivery(), 3000);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "同步提交失败");
    } finally {
      setSyncing(false);
    }
  }

  const filtered = useMemo(() => {
    const list = packs ?? [];
    const kw = keyword.trim().toLowerCase();
    if (!kw) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(kw) ||
        p.display_name.toLowerCase().includes(kw) ||
        p.description.toLowerCase().includes(kw),
    );
  }, [packs, keyword]);

  const loading = packs === null;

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
                placeholder="搜索技能包"
                className="w-full rounded-lg border border-brand-200/70 bg-white/70 py-1.5 pl-8 pr-3 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
              />
            </div>
          </div>
          {canManage ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void syncToEngines()}
                disabled={syncing}
                title="把当前租户启用中的技能包同步到任务/Team 引擎"
              >
                <RefreshCw className={`mr-1 h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} aria-hidden />
                同步到引擎
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="mr-1 h-3.5 w-3.5" aria-hidden />
                导入
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditing(null);
                  setEditorOpen(true);
                }}
              >
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                新建
              </Button>
            </div>
          ) : null}
        </PanelToolbar>

        {delivery ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100/80 px-3.5 py-2 text-[12px] text-slate-500 dark:border-white/10 dark:text-stone-400">
            <span>交付状态</span>
            {delivery.engines.length === 0 ? (
              <span>未配置任务/Team 引擎</span>
            ) : (
              delivery.engines.map((engine) => {
                const label = engine.engine === "team" ? "Team 引擎" : "任务引擎";
                const tone = !engine.reachable
                  ? "rose"
                  : engine.missing.length
                    ? "amber"
                    : "green";
                const text = !engine.reachable
                  ? "不可用"
                  : engine.missing.length
                    ? `缺 ${engine.missing.length}`
                    : `已同步 ${engine.delivered.length}/${delivery.enabled.length}`;
                return (
                  <Chip key={engine.engine} tone={tone}>
                    {label}：{text}
                  </Chip>
                );
              })
            )}
          </div>
        ) : null}

        {loading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Boxes className="h-5 w-5" aria-hidden />}
              title={keyword ? "没有匹配的技能包" : "还没有技能包"}
              description={
                keyword
                  ? "换个关键词试试。"
                  : canManage
                    ? "导入一个 Agent Skills 包（zip / git / 市场），或直接在界面里新建一个。"
                    : "还没有技能包。需要时请联系组织管理员导入。"
              }
              action={
                keyword || !canManage ? null : (
                  <Button type="button" size="sm" onClick={() => setImportOpen(true)}>
                    <Upload className="mr-1 h-3.5 w-3.5" aria-hidden />
                    导入技能包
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
                  <th className={thClass}>技能包</th>
                  <th className={thClass}>来源</th>
                  <th className={thClass}>文件</th>
                  <th className={thClass}>脚本</th>
                  <th className={thClass}>风险</th>
                  <th className={thClass}>状态</th>
                  <th className={thClass}>更新时间</th>
                  <th className={thClass}></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((pack) => (
                  <tr
                    key={pack.id}
                    className={`${trClass} cursor-pointer`}
                    onClick={() => {
                      setDetailId(pack.id);
                      setDetailOpen(true);
                    }}
                  >
                    <td className={tdClass}>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDetailId(pack.id);
                          setDetailOpen(true);
                        }}
                        className="text-left"
                      >
                        <span className="font-medium text-slate-800 hover:text-brand-700 dark:text-stone-100 dark:hover:text-brand-300">
                          {pack.display_name || pack.name}
                        </span>
                        {/* 付费技能允许安装，但必须让人一眼看到「还得去授权」 */}
                        {pack.requires_authorization ? (
                          <span className="ml-1.5 align-middle">
                            <Chip tone="amber">需授权</Chip>
                          </span>
                        ) : null}
                        <span className="mt-0.5 block max-w-md truncate text-[12px] text-slate-500 dark:text-stone-400">
                          {pack.description || "—"}
                        </span>
                      </button>
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-[12px]`}>
                      {SKILL_SOURCE_LABELS[pack.source_type] ?? pack.source_type}
                    </td>
                    <td className={tdClass}>{pack.file_count}</td>
                    <td className={tdClass}>
                      <Chip tone={pack.scripts_enabled ? "amber" : pack.script_count > 0 ? "violet" : "gray"}>
                        {pack.script_count > 0
                          ? `${pack.script_count} 个${pack.scripts_enabled ? "（已开）" : "（默认关）"}`
                          : "无"}
                      </Chip>
                    </td>
                    <td className={tdClass}>
                      <Chip tone={RISK_TONE[pack.risk_level] ?? "gray"}>
                        {SKILL_RISK_LABELS[pack.risk_level] ?? pack.risk_level}
                      </Chip>
                    </td>
                    <td className={tdClass}>
                      <Chip tone={STATUS_TONE[pack.status] ?? "gray"}>
                        {SKILL_STATUS_LABELS[pack.status] ?? pack.status}
                      </Chip>
                    </td>
                    <td className={`${tdClass} text-[12px] text-slate-500 dark:text-stone-400`}>
                      {formatTime(pack.updated_at)}
                    </td>
                    <td className={tdClass} onClick={(event) => event.stopPropagation()}>
                      <div className="flex justify-end">
                        <RowMenu
                          items={
                            canManage
                              ? [
                                  {
                                    label: "查看详情",
                                    onSelect: () => {
                                      setDetailId(pack.id);
                                      setDetailOpen(true);
                                    },
                                  },
                                  {
                                    label: "编辑",
                                    onSelect: () => {
                                      setDetailId(pack.id);
                                      setDetailOpen(true);
                                    },
                                  },
                                  {
                                    label: "删除",
                                    tone: "danger" as const,
                                    onSelect: () => setPendingDelete(pack),
                                  },
                                ]
                              : [
                                  {
                                    label: "查看详情",
                                    onSelect: () => {
                                      setDetailId(pack.id);
                                      setDetailOpen(true);
                                    },
                                  },
                                ]
                          }
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <SkillPackDetailSheet
        packId={detailId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        canManage={canManage}
        onEdit={(pack) => {
          setEditing(pack);
          setDetailOpen(false);
          setEditorOpen(true);
        }}
        onDeleted={load}
        onChanged={load}
      />

      <SkillPackImportDialog open={importOpen} onOpenChange={setImportOpen} onImported={load} />

      <SkillPackEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        pack={editing}
        onSaved={load}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(next) => (!next ? setPendingDelete(null) : undefined)}
        title="删除技能包"
        description={
          pendingDelete
            ? `确定删除「${pendingDelete.display_name || pendingDelete.name}」吗？包内文件会一并从对象存储中清除。`
            : undefined
        }
        confirmText="删除"
        destructive
        busy={busy}
        onConfirm={() => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setBusy(true);
          void deleteSkillPack(target.id)
            .then(() => {
              toast.success("已删除技能包");
              setPendingDelete(null);
              return load();
            })
            .catch((err) => toast.error(err instanceof ApiError ? err.message : "删除失败，请重试"))
            .finally(() => setBusy(false));
        }}
      />
    </div>
  );
}
