/**
 * 知识图谱预览弹窗（TaskGraphPreviewDialog）的真实数据预览。
 *
 * 目的：让「查看图谱」在页面上的样子可以直接看到。
 * 数据不是编的 —— `kg-payload.json` 是从真 Neo4j 按接口
 * （`GET /knowledge/{kb}/import-tasks/{task}/graph`）的**同一套转换逻辑**导出的，
 * 组件本身也是页面里用的那一个。
 *
 * 桩掉 window.fetch 返回这份 payload：组件挂载时会真打接口，
 * 浏览器里没有后端，不桩就只会停在 loading。
 */
import { createRoot } from "react-dom/client";

import { TaskGraphPreviewDialog } from "@/components/knowledge/task-graph-preview";
import type { ImportTask } from "@/types/knowledge";

const realFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.includes("/import-tasks/") && url.includes("/graph")) {
    const res = await realFetch("./kg-payload.json", init);
    return new Response(await res.text(), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  return realFetch(input, init);
}) as typeof window.fetch;

/** 只填组件真正会读到的字段（task_id / filename），其余按类型补齐 */
const TASK: ImportTask = {
  id: 1,
  task_id: "kg-verify-20261008",
  batch_id: "preview",
  kb_id: 1,
  filename: "软件技术专业核心课程标准.md",
  file_size: 4096,
  status: "success",
  current_stage: "success",
  progress: 100,
  stage_message: "导入完成",
  error_message: null,
  attempt_count: 1,
  markdown_path: null,
  image_paths: [],
  url_source_id: null,
  task_type: "document",
  source_url: null,
  result: null,
  summary: null,
  started_at: null,
  finished_at: null,
  created_at: "2026-10-08T14:00:00",
  updated_at: "2026-10-08T14:00:00",
};

const host = document.getElementById("root");
if (!host) throw new Error("缺少 #root 挂载点");

createRoot(host).render(
  <TaskGraphPreviewDialog kbId={1} task={TASK} onOpenChange={() => undefined} />,
);

/**
 * 结论写进 DOM：数量出来的是「画布上真正画出来的」节点与连线。
 *
 * 每 500ms 刷一次并保留最后一次 —— 一次性 setTimeout 容易在 fitView / 边渲染
 * 完成前取样，量到「连线 0、缩放 1」这种中间态（已经踩过）。
 */
const verdict = document.createElement("div");
verdict.id = "verdict";
verdict.style.cssText =
  "position:fixed;left:8px;bottom:8px;z-index:9999;background:#111;color:#fff;" +
  "padding:6px 10px;font:12px/1.5 monospace;border-radius:6px";
document.body.appendChild(verdict);

function measure() {
  const nodes = document.querySelectorAll(".react-flow__node").length;
  const edges = document.querySelectorAll(".react-flow__edge").length;
  // ReactFlow 把视口写成 transform: translate(x,y) scale(z)
  const viewport = document.querySelector<HTMLElement>(".react-flow__viewport");
  const scale = /scale\(([\d.]+)\)/.exec(viewport?.style.transform ?? "")?.[1] ?? "?";
  const pane = document.querySelector<HTMLElement>(".react-flow");
  const rects = Array.from(
    document.querySelectorAll<HTMLElement>(".react-flow__node"),
  ).map((el) => ({
    x: parseFloat(el.style.transform.match(/translate\(([-\d.]+)px/)?.[1] ?? "0"),
    y: parseFloat(el.style.transform.match(/,\s*([-\d.]+)px\)/)?.[1] ?? "0"),
    w: el.offsetWidth,
    h: el.offsetHeight,
  }));
  const boxW = rects.length
    ? Math.max(...rects.map((r) => r.x + r.w)) - Math.min(...rects.map((r) => r.x))
    : 0;
  const boxH = rects.length
    ? Math.max(...rects.map((r) => r.y + r.h)) - Math.min(...rects.map((r) => r.y))
    : 0;
  const paneW = pane?.clientWidth ?? 0;
  const paneH = pane?.clientHeight ?? 0;
  const z = Number(scale);
  verdict.textContent =
    `节点 ${nodes} · 连线 ${edges} | 缩放=${scale} | 画布 ${paneW}×${paneH}` +
    ` | 内容 ${boxW.toFixed(0)}×${boxH.toFixed(0)}` +
    ` | 装得下=${boxW * z <= paneW + 1 && boxH * z <= paneH + 1}`;
}

for (let i = 1; i <= 24; i++) setTimeout(measure, i * 500);

// ?zoom=4 点几次放大按钮：整图 fitView 后 74 个节点会缩得很小，
// 放大后能看清单个节点与连线标注（截图用）
const zoom = Number(new URLSearchParams(window.location.search).get("zoom") ?? 0);
if (zoom > 0) {
  setTimeout(() => {
    const btn = document.querySelector<HTMLButtonElement>(
      ".react-flow__controls-zoomin",
    );
    for (let i = 0; i < zoom; i++) btn?.click();
  }, 2000);
}
