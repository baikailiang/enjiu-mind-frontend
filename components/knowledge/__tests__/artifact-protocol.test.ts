/**
 * 产物分流协议的解析测试。
 *
 * 协议（前后端约定）：
 * - 知识图解 → ```svg 代码块（LLM 直出 SVG，新协议）；```mermaid 为历史协议
 * - 思维导图 → <mindmap> 标签包 Markdown 大纲
 * - 知识总结 → 不加包裹，本身就是 Markdown
 *
 * 这些函数是给**流式增量**用的：流到一半时闭合标记必然还没出现。
 * 「容忍没有闭合」正是流式渲染能不能逐行出图的关键，所以重点测这些边界。
 */
import { describe, expect, it } from "vitest";

import {
  extractMermaid,
  extractMindmap,
  extractSvg,
  isStreamComplete,
  isSvgDiagram,
} from "@/components/knowledge/artifact-protocol";

describe("extractMindmap", () => {
  it("取出标签之间的 Markdown 大纲", () => {
    const raw = `<mindmap>
# 中心主题
## 分支一
- 节点
</mindmap>`;
    expect(extractMindmap(raw)).toBe("# 中心主题\n## 分支一\n- 节点");
  });

  it("闭合标签还没到也能取（流式中途）", () => {
    const raw = `<mindmap>
# 中心主题
## 分支一
- 节`;
    expect(extractMindmap(raw)).toBe("# 中心主题\n## 分支一\n- 节");
  });

  it("开头标签还没出现时返回空串 —— 宁可不画，也不把半截标签当大纲", () => {
    expect(extractMindmap("<mind")).toBe("");
    expect(extractMindmap("")).toBe("");
  });

  it("把 Tab 缩进换成空格（Tab 会让列表层级错乱）", () => {
    expect(extractMindmap("<mindmap>\n# T\n\t- A\n</mindmap>")).toBe("# T\n  - A");
  });

  it("标签外的解释文字被丢掉", () => {
    const raw = `好的，以下是思维导图：
<mindmap>
# 主题
</mindmap>
以上。`;
    expect(extractMindmap(raw)).toBe("# 主题");
  });
});

describe("extractMermaid", () => {
  it("取出围栏里的源码", () => {
    const raw = "```mermaid\nflowchart TD\n  A --> B\n```";
    expect(extractMermaid(raw)).toBe("flowchart TD\n  A --> B");
  });

  it("结尾围栏还没到也能取（流式中途）", () => {
    const raw = "```mermaid\nflowchart TD\n  A -->";
    expect(extractMermaid(raw)).toBe("flowchart TD\n  A -->");
  });

  it("围栏还没出现时返回空串", () => {
    expect(extractMermaid("```mer")).toBe("");
    expect(extractMermaid("")).toBe("");
  });

  it("围栏外的解释文字被丢掉", () => {
    const raw = "以下是知识图解：\n```mermaid\nflowchart LR\nA-->B\n```\n以上。";
    expect(extractMermaid(raw)).toBe("flowchart LR\nA-->B");
  });

  it("首行紧跟围栏（没有换行）也能取", () => {
    expect(extractMermaid("```mermaid flowchart TD\nA-->B\n```")).toBe("flowchart TD\nA-->B");
  });
});

