"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useAdminBreadcrumbTitle } from "@/components/layout/admin-breadcrumb";
import { useAdminView } from "@/lib/admin-view-state";
import {
  AdminLoading,
  MODEL_ERROR_NOTE_CLASS,
  MODEL_OUTLINE_BUTTON_CLASS,
  MODEL_SELECT_CONTENT_CLASS,
  MODEL_SELECT_ITEM_CLASS,
  Panel,
  tableClass,
  tdClass,
  thClass,
  trClass,
} from "@/components/admin/models/model-ui";
import {
  ApiError,
  AUDIT_CATEGORY_LABEL,
  listSchoolAuditLogs,
  type AuditCategory,
  type AuditList,
  type AuditLog,
} from "@/lib/school-audit-admin";

const PAGE_SIZE = 20;

type AuditFilters = {
  category?: AuditCategory;
  actorId?: number;
  startDate?: string;
  endDate?: string;
  page?: number;
};

const CATEGORY_TABS: Array<{ value?: AuditCategory; label: string }> = [
  { value: undefined, label: "全部类别" },
  { value: "role_permission", label: "角色权限" },
  { value: "resource_config", label: "资源配置" },
  { value: "open_scope", label: "开放范围" },
];

const FILTER_TRIGGER_CLASS =
  "h-9 w-auto min-w-[124px] rounded-full border border-[#DFE8E2] bg-white px-3.5 text-[13px] font-medium text-[#172A24] shadow-[0_1px_2px_rgba(23,42,36,0.04)] transition-all hover:border-[#C9D8CF] hover:bg-[#F8FBF9] data-[state=open]:border-[#2C6B56] data-[state=open]:bg-white data-[state=open]:ring-2 data-[state=open]:ring-[#2C6B56]/15 dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-100 dark:hover:border-white/20 dark:hover:bg-white/[0.07] dark:data-[state=open]:border-[#4A8A70] dark:data-[state=open]:bg-white/[0.06] dark:data-[state=open]:ring-[#4A8A70]/20";

const DATE_INPUT_CLASS =
  "h-9 w-[128px] min-w-0 rounded-[10px] border border-[#DFE8E2] bg-[#F8FAF9] px-2.5 text-[12px] text-[#172A24] outline-none transition-colors focus:border-[#2C6B56] focus:bg-white focus:ring-2 focus:ring-[#2C6B56]/15 dark:border-white/10 dark:bg-white/[0.04] dark:text-stone-100 dark:[color-scheme:dark]";

type TimePresetKey = "all" | "today" | "7d" | "30d";

const TIME_PRESETS: Array<{ key: TimePresetKey; label: string; days: number }> = [
  { key: "all", label: "全部时间", days: 0 },
  { key: "today", label: "今天", days: 1 },
  { key: "7d", label: "近 7 天", days: 7 },
  { key: "30d", label: "近 30 天", days: 30 },
];

function dateText(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function presetRange(key: TimePresetKey): { start?: string; end?: string } {
  const config = TIME_PRESETS.find((item) => item.key === key);
  if (!config || config.days <= 0) return {};
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - (config.days - 1));
  return { start: dateText(start), end: dateText(end) };
}

function activeTimePreset(filters: AuditFilters): TimePresetKey | "custom" {
  if (!filters.startDate && !filters.endDate) return "all";
  for (const preset of TIME_PRESETS) {
    if (preset.key === "all") continue;
    const range = presetRange(preset.key);
    if (range.start === filters.startDate && range.end === filters.endDate) {
      return preset.key;
    }
  }
  return "custom";
}

function timeRangeLabel(filters: AuditFilters): string {
  const preset = activeTimePreset(filters);
  if (preset !== "custom") {
    return TIME_PRESETS.find((item) => item.key === preset)?.label ?? "全部时间";
  }
  if (filters.startDate && filters.endDate) {
    return `${filters.startDate} 至 ${filters.endDate}`;
  }
  if (filters.startDate) return `${filters.startDate} 起`;
  if (filters.endDate) return `截至 ${filters.endDate}`;
  return "全部时间";
}

const CATEGORY_TONE: Record<AuditCategory, string> = {
  role_permission:
    "border-[#D6E4DC] bg-[#EAF3EE] text-[#17654E] dark:border-[#2C6B56]/30 dark:bg-[#2C6B56]/15 dark:text-[#BFD1CA]",
  resource_config:
    "border-[#DCE8F0] bg-[#EDF4F9] text-[#245A7A] dark:border-sky-500/25 dark:bg-sky-500/10 dark:text-sky-300",
  open_scope:
    "border-[#E9E1D2] bg-[#F8F3E8] text-[#7A5A22] dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300",
};

