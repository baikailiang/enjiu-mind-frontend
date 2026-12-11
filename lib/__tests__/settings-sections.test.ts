import { describe, expect, it } from "vitest";

import {
  SETTINGS_DEFAULT_KEY,
  SETTINGS_SECTIONS,
  findSettingsSection,
  sectionVisibleFor,
} from "@/lib/settings-sections";

const MEMBER = { tenant_role: "member" };
const ORG_ADMIN = { tenant_role: "admin" };
const SUPERUSER = { tenant_role: "owner" };

function navKeys(ctx: { tenant_role: string | null }) {
  return SETTINGS_SECTIONS.filter(
    (section) => !section.hiddenInNav && sectionVisibleFor(section, ctx),
  ).map((section) => section.key);
}

describe("settings navigation", () => {
  it("个人功能不再出现在设置侧栏", () => {
    const personal = SETTINGS_SECTIONS.filter((section) => section.hiddenInNav);
    expect(personal.map((section) => section.key)).toEqual([
      "appearance",
      "browser",
      "memory",
    ]);
    expect(navKeys(SUPERUSER)).not.toContain("appearance");
    expect(navKeys(SUPERUSER)).not.toContain("browser");
    expect(navKeys(SUPERUSER)).not.toContain("memory");
  });

  it("普通成员没有设置分区，账号菜单不显示系统设置", () => {
    expect(navKeys(MEMBER)).toEqual([]);
  });

  it("组织管理员只看到组织管理分区", () => {
    expect(navKeys(ORG_ADMIN)).toEqual([
      "users",
      "orgs",
      "roles",
      "audit",
      "task-governance",
      "ontology",
    ]);
  });

  it("设置默认入口不是个人功能", () => {
    expect(findSettingsSection(SETTINGS_DEFAULT_KEY)?.hiddenInNav).not.toBe(true);
    expect(SETTINGS_DEFAULT_KEY).toBe("users");
  });
});
