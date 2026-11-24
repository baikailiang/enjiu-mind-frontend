/**
 * 对齐待复核弹窗（`AlignmentReviewDialog`）。
 *
 * 数据源是 `GET /kgraph/alignment/pending`，动作是 approve / reject / promote。
 * 这里守住：
 * 1. 打开时按知识库过滤、关着不发请求；
 * 2. 知识点原文、未对齐原因、候选概念（含相似度）都摊出来；
 * 3. 复核按钮真的能调接口，成功后刷新队列并给出结果提示；
 * 4. 晋升只对平台超级管理员出现；
 * 5. 空队列与接口失败都有明确文案。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    getPendingAlignments: vi.fn(),
    approveAlignment: vi.fn(),
    rejectAlignment: vi.fn(),
    promoteAlignment: vi.fn(),
  };
});

import {
  ApiError,
  approveAlignment,
  getPendingAlignments,
  promoteAlignment,
  rejectAlignment,
  type PendingAlignmentCandidate,
} from "@/lib/api";
import { AlignmentReviewDialog } from "@/components/knowledge/alignment-review-dialog";

const mockedGet = vi.mocked(getPendingAlignments);
const mockedApprove = vi.mocked(approveAlignment);
const mockedReject = vi.mocked(rejectAlignment);
const mockedPromote = vi.mocked(promoteAlignment);

/** Radix 弹窗 Portal 到 body，断言要看 document.body */
function bodyText(): string {
  return document.body.textContent ?? "";
}

function findButton(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll("button")).find((btn) =>
    (btn.textContent ?? "").includes(text)
  ) as HTMLButtonElement | undefined;
}

function candidate(
  overrides: Partial<PendingAlignmentCandidate> = {}
): PendingAlignmentCandidate {
  return {
    id: 1,
    tenant_id: 1,
    kb_id: 7,
    task_id: "t-1",
    text: "Spring全家桶快速上手",
    kp_node_id: "kb7:kp:Spring全家桶快速上手",
    candidates: [
      { concept_id: "concept-springboot", concept_name: "SpringBoot框架开发", similarity: 0.62 },
      { concept_id: "concept-web-backend", concept_name: "Web后端开发", similarity: 0.58 },
    ],
    degrade_reason: "最高相似度 0.62 未达阈值 0.70",
    status: "pending",
    remark: "",
    resolved_concept_id: null,
    promoted: false,
    reviewer_id: null,
    reviewed_at: null,
    created_at: "2026-10-12T17:00:00",
    ...overrides,
  };
}

function page(items: PendingAlignmentCandidate[]) {
  return {
    items,
    total: items.length,
    status: "pending",
    limit: 20,
    offset: 0,
  };
}

async function renderDialog() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <AlignmentReviewDialog kbId={7} kbName="软件技术" open onOpenChange={() => undefined} />
    );
  });
  return { root, container };
}

function setOrgContext(tenantRole: string | null, isSuperuser = false) {
  window.localStorage.setItem(
    "enjiu_org_context_v1",
    JSON.stringify({
      user_id: 1,
      tenant_id: 1,
      is_superuser: isSuperuser,
      tenant_role: tenantRole,
      org_scopes: [],
      model_permissions: [],
      visibility_choices: [],
    })
  );
}