function isCategory(value: string | null): value is AuditCategory {
  return value === "role_permission" || value === "resource_config" || value === "open_scope";
}

function isDateText(value: string | null): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function parseFilters(params: URLSearchParams): AuditFilters {
  const categoryRaw = params.get("category");
  const actorRaw = Number(params.get("actor") || "");
  const pageRaw = Number(params.get("page") || "");
  const startDate = params.get("start_date");
  const endDate = params.get("end_date");
  return {
    ...(isCategory(categoryRaw) ? { category: categoryRaw } : {}),
    ...(Number.isInteger(actorRaw) && actorRaw > 0 ? { actorId: actorRaw } : {}),
    ...(isDateText(startDate) ? { startDate } : {}),
    ...(isDateText(endDate) ? { endDate } : {}),
    ...(Number.isInteger(pageRaw) && pageRaw > 1 ? { page: pageRaw } : {}),
  };
}

function serializeFilters(filters: AuditFilters): Record<string, string | undefined> {
  return {
    category: filters.category,
    actor: filters.actorId ? String(filters.actorId) : undefined,
    start_date: filters.startDate,
    end_date: filters.endDate,
    page: filters.page && filters.page > 1 ? String(filters.page) : undefined,
  };
}

function hasFilters(filters: AuditFilters): boolean {
  return Boolean(filters.category || filters.actorId || filters.startDate || filters.endDate);
}

function formatTime(value: string) {
  if (!value) return "—";
  return value.replace("T", " ").slice(0, 19);
}

function PageHeading() {
  return (
    <div>
      <h1 className="text-[28px] font-bold leading-9 text-[#172A24] dark:text-stone-100">
        管理审计
      </h1>
      <p className="mt-1 text-[13px] leading-5 text-[#556861] dark:text-stone-400">
        本校角色权限、资源配置与开放范围的变更记录。
      </p>
    </div>
  );
}

function ErrorPanel({
  message,
  onRetry,
  retrying,
}: {
  message: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div className="p-4 sm:p-[18px]">
      <div
        className={cn(
          "flex flex-wrap items-start gap-2 rounded-[10px] border px-3.5 py-3 text-[13px]",
          MODEL_ERROR_NOTE_CLASS,
        )}
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 break-words">{message}</span>
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="shrink-0 font-medium underline underline-offset-2 disabled:cursor-wait disabled:opacity-70"
        >
          {retrying ? "重试中…" : "重试"}
        </button>
      </div>
    </div>
  );
}

