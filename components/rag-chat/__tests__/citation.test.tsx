/**
 * 回答正文 `[n]` 角标注入的回归测试。
 *
 * 核心守住一条边界：**只有正文里的 `[n]` 才是可点角标，代码里的 `[n]` 必须
 * 保持字面量**。之前踩过的坑是 fenced 代码块（```）里的 `[1]` 确实不受影响，
 * 但行内代码 `` `[1]` `` 是 `<p>` 里的 `<code>` 子节点，会跟着递归被换成按钮，
 * 模型给的正则/日志示例就被吃掉了 —— 这类问题肉眼很难发现，必须靠用例钉住。
 *
 * 同时验证越界序号与「编号 → sources 下标」的 1-based 对齐没有被顺手改坏。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RagSource } from "@/lib/api";
import { CitationMarkdown } from "@/components/rag-chat/citation";

function source(index: number): RagSource {
  return {
    chunk_id: `chunk-${index}`,
    doc_id: `doc-${index}`,
    doc_name: `文档${index}`,
    doc_type: "text",
    score: 0.9,
    snippet: `切片正文 ${index}`,
    section: `章节${index}`,
  };
}

describe("正文 [n] 角标注入", () => {
  let host: HTMLDivElement;
  let roots: Root[];

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    roots = [];
  });

  afterEach(() => {
    act(() => {
      roots.forEach((root) => root.unmount());
    });
    document.body.innerHTML = "";
  });

  function render(content: string, sources: RagSource[]) {
    const onOpenSource = vi.fn();
    const root = createRoot(host);
    roots.push(root);
    act(() => {
      root.render(
        <CitationMarkdown
          content={content}
          sources={sources}
          actions={{ onOpenSource }}
        />
      );
    });
    return { onOpenSource };
  }

  function badges(): HTMLButtonElement[] {
    return Array.from(document.body.querySelectorAll("button"));
  }

  function text(): string {
    return document.body.textContent ?? "";
  }

  it("段落里的 [1] 产生一个可点角标", () => {
    render("见 [1] 结束", [source(1)]);
    expect(badges()).toHaveLength(1);
    expect(badges()[0].textContent).toContain("1");
  });

  it("行内代码 `[1]` 保持字面文本，不产生角标", () => {
    render("见 `[1]` 结束", [source(1)]);
    expect(badges()).toHaveLength(0);
    // 字面量必须还在（被替换掉的话文本里就只剩 "1" 了）
    expect(text()).toContain("[1]");
    expect(document.body.querySelector("code")?.textContent).toBe("[1]");
  });

  it("fenced 代码块里的 [1] 不产生角标", () => {
    render("```\n[1]\n```", [source(1)]);
    expect(badges()).toHaveLength(0);
    expect(text()).toContain("[1]");
  });

  it("越界序号 [0] / [9] 不产生角标，保持纯文本", () => {
    render("[0] 与 [9]", [source(1), source(2)]);
    expect(badges()).toHaveLength(0);
    expect(text()).toContain("[0]");
    expect(text()).toContain("[9]");
  });

  it("点击第 1/2/3 个角标，回调收到的编号与 sources 下标严格一致", () => {
    const sources = [source(1), source(2), source(3)];
    const { onOpenSource } = render("见 [1] [2] [3]", sources);

    const buttons = badges();
    expect(buttons).toHaveLength(3);
    act(() => buttons[0].click());
    act(() => buttons[1].click());
    act(() => buttons[2].click());

    expect(onOpenSource).toHaveBeenNthCalledWith(1, 1, sources[0]);
    expect(onOpenSource).toHaveBeenNthCalledWith(2, 2, sources[1]);
    expect(onOpenSource).toHaveBeenNthCalledWith(3, 3, sources[2]);
  });

  it("列表项里的 [1] 行为不变，仍产生角标", () => {
    render("- 见 [1]\n- 见 [2]", [source(1), source(2)]);
    expect(badges()).toHaveLength(2);
  });

  it("表格单元格里的 [1] 行为不变，仍产生角标", () => {
    render("| 列 |\n| --- |\n| 见 [1] |", [source(1)]);
    expect(badges()).toHaveLength(1);
  });
});
