/**
 * 详情页右下角的导入进度浮层：
 * - 只展示排队 / 处理中的任务，全部完成后不占屏；
 * - 排队任务显示真实 0%，不做「数字自己涨」的假进度；
 * - 「处理记录」入口能把用户带回完整列表。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ImportProgressFloat } from "../import-progress-float";
import type { ImportTask } from "@/types/knowledge";

const mounted: { container: HTMLDivElement; root: Root }[] = [];

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => item.root.unmount());
    item.container.remove();
  }
});

function task(overrides: Partial<ImportTask>): ImportTask {
  return {
    id: 1,
    task_id: "task-1",
    batch_id: "batch-1",
    kb_id: 1,
    filename: "方案.pdf",
    file_size: 1024,
    status: "pending",
    current_stage: "queued",
    progress: 0,
    stage_message: null,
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
    created_at: "2026-11-06T08:00:00Z",
    updated_at: "2026-11-06T08:00:00Z",
    ...overrides,
  };
}

async function render(tasks: ImportTask[], onOpenRecords?: () => void) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ container, root });
  await act(async () => {
    root.render(
      <ImportProgressFloat tasks={tasks} onOpenRecords={onOpenRecords} />,
    );
  });
  return container;
}

describe("ImportProgressFloat", () => {
  it("排队中的任务显示文件名、阶段与真实 0%", async () => {
    const el = await render([task({})]);
    expect(el.textContent).toContain("正在处理 1 个文件");
    expect(el.textContent).toContain("方案.pdf");
    expect(el.textContent).toContain("排队中");
    expect(el.textContent).toContain("0%");
  });

  it("处理中任务显示后端上报的进度", async () => {
    const el = await render([
      task({
        status: "processing",
        current_stage: "parsing",
        progress: 40,
        stage_message: "正在解析正文",
      }),
    ]);
    expect(el.textContent).toContain("正在解析正文");
    expect(el.textContent).toContain("40%");
  });

  it("没有进行中的任务时不渲染", async () => {
    const el = await render([task({ status: "success" })]);
    expect(el.textContent).toBe("");
  });

  it("点「处理记录」回调出去", async () => {
    const onOpenRecords = vi.fn();
    const el = await render([task({})], onOpenRecords);
    const button = Array.from(el.querySelectorAll("button")).find(
      (item) => item.textContent?.trim() === "处理记录",
    );
    expect(button).toBeTruthy();
    await act(async () => button!.click());
    expect(onOpenRecords).toHaveBeenCalledTimes(1);
  });
});
