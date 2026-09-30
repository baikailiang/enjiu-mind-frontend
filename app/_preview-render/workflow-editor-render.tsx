/**
 * 工作流编辑器整体预览（含顶栏自动保存）。
 *
 * 目的：验证「拖动连线弯折」这个纯视觉操作**有没有污染文档状态**。
 * WorkflowEditor 的自动保存 effect 依赖 `edges`，而拖动会不断产出新的
 * edges 数组 —— 如果它真的标脏/触发保存，这里能数出来。
 *
 * 参数：?drag=1 渲染后自动拖一次抓手
 */
import { createRoot } from "react-dom/client";

import WorkflowEditor from "@/components/workflow/WorkflowEditor";
import { useWorkflowStore } from "@/components/workflow/store";
import type { WorkflowDetail } from "@/types/workflow";

const WORKFLOW = {
  id: 1,
  name: "冒烟工作流",
  description: "",
  icon: "🔧",
  version: 1,
  is_published: true,
  graph_dsl: {
    version: "1.0",
    features: {},
    nodes: [
      { id: "start", type: "start", title: "开始", position: { x: 80, y: 200 }, data: {} },
      { id: "llm", type: "llm", title: "大模型", position: { x: 460, y: 200 }, data: {} },
      { id: "end", type: "end", title: "结束", position: { x: 840, y: 200 }, data: {} },
    ],
    edges: [
      { id: "e1", source: "start", target: "llm", sourceHandle: null },
      { id: "e2", source: "llm", target: "end", sourceHandle: null },
    ],
  },
} as unknown as WorkflowDetail;

// ── 桩 fetch：数一数后端被调了几次 ────────────────────────────────────────
const calls: string[] = [];
const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  calls.push(`${method} ${url.replace(/^.*\/api\/v1/, "")}`);

  let body: unknown = [];
  if (url.includes("/workflows/1") && method === "PUT") body = WORKFLOW;
  else if (url.includes("/workflows/1/versions")) body = [];
  else if (url.includes("/workflows/1")) body = WORKFLOW;

  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}) as typeof window.fetch;

// 记下控制台报错，React 的警告也走 console.error
const consoleErrors: string[] = [];
const origError = console.error;
console.error = (...args: unknown[]) => {
  consoleErrors.push(args.map((a) => String(a)).slice(0, 2).join(" "));
  origError(...args);
};

const host = document.getElementById("root");
if (!host) throw new Error("缺少 #root 挂载点");
createRoot(host).render(
  <div style={{ width: "100%", height: "100vh" }}>
    <WorkflowEditor initialWorkflow={WORKFLOW} />
  </div>,
);

function report(text: string) {
  let box = document.getElementById("verdict");
  if (!box) {
    box = document.createElement("pre");
    box.id = "verdict";
    box.style.cssText =
      "position:fixed;left:0;bottom:0;z-index:99999;margin:0;padding:3px 7px;font:11px monospace;background:#000;color:#0f0;white-space:pre-wrap;max-width:100%";
    document.body.appendChild(box);
  }
  box.textContent = text;
}

/** 顶栏的保存状态文案 */
function saveStateText(): string {
  const header = document.querySelector("header");
  const text = header?.textContent ?? "";
  for (const key of ["已保存", "保存中", "未保存", "保存失败"]) {
    if (text.includes(key)) return key;
  }
  return "（找不到）";
}

const params = new URLSearchParams(window.location.search);
const edit = params.get("edit") === "1";
const canvas = params.get("canvas") === "1";
const globals = params.get("globals") === "1";

/**
 * 验证自动保存的两端：
 * - 什么都不做（不带参数）→ 不应该发出任何请求。
 *   曾经的实现按 `nodes`/`edges` 的数组引用判断改动，而 ReactFlow 挂载时会派发
 *   节点测量（dimensions）变更换新 `nodes` —— 于是「打开一张工作流」会立刻标脏
 *   并真的发一次 PATCH。现在用文档签名判断，这条路径应该是 0 请求。
 * - `?edit=1` 真的改一个字段 → 必须发出一次 PATCH（确认没把自动保存修坏）。
 * - `?globals=1` 改全局变量 → 也必须发出一次 PATCH。
 *   全局变量存在 `features` 里、不在 nodes/edges 上；签名漏掉 features 时，
 *   界面会显示「未保存」但自动保存永不触发，离开页面即丢失。
 * - `?canvas=1` 检查画布：连线渲染正常、抓手已随弯折功能一起移除、
 *   顶栏「直线 / 曲线」切换仍然有效。
 */
setTimeout(() => {
  const before = calls.length;
  const stateBefore = saveStateText();

  if (globals) {
    useWorkflowStore.getState().setGlobalVariables([
      { name: "g_qa", type: "string", required: false, description: "验证用" },
    ] as never);
    setTimeout(() => {
      report(
        `改全局变量后 保存态=${saveStateText()} | 请求数=${calls.length}（改前 ${before}）| 请求：${calls.join(" , ")} | console.error=${consoleErrors.length}`,
      );
    }, 3000);
    return;
  }

  if (canvas) {
    const paths = Array.from(document.querySelectorAll(".react-flow__edge-path"));
    const beforeD = paths.map((p) => p.getAttribute("d") ?? "");
    const handles = document.querySelectorAll(".wf-bend-handle").length;

    // 点「曲线」，看路径是否切换成贝塞尔（含 C 命令）
    const curveBtn = Array.from(document.querySelectorAll("button")).find(
      (b) => (b.textContent ?? "").trim() === "曲线",
    );
    curveBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    setTimeout(() => {
      const afterD = Array.from(document.querySelectorAll(".react-flow__edge-path")).map(
        (p) => p.getAttribute("d") ?? "",
      );
      report(
        `连线数=${paths.length} 弯折抓手=${handles}（应为 0） | ` +
          `直线含C=${beforeD.some((d) => d.includes("C"))} → 点「曲线」后含C=${afterD.some((d) => d.includes("C"))} | ` +
          `console.error=${consoleErrors.length}`,
      );
    }, 400);
    return;
  }

  if (edit) {
    useWorkflowStore.getState().setMeta({ name: "改过名字了" });
    setTimeout(() => {
      report(
        `改名后 保存态=${saveStateText()} | 请求数=${calls.length}（改名前 ${before}）| 请求：${calls.join(" , ")} | console.error=${consoleErrors.length}`,
      );
    }, 3000);
    return;
  }

  report(
    `渲染完成 | 保存态=${stateBefore} | 请求数=${before} | 请求：${calls.join(" , ")} | console.error=${consoleErrors.length}`,
  );
}, canvas ? 3200 : 1500);
