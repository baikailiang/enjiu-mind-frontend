import { describe, expect, it } from "vitest";

import {
  buildLegacyTimelineBlocks,
  groupTimelineTools,
  normalizeTimelineBlocks,
  previewSummary,
  type TimelineBlock,
  type TimelineTool,
} from "@/components/tasks/task-timeline";

function tool(overrides: Partial<TimelineTool> = {}): TimelineTool {
  return {
    id: "t1",
    name: "pwsh",
    status: "done",
    ...overrides,
  };
}

describe("normalizeTimelineBlocks", () => {
  it("合并连续生命周期块，保留最新阶段和总耗时区间", () => {
    const blocks: TimelineBlock[] = [
      {
        kind: "lifecycle",
        id: "l1",
        phase: "queued",
        startedAt: "2026-11-16T10:00:00Z",
      },
      {
        kind: "lifecycle",
        id: "l2",
        phase: "runtime_ready",
        startedAt: "2026-11-16T10:00:05Z",
      },
    ];
    expect(normalizeTimelineBlocks(blocks)).toEqual([
      {
        kind: "lifecycle",
        id: "l1",
        phase: "runtime_ready",
        startedAt: "2026-11-16T10:00:00Z",
        endedAt: null,
      },
    ]);
  });

  it("丢弃空旁白，旁白会切断工具分组", () => {
    const blocks: TimelineBlock[] = [
      { kind: "narration", id: "n0", text: "   ", source: "model" },
      {
        kind: "tool_group",
        id: "g1",
        tools: [tool({ id: "t1" })],
      },
      { kind: "narration", id: "n1", text: "先检查文件。", source: "model" },
      {
        kind: "tool_group",
        id: "g2",
        tools: [tool({ id: "t2" })],
      },
    ];
    expect(normalizeTimelineBlocks(blocks).map((block) => block.kind)).toEqual([
      "tool_group",
      "narration",
      "tool_group",
    ]);
  });
});

describe("previewSummary", () => {
  it("跳过前导空行和 PowerShell 表头，取第一条数据", () => {
    const summary =
      "\nName             Length\n----             ------\n_tmp             12\nbuild_x.py       20";
    expect(previewSummary(summary)).toBe("_tmp             12");
  });

  it("普通多行输出取第一条非空内容并 trim", () => {
    expect(previewSummary("\n  第一行结果  \n第二行")).toBe("第一行结果");
  });

  it("Traceback 给出可读提示", () => {
    expect(
      previewSummary("Traceback (most recent call last):\n  File ..."),
    ).toBe("执行失败，展开查看详情");
  });
});

describe("groupTimelineTools", () => {
  it("连续工具全部合并，不再只合并 shell", () => {
    const groups = groupTimelineTools([
      tool({ id: "p1", name: "pwsh", status: "done", duration: "1.2s" }),
      tool({ id: "w1", name: "web_search", status: "done", duration: "0.8s" }),
      tool({ id: "p2", name: "pwsh", status: "failed", duration: "0.5s" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].tools.map((item) => item.id)).toEqual(["p1", "w1", "p2"]);
    expect(groups[0].status).toBe("failed");
    expect(groups[0].duration).toBe("2.5s");
  });
});

describe("buildLegacyTimelineBlocks", () => {
  it("旧任务按旁白在前、工具组在后兼容展示", () => {
    const blocks = buildLegacyTimelineBlocks(
      [tool({ id: "t1", name: "kb_search" })],
      ["先检索资料。"],
    );
    expect(blocks.map((block) => block.kind)).toEqual(["narration", "tool_group"]);
  });

  it("没有过程内容时返回空时间线", () => {
    expect(buildLegacyTimelineBlocks([], [])).toEqual([]);
  });
});
