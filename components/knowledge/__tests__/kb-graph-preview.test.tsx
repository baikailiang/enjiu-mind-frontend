/**
 * 整库图谱弹窗（`KbGraphPreviewDialog`）：任务 5 的界面入口。
 *
 * 数据源是 `GET /knowledge/{kb}/graph`（整个知识库的子图），与任务级弹窗
 * （`GET .../import-tasks/{task}/graph`）共用同一套画布渲染。这里守住三件事：
 * 1. 打开时按知识库 id 拉数据、关着不发请求（避免每次渲染都打接口）；
 * 2. 空库给明确提示，而不是一张让人以为是 bug 的空白画布；
 * 3. 接口失败把后端给的原因显示出来（图库连不上是 503，不是「加载失败」一句糊过去）。
 *
 * 画布本身（ReactFlow）在 jsdom 里渲染不出来，所以用例只覆盖空态与错误态 ——
 * 这两条恰好是最需要文字反馈的分支。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    getKbGraph: vi.fn(),
  };
});

import { ApiError, getKbGraph } from "@/lib/api";
import { KbGraphPreviewDialog } from "@/components/knowledge/task-graph-preview";

const mockedGetKbGraph = vi.mocked(getKbGraph);

/** Radix 弹窗 Portal 到 body，所以断言要看 document.body 而不是容器 */
function bodyText(): string {
  return document.body.textContent ?? "";
}

describe("整库图谱弹窗", () => {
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
    mockedGetKbGraph.mockReset();
  });

  it("打开时按知识库 id 拉整库子图，空库给出明确提示", async () => {
    mockedGetKbGraph.mockResolvedValue({ kb_id: 7, nodes: [], edges: [] });
    await act(async () => {
      root.render(
        <KbGraphPreviewDialog
          kbId={7}
          kbName="软件技术"
          open
          onOpenChange={() => undefined}
        />
      );
    });

    expect(mockedGetKbGraph).toHaveBeenCalledWith(7);
    expect(bodyText()).toContain("软件技术");
    expect(bodyText()).toContain("这个知识库还没有图谱数据");
  });

  it("接口失败时把后端给的原因显示出来", async () => {
    mockedGetKbGraph.mockRejectedValue(
      new ApiError("图存储暂不可用：连接超时", 503)
    );
    await act(async () => {
      root.render(
        <KbGraphPreviewDialog
          kbId={7}
          open
          onOpenChange={() => undefined}
        />
      );
    });

    expect(bodyText()).toContain("图存储暂不可用：连接超时");
  });

  it("关闭状态下不发请求", async () => {
    await act(async () => {
      root.render(
        <KbGraphPreviewDialog
          kbId={7}
          open={false}
          onOpenChange={() => undefined}
        />
      );
    });

    expect(mockedGetKbGraph).not.toHaveBeenCalled();
  });
});
