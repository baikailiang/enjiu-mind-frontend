/**
 * 「知识库授权」的角色徽标映射（`kbGrantChip`）。
 *
 * 起因：用户管理 → 用户详情 → 「知识库授权」里的徽标以前是
 * `kb.role === "editor" ? "可编辑" : "只读"` 的**二元映射** —— 那是"知识库只有
 * editor / viewer 两档"年代写下的。成员角色改成数据驱动（内置 editor + 本租户
 * 自定义 kb 角色）之后，一个带 `kb.content.write` 的自定义角色会被显示成
 * 「只读」，**与真实权限相反**。而这块界面正是管理员做权限核查的地方，
 * 标反会让人漏检真正有写权限的人。
 *
 * 本文件把这层映射钉住：**同一个角色 code，显示出来的档位必须等于它声明的权限**。
 */
import { describe, expect, it } from "vitest";

import type { OrgRole } from "@/lib/api";
import { kbGrantChip } from "@/components/settings/user-management";

function role(code: string, name: string, permissions: string[]): OrgRole {
  return {
    id: 1,
    code,
    name,
    description: "",
    is_builtin: false,
    scope: "kb",
    permissions,
    usage_count: 1,
  };
}

function byCode(...roles: OrgRole[]): Map<string, OrgRole> {
  return new Map(roles.map((r) => [r.code, r]));
}

describe("kbGrantChip：按角色实际权限分档，而不是「是不是 editor」两档", () => {
  it("内置 editor（带 kb.content.write）→ 绿色「可编辑」", () => {
    const map = byCode(
      role("editor", "可编辑", ["kb.read", "kb.content.write"]),
    );
    const chip = kbGrantChip("editor", map);
    expect(chip.label).toBe("可编辑");
    expect(chip.tone).toBe("green");
    expect(chip.title).toContain("可写内容");
  });

  it("**自定义写角色不能被显示成「只读」**（本次修复的核心）", () => {
    const map = byCode(
      role("kb_assistant", "库助理", ["kb.read", "kb.content.write"]),
    );
    const chip = kbGrantChip("kb_assistant", map);
    expect(chip.label).toBe("库助理");
    expect(chip.label).not.toBe("只读");
    expect(chip.tone).toBe("green");
  });

  it("自定义管理角色（带 kb.manage）→ 紫色，并说明含库管理", () => {
    const map = byCode(
      role("kb_admin", "库管理员", ["kb.read", "kb.content.write", "kb.manage"]),
    );
    const chip = kbGrantChip("kb_admin", map);
    expect(chip.label).toBe("库管理员");
    expect(chip.tone).toBe("violet");
    expect(chip.title).toContain("管理");
  });

  it("只声明 kb.read 的自定义角色 → 灰色「只读」（对照：证明不是「一律放绿」）", () => {
    const map = byCode(role("kb_auditor", "库审计员", ["kb.read"]));
    const chip = kbGrantChip("kb_auditor", map);
    expect(chip.label).toBe("库审计员");
    expect(chip.tone).toBe("gray");
    expect(chip.title).toContain("只读");
  });

  it("角色表拉不到时，内置 editor 仍按「可编辑」兜底（与 kb-member-dialog 同口径）", () => {
    const chip = kbGrantChip("editor", new Map());
    expect(chip.label).toBe("可编辑");
    expect(chip.tone).toBe("green");
  });

  it("认不出的 code：原样显示 code + 提示原因，不冒充「只读」", () => {
    const chip = kbGrantChip("ghost_role", new Map());
    expect(chip.label).toBe("ghost_role");
    expect(chip.label).not.toBe("只读");
    expect(chip.tone).toBe("gray");
    expect(chip.title).toContain("ghost_role");
  });
});
