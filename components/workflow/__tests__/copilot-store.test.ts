/**
 * AI 编排 store：实时添加节点/连线、最终落图、失败回滚与单次撤销点。
 */
import { beforeEach, describe, expect, it } from "vitest";

import { useWorkflowStore } from "@/components/workflow/store";
import type { GraphDSL, WorkflowDetail } from "@/types/workflow";

function baseWorkflow(): WorkflowDetail {
  return {
    id: 1,
    name: "旧工作流",
    description: "",
    icon: "🧩",
    version: 0,
    revision: 0,
    is_published: false,
    has_unpublished_changes: false,
    created_at: "",
    updated_at: "",
    published_at: null,
    published_graph_dsl: null,
    created_by: 1,
    graph_dsl: {
      version: "1.0",
      nodes: [
        {
          id: "start_1",
          type: "start",
          title: "开始",
          position: { x: 0, y: 0 },
          data: { trigger: "user_input", variables: [] },
        },
      ],
      edges: [],
      features: {},
    },
  } as WorkflowDetail;
}

const finalGraph: GraphDSL = {
  version: "1.0",
  nodes: [
    {
      id: "start_1",
      type: "start",
      title: "开始",
      position: { x: 120, y: 240 },
      data: { trigger: "user_input", variables: [] },
    },
    {
      id: "llm_1",
      type: "llm",
      title: "回答",
      position: { x: 420, y: 240 },
      data: { prompt: "hi" },
    },
    {
      id: "end_1",
      type: "end",
      title: "结束",
      position: { x: 720, y: 240 },
      data: { outputs: [] },
    },
  ],
  edges: [
    { id: "e1", source: "start_1", target: "llm_1", sourceHandle: null },
    { id: "e2", source: "llm_1", target: "end_1", sourceHandle: null },
  ],
  features: {},
};

beforeEach(() => {
  useWorkflowStore.getState().resetCopilot();
  useWorkflowStore.getState().init(baseWorkflow());
});

describe("AI 编排 store", () => {
  it("逐条添加节点/连线并最终替换为服务端图", () => {
    const store = useWorkflowStore.getState();
    store.beginCopilot(9);
    expect(useWorkflowStore.getState().copilotActive).toBe(true);

    useWorkflowStore.getState().applyCopilotMeta({ name: "AI 工作流", icon: "🤖" });
    useWorkflowStore.getState().applyCopilotNode(finalGraph.nodes[1]);
    useWorkflowStore.getState().applyCopilotEdge(finalGraph.edges[0]);
    useWorkflowStore.getState().applyCopilotNode(finalGraph.nodes[2]);
    useWorkflowStore.getState().applyCopilotEdge(finalGraph.edges[1]);

    expect(useWorkflowStore.getState().edges).toHaveLength(2);
    expect(useWorkflowStore.getState().nodes).toHaveLength(3);
    expect(useWorkflowStore.getState().wfName).toBe("AI 工作流");

    useWorkflowStore.getState().finishCopilot(finalGraph, 7);
    const state = useWorkflowStore.getState();
    expect(state.copilotActive).toBe(false);
    expect(state.copilotStatus).toBe("done");
    expect(state.revision).toBe(7);
    expect(state.nodes).toHaveLength(3);
    expect(state.edges).toHaveLength(2);
    expect(state.saveState).toBe("saved");
    // 整个生成只产生一个撤销快照
    expect(state.past).toHaveLength(1);
    expect(state.past[0].nodes.map((n) => n.id)).toEqual(["start_1"]);
  });

  it("失败时恢复生成前快照", () => {
    useWorkflowStore.getState().beginCopilot(10);
    useWorkflowStore.getState().applyCopilotNode(finalGraph.nodes[1]);
    useWorkflowStore.getState().failCopilot("失败了");
    const state = useWorkflowStore.getState();
    expect(state.copilotActive).toBe(false);
    expect(state.copilotStatus).toBe("error");
    // 详情只落在 copilotError 一处：状态行与错误块写同一句话时面板会渲染两遍
    expect(state.copilotError).toBe("失败了");
    expect(state.copilotMessage).not.toBe("失败了");
    expect(state.nodes.map((n) => n.id)).toEqual(["start_1"]);
    expect(state.wfName).toBe("旧工作流");
    expect(state.saveState).toBe("saved");
  });

  it("主动取消走状态行，不写错误块", () => {
    useWorkflowStore.getState().beginCopilot(12);
    useWorkflowStore.getState().failCopilot("已停止生成", "cancelled");
    const state = useWorkflowStore.getState();
    expect(state.copilotStatus).toBe("cancelled");
    expect(state.copilotError).toBeNull();
    expect(state.copilotMessage).toBe("已停止生成");
  });

  it("澄清暂停时解锁画布，不产生错误和撤销点", () => {
    useWorkflowStore.getState().beginCopilot(11);
    useWorkflowStore.getState().pauseCopilot("AI 需要补充信息后才能继续");
    const state = useWorkflowStore.getState();
    expect(state.copilotActive).toBe(false);
    expect(state.copilotStatus).toBe("done");
    expect(state.copilotError).toBeNull();
    expect(state.copilotMessage).toBe("AI 需要补充信息后才能继续");
    expect(state.nodes.map((n) => n.id)).toEqual(["start_1"]);
    expect(state.past).toHaveLength(0);
  });
});
