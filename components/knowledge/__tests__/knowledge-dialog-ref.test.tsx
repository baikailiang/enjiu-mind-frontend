/**
 * 复现「Function components cannot be given refs」警告。
 *
 * 这个警告是开发模式下由 React 打进 console.error 的，Next 会因此弹错误遮罩，
 * 所以必须定位到具体是哪个组件。这里直接用 createRoot 渲染知识解读弹窗，
 * 捕获渲染期间的 console.error。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    getImportTaskResult: vi.fn().mockResolvedValue({
      task_id: "t1",
      task_type: "document",
      chunk_count: 1,
      vector_count: 1,
      models: [],
      images: [],
      has_markdown: true,
      has_source: false,
      is_transcript: false,
      ocr_items: [],
      warning: null,
      summary: "这是一段知识概览。",
      summary_status: "built",
      summary_error: null,
      artifacts: {},
    }),
    generateImportTaskArtifact: vi.fn(),
    // 弹窗会拉一次「深度思考」模型清单（供产物选择），不限空会走真实 fetch
    listModels: vi.fn().mockResolvedValue({ items: [] }),
  };
});

import { KnowledgeDialog } from "@/components/knowledge/knowledge-dialog";
import type { ImportTask } from "@/types/knowledge";

const TASK: ImportTask = {
  id: 1,
  task_id: "t1",
  batch_id: "b1",
  kb_id: 2,
  filename: "渠道复盘.pdf",
  file_size: 1024,
  status: "success",
  current_stage: "done",
  progress: 100,
  stage_message: null,
  error_message: null,
  attempt_count: 1,
  markdown_path: null,
  image_paths: [],
  url_source_id: null,
  source_url: null,
  canonical_url: null,
  parent_task_id: null,
  task_type: "document",
  result: null,
  summary: "这是一段知识概览。",
  started_at: null,
  finished_at: null,
  created_at: "2026-09-24T00:00:00",
  updated_at: "2026-09-24T00:00:00",
} as unknown as ImportTask;

describe("KnowledgeDialog 渲染", () => {
  let host: HTMLDivElement;
  let errors: string[];

  beforeEach(() => {
    errors = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map((a) => String(a)).join(" "));
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("打开时不产生 ref 警告", async () => {
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <KnowledgeDialog
          kbId={2}
          task={TASK}
          canWrite
          onOpenChange={() => undefined}
        />,
      );
    });

    const refWarnings = errors.filter((e) => e.includes("cannot be given refs"));
    // 打印出来便于定位：有警告时把完整的组件栈打给测试输出
    if (refWarnings.length > 0) {
      console.log("=== ref 警告 ===", refWarnings.join("\n---\n").slice(0, 4000));
    }
    const otherErrors = errors.filter(
      (e) => !e.includes("cannot be given refs") && !e.includes("not wrapped in act"),
    );
    if (otherErrors.length > 0) {
      console.log("=== 其它 console.error ===", otherErrors.join("\n---\n").slice(0, 3000));
    }
    expect(refWarnings).toEqual([]);
  });
});
