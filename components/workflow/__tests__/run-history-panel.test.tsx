import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RunHistoryPanel from "@/components/workflow/RunHistoryPanel";
import { getRunLogs, getWorkflowRun, listWorkflowRuns } from "@/lib/api";
import { useWorkflowStore as store } from "@/components/workflow/store";
import type { NodeExecutionLog, WorkflowRun } from "@/types/workflow";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listWorkflowRuns: vi.fn(),
    getWorkflowRun: vi.fn(),
    getRunLogs: vi.fn(),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SPAWN_MESSAGE = "代码还没有开始运行：后端当前以热重载模式（--reload）启动，Windows 下无法执行代码节点";
const SPAWN_SUGGESTION = "这是运行环境的配置限制，与代码逻辑无关：请去掉 --reload 重启后端服务，再重新试运行。";

const failedRun: WorkflowRun = {
  id: 6,
  workflow_id: 1,
  status: "failed",
  trigger: "debug",
  source: "draft",
  elapsed_time: 0.1,
  total_tokens: 0,
  error_message: `节点「代码执行」执行失败：${SPAWN_MESSAGE}`,
  error_node_id: "code_1",
  error_code: "CODE_RUNTIME_ERROR",
  created_at: "2026-10-15 11:10:04",
  inputs: { query: "测试" },
  outputs: null,
  node_executions: [{
    id: 16,
    run_id: 6,
    node_id: "code_1",
    node_type: "code",
    title: "代码执行",
    sequence: 2,
    status: "failed",
    inputs: { query: "测试" },
    outputs: null,
    error_message: null,
    elapsed_time: 0.01,
    total_tokens: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    execution_metadata: null,
    started_at: "2026-10-15 11:10:04",
    finished_at: "2026-10-15 11:10:04",
  }],
};

const failedLog: NodeExecutionLog = {
  id: 26,
  run_id: 6,
  node_id: "code_1",
  node_name: "代码执行",
  node_type: "code",
  sequence: 2,
  status: "failed",
  inputs: { query: "测试" },
  outputs: null,
  error_type: "CODE_RUNTIME_ERROR",
  error_message: SPAWN_MESSAGE,
  stack_trace: "Traceback (most recent call last):\nNotImplementedError",
  error_suggestion: SPAWN_SUGGESTION,
  error_detail: { phase: "spawn_subprocess", language: "python3" },
  execution_time_ms: 10,
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
  retry_count: 0,
  execution_metadata: null,
  step_logs: [],
  started_at: "2026-10-15 11:10:04",
  finished_at: "2026-10-15 11:10:04",
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  store.setState({ ...store.getInitialState(), runStatus: "done" });
  vi.mocked(listWorkflowRuns).mockResolvedValue({ items: [failedRun], total: 1, page: 1, size: 20 });
  vi.mocked(getWorkflowRun).mockResolvedValue(failedRun);
  vi.mocked(getRunLogs).mockResolvedValue([failedLog]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function renderAndExpand() {
  await act(async () => {
    root.render(<RunHistoryPanel workflowId={1} />);
    await Promise.resolve();
  });
  const row = Array.from(container.querySelectorAll("button")).find((el) => el.textContent?.includes("#6"))!;
  await act(async () => {
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
  });
}

describe("运行历史节点诊断", () => {
  it("展开失败运行时展示错误原因、处理建议和原始堆栈", async () => {
    await renderAndExpand();
    expect(getRunLogs).toHaveBeenCalledWith(1, 6);
    expect(container.textContent).toContain("CODE_RUNTIME_ERROR");
    expect(container.textContent).toContain(SPAWN_MESSAGE);
    expect(container.textContent).toContain("与代码逻辑无关");
    expect(container.textContent).toContain("查看原始堆栈");
    expect(container.textContent).toContain("NotImplementedError");
    // 错误码只出现两次（运行行徽标 + 节点诊断标题），正文不再重复拼 [CODE]
    expect(container.textContent?.split("CODE_RUNTIME_ERROR").length).toBe(3);
  });

  it("正文受限时不请求日志、禁用重跑并展示说明", async () => {
    const restricted: WorkflowRun = {
      ...failedRun,
      created_by: 1,
      payload_visible: false,
      inputs: null,
      outputs: null,
      node_executions: failedRun.node_executions?.map((node) => ({
        ...node,
        inputs: null,
        outputs: null,
        error_detail: null,
      })),
    };
    vi.mocked(listWorkflowRuns).mockResolvedValue({ items: [restricted], total: 1, page: 1, size: 20 });
    vi.mocked(getWorkflowRun).mockResolvedValue(restricted);
    const onRerun = vi.fn();
    await act(async () => {
      root.render(<RunHistoryPanel workflowId={1} onRerun={onRerun} />);
      await Promise.resolve();
    });
    const row = Array.from(container.querySelectorAll("button")).find((el) => el.textContent?.includes("#6"))!;
    await act(async () => {
      row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(getRunLogs).not.toHaveBeenCalled();
    expect(container.textContent).toContain("无权查看的知识库或文件");
    const rerun = Array.from(container.querySelectorAll("button")).find((el) => el.textContent?.includes("重跑")) as HTMLButtonElement;
    expect(rerun.disabled).toBe(true);
    expect(onRerun).not.toHaveBeenCalled();
  });
});