describe("对齐待复核弹窗", () => {
  let roots: { root: Root; container: HTMLDivElement }[] = [];

  beforeEach(() => {
    roots = [];
    window.localStorage.clear();
    // 默认组织 owner：复核动作对组织管理员开放（与后端 OrgAdminDep 一致）
    setOrgContext("owner");
  });

  afterEach(() => {
    act(() => roots.forEach(({ root }) => root.unmount()));
    roots.forEach(({ container }) => container.remove());
    roots = [];
    mockedGet.mockReset();
    mockedApprove.mockReset();
    mockedReject.mockReset();
    mockedPromote.mockReset();
  });

  it("按知识库过滤拉队列，并列出知识点、未对齐原因与候选概念", async () => {
    mockedGet.mockResolvedValue(page([candidate()]));
    roots.push(await renderDialog());

    expect(mockedGet).toHaveBeenCalledWith({
      kbId: 7,
      status: "pending",
      limit: 20,
      offset: 0,
    });
    expect(bodyText()).toContain("Spring全家桶快速上手");
    expect(bodyText()).toContain("SpringBoot框架开发");
    expect(bodyText()).toContain("0.62");
    expect(bodyText()).toContain("最高相似度 0.62 未达阈值 0.70");
    expect(bodyText()).toContain("共 1 条待复核");
  });

  it("通过：默认选最高相似候选，调 approve 并刷新队列", async () => {
    mockedGet.mockResolvedValue(page([candidate()]));
    mockedApprove.mockResolvedValue(candidate({ status: "approved" }));
    roots.push(await renderDialog());

    await act(async () => {
      findButton("复核")?.click();
    });
    const approveButton = findButton("通过并关联");
    expect(approveButton).toBeTruthy();
    expect(approveButton?.disabled).toBe(false);

    await act(async () => {
      approveButton?.click();
      await Promise.resolve();
    });

    expect(mockedApprove).toHaveBeenCalledWith(1, {
      conceptId: "concept-springboot",
      remark: "",
    });
    // 成功提示 + 重新拉队列
    expect(bodyText()).toContain("已通过");
    expect(mockedGet).toHaveBeenCalledTimes(2);
  });

  it("驳回：调 reject，不动图谱", async () => {
    mockedGet.mockResolvedValue(page([candidate()]));
    mockedReject.mockResolvedValue(candidate({ status: "rejected" }));
    roots.push(await renderDialog());

    await act(async () => {
      findButton("复核")?.click();
    });
    await act(async () => {
      findButton("驳回")?.click();
      await Promise.resolve();
    });

    expect(mockedReject).toHaveBeenCalledWith(1, "");
    expect(bodyText()).toContain("已驳回");
    expect(mockedApprove).not.toHaveBeenCalled();
  });

  it("普通管理员看不到晋升入口，但能看到说明", async () => {
    mockedGet.mockResolvedValue(page([candidate()]));
    roots.push(await renderDialog());

    await act(async () => {
      findButton("复核")?.click();
    });

    expect(findButton("晋升为新概念")).toBeUndefined();
    expect(bodyText()).toContain("仅平台超级管理员可操作");
  });

  it("普通成员只能看队列，不出现复核入口", async () => {
    setOrgContext("member");
    mockedGet.mockResolvedValue(page([candidate()]));
    roots.push(await renderDialog());

    expect(findButton("复核")).toBeUndefined();
    expect(bodyText()).toContain("仅组织管理员可复核");
  });

  it("平台超级管理员可以晋升新概念", async () => {
    setOrgContext(null, true);
    mockedGet.mockResolvedValue(page([candidate({ candidates: [] })]));
    mockedPromote.mockResolvedValue({
      ...candidate({ candidates: [], status: "approved", promoted: true }),
      concept: {
        concept_id: "concept-promoted-x",
        concept_name: "Spring全家桶快速上手",
        created: true,
      },
    });
    roots.push(await renderDialog());

    await act(async () => {
      findButton("复核")?.click();
    });
    await act(async () => {
      findButton("晋升为新概念")?.click();
    });
    // 名称默认用知识点原文
    const nameInput = document.querySelector(
      'input[aria-label="新概念名称"]'
    ) as HTMLInputElement | null;
    expect(nameInput?.value).toBe("Spring全家桶快速上手");

    await act(async () => {
      findButton("确认晋升")?.click();
      await Promise.resolve();
    });

    expect(mockedPromote).toHaveBeenCalledWith(1, {
      name: "Spring全家桶快速上手",
      category: "通用",
      remark: "",
    });
    expect(bodyText()).toContain("已晋升");
  });

  it("空队列给出明确提示", async () => {
    mockedGet.mockResolvedValue(page([]));
    roots.push(await renderDialog());
    expect(bodyText()).toContain("这个知识库没有待复核的知识点");
  });

  it("接口失败时把原因显示出来", async () => {
    mockedGet.mockRejectedValue(new ApiError("租户上下文缺失", 403));
    roots.push(await renderDialog());
    expect(bodyText()).toContain("租户上下文缺失");
  });

  it("关闭状态下不发请求", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push({ root, container });
    await act(async () => {
      root.render(
        <AlignmentReviewDialog kbId={7} open={false} onOpenChange={() => undefined} />
      );
    });
    expect(mockedGet).not.toHaveBeenCalled();
  });
});