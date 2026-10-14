/**
 * 可见范围选择器：**建库时必填**，不是"可选"。
 *
 * 起因：这块以前标题写着「可见范围（可选）」，而 `visibility` 的初值就是「全校公开」——
 * 用户不碰它也能把库建出来，结果界面上建出来的库**默认全是全校可见**。
 * 现在新建时**没有默认值**（空串 = 还没选），必须主动挑一个才能提交；
 * 标题也跟着改成必填样式。本文件钉住这两件事的可见部分。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ listOrgUnits: vi.fn() }));
vi.mock("@/lib/api", () => apiMock);

import {
  VISIBILITY_PRIVATE,
  VISIBILITY_PUBLIC,
  VISIBILITY_SCOPE,
  VisibilityPicker,
} from "@/components/knowledge/add-data-wizard/visibility-picker";

let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  apiMock.listOrgUnits.mockReset();
});

afterEach(() => {
  document.body.innerHTML = "";
});

async function render(
  value: string,
  onChange: (v: string, scopeId: number | null, scopeType?: string) => void = () => {},
): Promise<void> {
  // 每次渲染都用新的容器：同一个容器上再 createRoot 会报错
  host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<VisibilityPicker value={value} scopeId={null} onChange={onChange} />);
  });
}

function optionButtons(): HTMLButtonElement[] {
  return Array.from(document.body.querySelectorAll("button"));
}

/** 选中态那几个类名之一；用来判断"哪个选项被高亮了" */
function selectedLabels(): string[] {
  return optionButtons()
    .filter((b) => b.className.includes("border-brand-400"))
    .map((b) => b.textContent ?? "");
}

describe("VisibilityPicker：必填语义", () => {
  it("标题不再写「可选」，并带必填星号", async () => {
    apiMock.listOrgUnits.mockResolvedValue([]);
    await render("");
    const text = document.body.textContent ?? "";
    expect(text).toContain("可见范围");
    expect(text).toContain("*");
    // 精确到原标题：选项描述里有「暂无组织可选」，不能用"不含可选"这种粗判断
    expect(text).not.toContain("可见范围（可选）");
  });

  it("**未选择（空值）时三个选项都不高亮** —— 新建弹窗打开就是这个状态", async () => {
    apiMock.listOrgUnits.mockResolvedValue([]);
    await render("");
    expect(optionButtons()).toHaveLength(3);
    expect(selectedLabels()).toEqual([]);
  });

  it("点某个选项就回调出去（新建时必须让用户主动选）", async () => {
    apiMock.listOrgUnits.mockResolvedValue([]);
    const picked: Array<[string, number | null]> = [];
    await render("", (v, scopeId) => picked.push([v, scopeId]));

    const priv = optionButtons().find((b) => b.textContent?.includes("仅自己"));
    expect(priv).toBeTruthy();
    await act(async () => {
      priv!.click();
    });

    expect(picked).toEqual([[VISIBILITY_PRIVATE, null]]);
  });

  it("已选中时该项高亮（编辑态只读回显 / 新建选中后都靠它）", async () => {
    apiMock.listOrgUnits.mockResolvedValue([]);
    await render(VISIBILITY_PUBLIC);
    expect(selectedLabels().join()).toContain("全校公开");
  });

  it("选「指定组织」且有组织时才出现组织下拉，未选中时没有", async () => {
    apiMock.listOrgUnits.mockResolvedValue([
      { id: 5, tenant_id: 1, unit_type: "department", name: "软件工程系",
        parent_id: null, member_count: 3 },
    ]);

    await render("");
    expect(document.body.textContent).not.toContain("选择部门 / 班级");

    await render(VISIBILITY_SCOPE);
    expect(document.body.textContent).toContain("选择部门 / 班级");
  });
});
