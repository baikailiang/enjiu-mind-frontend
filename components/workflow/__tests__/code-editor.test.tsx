/**
 * 代码节点编辑器（CodeMirror）的渲染测试。
 *
 * 锁两件事：
 *   1. 编辑器**真的挂出来了**（`.cm-editor` / `.cm-content`），而不是一个空壳 ——
 *      CodeMirror 的初始化全在 effect 里，配置写错时最容易的表现就是「框是空的」；
 *   2. 切语言不炸：Python / JavaScript 走的是两套 language 扩展，切错会直接抛异常。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import CodeEditor from "@/components/workflow/code-editor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (language: "python3" | "javascript", code: string) =>
  act(() => {
    root.render(<CodeEditor value={code} onChange={() => {}} language={language} />);
  });

describe("代码编辑器", () => {
  it("Python 代码能挂载并渲染出编辑区", () => {
    render("python3", 'def main(variables):\n    return {"n": 1}');

    expect(container.querySelector(".cm-editor")).not.toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain("def main");
  });

  it("切到 JavaScript 仍能正常渲染", () => {
    render("javascript", "function main(variables) {\n  return { n: 1 };\n}");

    expect(container.querySelector(".cm-editor")).not.toBeNull();
    expect(container.querySelector(".cm-content")?.textContent).toContain("function main");
  });
});
