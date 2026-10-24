/**
 * 开始节点「选择开始节点」这一步的提示呈现。
 *
 * 两条都是按需求收口：原来的行内说明「选定后可在这里配置它的输入参数」已删；
 * 底部那整段「开始节点决定工作流如何被触发…」收进了标题后的问号。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StartPanel } from "@/components/workflow/panels";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverMock;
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
  document.body.innerHTML = "";
});

const renderPicker = async () => {
  await act(async () => {
    // trigger: null = 还没选触发方式（新建工作流的初始态），面板显示候选列表
    root.render(<StartPanel data={{ trigger: null }} onChange={() => {}} sources={[]} />);
  });
};

const renderSelected = async (variables: Record<string, unknown>[]) => {
  await act(async () => {
    root.render(
      <StartPanel data={{ trigger: "user_input", variables }} onChange={() => {}} sources={[]} />
    );
  });
};

describe("开始节点：文件类型参数", () => {
  it("下拉框写「文档」「图片」，不是「文档文件」「图片文件」", async () => {
    await renderSelected([{ name: "doc", type: "document", required: false }]);
    const options = [...container.querySelectorAll("option")].map((o) =>
      (o.textContent ?? "").trim()
    );
    expect(options).toEqual(expect.arrayContaining(["文档", "图片"]));
    expect(options).not.toContain("文档文件");
    expect(options).not.toContain("图片文件");
  });

  it("文件说明只留「支持 …、单个文件 ≤20MB」，不再提运行弹窗与 EXIF", async () => {
    await renderSelected([
      { name: "doc", type: "document", required: false },
      { name: "pic", type: "image", required: false },
    ]);
    expect(container.textContent).toContain(
      "支持 PDF / DOCX / PPTX / XLSX / TXT / MD / CSV / JSON，单个文件 ≤20MB"
    );
    expect(container.textContent).toContain("支持 PNG / JPG / WEBP，单个文件 ≤20MB");
    expect(container.textContent).not.toContain("运行时在「运行」弹窗上传");
    expect(container.textContent).not.toContain("清除 EXIF");
  });
});

describe("开始节点：选择开始节点", () => {
  it("「选择开始节点」后面带问号，行内不再有旧说明", async () => {
    await renderPicker();
    const labels = [...container.querySelectorAll("span.cursor-help")].map((t) =>
      (t.textContent ?? "").trim()
    );
    expect(labels).toContain("选择开始节点");
    expect(container.textContent).not.toContain("选定后可在这里配置它的输入参数");
  });

  it("说明只剩一句、收进问号，不再平铺在候选列表下面", async () => {
    await renderPicker();
    expect(container.textContent).not.toContain("开始节点决定工作流如何被触发");

    const trigger = [...container.querySelectorAll<HTMLElement>("span.cursor-help")].find(
      (t) => (t.textContent ?? "").trim() === "选择开始节点"
    );
    await act(async () => {
      trigger!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    // delayDuration=150 才开，Portal 挂载还要一帧；轮询到出现为止
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      const tip = document.body.textContent ?? "";
      if (tip.includes("开始节点决定工作流如何被触发。")) {
        // 「随时可以继续连线」那半句已按需求删掉
        expect(tip).not.toContain("继续连线与配置下游节点");
        return;
      }
    }
    throw new Error("问号气泡没有出现");
  });
});

describe("开始节点：输入参数", () => {
  it("「输入参数」是「标题 + 问号」，说明不再平铺在标签后面", async () => {
    await renderSelected([{ name: "query", type: "string", required: true }]);
    const labels = [...container.querySelectorAll("span.cursor-help")].map((t) =>
      (t.textContent ?? "").trim()
    );
    expect(labels).toContain("输入参数");
    expect(container.textContent).not.toContain("运行工作流时由调用方传入");
  });

  it("问号气泡里保留「由调用方传入」的说明", async () => {
    await renderSelected([{ name: "query", type: "string", required: true }]);
    const trigger = [...container.querySelectorAll<HTMLElement>("span.cursor-help")].find(
      (t) => (t.textContent ?? "").trim() === "输入参数"
    );
    await act(async () => {
      trigger!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      if ((document.body.textContent ?? "").includes("运行工作流时由调用方传入")) return;
    }
    throw new Error("问号气泡没有出现");
  });
});
