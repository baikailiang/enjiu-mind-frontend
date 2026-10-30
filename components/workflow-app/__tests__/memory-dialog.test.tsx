/**
 * 「我的记忆」管理弹窗：列表渲染、编辑保存、删除确认。
 *
 * 重点守两件事：
 * 1. 记忆的类别 / 待确认 / 实体都要能在界面上看懂；
 * 2. 修改和删除都必须走真实接口，并在成功后重新拉取列表。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listWorkflowAppMemories = vi.fn();
const updateWorkflowAppMemory = vi.fn();
const deleteWorkflowAppMemory = vi.fn();
const resolveWorkflowAppMemoryConflict = vi.fn();

vi.mock("@/lib/api", () => ({
  ApiError: class ApiError extends Error {
    status = 0;
  },
  listWorkflowAppMemories: (...args: unknown[]) => listWorkflowAppMemories(...args),
  updateWorkflowAppMemory: (...args: unknown[]) => updateWorkflowAppMemory(...args),
  deleteWorkflowAppMemory: (...args: unknown[]) => deleteWorkflowAppMemory(...args),
  resolveWorkflowAppMemoryConflict: (...args: unknown[]) =>
    resolveWorkflowAppMemoryConflict(...args),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { MemoryDialog } from "@/components/workflow-app/memory-dialog";

const body = () => document.body.textContent ?? "";

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function clickByText(text: string) {
  const button = Array.from(document.querySelectorAll("button")).find((item) =>
    (item.textContent ?? "").includes(text),
  );
  if (!button) throw new Error(`找不到按钮：${text}`);
  return button;
}

describe("MemoryDialog", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    listWorkflowAppMemories.mockResolvedValue([
      {
        id: "m1",
        content: "用户是负责人才培养方案的老师",
        type: "profile",
        type_label: "已知用户信息",
        scope: "user",
        task_id: "",
        entity: "",
        confidence: 0.9,
        uncertain: false,
        status: "active",
        conflict: false,
        revision: 1,
        source: "user_confirmed",
        created_at: "2026-10-27T10:00:00",
      },
      {
        id: "m2",
        content: "方案不能写薪资要求",
        type: "constraint",
        type_label: "约束与要求",
        scope: "task",
        task_id: "workflow:3",
        entity: "人才培养方案",
        confidence: 0.55,
        uncertain: true,
        status: "active",
        conflict: true,
        revision: 2,
        source: "user_confirmed",
        created_at: "2026-10-27T11:00:00",
      },
    ]);
    updateWorkflowAppMemory.mockResolvedValue({ msg: "ok" });
    deleteWorkflowAppMemory.mockResolvedValue({ msg: "ok" });
    resolveWorkflowAppMemoryConflict.mockResolvedValue({ msg: "ok" });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  async function render() {
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <MemoryDialog appId={5} open onOpenChange={() => undefined} />,
      );
    });
    await flush();
    return root;
  }

  it("渲染记忆并标出类别、待确认和实体", async () => {
    await render();
    expect(listWorkflowAppMemories).toHaveBeenCalledWith(5);
    expect(body()).toContain("用户是负责人才培养方案的老师");
    expect(body()).toContain("约束与要求");
    expect(body()).toContain("待确认");
    expect(body()).toContain("冲突");
    expect(body()).toContain("多个版本");
    expect(body()).not.toContain("这些信息会作为背景注入下一轮对话");
    expect(body()).toContain("跨应用");
    expect(body()).toContain("实体：人才培养方案");
  });

  it("编辑后保存并重新拉取列表", async () => {
    await render();
    const edit = document.querySelector(
      '[aria-label="修改记忆：方案不能写薪资要求"]',
    ) as HTMLButtonElement;
    await act(async () => {
      edit.click();
    });
    const textarea = document.querySelector("textarea") as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    await act(async () => {
      setter?.call(textarea, "方案里不能写薪资要求");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      clickByText("保存").click();
    });
    await flush();
    expect(updateWorkflowAppMemory).toHaveBeenCalledWith(
      5,
      "m2",
      "方案里不能写薪资要求",
    );
    expect(listWorkflowAppMemories).toHaveBeenCalledTimes(2);
  });

  it("冲突记忆可点击「采用此条」并重新拉取", async () => {
    await render();
    await act(async () => {
      clickByText("采用此条").click();
    });
    await flush();
    expect(resolveWorkflowAppMemoryConflict).toHaveBeenCalledWith(5, "m2");
    expect(listWorkflowAppMemories).toHaveBeenCalledTimes(2);
  });

  it("删除前弹确认框，确认后调接口并重新拉取", async () => {
    await render();
    const remove = document.querySelector(
      '[aria-label="删除记忆：方案不能写薪资要求"]',
    ) as HTMLButtonElement;
    await act(async () => {
      remove.click();
    });
    expect(body()).toContain("删除这条记忆？");
    await act(async () => {
      clickByText("删除").click();
    });
    await flush();
    expect(deleteWorkflowAppMemory).toHaveBeenCalledWith(5, "m2");
    expect(listWorkflowAppMemories).toHaveBeenCalledTimes(2);
  });
});
