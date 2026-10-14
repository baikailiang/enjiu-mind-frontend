/**
 * 对齐待复核弹窗（`AlignmentReviewDialog`）：任务 2 的查询界面。
 *
 * 数据源是 `GET /kgraph/alignment/pending`。这里守住四件事：
 * 1. 打开时按知识库过滤、关着不发请求；
 * 2. 把知识点原文与候选概念（含相似度）摊出来 —— 这是复核的依据；
 * 3. **预留的复核按钮必须禁用**并写明「后期待开发」，不能点下去没反应；
 * 4. 空队列与接口失败都有明确文案。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    getPendingAlignments: vi.fn(),
  };
});

import { ApiError, getPendingAlignments } from "@/lib/api";
import { AlignmentReviewDialog } from "@/components/knowledge/alignment-review-dialog";

const mockedGet = vi.mocked(getPendingAlignments);

/** Radix 弹窗 Portal 到 body，断言要看 document.body */
function bodyText(): string {
  return document.body.textContent ?? "";
}

function findReviewButton(): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll("button")).find((btn) =>
    (btn.textContent ?? "").includes("复核（后期待开发）")
  ) as HTMLButtonElement | undefined;
}

describe("对齐待复核弹窗", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    mockedGet.mockReset();
  });

  it("按知识库过滤拉队列，并列出知识点与候选概念", async () => {
    mockedGet.mockResolvedValue({
      items: [
        {
          id: 1,
          tenant_id: 1,
          kb_id: 7,
          task_id: "t-1",
          text: "Spring全家桶快速上手",
          candidates: [
            { concept_id: "concept-springboot", concept_name: "SpringBoot框架开发", similarity: 0.62 },
            { concept_id: "concept-web-backend", concept_name: "Web后端开发", similarity: 0.58 },
          ],
          status: "pending",
          remark: "",
          created_at: "2026-10-12T17:00:00",
        },
      ],
      total: 1,
      status: "pending",
      limit: 20,
      offset: 0,
    });

    await act(async () => {
      root.render(
        <AlignmentReviewDialog kbId={7} kbName="软件技术" open onOpenChange={() => undefined} />
      );
    });

    expect(mockedGet).toHaveBeenCalledWith({
      kbId: 7,
      status: "pending",
      limit: 20,
      offset: 0,
    });
    expect(bodyText()).toContain("Spring全家桶快速上手");
    expect(bodyText()).toContain("SpringBoot框架开发");
    expect(bodyText()).toContain("0.62");
    expect(bodyText()).toContain("共 1 条待复核");
  });

  it("预留的复核按钮禁用，并写明后期待开发", async () => {
    mockedGet.mockResolvedValue({
      items: [
        {
          id: 1,
          tenant_id: 1,
          kb_id: 7,
          task_id: "t-1",
          text: "知识点",
          candidates: [{ concept_id: "c", concept_name: "概念", similarity: 0.6 }],
          status: "pending",
          remark: "",
          created_at: null,
        },
      ],
      total: 1,
      status: "pending",
      limit: 20,
      offset: 0,
    });

    await act(async () => {
      root.render(
        <AlignmentReviewDialog kbId={7} open onOpenChange={() => undefined} />
      );
    });

    const button = findReviewButton();
    expect(button).toBeTruthy();
    // 预留入口：按钮在，但不可用（后期待开发）
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("title")).toContain("后期待开发");
    // 常驻说明也要有，不能只藏在 title 里
    expect(bodyText()).toContain("后期待开发");
  });

  it("空队列给出明确提示", async () => {
    mockedGet.mockResolvedValue({
      items: [],
      total: 0,
      status: "pending",
      limit: 20,
      offset: 0,
    });
    await act(async () => {
      root.render(
        <AlignmentReviewDialog kbId={7} open onOpenChange={() => undefined} />
      );
    });
    expect(bodyText()).toContain("这个知识库没有待复核的知识点");
  });

  it("接口失败时把原因显示出来", async () => {
    mockedGet.mockRejectedValue(new ApiError("租户上下文缺失", 403));
    await act(async () => {
      root.render(
        <AlignmentReviewDialog kbId={7} open onOpenChange={() => undefined} />
      );
    });
    expect(bodyText()).toContain("租户上下文缺失");
  });

  it("关闭状态下不发请求", async () => {
    await act(async () => {
      root.render(
        <AlignmentReviewDialog kbId={7} open={false} onOpenChange={() => undefined} />
      );
    });
    expect(mockedGet).not.toHaveBeenCalled();
  });
});
