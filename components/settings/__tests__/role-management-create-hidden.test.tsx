/**
 * 角色管理里「新建角色」入口的收敛。
 *
 * 口径：知识库角色（owner / editor）与模型管理角色（org_admin / org_member）
 * 都只提供内置角色，不开放自定义角色的新建入口 —— 两处入口（面板工具条上的按钮、
 * 卡片网格末尾的虚线卡片）都要收起。开关是 `CREATE_ROLE_ENABLED`。
 *
 * 这个用例是「钉子」：将来谁把开关翻回 true，这里会红，逼他确认是不是真要有意放开。
 *
 * 注意：`vi.restoreAllMocks()` 会连模块级 `vi.fn()` 的实现一起重置（另一个测试
 * 文件踩过的坑），所以 afterEach 只还原自己建的 console 间谍。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OrgRole } from "@/lib/api";

const KB_ROLES: OrgRole[] = [
  {
    id: 1, code: "owner", name: "所有者", description: "知识库的全部权限",
    is_builtin: true, scope: "kb",
    permissions: ["kb.read", "kb.content.write", "kb.manage"], usage_count: 0,
  },
  {
    id: 2, code: "editor", name: "可编辑", description: "上传文档、修改抓取配置",
    is_builtin: true, scope: "kb",
    permissions: ["kb.read", "kb.content.write"], usage_count: 0,
  },
  {
    id: 3, code: "viewer", name: "只读", description: "查看知识库及其内容",
    is_builtin: true, scope: "kb", permissions: ["kb.read"], usage_count: 0,
  },
];

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listRoles: vi.fn(async () => KB_ROLES),
    listPermissions: vi.fn(async () => []),
    createRole: vi.fn(),
    updateRole: vi.fn(),
    deleteRole: vi.fn(),
  };
});

import { RoleManagement } from "@/components/settings/role-management";

describe("角色管理：隐藏「新建角色」入口", () => {
  let host: HTMLDivElement;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
    document.body.innerHTML = "";
  });

  async function renderRoles(): Promise<void> {
    const root = createRoot(host);
    await act(async () => {
      root.render(<RoleManagement />);
    });
  }

  /**
   * 「新建角色」两处入口的文案特征：
   * - 面板工具条上的按钮 → 「新建角色」
   * - 卡片网格末尾的虚线卡片 → 「新建角色」+「自定义专属权限模板」
   *
   * 用文本特征而不是精确匹配按钮文案：虚线卡片的 `textContent` 是
   * 「新建角色自定义专属权限模板」，按精确匹配会漏掉它。
   */
  function newRoleEntrySignals(): string[] {
    const text = document.body.textContent ?? "";
    return [
      text.includes("新建角色") ? "面板工具条上的「新建角色」按钮" : "",
      text.includes("自定义专属权限模板") ? "卡片网格末尾的虚线新建卡片" : "",
    ].filter(Boolean);
  }

  it("知识库角色下没有新建入口，且内置角色照常渲染", async () => {
    await renderRoles();

    // 正面锚点：组件确实渲染出来了，后面的「没有」才不是空断言
    expect(document.body.textContent).toContain("角色权限库");
    for (const name of ["所有者", "可编辑", "只读"]) {
      expect(document.body.textContent, `应渲染内置角色「${name}」`).toContain(name);
    }

    expect(newRoleEntrySignals()).toEqual([]);
  });
});