function NoAccess({ message }: { message: string }) {
  return (
    <Panel>
      <div className="flex items-start gap-3 p-4 sm:p-[18px]">
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#EAF3EE] text-[#17654E] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]"
          aria-hidden
        >
          <ShieldAlert className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-[#172A24] dark:text-stone-100">
            无查询权限
          </p>
          <p className="mt-1 text-[13px] leading-[1.8] text-[#556861] dark:text-stone-300">
            {message}
          </p>
        </div>
      </div>
    </Panel>
  );
}

export function AuditAdmin() {
  const [view, setView] = useAdminView<AuditFilters>({}, parseFilters, serializeFilters);
  const [data, setData] = useState<AuditList | null>(null);
  const [loading, setLoading] = useState(true);
  const [settledQueryKey, setSettledQueryKey] = useState("");
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryNotice, setRetryNotice] = useState("");
  const [listRefreshKey, setListRefreshKey] = useState(0);
  const [timeOpen, setTimeOpen] = useState(false);
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [timePosition, setTimePosition] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const timeRef = useRef<HTMLDivElement>(null);
  const timeTriggerRef = useRef<HTMLButtonElement>(null);
  const timePopoverRef = useRef<HTMLDivElement>(null);

  useAdminBreadcrumbTitle(["管理审计"]);

  const currentPage = view.page ?? 1;
  const queryKey = useMemo(
    () =>
      JSON.stringify({
        category: view.category ?? "",
        actorId: view.actorId ?? 0,
        startDate: view.startDate ?? "",
        endDate: view.endDate ?? "",
        page: currentPage,
      }),
    [view.category, view.actorId, view.startDate, view.endDate, currentPage],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    if (!retrying) setForbidden(false);
    listSchoolAuditLogs({
      ...view,
      page: currentPage,
      pageSize: PAGE_SIZE,
    })
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setForbidden(false);
        if (retrying) setRetryNotice("重试成功");
      })
      .catch((cause) => {
        if (cancelled) return;
        if (cause instanceof ApiError && cause.status === 403) {
          setForbidden(true);
          setData(null);
        } else {
          setError(cause instanceof Error && cause.message ? cause.message : "审计查询失败，请稍后重试");
        }
      })
      .finally(() => {
        if (cancelled) return;
        setSettledQueryKey(queryKey);
        setLoading(false);
        setRetrying(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, listRefreshKey]);

  useEffect(() => {
    if (!retryNotice) return;
    const timer = window.setTimeout(() => setRetryNotice(""), 2500);
    return () => window.clearTimeout(timer);
  }, [retryNotice]);

  useEffect(() => {
    if (!timeOpen) return;
    const updatePosition = () => {
      const rect = timeTriggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 24);
      const left = Math.min(
        Math.max(12, rect.right - width),
        window.innerWidth - width - 12,
      );
      const estimatedHeight = 340;
      let top = rect.bottom + 8;
      if (top + estimatedHeight > window.innerHeight - 12) {
        top = Math.max(12, rect.top - estimatedHeight - 8);
      }
      setTimePosition({ top, left, width });
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !timeRef.current?.contains(target) &&
        !timePopoverRef.current?.contains(target)
      ) {
        setTimeOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTimeOpen(false);
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [timeOpen]);

  const updateFilters = useCallback(
    (patch: Partial<AuditFilters>) => {
      setView((current) => ({
        ...current,
        ...patch,
        page: patch.page ?? 1,
      }));
    },
    [setView],
  );

  const retryList = () => {
    setRetrying(true);
    setRetryNotice("");
    setError("");
    setListRefreshKey((value) => value + 1);
  };

  const clearFilters = () => {
    setTimeOpen(false);
    setView({});
  };

  const toggleTimePicker = () => {
    if (!timeOpen) {
      setDraftStart(view.startDate ?? "");
      setDraftEnd(view.endDate ?? "");
    }
    setTimeOpen((current) => !current);
  };

  const selectPreset = (key: TimePresetKey) => {
    const range = presetRange(key);
    setTimeOpen(false);
    updateFilters({
      startDate: range.start,
      endDate: range.end,
    });
  };

  const draftInvalid = Boolean(draftStart && draftEnd && draftStart > draftEnd);
  const applyCustomRange = () => {
    if (draftInvalid || (!draftStart && !draftEnd)) return;
    setTimeOpen(false);
    updateFilters({
      startDate: draftStart || undefined,
      endDate: draftEnd || undefined,
    });
  };

  const selectedPreset = activeTimePreset(view);
  const timeLabel = timeRangeLabel(view);

  const actors = useMemo(() => {
    if (!data?.actors) return [];
    if (view.actorId && !data.actors.some((actor) => actor.id === view.actorId)) {
      return [...data.actors, { id: view.actorId, name: `用户 ${view.actorId}` }];
    }
    return data.actors;
  }, [data?.actors, view.actorId]);

  const items: AuditLog[] = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pending = loading || retrying || settledQueryKey !== queryKey;
  const showEmpty = !pending && !error && !forbidden && items.length === 0;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeading />

      {forbidden ? (
        <NoAccess message="当前账号无权查询本校管理审计记录，请联系学校管理员调整权限。" />
      ) : (
        <Panel>
          <div className="flex flex-col gap-3 border-b border-[#EAEFEC] p-4 sm:p-[18px] dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="审计类别"
                className="flex flex-wrap items-center gap-1 rounded-xl bg-[#F4F8F6] p-1 dark:bg-white/[0.04]"
              >
                {CATEGORY_TABS.map((tab) => {
                  const active = view.category === tab.value;
                  return (
                    <button
                      key={tab.label}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => updateFilters({ category: tab.value })}
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                        active
                          ? "bg-white text-[#17654E] shadow-sm dark:bg-[#203a31] dark:text-[#BFD1CA]"
                          : "text-[#556861] hover:text-[#172A24] dark:text-stone-400 dark:hover:text-stone-100",
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div ref={timeRef} className="relative">
                  <button
                    ref={timeTriggerRef}
                    type="button"
                    aria-label="操作时间筛选"
                    aria-haspopup="dialog"
                    aria-expanded={timeOpen}
                    data-state={timeOpen ? "open" : "closed"}
                    onClick={toggleTimePicker}
                    className={cn(
                      FILTER_TRIGGER_CLASS,
                      "inline-flex items-center justify-between gap-2",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <CalendarDays
                        className="h-3.5 w-3.5 shrink-0 text-[#17654E] dark:text-[#BFD1CA]"
                        aria-hidden
                      />
                      <span className="max-w-[220px] truncate">{timeLabel}</span>
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 text-[#7A8B84] transition-transform duration-200 dark:text-stone-400",
                        timeOpen && "rotate-180",
                      )}
                      aria-hidden
                    />
                  </button>

                  {timeOpen && timePosition
                    ? createPortal(
                        <div
                          ref={timePopoverRef}
                          role="dialog"
                          aria-label="选择操作时间"
                          style={{
                            top: timePosition.top,
                            left: timePosition.left,
                            width: timePosition.width,
                          }}
                          className="fixed z-50 max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl border border-[#DFE8E2] bg-white p-2 shadow-[0_18px_44px_-16px_rgba(23,42,36,0.28)] dark:border-white/10 dark:bg-[#111a16] dark:shadow-[0_18px_44px_-16px_rgba(0,0,0,0.7)]"
                        >
                          <div className="px-2 pb-1 pt-1.5 text-[11px] font-medium tracking-wide text-[#7A8B84] dark:text-stone-500">
                        快捷选择
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {TIME_PRESETS.map((preset) => {
                          const active = selectedPreset === preset.key;
                          return (
                            <button
                              key={preset.key}
                              type="button"
                              onClick={() => selectPreset(preset.key)}
                              className={cn(
                                "flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[13px] transition-colors",
                                active
                                  ? "bg-[#EAF3EE] font-semibold text-[#17654E] dark:bg-[#2C6B56]/25 dark:text-[#BFD1CA]"
                                  : "text-[#172A24] hover:bg-[#F5F8F6] dark:text-stone-200 dark:hover:bg-white/[0.06]",
                              )}
                            >
                              <span>{preset.label}</span>
                              {active ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
                            </button>
                          );
                        })}
                      </div>

                      <div className="my-2 h-px bg-[#EAEFEC] dark:bg-white/10" />
                      <div className="px-2 pb-1.5 text-[11px] font-medium tracking-wide text-[#7A8B84] dark:text-stone-500">
                        自定义范围
                      </div>
                      <div className="flex items-end gap-2 px-1">
                        <label className="min-w-0 flex-1">
                          <span className="mb-1 block px-0.5 text-[11px] text-[#7A8B84] dark:text-stone-400">
                            开始
                          </span>
                          <input
                            type="date"
                            aria-label="开始日期"
                            value={draftStart}
                            onChange={(event) => setDraftStart(event.target.value)}
                            className={DATE_INPUT_CLASS}
                          />
                        </label>
                        <span className="pb-2.5 text-[12px] text-[#9AA8A2] dark:text-stone-500">至</span>
                        <label className="min-w-0 flex-1">
                          <span className="mb-1 block px-0.5 text-[11px] text-[#7A8B84] dark:text-stone-400">
                            结束
                          </span>
                          <input
                            type="date"
                            aria-label="结束日期"
                            value={draftEnd}
                            onChange={(event) => setDraftEnd(event.target.value)}
                            className={DATE_INPUT_CLASS}
                          />
                        </label>
                      </div>
                      {draftInvalid ? (
                        <p className="px-2 pt-2 text-[12px] text-[#92382F] dark:text-rose-300">
                          开始日期不能晚于结束日期
                        </p>
                      ) : null}
                      <div className="mt-1 flex items-center justify-between gap-2 px-2 pb-1 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDraftStart("");
                            setDraftEnd("");
                            setTimeOpen(false);
                            updateFilters({
                              startDate: undefined,
                              endDate: undefined,
                            });
                          }}
                          className="text-[12px] text-[#556861] transition-colors hover:text-[#17654E] dark:text-stone-400 dark:hover:text-[#BFD1CA]"
                        >
                          清空
                        </button>
                        <button
                          type="button"
                          disabled={draftInvalid || (!draftStart && !draftEnd)}
                          onClick={applyCustomRange}
                          className="inline-flex h-8 items-center rounded-full bg-[#2C6B56] px-4 text-[12px] font-medium text-white transition-colors hover:bg-[#245A42] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          应用
                        </button>
                      </div>
                        </div>,
                        document.body,
                      )
                    : null}
                </div>

                <Select
                  value={view.actorId ? String(view.actorId) : "all"}
                  onValueChange={(value) =>
                    updateFilters({
                      actorId: value === "all" ? undefined : Number(value),
                    })
                  }
                >
                  <SelectTrigger
                    aria-label="操作者筛选"
                    className={cn(FILTER_TRIGGER_CLASS, "py-0")}
                  >
                    <SelectValue placeholder="全部操作者" />
                  </SelectTrigger>
                  <SelectContent
                    position="popper"
                    sideOffset={8}
                    align="end"
                    className={cn(
                      MODEL_SELECT_CONTENT_CLASS,
                      "min-w-[168px] !rounded-2xl !p-1.5",
                    )}
                  >
                    <SelectItem
                      value="all"
                      className={cn(MODEL_SELECT_ITEM_CLASS, "rounded-[10px] py-2 text-[13px]")}
                    >
                      全部操作者
                    </SelectItem>
                    {actors.map((actor) => (
                      <SelectItem
                        key={actor.id}
                        value={String(actor.id)}
                        className={cn(MODEL_SELECT_ITEM_CLASS, "rounded-[10px] py-2 text-[13px]")}
                      >
                        {actor.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {hasFilters(view) && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={clearFilters}
                    className={cn(
                      MODEL_OUTLINE_BUTTON_CLASS,
                      "h-9 rounded-full px-3.5 text-[13px]",
                    )}
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    清除筛选
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#6b7d76] dark:text-stone-400">
              <span>查询范围</span>
              <span className="inline-flex items-center rounded-full border border-[#DFE8E2] bg-[#F4F8F6] px-2 py-0.5 text-[#17654E] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#BFD1CA]">
                本校
              </span>
              {retrying && <span>正在重新查询…</span>}
              {retryNotice && (
                <span className="text-[#17654E] dark:text-[#BFD1CA]" role="status">
                  {retryNotice}
                </span>
              )}
            </div>
          </div>

          {pending ? (
            <AdminLoading label="正在加载审计记录…" className="min-h-[220px]" />
          ) : error ? (
            <ErrorPanel message={error} onRetry={retryList} retrying={retrying} />
          ) : showEmpty ? (
            <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
              <p className="text-[15px] font-medium text-[#172A24] dark:text-stone-100">
                暂无审计记录
              </p>
              <p className="text-[13px] text-[#556861] dark:text-stone-400">
                {hasFilters(view)
                  ? "当前筛选条件下没有匹配的记录，可以调整或清除筛选后重试。"
                  : "本校暂未产生管理操作记录。"}
              </p>
              {hasFilters(view) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={clearFilters}
                  className={cn(MODEL_OUTLINE_BUTTON_CLASS, "h-9 rounded-[10px] px-3 text-[13px]")}
                >
                  清除筛选
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th className={thClass}>时间</th>
                      <th className={thClass}>操作者</th>
                      <th className={thClass}>类别</th>
                      <th className={thClass}>变更动作</th>
                      <th className={thClass}>对象</th>
                      <th className={thClass}>结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id} className={trClass}>
                        <td className={cn(tdClass, "whitespace-nowrap text-[13px]")}>
                          {formatTime(item.created_at)}
                        </td>
                        <td className={tdClass}>{item.actor_name || `用户 ${item.actor_id}`}</td>
                        <td className={tdClass}>
                          <span
                            className={cn(
                              "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[12px] font-medium",
                              CATEGORY_TONE[item.category] ?? CATEGORY_TONE.resource_config,
                            )}
                          >
                            {item.category_label || AUDIT_CATEGORY_LABEL[item.category] || item.category}
                          </span>
                        </td>
                        <td className={tdClass}>{item.action || "—"}</td>
                        <td className={cn(tdClass, "max-w-[240px] break-words")}>
                          {item.target_name || "—"}
                        </td>
                        <td className={tdClass}>
                          <span
                            className={cn(
                              "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[12px] font-medium",
                              item.result === "失败"
                                ? "border-[#92382F]/20 bg-[#FBEDEC] text-[#92382F] dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300"
                                : "border-[#D6E4DC] bg-[#EAF3EE] text-[#17654E] dark:border-[#2C6B56]/30 dark:bg-[#2C6B56]/15 dark:text-[#BFD1CA]",
                            )}
                          >
                            {item.result || "成功"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {total > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAEFEC] px-4 py-3 text-[12px] text-[#556861] dark:border-white/10 dark:text-stone-400 sm:px-[18px]">
                  <span>
                    共 {total} 条记录{totalPages > 1 ? ` · 第 ${currentPage} / ${totalPages} 页` : ""}
                  </span>
                  {totalPages > 1 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateFilters({ page: Math.max(1, currentPage - 1) })}
                        disabled={currentPage <= 1}
                        className={cn(
                          MODEL_OUTLINE_BUTTON_CLASS,
                          "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-50",
                        )}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                        上一页
                      </button>
                      <button
                        type="button"
                        onClick={() => updateFilters({ page: Math.min(totalPages, currentPage + 1) })}
                        disabled={currentPage >= totalPages}
                        className={cn(
                          MODEL_OUTLINE_BUTTON_CLASS,
                          "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-50",
                        )}
                      >
                        下一页
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </Panel>
      )}
    </div>
  );
}
