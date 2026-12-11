/**
 * A02-04 角色使用授权卡片：表格渲染、空目录空态、撤回确认。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AiModelDetail, ModelRoleGrantEntry } from "@/types/model";

const MODEL: AiModelDetail = {
  id: 2,
  name: "云端文本模型",
  model_type: "llm",
  deploy_type: "cloud",
  vendor: "qwen",
  model_name: "qwen3.8-max",
  api_base: "https://example/v1",
  api_key_masked: "****abcd",
  has_api_key: true,
  dimension: null,
  is_default: false,
  enabled: true,
  remark: "",
  tenant_id: 0,
  source: "enterprise",
  authorization_status: "authorized",
  authorization_expires_at: null,
  authorization_remark: "",
  effective_enabled: true,
  can_govern: true,
  can_test: false,
  last_test_success: null,
  school_enabled: true,
  authorized_tenant_count: 1,
} as AiModelDetail;

const GRANTS: ModelRoleGrantEntry[] = [
  { ref: "r-jiaoyan", name: "教研组", granted: true, missing: false },
  { ref: "r-xiaowu", name: "校务组", granted: false, missing: false },
];

const apiMock = vi.hoisted(() => ({
  getModelDetail: vi.fn(),
  getModelRoleGrants: vi.fn(),
  grantModelRole: vi.fn(),
  revokeModelRole: vi.fn(),
  setSchoolModelStatus: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, ...apiMock };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { ModelAccessView } from "@/components/admin/models/model-access-view";

describe("模型启停页：角色使用授权", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    apiMock.getModelDetail.mockResolvedValue(MODEL);
    apiMock.getModelRoleGrants.mockResolvedValue(GRANTS);
    apiMock.grantModelRole.mockResolvedValue(GRANTS[1]);
    apiMock.revokeModelRole.mockResolvedValue(undefined);
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  async function renderView(): Promise<void> {
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <ModelAccessView modelId={2} onBack={() => undefined} onChanged={() => undefined} />,
      );
    });
  }

  it("渲染角色矩阵与对应操作", async () => {
    await renderView();
    const text = document.body.textContent ?? "";
    expect(text).toContain("角色使用授权");
    expect(text).toContain("教研组");
    expect(text).toContain("校务组");
    expect(text).toContain("已授权");
    expect(text).toContain("未授权");
    expect(text).toContain("撤回授权");
    expect(text).toContain("开放给角色");
  });

  it("角色目录为空时显示待接入空态", async () => {
    apiMock.getModelRoleGrants.mockResolvedValue([]);
    await renderView();
    expect(document.body.textContent).toContain("角色数据尚未接入，暂无法授权。");
  });

  it("开放给角色调用授权接口", async () => {
    await renderView();
    const openButton = Array.from(document.body.querySelectorAll("button")).find(
      (el) => el.textContent?.trim() === "开放给角色",
    );
    expect(openButton).toBeTruthy();
    await act(async () => {
      openButton!.click();
    });
    expect(apiMock.grantModelRole).toHaveBeenCalledWith(2, "r-xiaowu");
  });

  it("撤回授权先弹确认，确认后调用撤回接口", async () => {
    await renderView();
    const revokeButton = Array.from(document.body.querySelectorAll("button")).find(
      (el) => el.textContent?.trim() === "撤回授权",
    );
    expect(revokeButton).toBeTruthy();
    await act(async () => {
      revokeButton!.click();
    });
    expect(document.body.textContent).toContain("撤回教研组的授权？");

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    const confirm = Array.from(dialog!.querySelectorAll("button")).find(
      (el) => el.textContent?.trim() === "撤回授权",
    );
    expect(confirm).toBeTruthy();
    await act(async () => {
      confirm!.click();
    });
    expect(apiMock.revokeModelRole).toHaveBeenCalledWith(2, "r-jiaoyan");
  });
});
