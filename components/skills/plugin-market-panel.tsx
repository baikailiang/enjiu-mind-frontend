"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Package,
  Puzzle,
  Search,
  Server,
} from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  authToken,
  installPlugin,
  listInstalledPlugins,
  listPluginCatalog,
  listPluginEngines,
  listPluginInstallations,
  pluginInstallEventsUrl,
  uninstallPlugin,
} from "@/lib/api";
import { streamSSE } from "@/components/workflow/sse";
import type {
  PluginCard,
  PluginEngine,
  PluginInstallation,
  PluginVersion,
} from "@/types/plugin-market";
import { PLUGIN_DENY_LABELS } from "@/types/plugin-market";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import {
  Chip,
  EmptyState,
  Panel,
  PanelToolbar,
  type ChipTone,
} from "@/components/settings/section-ui";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";

const STATUS_LABELS: Record<string, string> = {
  pending: "等待中",
  installing: "安装中",
  active: "已安装",
  removing: "卸载中",
  removed: "已卸载",
  failed: "失败",
};

const STATUS_TONE: Record<string, ChipTone> = {
  pending: "amber",
  installing: "sky",
  active: "green",
  removing: "amber",
  removed: "gray",
  failed: "rose",
};

const PLUGIN_RISK_TONE: Record<string, ChipTone> = {
  high: "rose",
  medium: "amber",
  low: "green",
};

const PLUGIN_RISK_LABEL: Record<string, string> = {
  high: "高风险",
  medium: "中风险",
  low: "低风险",
};

const STAGE_LABELS: Record<string, string> = {
  pending: "排队中",
  submitting: "提交到引擎",
  precheck: "检查插件源与兼容性",
  checking: "检查安装状态",
  waiting_runs: "等待运行中的任务结束",
  snapshot: "保存安装前快照",
  installing: "安装插件",
  removing: "卸载插件",
  reloading: "重建引擎配置",
  verifying: "校验配置",
  rolling_back: "回滚到操作前状态",
  done: "完成",
  failed: "失败",
};

const STAGE_PROGRESS: Record<string, number> = {
  pending: 5,
  submitting: 15,
  precheck: 25,
  checking: 20,
  waiting_runs: 35,
  snapshot: 45,
  installing: 60,
  removing: 60,
  reloading: 75,
  verifying: 88,
  rolling_back: 70,
  done: 100,
  failed: 100,
};

const TERMINAL = new Set(["active", "failed", "removed"]);

function sourceText(version?: PluginVersion): string {
  const source = version?.source;
  if (!source) return "来源未知";
  if (source.type === "git") {
    return `git：${source.url || ""}${source.commit ? `#${source.commit.slice(0, 8)}` : ""}`;
  }
  return "npm 包（精确版本）";
}

function engineLabel(engine: PluginEngine): string {
  const scope =
    engine.scope === "shared" ? "多租户共用" : engine.scope === "global" ? "全局" : "本租户";
  return `${engine.name}（${scope}）`;
}

function PluginIcon({ icon }: { icon: string }) {
  if (icon) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={icon} alt="" className="h-9 w-9 rounded-lg object-contain" />
    );
  }
  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
      <Package className="h-5 w-5" aria-hidden />
    </span>
  );
}

/**
 * 插件市场面板（技能页的「插件」标签）。
 *
 * 目录全员可读；安装/卸载只对组织管理员开放，且共用引擎时后端会收缩到平台超管。
 * 插件是运行时包，安装会让引擎短暂进入维护态，因此交互上必须显式确认并展示进度。
 */