describe("extractSvg", () => {
  it("取出围栏里的 SVG 源码", () => {
    const raw = '```svg\n<svg viewBox="0 0 760 360">\n<rect x="1"/>\n</svg>\n```';
    expect(extractSvg(raw)).toBe('<svg viewBox="0 0 760 360">\n<rect x="1"/>\n</svg>');
  });

  it("结尾围栏还没到也能取（流式中途）", () => {
    const raw = '```svg\n<svg viewBox="0 0 760 360">\n<rect x="1"/>';
    expect(extractSvg(raw)).toBe('<svg viewBox="0 0 760 360">\n<rect x="1"/>');
  });

  it("围栏与 <svg 都没出现时返回空串", () => {
    expect(extractSvg("```sv")).toBe("");
    expect(extractSvg("")).toBe("");
  });

  it("模型忘了围栏、直接吐 <svg 也能接住", () => {
    const raw = '以下是图解：\n<svg viewBox="0 0 10 10">\n</svg>\n以上。';
    expect(extractSvg(raw)).toBe('<svg viewBox="0 0 10 10">\n</svg>');
  });

  it("裸 <svg 且 </svg> 还没到时，取到流式末尾（交给渲染器逐行回退）", () => {
    const raw = '<svg viewBox="0 0 10 10">\n<rect x="1"/>';
    expect(extractSvg(raw)).toBe(raw);
  });

  it("围栏优先于裸标签（流里两种标记同时出现时以围栏为准）", () => {
    const raw = '```svg\n<svg>\n<rect/>\n</svg>\n```';
    expect(extractSvg(raw)).toBe('<svg>\n<rect/>\n</svg>');
  });
});

describe("isSvgDiagram", () => {
  it("以 <svg 开头（允许前面有空白）判定为 SVG 协议", () => {
    expect(isSvgDiagram('<svg viewBox="0 0 1 1"></svg>')).toBe(true);
    expect(isSvgDiagram('  \n<svg viewBox="0 0 1 1">')).toBe(true);
    expect(isSvgDiagram('<?xml version="1.0"?><svg/>')).toBe(true);
  });

  it("Mermaid 源码与空串不是 SVG 协议", () => {
    expect(isSvgDiagram("flowchart TD\nA-->B")).toBe(false);
    expect(isSvgDiagram("")).toBe(false);
  });
});

describe("isStreamComplete", () => {
  it("思维导图：出现 </mindmap> 就算收完", () => {
    expect(isStreamComplete("<mindmap>\n# 主题\n", "mindmap")).toBe(false);
    expect(isStreamComplete("<mindmap>\n# 主题\n</mindmap>", "mindmap")).toBe(true);
  });

  it("思维导图：闭合之后模型继续唠叨也算收完（那部分本来就不渲染）", () => {
    const raw = "<mindmap>\n# 主题\n</mindmap>\n以上是思维导图，涵盖了三个板块。";
    expect(isStreamComplete(raw, "mindmap")).toBe(true);
    // 而且抽取出来的正文不受影响
    expect(extractMindmap(raw)).toBe("# 主题");
  });

  it("知识图解：出现第二个 ``` 才算收完", () => {
    expect(isStreamComplete("```mermaid\nflowchart TD\n  A --> B\n", "diagram")).toBe(false);
    expect(isStreamComplete("```mermaid\nflowchart TD\n  A --> B\n```", "diagram")).toBe(true);
  });

  it("知识图解（SVG 协议）：出现 </svg> 就算收完，闭合后继续唠叨不算数", () => {
    expect(isStreamComplete('```svg\n<svg>\n<rect/>\n', "diagram")).toBe(false);
    expect(isStreamComplete('```svg\n<svg>\n<rect/>\n</svg>', "diagram")).toBe(true);
    const chatty = '```svg\n<svg>\n</svg>\n以上是知识图解，涵盖了三个层次。';
    expect(isStreamComplete(chatty, "diagram")).toBe(true);
  });

  it("知识图解：围栏还没出现时不算收完", () => {
    expect(isStreamComplete("", "diagram")).toBe(false);
    expect(isStreamComplete("```mer", "diagram")).toBe(false);
  });

  it("知识总结永远不算「提前收完」（它没有闭合标记，内容一直在长）", () => {
    expect(isStreamComplete("# 知识总结：X\n一、基本信息", "summary")).toBe(false);
    // 就算内容里恰好出现这些标记，也不该误判
    expect(isStreamComplete("# 标题\n</mindmap>", "summary")).toBe(false);
  });
});
