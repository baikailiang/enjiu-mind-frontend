/**
 * MCP 工具 schema 的类型映射。
 *
 * 工具说明与参数描述是 MCP 服务器下发的原文（几乎都是英文），界面上唯一稳定
 * 是中文的就是参数类型徽标 —— 所以这层映射要单测，别让它跟着面板一起漂。
 */
import { describe, expect, it } from "vitest";

import {
  argumentDefaults,
  propertyType,
  propertyTypeLabel,
  schemaProperties,
  schemaRequired,
  toolOptions,
} from "@/components/workflow/mcp-schema";

describe("MCP schema：参数类型", () => {
  it("常见类型都有中文名", () => {
    expect(propertyTypeLabel({ type: "string" })).toBe("文本");
    expect(propertyTypeLabel({ type: "integer" })).toBe("整数");
    expect(propertyTypeLabel({ type: "number" })).toBe("数字");
    expect(propertyTypeLabel({ type: "boolean" })).toBe("布尔");
    expect(propertyTypeLabel({ type: "object" })).toBe("对象");
    expect(propertyTypeLabel({ type: "array" })).toBe("数组");
  });

  it("可空联合类型取非 null 的那个；未知类型原样显示", () => {
    expect(propertyType({ type: ["string", "null"] })).toBe("string");
    expect(propertyTypeLabel({ type: ["integer", "null"] })).toBe("整数");
    expect(propertyTypeLabel({ type: "date-time" })).toBe("date-time");
    expect(propertyTypeLabel({})).toBe("");
  });
});

describe("MCP schema：解析", () => {
  const schema = {
    type: "object",
    properties: {
      query: { type: "string", description: "Keyword to search for." },
      limit: { type: "integer", default: 10 },
    },
    required: ["query"],
  };

  it("按 properties 顺序列出参数，required 单独成集合", () => {
    expect(schemaProperties(schema).map((p) => p.name)).toEqual(["query", "limit"]);
    expect([...schemaRequired(schema)]).toEqual(["query"]);
  });

  it("default 直接作为初始参数值", () => {
    expect(argumentDefaults(schema)).toEqual({ limit: 10 });
  });

  it("没有 schema 时不炸", () => {
    expect(schemaProperties(undefined)).toEqual([]);
    expect([...schemaRequired(undefined)]).toEqual([]);
    expect(argumentDefaults(undefined)).toEqual({});
  });
});

describe("MCP 工具下拉：显示名", () => {
  it("默认只显示裸工具名，不重复服务器前缀", () => {
    const options = toolOptions([
      { id: 23, name: "DeepWiki 公共知识库__read_wiki_structure", original_name: "read_wiki_structure" },
      { id: 22, name: "DeepWiki 公共知识库__read_wiki_contents", original_name: "read_wiki_contents" },
    ]);
    expect(options).toEqual([
      { value: "23", label: "read_wiki_structure" },
      { value: "22", label: "read_wiki_contents" },
    ]);
  });

  it("同一服务器出现同名工具行时，重名的那几条改用完整 name 消歧", () => {
    // 复现真实脏数据：跨租户夹具行与原工具 original_name 相同，只有 name 不同
    const options = toolOptions([
      { id: 23, name: "DeepWiki 公共知识库__read_wiki_structure", original_name: "read_wiki_structure" },
      { id: 49, name: "【R2】跨租户工具行(挂在server16)__read_wiki_structure", original_name: "read_wiki_structure" },
      { id: 22, name: "DeepWiki 公共知识库__read_wiki_contents", original_name: "read_wiki_contents" },
    ]);
    expect(options.map((o) => o.label)).toEqual([
      "DeepWiki 公共知识库__read_wiki_structure",
      "【R2】跨租户工具行(挂在server16)__read_wiki_structure",
      "read_wiki_contents",
    ]);
  });

  it("original_name 缺失时退回 name", () => {
    expect(toolOptions([{ id: 7, name: "手工行__t", original_name: null }])).toEqual([
      { value: "7", label: "手工行__t" },
    ]);
  });
});
