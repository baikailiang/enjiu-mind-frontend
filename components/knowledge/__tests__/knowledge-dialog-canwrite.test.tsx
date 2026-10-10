/**
 * 只读成员（viewer）在知识解读弹窗里的入口收敛。
 *
 * 起因：只读成员点进知识库详情后，仍能在导入结果里点「生成知识总结 / 知识图解 /
 * 思维导图」—— 每次都真的调大模型、真的花 Token，与「只读」自相矛盾。
 *
 * 两端一起拦：
 * - 后端：`POST .../artifacts/{kind}` 与 `.../artifacts/{kind}/stream` 补了
 *   `can_write_kb` 判定，无权限直接 403（见 tests/test_tenant_permissions.py
 *   的角色矩阵用例）；
 * - 前端：本文件守住 `canWrite=false` 时不给生成入口，避免「点下去才发现 403」。
 *
 * 注意：这里的 mock 实现**不能**被 `vi.restoreAllMocks()` 清掉 —— 那是另一个
 * 测试文件踩过的坑（模块级 `vi.fn()` 的实现会被一并重置，第二次用例就变成
 * `undefined.then`）。所以 afterEach 只还原自己建的 console 间谍。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    // 结果详情：不带任何已生成的产物 → 三个面板都落在「还没生成」的空状态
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
    listModels: vi.fn().mockResolvedValue({ items: [] }),
    generateImportTaskArtifact: vi.fn(),
  };
});

import { KnowledgeDialog } from "@/components/knowledge/knowledge-dialog";
import type { ImportTask } from "@/types/knowledge";

const TASK = {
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

describe("KnowledgeDialog 的内容写权限（canWrite）", () => {
  let host: HTMLDivElement;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    // 只静音输出，不依赖它的失败断言
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
    document.body.innerHTML = "";
  });

  /**
   * 渲染 → 等详情回来 → 切到「知识总结」页签。
   *
   * 注意查的是 `document.body` 而不是 `host`：Radix 的 DialogContent 默认走
   * portal，挂到 body 下，`host` 里只有那个空壳容器。
   */
  async function renderOnSummaryTab(canWrite: boolean): Promise<void> {
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <KnowledgeDialog
          kbId={2}
          task={TASK}
          canWrite={canWrite}
          onOpenChange={() => undefined}
        />,
      );
    });

    const tab = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ).find((el) => el.textContent?.includes("知识总结"));
    expect(tab, "详情加载后应出现「知识总结」页签").toBeTruthy();
    await act(async () => {
      tab!.click();
    });
  }

  /**
   * 「生成知识总结」按钮。
   *
   * 用精确匹配而不是 `textContent.includes` —— 只读提示文案里也有「还没有生成
   * 知识总结」，按子串判会永远为真。
   */
  function generateButtons(): HTMLButtonElement[] {
    return Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).filter(
      (b) => b.textContent?.trim() === "生成知识总结",
    );
  }

  it("只读成员没有「生成知识总结」入口，只看到只读提示", async () => {
    await renderOnSummaryTab(false);
    expect(document.body.textContent).toContain(
      "你对该知识库只有查看权限，无法生成内容。",
    );
    expect(generateButtons()).toHaveLength(0);
  });

  it("可编辑成员仍能看到「生成知识总结」", async () => {
    await renderOnSummaryTab(true);
    expect(generateButtons()).toHaveLength(1);
    expect(document.body.textContent).not.toContain("你对该知识库只有查看权限");
  });
});
