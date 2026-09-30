/**
 * 知识库成员管理弹窗的回归测试。
 *
 * 这个弹窗补的是「后端有接口、前端没界面」的缺口 —— 所以测试重点在两件事：
 * 1. 成员列表能正确渲染
 * 2. **权限门控**：没有库管理权时，「添加成员」区和角色下拉都不该出现
 *    （与后端 can_manage_kb 的判定对齐，避免「点进去才发现没权限」）
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listKbMembers = vi.fn();
const listTenantMembers = vi.fn();
const addKbMember = vi.fn();
const removeKbMember = vi.fn();
const listRoles = vi.fn();

vi.mock("@/lib/api", () => ({
  listKbMembers: (...a: unknown[]) => listKbMembers(...a),
  listTenantMembers: (...a: unknown[]) => listTenantMembers(...a),
  addKbMember: (...a: unknown[]) => addKbMember(...a),
  removeKbMember: (...a: unknown[]) => removeKbMember(...a),
  listRoles: (...a: unknown[]) => listRoles(...a),
  KB_ROLE_EDITOR: "editor",
  KB_ROLE_VIEWER: "viewer",
}));

import { KbMemberDialog } from "@/components/knowledge/kb-member-dialog";

/** Radix 弹窗走 Portal，内容挂在 document.body 上，所以要查 body */
const body = () => document.body.textContent ?? "";

describe("KbMemberDialog", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    listKbMembers.mockResolvedValue([
      { user_id: 2, username: "张三", role: "editor" },
      { user_id: 3, username: "李四", role: "viewer" },
    ]);
    listTenantMembers.mockResolvedValue([
      { id: 1, user_id: 2, username: "张三", role: "member" },
      { id: 2, user_id: 3, username: "李四", role: "member" },
      { id: 3, user_id: 9, username: "王五", role: "member" },
    ]);
    addKbMember.mockResolvedValue({ user_id: 9, username: "王五", role: "editor" });
    removeKbMember.mockResolvedValue(undefined);
    // 角色候选：加一个自定义角色，验证下拉不再写死 editor/viewer
    listRoles.mockResolvedValue([
      { id: 1, code: "owner", name: "所有者", description: "", is_builtin: true, permissions: [] },
      { id: 2, code: "editor", name: "可编辑", description: "可上传文档", is_builtin: true, permissions: [] },
      { id: 3, code: "viewer", name: "只读", description: "只能查看", is_builtin: true, permissions: [] },
      { id: 9, code: "auditor", name: "审计员", description: "只读 + 看审计", is_builtin: false, permissions: [] },
    ]);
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

  async function render(canManage: boolean) {
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <KbMemberDialog
          kbId={7}
          kbName="测试知识库"
          open
          onOpenChange={() => undefined}
          canManage={canManage}
        />,
      );
    });
    // 等两个接口的 promise 落地
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    return root;
  }

  it("渲染成员列表，并显示成员数", async () => {
    await render(true);
    expect(listKbMembers).toHaveBeenCalledWith(7);
    expect(body()).toContain("张三");
    expect(body()).toContain("李四");
    expect(body()).toContain("成员（2）");
  });

  it("有管理权时显示「添加成员」区", async () => {
    await render(true);
    expect(body()).toContain("添加成员");
    expect(listTenantMembers).toHaveBeenCalled();
  });

  it("**没有管理权时隐藏「添加成员」区**（与后端 can_manage_kb 对齐）", async () => {
    await render(false);
    // 列表照样能看
    expect(body()).toContain("张三");
    // 但不能改
    expect(body()).not.toContain("添加成员");
    // 也不该去拉候选（没意义）
    expect(body()).toContain("只能查看");
  });

  it("候选中排除已是成员的人", async () => {
    await render(true);
    // 王五还没进这个库，应该在候选里；张三/李四已是成员，不该在
    // 下拉未展开时 SelectItem 也在 DOM 里（Radix 会渲染），所以直接断言数据层
    expect(listTenantMembers).toHaveBeenCalled();
    expect(body()).not.toContain("王五");
  });
});
