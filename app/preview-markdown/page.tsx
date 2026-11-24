"use client";

/**
 * 开发测试页：查看导入任务解析后的 Markdown。
 *
 * 只用于核对解析效果（标题、表格、图片、转写文本是否还原正确）。
 * 不挂导航、不做业务校验，验收完直接删掉本目录即可。
 */
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Download,
  FileText,
  Loader2,
  RefreshCw,
} from "lucide-react";

import { MarkdownViewer } from "@/components/knowledge/import-task-detail-parts";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  fetchImportTaskImage,
  fetchImportTaskMarkdown,
  getImportTaskResult,
  listImportTasks,
  listKnowledgeBases,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  ImportTask,
  ImportTaskResultDetail,
  KnowledgeBase,
} from "@/types/knowledge";

/** 后端分页上限就是 100，超过会被参数校验拒掉 */
const TASK_LIMIT = 100;

const STATUS_LABEL: Record<string, string> = {
  pending: "排队中",
  processing: "解析中",
  success: "成功",
  failed: "失败",
};

function readQuery(name: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export default function PreviewMarkdownPage() {
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [kbId, setKbId] = useState<number | null>(null);
  const [tasks, setTasks] = useState<ImportTask[]>([]);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ImportTaskResultDetail | null>(null);
  const [markdown, setMarkdown] = useState("");
  const [imageSrcMap, setImageSrcMap] = useState<Record<string, string>>({});
  const [loadingKbs, setLoadingKbs] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [error, setError] = useState("");
  /** 手动刷新计数：解析完成后点一下重新拉取 */
  const [refreshTick, setRefreshTick] = useState(0);

  // 首次进入：拉知识库，并优先选中 URL 里指定的那个
  useEffect(() => {
    let alive = true;
    setLoadingKbs(true);
    listKnowledgeBases({ page_size: 100 })
      .then((res) => {
        if (!alive) return;
        setKbs(res.items);
        const wanted = Number(readQuery("kb"));
        const initial =
          res.items.find((kb) => kb.id === wanted) ?? res.items[0] ?? null;
        setKbId(initial?.id ?? null);
      })
      .catch((err) => {
        if (alive) setError(errorText(err, "加载知识库失败"));
      })
      .finally(() => {
        if (alive) setLoadingKbs(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 切知识库：拉导入任务，默认选中 URL 指定任务或最近一条
  useEffect(() => {
    if (kbId == null) {
      setTasks([]);
      setTaskId(null);
      return;
    }
    let alive = true;
    setLoadingTasks(true);
    setTasks([]);
    setTaskId(null);
    setDetail(null);
    setMarkdown("");
    setImageSrcMap({});
    setError("");

    listImportTasks(kbId, { page_size: TASK_LIMIT })
      .then((res) => {
        if (!alive) return;
        setTasks(res.items);
        const wanted = readQuery("task");
        const initial =
          res.items.find((task) => task.task_id === wanted) ??
          res.items.find((task) => task.markdown_path) ??
          res.items[0] ??
          null;
        setTaskId(initial?.task_id ?? null);
      })
      .catch((err) => {
        if (alive) setError(errorText(err, "加载导入任务失败"));
      })
      .finally(() => {
        if (alive) setLoadingTasks(false);
      });
    return () => {
      alive = false;
    };
  }, [kbId, refreshTick]);

  // 切任务：拉结果详情、Markdown 正文与解析产出的图片
  useEffect(() => {
    if (kbId == null || !taskId) return;
    let alive = true;
    const objectUrls: string[] = [];
    setLoadingDoc(true);
    setDetail(null);
    setMarkdown("");
    setImageSrcMap({});
    setError("");

    (async () => {
      try {
        const result = await getImportTaskResult(kbId, taskId);
        if (!alive) return;
        setDetail(result);

        if (!result.has_markdown) {
          setError("该任务还没有解析出的 Markdown（可能仍在处理中）");
          return;
        }

        const blob = await fetchImportTaskMarkdown(kbId, taskId);
        const text = await blob.text();
        if (alive) setMarkdown(text);

        const imageEntries = await Promise.all(
          result.images.map(async (name, index) => {
            try {
              const imageBlob = await fetchImportTaskImage(kbId, taskId, index);
              const url = URL.createObjectURL(imageBlob);
              if (!alive) {
                URL.revokeObjectURL(url);
                return null;
              }
              objectUrls.push(url);
              return [name, url] as const;
            } catch {
              return null;
            }
          }),
        );
        if (!alive) return;
        setImageSrcMap(
          Object.fromEntries(
            imageEntries.filter(
              (entry): entry is readonly [string, string] => entry != null,
            ),
          ),
        );
      } catch (err) {
        if (alive) setError(errorText(err, "加载解析结果失败"));
      } finally {
        if (alive) setLoadingDoc(false);
      }
    })();

    return () => {
      alive = false;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [kbId, taskId, refreshTick]);

  // 把当前选择写回地址栏，刷新页面仍停在同一个任务
  useEffect(() => {
    if (kbId == null) return;
    const params = new URLSearchParams({ kb: String(kbId) });
    if (taskId) params.set("task", taskId);
    window.history.replaceState(null, "", `?${params.toString()}`);
  }, [kbId, taskId]);

  const selectedTask = useMemo(
    () => tasks.find((task) => task.task_id === taskId) ?? null,
    [tasks, taskId],
  );

  function downloadMarkdown() {
    if (!markdown) return;
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${selectedTask?.filename ?? taskId ?? "parsed"}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="flex h-screen flex-col bg-stone-50 text-slate-800 dark:bg-[#0f1720] dark:text-stone-200">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-brand-100/80 bg-white/80 px-5 py-3 dark:border-white/10 dark:bg-[#16202b]">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
            <FileText className="h-4 w-4" />
          </span>
          <div>
            <h1 className="text-sm font-semibold">解析 Markdown 查看器</h1>
            <p className="text-[11px] text-slate-500 dark:text-stone-400">
              开发测试页 · 验收解析效果用，上线前删除
            </p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-500 dark:text-stone-400">
            知识库
          </label>
          <select
            value={kbId ?? ""}
            onChange={(event) => setKbId(Number(event.target.value) || null)}
            disabled={loadingKbs || kbs.length === 0}
            className="h-8 min-w-44 rounded-md border border-brand-100 bg-white px-2 text-sm outline-none focus:border-brand-400 dark:border-white/10 dark:bg-white/5"
          >
            {kbs.length === 0 && <option value="">暂无知识库</option>}
            {kbs.map((kb) => (
              <option key={kb.id} value={kb.id}>
                {kb.name}（#{kb.id}）
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setRefreshTick((tick) => tick + 1)}
            disabled={kbId == null || loadingTasks || loadingDoc}
          >
            <RefreshCw
              className={cn("mr-1 h-3.5 w-3.5", (loadingTasks || loadingDoc) && "animate-spin")}
            />
            刷新
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={downloadMarkdown}
            disabled={!markdown}
          >
            <Download className="mr-1 h-3.5 w-3.5" />
            下载 .md
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* 任务列表：先选文档，再看解析结果 */}
        <aside className="flex w-80 shrink-0 flex-col border-r border-brand-100/80 bg-white/60 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="flex items-center justify-between border-b border-brand-100/80 px-4 py-2 text-xs text-slate-500 dark:border-white/10 dark:text-stone-400">
            <span>导入任务</span>
            <span className="tabular-nums">{tasks.length}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingTasks ? (
              <div className="flex items-center gap-2 px-4 py-6 text-sm text-slate-500 dark:text-stone-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                加载中…
              </div>
            ) : tasks.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500 dark:text-stone-400">
                该知识库还没有导入任务
              </p>
            ) : (
              <ul className="divide-y divide-brand-100/60 dark:divide-white/5">
                {tasks.map((task) => {
                  const active = task.task_id === taskId;
                  return (
                    <li key={task.task_id}>
                      <button
                        type="button"
                        onClick={() => setTaskId(task.task_id)}
                        className={cn(
                          "w-full px-4 py-3 text-left transition-colors",
                          active
                            ? "bg-brand-50 dark:bg-brand-500/15"
                            : "hover:bg-brand-50/60 dark:hover:bg-white/5",
                        )}
                      >
                        <p className="truncate text-sm font-medium" title={task.filename}>
                          {task.filename}
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-stone-400">
                          <span
                            className={cn(
                              task.status === "success" && "text-emerald-600 dark:text-emerald-400",
                              task.status === "failed" && "text-red-500 dark:text-red-400",
                            )}
                          >
                            {STATUS_LABEL[task.status] ?? task.status}
                          </span>
                          <span>{task.task_type}</span>
                          {typeof task.result?.chunk_count === "number" && (
                            <span>{task.result.chunk_count} 块</span>
                          )}
                          {!task.markdown_path && <span>无 markdown</span>}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* 解析结果 */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-brand-100/80 bg-white/40 px-5 py-2.5 text-xs text-slate-500 dark:border-white/10 dark:bg-white/[0.02] dark:text-stone-400">
            <span className="max-w-[40%] truncate font-medium text-slate-700 dark:text-stone-200">
              {selectedTask?.filename ?? "未选择任务"}
            </span>
            {selectedTask && (
              <>
                <span className="font-mono text-[11px]">{selectedTask.task_id}</span>
                <span>{detail?.is_transcript ? "转写文本" : "解析 Markdown"}</span>
                {detail?.chunk_count != null && <span>{detail.chunk_count} 块</span>}
                {detail?.vector_count != null && <span>{detail.vector_count} 向量</span>}
                {detail != null && <span>{detail.images.length} 张图片</span>}
                {detail?.models.map((model) => (
                  <span key={`${model.purpose}-${model.model}`}>
                    {model.purpose}: {model.model}
                  </span>
                ))}
              </>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {error && (
              <div
                className="mb-3 flex items-start gap-2 rounded-xl border border-red-200/80 bg-red-50/70 p-3 text-sm text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {loadingDoc ? (
              <div className="flex items-center gap-2 px-2 py-8 text-sm text-slate-500 dark:text-stone-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在读取解析结果…
              </div>
            ) : markdown ? (
              <MarkdownViewer
                text={markdown}
                imageSrcMap={imageSrcMap}
                preserveLineBreaks={Boolean(detail?.is_transcript)}
              />
            ) : (
              !error && (
                <p className="px-2 py-8 text-sm text-slate-500 dark:text-stone-400">
                  从左侧选择一个导入任务查看解析结果。
                </p>
              )
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