export function PluginMarketPanel({ canManage }: { canManage: boolean }) {
  const [engines, setEngines] = useState<PluginEngine[] | null>(null);
  const [engineId, setEngineId] = useState<number | null>(null);
  const [catalog, setCatalog] = useState<PluginCard[] | null>(null);
  const [categories, setCategories] = useState<{ id: string; title: string }[]>([]);
  const [installed, setInstalled] = useState<PluginInstallation[]>([]);
  const [history, setHistory] = useState<PluginInstallation[]>([]);
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [detail, setDetail] = useState<PluginCard | null>(null);
  const [version, setVersion] = useState("");
  const [confirm, setConfirm] = useState<"install" | "uninstall" | null>(null);
  const [activeJob, setActiveJob] = useState<PluginInstallation | null>(null);
  const [busy, setBusy] = useState(false);

  const currentEngine = useMemo(
    () => engines?.find((item) => item.instance_id === engineId) ?? null,
    [engines, engineId],
  );
  const installedMap = useMemo(
    () => new Map(installed.map((item) => [item.plugin_name, item])),
    [installed],
  );
  const catalogNames = useMemo(
    () => new Set((catalog ?? []).map((item) => item.name)),
    [catalog],
  );
  const delisted = useMemo(
    () => installed.filter((item) => !catalogNames.has(item.plugin_name)),
    [installed, catalogNames],
  );

  const loadInstalled = useCallback(async (target: number | null) => {
    try {
      const res = await listInstalledPlugins(target);
      setInstalled(
        res.installed.filter((item) =>
          target === null
            ? item.engine_instance_id === null
            : item.engine_instance_id === target,
        ),
      );
    } catch {
      setInstalled([]);
    }
  }, []);

  const loadEngines = useCallback(async () => {
    try {
      const res = await listPluginEngines();
      setEngines(res.engines);
      if (res.engines.length > 0) {
        const preferred =
          res.engines.find((item) => item.can_install) ?? res.engines[0];
        setEngineId(preferred.instance_id);
        await loadInstalled(preferred.instance_id);
      }
    } catch (err) {
      setEngines([]);
      setLoadError(err instanceof ApiError ? err.message : "任务引擎加载失败");
    }
  }, [loadInstalled]);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await listPluginCatalog();
      setCatalog(res.plugins);
      setCategories(res.categories);
    } catch (err) {
      setCatalog([]);
      setLoadError(err instanceof ApiError ? err.message : "插件目录加载失败");
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const res = await listPluginInstallations(10);
      setHistory(res.installations);
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    void loadEngines();
    void loadCatalog();
    void loadHistory();
  }, [loadEngines, loadCatalog, loadHistory]);

  const filtered = useMemo(() => {
    const list = catalog ?? [];
    const kw = keyword.trim().toLowerCase();
    return list.filter((item) => {
      if (category && item.category !== category) return false;
      if (!kw) return true;
      return [item.name, item.title, item.description, item.author]
        .join(" ")
        .toLowerCase()
        .includes(kw);
    });
  }, [catalog, keyword, category]);

  const canOperate = Boolean(canManage && currentEngine?.can_install);
  const denyText = !canManage
    ? "仅组织管理员可安装"
    : currentEngine
      ? PLUGIN_DENY_LABELS[currentEngine.deny_reason] || "当前引擎不可安装插件"
      : "没有可用的任务引擎";

  function openDetail(plugin: PluginCard) {
    setDetail(plugin);
    setVersion(plugin.latest_version || plugin.versions[0]?.version || "");
  }

  async function followJob(record: PluginInstallation) {
    setActiveJob(record);
    let last = record;
    await streamSSE(
      pluginInstallEventsUrl(record.id),
      {
        method: "GET",
        token: authToken(),
        terminal: ["done"],
      },
      {
        onEvent: (event, data) => {
          if (event !== "progress" && event !== "done") return;
          last = { ...last, ...(data as Partial<PluginInstallation>) };
          setActiveJob(last);
        },
        onDone: () => {
          if (last.status === "active") {
            toast.success(`已安装 ${last.plugin_name}@${last.version}`);
          } else if (last.status === "removed") {
            toast.success(`已卸载 ${last.plugin_name}`);
          } else if (last.status === "failed") {
            toast.error(last.message || "操作失败，引擎已恢复原状态");
          }
          void loadInstalled(engineId);
          void loadHistory();
        },
        onError: (err) => {
          toast.error(err.message || "进度连接中断，请刷新查看结果");
        },
      },
    );
  }

  async function doInstall() {
    if (!detail || !currentEngine) return;
    setBusy(true);
    try {
      const record = await installPlugin(detail.name, {
        version: version || detail.latest_version,
        engine_instance_id: currentEngine.instance_id,
      });
      setConfirm(null);
      toast.success("已提交安装，引擎正在准备");
      await followJob(record);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "安装提交失败");
    } finally {
      setBusy(false);
    }
  }

  async function doUninstall() {
    if (!detail || !currentEngine) return;
    setBusy(true);
    try {
      const record = await uninstallPlugin(detail.name, {
        engine_instance_id: currentEngine.instance_id,
      });
      setConfirm(null);
      toast.success("已提交卸载");
      await followJob(record);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "卸载提交失败");
    } finally {
      setBusy(false);
    }
  }

  const installedRecord = detail ? installedMap.get(detail.name) : undefined;
  const running = activeJob && !TERMINAL.has(activeJob.status) ? activeJob : null;
  const recentResult =
    activeJob && TERMINAL.has(activeJob.status) && activeJob.plugin_name === detail?.name
      ? activeJob
      : null;

  const loading = engines === null || catalog === null;

  return (
    <div className="flex flex-col gap-4">
      {loadError ? (
        <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {loadError}
        </p>
      ) : null}

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative w-full max-w-xs">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-stone-500"
                aria-hidden
              />
              <input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="搜索插件名称或功能"
                className="w-full rounded-lg border border-brand-200/70 bg-white/70 py-1.5 pl-8 pr-3 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-brand-500 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
              />
            </div>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="rounded-lg border border-brand-200/70 bg-white/70 px-2.5 py-1.5 text-[13px] text-slate-700 outline-none dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            >
              <option value="">全部分类</option>
              {categories.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </div>
          {engines && engines.length > 1 ? (
            <label className="flex items-center gap-2 text-[12px] text-slate-500 dark:text-stone-400">
              <Server className="h-3.5 w-3.5" aria-hidden />
              安装目标
              <select
                value={engineId ?? ""}
                onChange={(event) => {
                  const next = event.target.value ? Number(event.target.value) : null;
                  setEngineId(next);
                  void loadInstalled(next);
                }}
                className="rounded-lg border border-brand-200/70 bg-white/70 px-2 py-1 text-[12px] text-slate-700 outline-none dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
              >
                {engines.map((engine) => (
                  <option key={`${engine.instance_id ?? "global"}`} value={engine.instance_id ?? ""}>
                    {engineLabel(engine)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </PanelToolbar>

        {loading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-400 dark:text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            加载中
          </div>
        ) : !currentEngine ? (
          <div className="p-4">
            <EmptyState
              icon={<Server className="h-5 w-5" aria-hidden />}
              title="还没有可用的任务引擎"
              description="插件安装到任务引擎。请先在系统设置里绑定任务引擎，或联系平台超管启用全局任务引擎。"
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Puzzle className="h-5 w-5" aria-hidden />}
              title={keyword || category ? "没有匹配的插件" : "暂无可安装的插件"}
              description={
                keyword || category
                  ? "换个关键词或分类试试。"
                  : "插件目录由平台统一审核上架。需要新的运行时能力时，请联系平台管理员。"
              }
            />
          </div>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((plugin) => {
              const record = installedMap.get(plugin.name);
              return (
                <button
                  key={plugin.name}
                  type="button"
                  onClick={() => openDetail(plugin)}
                  className="flex h-full flex-col gap-3 rounded-xl border border-brand-100/80 bg-white/60 p-3.5 text-left transition-colors hover:border-brand-300 hover:bg-white/85 dark:border-white/10 dark:bg-white/5 dark:hover:border-brand-400/40 dark:hover:bg-white/10"
                >
                  <div className="flex items-start gap-3">
                    <PluginIcon icon={plugin.icon} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[14px] font-semibold text-slate-800 dark:text-stone-100">
                          {plugin.title}
                        </span>
                        {record ? (
                          <Chip tone={STATUS_TONE[record.status] ?? "gray"}>
                            {STATUS_LABELS[record.status] ?? record.status}
                          </Chip>
                        ) : null}
                        <Chip tone={PLUGIN_RISK_TONE[plugin.risk] ?? "gray"}>
                          {PLUGIN_RISK_LABEL[plugin.risk] ?? plugin.risk}
                        </Chip>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[12px] leading-5 text-slate-500 dark:text-stone-400">
                        {plugin.description || "暂无描述"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-stone-500">
                    <span>
                      {plugin.category_title || "未分类"} · v{plugin.latest_version || "—"}
                    </span>
                    <span className="font-medium text-brand-600 dark:text-brand-300">
                      {record?.status === "active" ? "已安装" : "查看"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel>
        <PanelToolbar>
          <div className="flex flex-1 items-center gap-2 text-[13px] text-slate-600 dark:text-stone-300">
            安装记录
            <span className="text-[11.5px] text-slate-400 dark:text-stone-500">
              最近 10 次
            </span>
          </div>
        </PanelToolbar>
        {delisted.length ? (
          <div className="border-b border-amber-100/70 bg-amber-50/60 px-3.5 py-2 text-[12px] text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
            已安装但目录已下架：
            {delisted.map((item) => item.plugin_name).join("、")}
          </div>
        ) : null}
        {history.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Package className="h-5 w-5" aria-hidden />}
              title="暂无安装记录"
              description="安装或卸载插件后会在这里留下记录。"
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100/80 dark:divide-white/10">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 text-[12.5px]"
              >
                <span className="font-medium text-slate-700 dark:text-stone-200">
                  {item.plugin_name}
                  {item.version ? `@${item.version}` : ""}
                </span>
                <Chip tone={item.kind === "uninstall" ? "gray" : "sky"}>
                  {item.kind === "uninstall" ? "卸载" : "安装"}
                </Chip>
                <Chip tone={STATUS_TONE[item.status] ?? "gray"}>
                  {STATUS_LABELS[item.status] ?? item.status}
                </Chip>
                <span className="ml-auto text-[11.5px] text-slate-400 dark:text-stone-500">
                  {item.created_at
                    ? new Date(item.created_at).toLocaleString("zh-CN", { hour12: false })
                    : "—"}
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-w-xl">
          {detail ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <PluginIcon icon={detail.icon} />
                  {detail.title}
                </DialogTitle>
                <DialogDescription>
                  {detail.description || "暂无描述"}
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-3 text-[13px] text-slate-600 dark:text-stone-300">
                <div className="flex flex-wrap gap-2">
                  {detail.category_title ? <Chip tone="brand">{detail.category_title}</Chip> : null}
                  {detail.author ? <Chip tone="gray">作者 {detail.author}</Chip> : null}
                  {installedRecord ? (
                    <Chip tone={STATUS_TONE[installedRecord.status] ?? "gray"}>
                      {STATUS_LABELS[installedRecord.status] ?? installedRecord.status}
                    </Chip>
                  ) : null}
                </div>

                <label className="flex items-center gap-2">
                  <span className="text-slate-500 dark:text-stone-400">版本</span>
                  <select
                    value={version}
                    onChange={(event) => setVersion(event.target.value)}
                    disabled={Boolean(installedRecord)}
                    className="rounded-lg border border-brand-200/70 bg-white/70 px-2 py-1 text-[13px] text-slate-700 outline-none disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
                  >
                    {detail.versions.map((item) => (
                      <option key={item.version} value={item.version}>
                        {item.version}
                        {item.engines?.dsh ? `（要求 dsh ${item.engines.dsh}）` : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-500 dark:bg-white/5 dark:text-stone-400">
                  来源：{sourceText(detail.versions.find((item) => item.version === version))}
                  {" · "}目标：{currentEngine ? engineLabel(currentEngine) : "—"}
                </p>

                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-500 dark:bg-white/5 dark:text-stone-400">
                  插件风险：
                  <Chip tone={PLUGIN_RISK_TONE[detail.risk] ?? "gray"}>
                    {PLUGIN_RISK_LABEL[detail.risk] ?? detail.risk}
                  </Chip>
                  <span className="ml-1.5">
                    {detail.risk_reasons.join("；")}
                    {detail.pinned ? " · 版本已锁定" : ""}
                  </span>
                </p>

                <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  安装期间任务引擎进入维护态，新任务会短暂不可用；正在运行的任务会先等待结束。
                </p>

                {running ? (
                  <div className="rounded-lg border border-brand-100 px-3 py-2 dark:border-white/10">
                    <div className="mb-1.5 flex items-center justify-between text-[12px]">
                      <span>{STAGE_LABELS[running.stage] || running.stage}</span>
                      <span className="text-slate-400">
                        {running.kind === "uninstall" ? "卸载" : "安装"}中
                      </span>
                    </div>
                    <Progress value={STAGE_PROGRESS[running.stage] ?? 10} />
                  </div>
                ) : null}

                {recentResult?.status === "failed" ? (
                  <p className="rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
                    {recentResult.message || "上次操作失败，请稍后重试"}
                  </p>
                ) : null}

                {detail.homepage ? (
                  <a
                    href={detail.homepage}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex w-fit items-center gap-1 text-[12px] font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300"
                  >
                    插件主页
                    <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-slate-400 dark:text-stone-500">
                  {canOperate ? "" : denyText}
                </span>
                {installedRecord?.status === "active" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canOperate || busy}
                    title={canOperate ? undefined : denyText}
                    onClick={() => setConfirm("uninstall")}
                  >
                    卸载
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canOperate || busy || Boolean(installedRecord)}
                    title={canOperate ? undefined : denyText}
                    onClick={() => setConfirm("install")}
                  >
                    安装
                  </Button>
                )}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirm === "install"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`安装 ${detail?.title ?? "插件"}？`}
        description={`将把 ${detail?.name}@${version} 安装到「${currentEngine ? engineLabel(currentEngine) : ""}」。安装期间新任务会短暂不可用，失败会自动回滚。`}
        confirmText="确认安装"
        busy={busy}
        onConfirm={() => void doInstall()}
      />

      <ConfirmDialog
        open={confirm === "uninstall"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`卸载 ${detail?.title ?? "插件"}？`}
        description="卸载后依赖该插件的智能体能力会立即失效。卸载期间新任务会短暂不可用。"
        confirmText="确认卸载"
        destructive
        busy={busy}
        onConfirm={() => void doUninstall()}
      />
    </div>
  );
}
