/**
 * SvgDiagramView 消毒与排版校正的纯函数测试。
 *
 * 重点测两件事：
 * - **消毒**：模型产出的 SVG 是不可信输入，script/事件属性/外链必须被剔除；
 * - **排版校正**：模型生成的文字坐标有滑差（横向 x 偏移、纵向贴卡片顶），
 *   渲染端要把卡片内文字吸附回中心 —— 这是确定性几何计算，值得逐一断言。
 */
import { describe, expect, it } from "vitest";

import { sanitizeSvg, sanitizeTolerant } from "@/components/knowledge/svg-diagram-view";

/** 解析输出里的某个 text 元素属性（输出是序列化后的 XML 字符串） */
function textAttr(svg: string, index: number, attr: string): string | null {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const texts = doc.querySelectorAll("text");
  return texts[index]?.getAttribute(attr) ?? null;
}

const BASE_HEAD = '<svg width="100%" viewBox="0 0 760 400" xmlns="http://www.w3.org/2000/svg">';
const BASE_TAIL = "</svg>";

describe("sanitizeSvg 排版校正", () => {
  it("纵向贴顶的文字被吸附到卡片垂直中心", () => {
    const svg = sanitizeSvg(
      `${BASE_HEAD}
<rect class="dg-card" x="20" y="232" width="220" height="64" rx="10"/>
<text class="dg-t" x="130" y="242" text-anchor="middle" dominant-baseline="central">贴顶的文字</text>
${BASE_TAIL}`,
    );
    expect(svg).toBeTruthy();
    // 卡片中心 y = 232 + 32 = 264
    expect(textAttr(svg!, 0, "y")).toBe("264");
  });

  it("横向偏移的文字被吸附到卡片水平中心（v1 版模型的 -55 滑差场景）", () => {
    const svg = sanitizeSvg(
      `${BASE_HEAD}
<rect class="dg-card" x="20" y="232" width="220" height="64" rx="10"/>
<text class="dg-t" x="75" y="264" text-anchor="middle" dominant-baseline="central">偏左的文字</text>
${BASE_TAIL}`,
    );
    expect(textAttr(svg!, 0, "x")).toBe("130");
  });

  it("主+副两行文字上下错开、整体居中", () => {
    const svg = sanitizeSvg(
      `${BASE_HEAD}
<rect class="dg-card" x="270" y="132" width="220" height="64" rx="10"/>
<text class="dg-t" x="380" y="142" text-anchor="middle" dominant-baseline="central">主文字</text>
<text class="dg-s" x="380" y="160" text-anchor="middle" dominant-baseline="central">副文字说明</text>
${BASE_TAIL}`,
    );
    // 卡片中心 y = 164；两行错开 ±12
    expect(textAttr(svg!, 0, "y")).toBe("152");
    expect(textAttr(svg!, 1, "y")).toBe("176");
    expect(textAttr(svg!, 0, "x")).toBe("380");
    expect(textAttr(svg!, 1, "x")).toBe("380");
  });

  it("不在任何卡片里的自由文字（区块说明）保持原位不动", () => {
    const svg = sanitizeSvg(
      `${BASE_HEAD}
<rect class="dg-card" x="20" y="300" width="220" height="64" rx="10"/>
<text class="dg-s" x="40" y="60" text-anchor="start">用户从哪来（说明标签）</text>
${BASE_TAIL}`,
    );
    expect(textAttr(svg!, 0, "y")).toBe("60");
    expect(textAttr(svg!, 0, "x")).toBe("40");
    expect(textAttr(svg!, 0, "text-anchor")).toBe("start");
  });

  it("缺 dominant-baseline / text-anchor 的卡片文字会被补齐（y 按视觉中心解释）", () => {
    const svg = sanitizeSvg(
      `${BASE_HEAD}
<rect class="dg-card" x="20" y="232" width="220" height="64" rx="10"/>
<text class="dg-t" x="130" y="250">没写对齐属性</text>
${BASE_TAIL}`,
    );
    expect(textAttr(svg!, 0, "text-anchor")).toBe("middle");
    expect(textAttr(svg!, 0, "dominant-baseline")).toBe("central");
    expect(textAttr(svg!, 0, "y")).toBe("264");
  });
});

describe("sanitizeSvg 消毒", () => {
  it("剔除 script、事件属性与 foreignObject，保留正常文字", () => {
    const svg = sanitizeSvg(
      `${BASE_HEAD}
<script>alert(1)</script>
<rect x="10" y="10" width="220" height="64" onclick="alert(2)"/>
<foreignObject width="100" height="50"><body>evil</body></foreignObject>
<text class="dg-t" x="120" y="42" text-anchor="middle">正常文字</text>
${BASE_TAIL}`,
    );
    expect(svg).toBeTruthy();
    expect(svg).not.toContain("script");
    expect(svg).not.toContain("onclick");
    expect(svg).not.toContain("foreignObject");
    expect(svg).not.toContain("evil");
    expect(svg).toContain("正常文字");
  });

  it("内部箭头引用保留，外链引用剔除", () => {
    const svg = sanitizeSvg(
      `${BASE_HEAD}
<defs><marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M2 1L8 5L2 9"/></marker></defs>
<path d="M10 10 V30" marker-end="url(#a)"/>
<path d="M50 10 V30" marker-end="url(https://evil.example/a)"/>
${BASE_TAIL}`,
    );
    expect(svg).toContain('marker-end="url(#a)"');
    expect(svg).not.toContain("evil.example");
  });
});

describe("sanitizeTolerant 半成品解析", () => {
  it("尾部残行丢掉后能解析出前面的卡片（流式中途）", () => {
    const partial = `${BASE_HEAD}
<rect class="dg-card" x="20" y="232" width="220" height="64" rx="10"/>
<text class="dg-t" x="130" y="264" text-anchor="middle" dominant-baseline="central">已完成的文字</text>
<rect class="dg-card" x="20" y="3`;
    const svg = sanitizeTolerant(partial);
    expect(svg).toBeTruthy();
    expect(svg).toContain("已完成的文字");
    // 残行 rect 被丢弃
    expect((svg!.match(/<rect/g) || []).length).toBe(1);
  });

  it("完全没有可解析内容时返回 null", () => {
    expect(sanitizeTolerant("")).toBeNull();
    expect(sanitizeTolerant("<svg")).toBeNull();
  });
});
