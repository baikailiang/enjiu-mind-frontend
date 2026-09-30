/**
 * 思维导图分支配色的回归测试。
 *
 * 踩过的坑：`color` 回调里把 markmap 的 `state.path` 当成数字下标解析 ——
 *
 *   const branch = Number((node.state?.path ?? "0").split(".")[0] || 0);
 *
 * 但 **markmap 的 path 不是数字下标**，而是「节点 id（内容哈希）用点连起来」的
 * 字符串（见 markmap-view 的 `state.path = [父.path, 自己的 id].join(".")`），
 * 形如 `"a1b2.c3d4.e5f6"`。`Number("a1b2")` 是 NaN，`|| 0` 之后**所有分支都落到
 * 0 号色** —— 表现就是整张思维导图只有一种颜色（用户实际遇到的）。
 *
 * 而且**第一段是根节点**（所有节点都一样），**第二段才是「属于哪个一级分支」**。
 */
import { describe, expect, it } from "vitest";

import { branchIndexOf, branchKeyOf } from "@/components/knowledge/mindmap-view";

describe("branchKeyOf", () => {
  it("取前两段（根 + 一级分支）作为分支标识", () => {
    // 同一支下的不同层级 → 同一个键
    expect(branchKeyOf("root.b1")).toBe("root.b1");
    expect(branchKeyOf("root.b1.c1")).toBe("root.b1");
    expect(branchKeyOf("root.b1.c1.d1")).toBe("root.b1");
    // 不同分支 → 不同键
    expect(branchKeyOf("root.b2")).toBe("root.b2");
    expect(branchKeyOf("root.b2.c9")).toBe("root.b2");
  });

  it("只有根一段时返回它自己（不会抛）", () => {
    expect(branchKeyOf("root")).toBe("root");
    expect(branchKeyOf("")).toBe("");
  });
});

describe("branchIndexOf", () => {
  it("不同分支拿到不同序号 —— 这是配色能区分开的前提", () => {
    const order = new Map<string, number>();
    const a = branchIndexOf("root.b1.x", order, 6);
    const b = branchIndexOf("root.b2.x", order, 6);
    const c = branchIndexOf("root.b3.x", order, 6);
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it("同一支的深层节点与它的一级节点同序号（整条同色）", () => {
    const order = new Map<string, number>();
    const lv1 = branchIndexOf("root.b1", order, 6);
    const lv2 = branchIndexOf("root.b1.c1", order, 6);
    const lv3 = branchIndexOf("root.b1.c1.d1", order, 6);
    expect(lv2).toBe(lv1);
    expect(lv3).toBe(lv1);
  });

  it("按首次出现顺序编号（配色有序，不是哈希随机）", () => {
    const order = new Map<string, number>();
    expect(branchIndexOf("root.b1", order, 6)).toBe(0);
    expect(branchIndexOf("root.b2", order, 6)).toBe(1);
    expect(branchIndexOf("root.b3", order, 6)).toBe(2);
    // 回头再问第一个，还是 0
    expect(branchIndexOf("root.b1.x", order, 6)).toBe(0);
  });

  it("分支数超过色板长度时回绕，不越界", () => {
    const order = new Map<string, number>();
    for (let i = 0; i < 10; i += 1) {
      const idx = branchIndexOf(`root.b${i}`, order, 6);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(6);
    }
  });

  it("空 path 退回 0（根节点），不抛异常", () => {
    expect(branchIndexOf("", new Map(), 6)).toBe(0);
  });

  it("**关键回归**：数字下标解析的老写法会让所有分支同色，新写法不会", () => {
    const order = new Map<string, number>();
    // 真实形态：哈希串，不是数字
    const paths = ["a1b2.b1", "a1b2.b2", "a1b2.b3"];
    const oldWay = paths.map((p) => Number(p.split(".")[0] || 0) || 0);
    const newWay = paths.map((p) => branchIndexOf(p, order, 6));
    // 老写法全塌成 0
    expect(new Set(oldWay).size).toBe(1);
    // 新写法区分得开
    expect(new Set(newWay).size).toBe(3);
  });
});
