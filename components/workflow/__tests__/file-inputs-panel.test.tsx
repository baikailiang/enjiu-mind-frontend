/**
 * 文件输入面板：技能脚本的文件映射入口与代码节点的路径提示。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CodePanel, ToolPanel } from "@/components/workflow/panels";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listSkillPacks: vi.fn(async () => ({
      items: [
        {
          id: 43,
          name: "file-skill",
          display_name: "文件技能",
          description: "读取上传文件",
          script_count: 1,
          scripts_enabled: true,
        },
        // 没有脚本的包：包级脚本开关天然是关的
        {
          id: 32,
          name: "plain-skill",
          display_name: "无脚本技能",
          description: "只有 SKILL.md",
          script_count: 0,
          scripts_enabled: false,
        },
        // 有脚本但开关没开
        {
          id: 44,
          name: "blocked-skill",
          display_name: "脚本未启用技能",
          description: "有脚本但开关关着",
          script_count: 1,
          scripts_enabled: false,
        },
      ],
      total: 3,
    })),
    listSkillPackFiles: vi.fn(async (id: number) => ({
      items: id === 43 ? [{ path: "scripts/main.py", size: 10, kind: "script" }] : [{ path: "SKILL.md", size: 10, kind: "doc" }],
      total: 1,
    })),
    listModels: vi.fn(async () => ({ items: [], total: 0 })),
    getModelCatalog: vi.fn(async () => ({ model_types: [] })),
  };
});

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

async function settle() {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe("工作流文件输入面板", () => {
  it("技能脚本模式展示文件输入，字段旁只留一句指路（沙箱细节收在问号里）", async () => {
    await act(async () => {
      root.render(
        <ToolPanel
          data={{
            source: "skill",
            skill_id: 43,
            execution_mode: "script",
            script_path: "scripts/main.py",
            file_inputs: [{ name: "doc", value: "{{#start_1.doc#}}" }],
          }}
          onChange={() => {}}
          sources={[]}
        />
      );
    });
    await settle();

    expect(container.textContent).toContain("文件输入");
    // 平铺在面板上的说明只指路，不铺开 manifest / 沙箱目录（这些进问号气泡）
    expect(container.textContent).not.toContain("manifest.json");
    expect(container.textContent).not.toContain("/workspace/inputs/");
    // 变量名输入框的占位带一个示例，方便照着填
    const nameInput = container.querySelector<HTMLInputElement>('input[placeholder^="变量名"]');
    expect(nameInput?.value).toBe("doc");
  });

  it("Agent 模式展示文件输入，切脚本时保留", async () => {
    const patches: Record<string, unknown>[] = [];
    await act(async () => {
      root.render(
        <ToolPanel
          data={{
            source: "skill",
            skill_id: 43,
            execution_mode: "agent",
            file_inputs: [{ name: "doc", value: "{{#start_1.doc#}}" }],
            input: "请阅读上传的文档",
          }}
          onChange={(patch) => patches.push(patch)}
          sources={[]}
        />
      );
    });
    await settle();

    expect(container.textContent).toContain("文件输入");
    // Agent 执行没有脚本，也就没有「脚本参数」：指路文案只能点「两处」
    expect(container.textContent).toContain("文件输入、输入这两处怎么填");
    expect(container.textContent).not.toContain("脚本参数");
    const scriptButton = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("脚本执行")
    );
    await act(async () => {
      scriptButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(patches).toContainEqual({ execution_mode: "script" });
  });

  it("切到模型执行时清空文件输入", async () => {
    const patches: Record<string, unknown>[] = [];
    await act(async () => {
      root.render(
        <ToolPanel
          data={{
            source: "skill",
            skill_id: 43,
            execution_mode: "script",
            script_path: "scripts/main.py",
            file_inputs: [{ name: "doc", value: "{{#start_1.doc#}}" }],
          }}
          onChange={(patch) => patches.push(patch)}
          sources={[]}
        />
      );
    });
    await settle();

    const llmButton = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("模型执行")
    );
    expect(llmButton).toBeTruthy();
    await act(async () => {
      llmButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(patches).toContainEqual({ execution_mode: "llm", file_inputs: [] });
  });

  it("代码节点的输入变量说明只讲 variables 映射，不再展开沙箱路径", async () => {
    await act(async () => {
      root.render(
        <CodePanel
          data={{ language: "python3", code: "def main(variables):\n    return {}\n" }}
          onChange={() => {}}
          sources={[]}
        />
      );
    });
    await settle();

    expect(container.textContent).toContain("映射为 main 的 variables 参数");
    expect(container.textContent).not.toContain("/workspace/inputs/");
    expect(container.textContent).not.toContain("variables.<名称>.path");
  });
});

describe("能力调用面板：技能包的提示收口", () => {
  /** 面板里带 cursor-help 的标题（TipLabel 触发器）；带必填标记时文本是「输入*」 */
  const tipLabels = () =>
    [...container.querySelectorAll("span.cursor-help")].map((t) => (t.textContent ?? "").trim());
  const hasTip = (text: string) => tipLabels().some((t) => t.startsWith(text));

  const render = async (data: Record<string, unknown>) => {
    await act(async () => {
      root.render(<ToolPanel data={{ source: "skill", skill_id: 43, ...data }} onChange={() => {}} sources={[]} />);
    });
    await settle();
  };

  it("模型执行：输入与执行模型都收进问号，执行模型标必填", async () => {
    await render({ execution_mode: "llm", input: "写周报" });

    expect(hasTip("输入")).toBe(true);
    // 执行模型的说明是纯图标问号（Section tip），与字段标题的问号分开
    expect(container.querySelector('button[aria-label="执行模型说明"]')).not.toBeNull();
    expect(container.textContent).toContain("执行模型*");
    // 原来平铺的那句说明已经进气泡
    expect(container.textContent).not.toContain("技能会把 SKILL.md 作为系统指令交给模型执行");
  });

  it("脚本执行：三个入口都收进问号，并用一句话说清区别", async () => {
    await render({ execution_mode: "script", script_path: "scripts/main.py", input: "" });

    expect(tipLabels()).toEqual(
      expect.arrayContaining(["脚本参数", "超时(秒)", "文件输入", "输入"])
    );
    expect(container.textContent).toContain("执行你在下方选中的脚本。");
    // 指路文案按模式点名：脚本执行是三处
    expect(container.textContent).toContain("脚本参数、文件输入、输入这三处怎么填");
    // 不把实现细节（stdin / 命令行 / 沙箱目录）摊给用户
    expect(container.textContent).not.toContain("stdin");
    expect(container.textContent).not.toContain("sys.argv");
    expect(container.textContent).not.toContain("/workspace/");
    expect(container.textContent).not.toContain("通过 stdin 传给脚本，可留空");
    expect(container.textContent).not.toContain("脚本通过 stdin 接收下方输入");
    expect(container.textContent).not.toContain("脚本在隔离沙箱中运行");
    expect(container.textContent).not.toContain("manifest.json");
  });

  it("脚本开关的提示只对「有脚本但没开」的包出现", async () => {
    // 32 号包 script_count=0，开关也是关的 —— 不能一边说没脚本，
    // 一边让人去技能包页打开一个不存在的开关
    await render({ skill_id: 32, execution_mode: "script" });
    expect(container.textContent).not.toContain("脚本开关未开启");

    // 44 号包有脚本、开关没开：这条才该出现
    await render({ skill_id: 44, execution_mode: "script" });
    expect(container.textContent).toContain("脚本开关未开启");
  });

  it("Agent 执行：输入/最大轮次/超时收进问号，文件路径说明已删", async () => {
    await render({
      execution_mode: "agent",
      input: "整理资料",
      file_inputs: [{ name: "doc", value: "{{#start_1.doc#}}" }],
    });

    expect(hasTip("输入")).toBe(true);
    expect(hasTip("最大轮次")).toBe(true);
    expect(hasTip("超时(秒)")).toBe(true);
    // Agent 的文件输入也有自己的说明（怎么填）
    expect(hasTip("文件输入")).toBe(true);
    expect(container.textContent).not.toContain("read_input_file");
  });
});
